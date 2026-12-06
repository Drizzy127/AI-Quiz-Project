import express from 'express';
import session from 'express-session';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import { getFirestore } from 'firebase-admin/firestore';
import admin from 'firebase-admin';
import { cert } from 'firebase-admin/app';
import { GoogleGenAI, Type } from '@google/genai';
import { readFileSync } from 'fs';


dotenv.config();

// Initialize Firebase Admin
const serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT
    ? JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)
    : JSON.parse(readFileSync('./serviceAccountKey.json', 'utf8'));

admin.initializeApp({
    credential: cert(serviceAccount)
});
const db = getFirestore();

// Initialize Gemini SDK (reads GEMINI_API_KEY from .env automatically)
const ai = new GoogleGenAI({});

const app = express();
app.use(express.json());
app.use(express.static('public'));
app.use(session({
    secret: process.env.SESSION_SECRET || 'dev-secret-key',
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, maxAge: 1000 * 60 * 60 * 24 }
}));

// Seed required test/test account if it does not exist
async function ensureTestUser() {
    const userRef = db.collection('users').doc('test');
    const doc = await userRef.get();
    if (!doc.exists) {
        const passwordHash = await bcrypt.hash('test', 10);
        await userRef.set({
            username: 'test',
            email: 'test@example.com',
            passwordHash,
            createdAt: new Date().toISOString()
        });
        console.log('Seeded test user (test / test)');
    }
}
ensureTestUser().catch(console.error);

// Middleware to protect authenticated routes
function requireAuth(req, res, next) {
    if (!req.session.username) {
        return res.status(401).json({ error: 'Unauthorized. Please log in.' });
    }
    next();
}

// Sign Up
app.post('/api/signup', async (req, res) => {
    try {
        const { username, email, password } = req.body;
        if (!username || !email || !password) {
            return res.status(400).json({ error: 'All fields are required.' });
        }
        const cleanUser = username.trim().toLowerCase();
        const userRef = db.collection('users').doc(cleanUser);
        const existing = await userRef.get();
        if (existing.exists) {
            return res.status(409).json({ error: 'Username already taken.' });
        }

        const passwordHash = await bcrypt.hash(password, 10);
        await userRef.set({
            username: cleanUser,
            email: email.trim(),
            passwordHash,
            createdAt: new Date().toISOString()
        });

        req.session.username = cleanUser;
        res.json({ ok: true, username: cleanUser });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error during sign up.' });
    }
});

// Sign In
app.post('/api/login', async (req, res) => {
    try {
        const { username, password } = req.body;
        if (!username || !password) {
            return res.status(400).json({ error: 'Username and password required.' });
        }
        const cleanUser = username.trim().toLowerCase();
        const doc = await db.collection('users').doc(cleanUser).get();
        if (!doc.exists) {
            return res.status(401).json({ error: 'Invalid credentials.' });
        }

        const userData = doc.data();
        const valid = await bcrypt.compare(password, userData.passwordHash);
        if (!valid) {
            return res.status(401).json({ error: 'Invalid credentials.' });
        }

        req.session.username = cleanUser;
        res.json({ ok: true, username: cleanUser });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error during login.' });
    }
});

// Check current session & Logout
app.get('/api/me', (req, res) => {
    if (!req.session.username) return res.status(401).json({ loggedIn: false });
    res.json({ loggedIn: true, username: req.session.username });
});

app.post('/api/logout', (req, res) => {
    req.session.destroy(() => res.json({ ok: true }));
});

// Generate Quiz via Gemini API (Structured JSON Output)
app.post('/api/generate-quiz', requireAuth, async (req, res) => {
    try {
        const { topic, difficulty = 'Medium', numQuestions = 5 } = req.body;
        if (!topic) return res.status(400).json({ error: 'Topic is required.' });

        const prompt = `Generate a ${difficulty} difficulty multiple-choice quiz with ${numQuestions} questions about: "${topic}". Provide clear explanations for why the correct answer is right.`;

        const response = await ai.models.generateContent({
            model: 'gemini-3.5-flash-lite',
            contents: prompt,
            config: {
                responseMimeType: 'application/json',
                responseSchema: {
                    type: Type.ARRAY,
                    description: 'List of multiple-choice quiz questions',
                    items: {
                        type: Type.OBJECT,
                        properties: {
                            question: { type: Type.STRING },
                            options: {
                                type: Type.ARRAY,
                                items: { type: Type.STRING },
                                description: 'Exactly 4 answer choices'
                            },
                            correctIndex: {
                                type: Type.INTEGER,
                                description: '0-based index (0-3) of the correct option'
                            },
                            explanation: { type: Type.STRING }
                        },
                        required: ['question', 'options', 'correctIndex', 'explanation']
                    }
                }
            }
        });

        const questions = JSON.parse(response.text);
        res.json({ topic, difficulty, questions });
    } catch (err) {
        console.error('Gemini error:', err);
        res.status(500).json({ error: 'Failed to generate quiz. Please try again.' });
    }
});

// Save completed quiz result to Firestore
app.post('/api/save-result', requireAuth, async (req, res) => {
    try {
        const { topic, difficulty, score, total, questions } = req.body;
        const docRef = await db.collection('quizResults').add({
            username: req.session.username,
            topic,
            difficulty,
            score,
            total,
            questions,
            createdAt: new Date().toISOString()
        });
        res.json({ ok: true, id: docRef.id });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to save quiz result.' });
    }
});

// Fetch user's past quiz results
app.get('/api/history', requireAuth, async (req, res) => {
    try {
        const snapshot = await db
            .collection('quizResults')
            .where('username', '==', req.session.username)
            .get();

        const history = snapshot.docs
            .map(doc => ({ id: doc.id, ...doc.data() }))
            .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

        res.json({ history });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to load history.' });
    }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
});