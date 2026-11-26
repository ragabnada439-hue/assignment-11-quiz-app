const quizOptionsForm = document.getElementById('quizOptions');
const playerNameInput = document.getElementById('playerName');
const categoryInput = document.getElementById('categoryMenu');
const difficultyInput = document.getElementById('difficultyOptions');
const questionsNumber = document.getElementById('questionsNumber');
const startQuizBtn = document.getElementById('startQuiz');
const questionsContainer = document.getElementById('questionsContainer');

const HIGH_SCORES_KEY = 'quizHighScores';
const QUESTION_TIME = 15;
const ANSWER_DELAY = 1500;

let questions = [];
let currentQuestionIndex = 0;
let score = 0;
let playerName = 'Player';
let category = '';
let difficulty = 'easy';
let timerInterval = null;
let advanceTimeout = null;
let answered = false;
let audioContext = null;

questionsContainer.setAttribute('aria-live', 'polite');

function initializeAudio() {
  const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextConstructor) {
    console.warn('Web Audio is not supported; quiz sound effects are unavailable.');
    return;
  }

  if (!audioContext) {
    try {
      audioContext = new AudioContextConstructor();
    } catch (error) {
      console.error('Unable to initialize quiz sound effects.', error);
      return;
    }
  }

  if (audioContext.state === 'suspended') {
    audioContext.resume().catch(error => {
      console.error('Unable to resume quiz sound effects.', error);
    });
  }
}

function playTone(frequency, duration, type = 'sine', volume = 0.3) {
  if (!audioContext || audioContext.state !== 'running') return;

  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();
  const startTime = audioContext.currentTime;

  oscillator.connect(gain);
  gain.connect(audioContext.destination);
  oscillator.frequency.value = frequency;
  oscillator.type = type;
  gain.gain.setValueAtTime(volume, startTime);
  gain.gain.exponentialRampToValueAtTime(0.01, startTime + duration);
  oscillator.start(startTime);
  oscillator.stop(startTime + duration);
}

function playCorrectSound() {
  playTone(523.25, 0.1);
  window.setTimeout(() => playTone(659.25, 0.1), 100);
  window.setTimeout(() => playTone(783.99, 0.15), 200);
}

function playWrongSound() {
  playTone(200, 0.3, 'sawtooth', 0.2);
}

function playWarningSound() {
  playTone(600, 0.1, 'square', 0.2);
}

function playTimeUpSound() {
  playTone(300, 0.2, 'sawtooth', 0.3);
  window.setTimeout(() => playTone(200, 0.3, 'sawtooth', 0.3), 200);
}

function playCompleteSound() {
  [523.25, 659.25, 783.99, 1046.5].forEach((frequency, index) => {
    window.setTimeout(() => playTone(frequency, 0.2), index * 150);
  });
}

function showLoading() {
  questionsContainer.innerHTML = `
    <div class="loading-overlay" role="status" aria-live="polite">
      <div class="loading-spinner"></div>
      <p class="loading-text">Loading Questions...</p>
    </div>`;
}

function hideLoading() {
  questionsContainer.innerHTML = '';
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
  })[character]);
}

function showError(message) {
  questionsContainer.innerHTML = `
    <div class="game-card error-card" role="alert">
      <div class="error-icon"><i class="fa-solid fa-triangle-exclamation"></i></div>
      <h3 class="error-title">Oops! Something went wrong</h3>
      <p class="error-message">${escapeHtml(message)}</p>
      <button type="button" class="btn-play retry-btn">
        <i class="fa-solid fa-rotate-right"></i> Try Again
      </button>
    </div>`;
  questionsContainer.querySelector('.retry-btn').addEventListener('click', resetToStart);
}

function validateForm() {
  const rawValue = questionsNumber.value.trim();
  const numberOfQuestions = Number(rawValue);

  if (!rawValue || !Number.isInteger(numberOfQuestions)) {
    return { isValid: false, error: 'Please enter a whole number of questions.' };
  }
  if (numberOfQuestions < 1) {
    return { isValid: false, error: 'Please enter at least 1 question.' };
  }
  if (numberOfQuestions > 50) {
    return { isValid: false, error: 'You can choose up to 50 questions.' };
  }
  return { isValid: true, error: null };
}

