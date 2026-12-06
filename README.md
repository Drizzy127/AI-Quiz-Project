Features: Sign up/sign in with password hashing and sessions, protected dashboard, custom AI quiz generation by topic/difficulty/question count, instant answer grading with explanations, and saved quiz history per user

Run Instructions: npm install and npm start (with .env and FIREBASE_SERVICE_ACCOUNT / serviceAccountKey.json configured)

AI API: Google Gemini API via @google/genai (gemini-3.5-flash-lite)

Database Schema (Firestore):

users collection: username, email, passwordHash, createdAt (including seeded test account test / test)

quizResults collection: username, topic, difficulty, score, total, questions, createdAt
