const isDashboard = window.location.pathname.endsWith('/dashboard.html');

function showMessage(el, text, isError = false) {
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('error', isError);
}

// --- Auth Page Logic ---
if (!isDashboard) {
    const loginTab = document.getElementById('loginTab');
    const signupTab = document.getElementById('signupTab');
    const loginForm = document.getElementById('loginForm');
    const signupForm = document.getElementById('signupForm');
    const authMessage = document.getElementById('authMessage');

    fetch('/api/me')
        .then(res => res.ok ? (window.location.href = '/dashboard.html') : null)
        .catch(() => {});

    loginTab?.addEventListener('click', () => {
        loginTab.classList.add('active');
        signupTab.classList.remove('active');
        loginForm.classList.remove('hidden');
        signupForm.classList.add('hidden');
        showMessage(authMessage, '');
    });

    signupTab?.addEventListener('click', () => {
        signupTab.classList.add('active');
        loginTab.classList.remove('active');
        signupForm.classList.remove('hidden');
        loginForm.classList.add('hidden');
        showMessage(authMessage, '');
    });

    loginForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const username = document.getElementById('loginUsername').value.trim();
        const password = document.getElementById('loginPassword').value;
        const res = await fetch('/api/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });
        const data = await res.json();
        if (!res.ok) return showMessage(authMessage, data.error || 'Sign in failed.', true);
        window.location.href = '/dashboard.html';
    });

    signupForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const username = document.getElementById('signupUsername').value.trim();
        const email = document.getElementById('signupEmail').value.trim();
        const password = document.getElementById('signupPassword').value;
        const res = await fetch('/api/signup', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, email, password })
        });
        const data = await res.json();
        if (!res.ok) return showMessage(authMessage, data.error || 'Sign up failed.', true);
        window.location.href = '/dashboard.html';
    });
}

// --- Dashboard Page Logic ---
if (isDashboard) {
    const currentUserEl = document.getElementById('currentUser');
    const logoutBtn = document.getElementById('logoutBtn');
    const quizConfigForm = document.getElementById('quizConfigForm');
    const generateBtn = document.getElementById('generateBtn');
    const dashMessage = document.getElementById('dashMessage');
    const quizArea = document.getElementById('quizArea');
    const activeQuizTitle = document.getElementById('activeQuizTitle');
    const activeQuizForm = document.getElementById('activeQuizForm');
    const submitQuizBtn = document.getElementById('submitQuizBtn');
    const scoreSummary = document.getElementById('scoreSummary');
    const historyList = document.getElementById('historyList');

    let currentQuiz = null;

    async function initDashboard() {
        const meRes = await fetch('/api/me');
        if (!meRes.ok) {
            window.location.href = '/index.html';
            return;
        }
        const meData = await meRes.json();
        currentUserEl.textContent = `@${meData.username}`;
        await loadHistory();
    }

    async function loadHistory() {
        const res = await fetch('/api/history');
        if (!res.ok) return;
        const { history } = await res.json();
        if (!history.length) {
            historyList.innerHTML = '<p class="muted">No completed quizzes yet.</p>';
            return;
        }
        historyList.innerHTML = history.map(item => {
            const date = new Date(item.createdAt).toLocaleDateString();
            return `
        <div class="history-item">
          <strong>${escapeHtml(item.topic)}</strong>
          <span>${item.score}/${item.total} (${item.difficulty}) • ${date}</span>
        </div>
      `;
        }).join('');
    }

    function escapeHtml(str = '') {
        return str.replace(/[&<>"']/g, m => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[m]));
    }

    logoutBtn.addEventListener('click', async () => {
        await fetch('/api/logout', { method: 'POST' });
        window.location.href = '/index.html';
    });

    quizConfigForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const topic = document.getElementById('topicInput').value.trim();
        const difficulty = document.getElementById('difficultySelect').value;
        const numQuestions = Number(document.getElementById('numQuestionsSelect').value);

        generateBtn.disabled = true;
        generateBtn.textContent = 'Generating...';
        scoreSummary.classList.add('hidden');
        showMessage(dashMessage, '');

        try {
            const res = await fetch('/api/generate-quiz', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ topic, difficulty, numQuestions })
            });
            const data = await res.json();
            if (!res.ok) {
                showMessage(dashMessage, data.error || 'Could not generate quiz.', true);
                return;
            }

            currentQuiz = data;
            renderQuiz(data);
        } catch {
            showMessage(dashMessage, 'Network error generating quiz.', true);
        } finally {
            generateBtn.disabled = false;
            generateBtn.textContent = 'Generate Quiz';
        }
    });

    function renderQuiz(quiz) {
        quizArea.classList.remove('hidden');
        submitQuizBtn.disabled = false;
        activeQuizTitle.textContent = `${quiz.topic} (${quiz.difficulty})`;

        activeQuizForm.innerHTML = quiz.questions.map((q, qIdx) => `
      <fieldset class="question-card" data-q-index="${qIdx}">
        <legend>${qIdx + 1}. ${escapeHtml(q.question)}</legend>
        ${q.options.map((opt, oIdx) => `
          <label class="option-row">
            <input type="radio" name="q_${qIdx}" value="${oIdx}" required />
            <span>${escapeHtml(opt)}</span>
          </label>
        `).join('')}
        <div class="explanation hidden" id="exp_${qIdx}"></div>
      </fieldset>
    `).join('');
    }

    submitQuizBtn.addEventListener('click', async () => {
        if (!currentQuiz) return;
        let score = 0;
        const total = currentQuiz.questions.length;

        currentQuiz.questions.forEach((q, qIdx) => {
            const selected = activeQuizForm.querySelector(`input[name="q_${qIdx}"]:checked`);
            const chosen = selected ? Number(selected.value) : -1;
            const isCorrect = chosen === q.correctIndex;
            if (isCorrect) score++;

            const expEl = document.getElementById(`exp_${qIdx}`);
            expEl.classList.remove('hidden');
            expEl.innerHTML = `
        <strong>${isCorrect ? 'Correct!' : `Incorrect — Answer: ${escapeHtml(q.options[q.correctIndex])}`}</strong>
        <p>${escapeHtml(q.explanation)}</p>
      `;
        });

        submitQuizBtn.disabled = true;
        scoreSummary.classList.remove('hidden');
        scoreSummary.textContent = `Final Score: ${score} / ${total}`;

        await fetch('/api/save-result', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                topic: currentQuiz.topic,
                difficulty: currentQuiz.difficulty,
                score,
                total,
                questions: currentQuiz.questions
            })
        });

        await loadHistory();
    });

    initDashboard();
}