function showFormError(message) {
  const previousError = quizOptionsForm.querySelector('.form-error');
  if (previousError) previousError.remove();

  const error = document.createElement('div');
  error.className = 'form-error';
  error.setAttribute('role', 'alert');
  error.innerHTML = '<i class="fa-solid fa-circle-exclamation"></i>';
  error.append(document.createTextNode(` ${message}`));
  startQuizBtn.before(error);

  window.setTimeout(() => {
    error.style.transition = 'opacity 0.3s ease';
    error.style.opacity = '0';
    window.setTimeout(() => error.remove(), 300);
  }, 3000);
}

function updateCustomSelect(selectId, hiddenInput, value) {
  const select = document.getElementById(selectId);
  const option = select.querySelector(`.custom-select-option[data-value="${value}"]`);
  if (!option) return;

  select.dataset.value = value;
  hiddenInput.value = value;
  select.querySelector('.custom-select-text').textContent = option.textContent.trim();
  select.querySelector('.custom-select-icon').innerHTML = option.querySelector('i').outerHTML;
  select.querySelectorAll('.custom-select-option').forEach(item => {
    item.classList.toggle('selected', item === option);
  });
  select.classList.remove('open');
}

function stopTimer() {
  if (timerInterval !== null) {
    window.clearInterval(timerInterval);
    timerInterval = null;
  }
}

function clearQuizTimers() {
  stopTimer();
  if (advanceTimeout !== null) {
    window.clearTimeout(advanceTimeout);
    advanceTimeout = null;
  }
}

function resetToStart() {
  clearQuizTimers();
  questions = [];
  currentQuestionIndex = 0;
  score = 0;
  answered = false;
  quizOptionsForm.reset();
  updateCustomSelect('categorySelect', categoryInput, '');
  updateCustomSelect('difficultySelect', difficultyInput, 'easy');
  hideLoading();
  quizOptionsForm.classList.remove('hidden');
}

function decodeHtml(value) {
  const parser = new DOMParser();
  return parser.parseFromString(value, 'text/html').documentElement.textContent;
}

function shuffle(items) {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled;
}

function buildApiUrl(numberOfQuestions) {
  const params = new URLSearchParams({
    amount: String(numberOfQuestions),
    difficulty,
    type: 'multiple'
  });
  if (category) params.set('category', category);
  return `https://opentdb.com/api.php?${params.toString()}`;
}

async function fetchQuestions(numberOfQuestions) {
  const response = await fetch(buildApiUrl(numberOfQuestions));
  if (!response.ok) {
    throw new Error(`The trivia service returned an error (${response.status}). Please try again.`);
  }

  const data = await response.json();
  if (data.response_code !== 0) {
    const messages = {
      1: 'No questions are available for this category and difficulty. Try a different selection.',
      2: 'The question request is invalid. Please check your selections and try again.',
      3: 'The trivia service could not find a session. Please try again.',
      4: 'The trivia service needs more questions in its database. Please try again later.',
      5: 'The trivia service is busy. Please wait a few seconds and try again.'
    };
    throw new Error(messages[data.response_code] || 'Unable to load questions. Please try again.');
  }
  return data.results;
}

function startTimer() {
  const timerBadge = questionsContainer.querySelector('.timer');
  const timerValue = questionsContainer.querySelector('.timer-value');
  let timeRemaining = QUESTION_TIME;

  timerValue.textContent = String(timeRemaining);
  timerInterval = window.setInterval(() => {
    timeRemaining -= 1;
    timerValue.textContent = String(timeRemaining);
    if (timeRemaining <= 5) {
      timerBadge.classList.add('warning');
      playWarningSound();
    }
    if (timeRemaining <= 0) {
      stopTimer();
      handleAnswer(null);
    }
  }, 1000);
}

function displayQuestion() {
  const questionData = questions[currentQuestionIndex];
  const questionText = decodeHtml(questionData.question);
  const correctAnswer = decodeHtml(questionData.correct_answer);
  const answers = shuffle([
    ...questionData.incorrect_answers.map(decodeHtml),
    correctAnswer
  ]);
  const categoryName = decodeHtml(questionData.category);
  const progress = Math.round(((currentQuestionIndex + 1) / questions.length) * 100);

  answered = false;
  questionsContainer.innerHTML = `
    <div class="game-card question-card" role="region" aria-label="Question ${currentQuestionIndex + 1} of ${questions.length}">
      <div class="xp-bar-container">
        <div class="xp-bar-header">
          <span class="xp-label"><i class="fa-solid fa-bolt"></i> Progress</span>
          <span class="xp-value">Question ${currentQuestionIndex + 1}/${questions.length}</span>
        </div>
        <div class="xp-bar" role="progressbar" aria-valuenow="${progress}" aria-valuemin="0" aria-valuemax="100">
          <div class="xp-bar-fill" style="width: ${progress}%"></div>
        </div>
      </div>
      <div class="stats-row">
        <div class="stat-badge category">
          <i class="fa-solid fa-bookmark"></i><span>${escapeHtml(categoryName)}</span>
        </div>
        <div class="stat-badge difficulty ${escapeHtml(difficulty)}">
          <i class="fa-solid fa-gauge-high"></i><span>${escapeHtml(difficulty)}</span>
        </div>
        <div class="stat-badge timer" role="timer" aria-label="Time remaining">
          <i class="fa-solid fa-stopwatch"></i><span class="timer-value">${QUESTION_TIME}</span>s
        </div>
        <div class="stat-badge counter">
          <i class="fa-solid fa-gamepad"></i><span>${currentQuestionIndex + 1}/${questions.length}</span>
        </div>
      </div>
      <h2 class="question-text">${escapeHtml(questionText)}</h2>
      <div class="answers-grid">
        ${answers.map((answer, index) => `
          <button type="button" class="answer-btn" data-answer-index="${index}">
            <span class="answer-key">${index + 1}</span>
            <span class="answer-text">${escapeHtml(answer)}</span>
          </button>`).join('')}
      </div>
      <p class="keyboard-hint"><i class="fa-regular fa-keyboard"></i> Press 1-4 to select</p>
      <div class="score-panel">
        <div class="score-item">
          <div class="score-item-label">Score</div>
          <div class="score-item-value">${score}</div>
        </div>
      </div>
    </div>`;

  questionsContainer.querySelectorAll('.answer-btn').forEach(button => {
    button.addEventListener('click', () => handleAnswer(Number(button.dataset.answerIndex)));
  });
  startTimer();
}

function handleAnswer(answerIndex) {
  if (answered) return;
  answered = true;
  stopTimer();

  const questionData = questions[currentQuestionIndex];
  const correctAnswer = decodeHtml(questionData.correct_answer);
  const answerButtons = [...questionsContainer.querySelectorAll('.answer-btn')];
  const selectedButton = answerIndex === null ? null : answerButtons[answerIndex];

  if (selectedButton) {
    const selectedAnswer = selectedButton.querySelector('.answer-text').textContent;
    if (selectedAnswer.toLowerCase() === correctAnswer.toLowerCase()) {
      selectedButton.classList.add('correct');
      score += 1;
      playCorrectSound();
    } else {
      selectedButton.classList.add('wrong');
      playWrongSound();
    }
  } else {
    playTimeUpSound();
    const timeoutMessage = document.createElement('div');
    timeoutMessage.className = 'time-up-message';
    timeoutMessage.innerHTML = '<i class="fa-solid fa-clock"></i> TIME\'S UP!';
    questionsContainer.querySelector('.question-text').after(timeoutMessage);
  }

  answerButtons.forEach(button => {
    const answer = button.querySelector('.answer-text').textContent;
    if (answer.toLowerCase() === correctAnswer.toLowerCase() && button !== selectedButton) {
      button.classList.add('correct-reveal');
    } else if (button !== selectedButton) {
      button.classList.add('disabled');
    }
    button.disabled = true;
  });
  questionsContainer.querySelector('.score-item-value').textContent = String(score);

  advanceTimeout = window.setTimeout(() => {
    const card = questionsContainer.querySelector('.question-card');
    if (card) card.classList.add('exit');
    advanceTimeout = window.setTimeout(() => {
      advanceTimeout = null;
      currentQuestionIndex += 1;
      if (currentQuestionIndex < questions.length) {
        displayQuestion();
      } else {
        showResults();
      }
    }, 400);
  }, ANSWER_DELAY);
}

function getHighScores() {
  try {
    const storedScores = localStorage.getItem(HIGH_SCORES_KEY);
    if (!storedScores) return [];
    const parsedScores = JSON.parse(storedScores);
    return Array.isArray(parsedScores) ? parsedScores : [];
  } catch (error) {
    console.error('Unable to read quiz high scores from local storage.', error);
    return [];
  }
}

function saveHighScore(newScore) {
  try {
    const highScores = [...getHighScores(), newScore]
      .sort((first, second) => second.percentage - first.percentage || second.score - first.score)
      .slice(0, 10);
    localStorage.setItem(HIGH_SCORES_KEY, JSON.stringify(highScores));
  } catch (error) {
    console.error('Unable to save quiz high scores to local storage.', error);
  }
}

function showResults() {
  clearQuizTimers();
  playCompleteSound();
  const total = questions.length;
  const percentage = Math.round((score / total) * 100);
  const highScores = getHighScores();
  const isHighScore = highScores.length < 10 ||
    percentage > highScores[highScores.length - 1].percentage;

  if (isHighScore) {
    saveHighScore({
      name: playerName,
      score,
      total,
      percentage,
      difficulty,
      date: new Date().toISOString()
    });
  }

  const leaderboard = getHighScores();
  const leaderboardItems = leaderboard.length
    ? leaderboard.map((item, index) => `
        <li class="leaderboard-item ${['gold', 'silver', 'bronze'][index] || ''}">
          <span class="leaderboard-rank">#${index + 1}</span>
          <span class="leaderboard-name">${escapeHtml(item.name || 'Player')}</span>
          <span class="leaderboard-score">${Number(item.percentage) || 0}%</span>
        </li>`).join('')
    : '<li class="leaderboard-item">No scores yet</li>';

  questionsContainer.innerHTML = `
    <div class="game-card results-card">
      <div class="results-trophy" aria-hidden="true">🏆</div>
      <h2 class="results-title">Quiz Complete!</h2>
      <p class="results-score-display">${score}/${total}</p>
      <p class="results-percentage">${percentage}% Accuracy</p>
      ${isHighScore ? '<div class="new-record-badge"><i class="fa-solid fa-star"></i> New High Score!</div>' : ''}
      <div class="leaderboard">
        <h4 class="leaderboard-title"><i class="fa-solid fa-trophy"></i> Leaderboard</h4>
        <ul class="leaderboard-list">${leaderboardItems}</ul>
      </div>
      <div class="action-buttons">
        <button type="button" class="btn-restart">
          <i class="fa-solid fa-rotate-right"></i> Play Again
        </button>
      </div>
    </div>`;
  questionsContainer.querySelector('.btn-restart').addEventListener('click', resetToStart);
}

async function startQuiz() {
  const validation = validateForm();
  if (!validation.isValid) {
    showFormError(validation.error);
    questionsNumber.focus();
    return;
  }

  initializeAudio();
  playerName = playerNameInput.value.trim() || 'Player';
  category = categoryInput.value;
  difficulty = difficultyInput.value || 'easy';
  const numberOfQuestions = Number(questionsNumber.value);

  quizOptionsForm.classList.add('hidden');
  showLoading();

  try {
    questions = await fetchQuestions(numberOfQuestions);
    currentQuestionIndex = 0;
    score = 0;
    if (questions.length === 0) {
      throw new Error('No questions were returned. Please try different quiz settings.');
    }
    displayQuestion();
  } catch (error) {
    hideLoading();
    showError(error instanceof Error ? error.message : 'Unable to load questions. Please try again.');
  }
}

startQuizBtn.addEventListener('click', startQuiz);
quizOptionsForm.addEventListener('submit', event => {
  event.preventDefault();
  startQuiz();
});
questionsNumber.addEventListener('keydown', event => {
  if (event.key === 'Enter') {
    event.preventDefault();
    startQuiz();
  }
});
document.addEventListener('keydown', event => {
  if (answered || !questions.length || quizOptionsForm.classList.contains('hidden') === false) return;
  if (/^[1-4]$/.test(event.key)) handleAnswer(Number(event.key) - 1);
});
