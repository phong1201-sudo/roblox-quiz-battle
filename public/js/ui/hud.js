import { socket } from '../socket.js';
import { applyThunderSet, addUnlockedSet } from './lobby.js';
import * as Audio from '../audio.js';
import * as scene from '../game/scene.js';
import * as Notebook from './notebook.js';

let currentState;
let currentTimer = null;
let timerInterval = null;
let myAnswer = null;
// The question on screen, as displayed (for the notebook and the explanation)
let shownQuestion = null;
// Index (0-based) of the question on screen and whether it has been answered:
// a second delivery of the same question must not re-open it.
let shownIndex = -1;
let shownAnswered = false;

// Helper: fade quiz card after answering
function collapseQuizCard() {
  const card = document.getElementById('quiz-card');
  if (card) card.classList.add('answered');
}
function restoreQuizCard() {
  const card = document.getElementById('quiz-card');
  if (card) card.classList.remove('answered');
}

// ── Module-level answer lock: prevents double submission within one question cycle ──
let _answerLock = false;
// Team vs Boss: this player is at 0 HP ("gục") — still sees the questions to
// study, but can't answer any more (the server no longer counts them).
let _knockedOut = false;

export function isKnockedOut() { return _knockedOut; }
export function getMyId() { return socket.id || window.myId || currentState?.myId || null; }

export function setKnockedOut(on) {
  _knockedOut = !!on;
  let banner = document.getElementById('ko-banner');
  if (_knockedOut && !banner) {
    banner = document.createElement('div');
    banner.id = 'ko-banner';
    banner.textContent = '💤 Oẳng rồi – xem đồng đội chiến đấu';
    banner.style.cssText = [
      'position:fixed', 'left:50%', 'top:calc(env(safe-area-inset-top,0px) + 64px)',
      'transform:translateX(-50%)', 'z-index:60', 'pointer-events:none',
      'padding:8px 16px', 'border-radius:999px', 'background:rgba(15,23,42,.82)',
      'color:#e2e8f0', 'font:700 clamp(14px,2.2vw,20px) "Be Vietnam Pro",system-ui,sans-serif',
      'border:1px solid rgba(148,163,184,.5)', 'box-shadow:0 4px 18px rgba(0,0,0,.35)',
      'white-space:nowrap',
    ].join(';');
    document.body.appendChild(banner);
  }
  if (banner) banner.style.display = _knockedOut ? 'block' : 'none';
  if (_knockedOut) lockForKnockout();
}

function lockForKnockout() {
  _answerLock = true;
  shownAnswered = true;
  ['a','b','c','d'].forEach(l => {
    const b = document.getElementById(`btn-answer-${l}`);
    if (b) { b.disabled = true; b.style.pointerEvents = 'none'; b.style.opacity = '0.6'; }
  });
}

export function init(gameState) {
  currentState = gameState;
  myAnswer = null;
  _answerLock = false;
  setKnockedOut(false);
  shownIndex = -1;
  shownAnswered = false;
  shownQuestion = null;
  Notebook.hideExplanation();
  restoreQuizCard();

  const buttons = ['A', 'B', 'C', 'D'];
  buttons.forEach(opt => {
    const btn = document.getElementById(`btn-answer-${opt.toLowerCase()}`);
    if (btn) {
      // Use .onclick (direct assignment) — guarantees exactly ONE handler, never stacks
      btn.onclick = () => {
        if (_answerLock || btn.disabled) return;   // guard: block any double-tap/race
        if (shownIndex < 0 && !shownQuestion) return;   // no question on screen yet (arena loading)
        _answerLock = true;

        // Immediately freeze ALL buttons (pointer-events:none on entire container too)
        ['a','b','c','d'].forEach(l => {
          const b = document.getElementById(`btn-answer-${l}`);
          if (b) { b.style.pointerEvents = 'none'; b.disabled = true; }
        });
        const container = document.getElementById('answer-btns') || document.getElementById('quiz-options');
        if (container) container.style.pointerEvents = 'none';

        // Bootstrap BGM on first player interaction (browser autoplay policy)
        try { if (typeof Audio !== 'undefined' && Audio.startBgm) Audio.startBgm(); } catch(e) {}

        myAnswer = opt;
        btn.classList.add('selected');
        collapseQuizCard();

        if (currentState && currentState.isSinglePlayer) {
          evaluateSinglePlayerAnswer(opt);
        } else {
          socket.emit('submit_answer', { code: currentState.code, answer: opt, index: shownIndex + 1 });
          shownAnswered = true;
        }
      };
    }
  });

  initHpBars(gameState);
}


let visualBossHpPercent = 100;

function initHpBars(gameState) {
  const isTeam = (gameState.mode === 'team_vs_boss' || gameState.mode === 'pve');
  const isPvP = (gameState.mode === 'pvp_1v1' || gameState.mode === 'pvp');
  const players = gameState.players || [];
  const p1 = players[0] || { name: gameState.myName, id: gameState.myId };
  const p2 = players[1] || null;

  const totalHp = gameState.playerMaxHp || gameState.totalHp || 50;   // players' max HP (1 vs 1: 2 per question)

  // Setup Player 1
  const labelP1 = document.getElementById('hp-label-player');
  const valP1   = document.getElementById('hp-val-player');
  const fillP1  = document.getElementById('hp-fill-player');
  if (labelP1) labelP1.textContent = p1.name || 'PLAYER 1';
  if (valP1)   valP1.textContent = `${totalHp}/${totalHp}`;
  if (fillP1)  { fillP1.style.width = '100%'; fillP1.style.backgroundColor = '#06d6a0'; }

  // Elements for Mode Switching
  const barP2Team = document.getElementById('hp-bar-player2-team');
  const barEnemy  = document.getElementById('hp-bar-enemy');
  const barP2PvP  = document.getElementById('hp-bar-player2-pvp');
  const vsBadge   = document.getElementById('hp-vs-badge') || document.querySelector('.hp-vs');

  if (isPvP) {
    // ⚔️ 1v1 PvP Mode
    if (barP2Team) barP2Team.style.display = 'none';
    if (barEnemy)  barEnemy.style.display = 'none';
    if (barP2PvP)  barP2PvP.style.display = 'flex';
    if (vsBadge)   vsBadge.style.display = 'block';

    const labelP2PvP = document.getElementById('hp-label-player2-pvp');
    const valP2PvP   = document.getElementById('hp-val-player2-pvp');
    const fillP2PvP  = document.getElementById('hp-fill-player2-pvp');
    if (labelP2PvP) labelP2PvP.textContent = p2 ? p2.name : 'PLAYER 2';
    if (valP2PvP)   valP2PvP.textContent = `${totalHp}/${totalHp}`;
    if (fillP2PvP)  { fillP2PvP.style.width = '100%'; fillP2PvP.style.backgroundColor = '#ef233c'; }
  } else if (isTeam && p2) {
    // 👥 Team vs Boss Mode (Stacked 2 players on left)
    if (barP2Team) barP2Team.style.display = 'flex';
    if (barEnemy)  barEnemy.style.display = 'flex';
    if (barP2PvP)  barP2PvP.style.display = 'none';
    if (vsBadge)   vsBadge.style.display = 'block';

    const labelP2Team = document.getElementById('hp-label-player2-team');
    const valP2Team   = document.getElementById('hp-val-player2-team');
    const fillP2Team  = document.getElementById('hp-fill-player2-team');
    if (labelP2Team) labelP2Team.textContent = p2.name || 'PLAYER 2';
    if (valP2Team)   valP2Team.textContent = `${totalHp}/${totalHp}`;
    if (fillP2Team)  { fillP2Team.style.width = '100%'; fillP2Team.style.backgroundColor = '#00cfff'; }

    // Boss Bar
    const labelEnemy = document.getElementById('hp-label-enemy');
    const valEnemy   = document.getElementById('hp-val-enemy');
    const fillEnemy  = document.getElementById('hp-fill-enemy');
    if (labelEnemy) labelEnemy.textContent = 'BOSS';
    if (valEnemy)   valEnemy.textContent = '';
    if (fillEnemy)  { fillEnemy.style.width = '100%'; fillEnemy.style.backgroundColor = '#ef233c'; }
  } else {
    // Single player vs Boss
    if (barP2Team) barP2Team.style.display = 'none';
    if (barEnemy)  barEnemy.style.display = 'flex';
    if (barP2PvP)  barP2PvP.style.display = 'none';
    if (vsBadge)   vsBadge.style.display = 'block';

    const labelEnemy = document.getElementById('hp-label-enemy');
    const valEnemy   = document.getElementById('hp-val-enemy');
    const fillEnemy  = document.getElementById('hp-fill-enemy');
    if (labelEnemy) labelEnemy.textContent = 'BOSS';
    if (valEnemy)   valEnemy.textContent = '';
    if (fillEnemy)  { fillEnemy.style.width = '100%'; fillEnemy.style.backgroundColor = '#ef233c'; }
  }

  visualBossHpPercent = 100;
}

export function setBossVisualHpPercent(pct) {
  visualBossHpPercent = Math.max(0, Math.min(100, pct));
  const hpFillEnemy = document.getElementById('hp-fill-enemy');
  const hpValEnemy  = document.getElementById('hp-val-enemy');
  if (hpFillEnemy) {
    hpFillEnemy.style.transition = 'width 0.4s ease';
    hpFillEnemy.style.width = `${visualBossHpPercent}%`;
    hpFillEnemy.style.backgroundColor = visualBossHpPercent > 60 ? '#06d6a0' : visualBossHpPercent > 30 ? '#ffbe0b' : '#ef233c';
  }
  if (hpValEnemy) {
    hpValEnemy.textContent = ''; // Clean visual bar for Boss
  }
}

export function deductBossHpPercent(amount) {
  setBossVisualHpPercent(visualBossHpPercent - amount);
}

export function updateHpBars(hp, bossHp) {
  const gs = window.gameState;
  const totalHp = gs?.playerMaxHp || gs?.totalHp || 50;   // players' max HP (1 vs 1: 2 per question)
  const players = gs?.players || [];
  const p1 = players[0] || { id: gs?.myId };
  const p2 = players[1] || null;

  const isPvP = (gs?.mode === 'pvp_1v1' || gs?.mode === 'pvp');

  // Update Player 1 HP
  if (p1 && hp && hp[p1.id] !== undefined) {
    const p1Hp = hp[p1.id];
    const fillP1 = document.getElementById('hp-fill-player');
    const valP1  = document.getElementById('hp-val-player');
    if (fillP1) {
      const pct = Math.max(0, Math.min(100, (p1Hp / totalHp) * 100));
      fillP1.style.transition = 'width 0.5s ease';
      fillP1.style.width = `${pct}%`;
      fillP1.style.backgroundColor = pct > 60 ? '#06d6a0' : pct > 30 ? '#ffbe0b' : '#ef233c';
    }
    if (valP1) valP1.textContent = `${p1Hp}/${totalHp}`;
  }

  // Update Player 2 HP (Stacked in Team, or right header in PvP)
  if (p2 && hp && hp[p2.id] !== undefined) {
    const p2Hp = hp[p2.id];
    const pct = Math.max(0, Math.min(100, (p2Hp / totalHp) * 100));
    const barCol = pct > 60 ? '#06d6a0' : pct > 30 ? '#ffbe0b' : '#ef233c';

    if (isPvP) {
      const fillP2PvP = document.getElementById('hp-fill-player2-pvp');
      const valP2PvP  = document.getElementById('hp-val-player2-pvp');
      if (fillP2PvP) {
        fillP2PvP.style.transition = 'width 0.5s ease';
        fillP2PvP.style.width = `${pct}%`;
        fillP2PvP.style.backgroundColor = barCol;
      }
      if (valP2PvP) valP2PvP.textContent = `${p2Hp}/${totalHp}`;
    } else {
      const fillP2Team = document.getElementById('hp-fill-player2-team');
      const valP2Team  = document.getElementById('hp-val-player2-team');
      if (fillP2Team) {
        fillP2Team.style.transition = 'width 0.5s ease';
        fillP2Team.style.width = `${pct}%`;
        fillP2Team.style.backgroundColor = pct > 60 ? '#00cfff' : pct > 30 ? '#ffbe0b' : '#ef233c';
      }
      if (valP2Team) valP2Team.textContent = `${p2Hp}/${totalHp}`;
    }
  }

  // Update Boss HP in Team vs Boss mode
  if (!isPvP && bossHp !== undefined && bossHp !== null) {
    // The boss has its own maximum (2 HP per question when two players attack)
    const bossMax = gs?.bossMaxHp || gs?.totalHp || totalHp;
    const pct = Math.max(0, Math.min(100, (bossHp / bossMax) * 100));
    setBossVisualHpPercent(pct);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Luyện thi: the question's figure, overlaid on the arena (doc AG_LUYEN_THI.md §3)
// ─────────────────────────────────────────────────────────────────────────────
let _examImgZoomBound = false;
function _bindExamImageZoom() {
  if (_examImgZoomBound) return;
  _examImgZoomBound = true;
  const frame = document.getElementById('exam-image-frame');
  if (frame) frame.addEventListener('click', (e) => {
    e.stopPropagation();
    const img = document.getElementById('exam-image-el');
    if (img && img.src) openExamImageViewer(img.src);
  });
}

/**
 * Full-screen viewer for a question figure: its own layer on top of everything,
 * with a big "✕ Đóng" button; tapping anywhere (or Esc / Back) closes it.
 * (The old version enlarged the arena frame itself and could get stuck there.)
 */
function openExamImageViewer(src) {
  closeExamImageViewer();
  const v = document.createElement('div');
  v.id = 'exam-image-viewer';
  v.innerHTML = `<img alt="Hình câu hỏi" src="${src}"><button type="button" class="eiv-close">✕ Đóng</button>`;
  const close = (e) => { if (e) { e.preventDefault(); e.stopPropagation(); } closeExamImageViewer(); };
  v.addEventListener('click', close);
  v.querySelector('.eiv-close').addEventListener('click', close);
  document.body.appendChild(v);
  document.addEventListener('keydown', _eivKey);
}
function _eivKey(e) { if (e.key === 'Escape') closeExamImageViewer(); }
function closeExamImageViewer() {
  document.getElementById('exam-image-viewer')?.remove();
  document.removeEventListener('keydown', _eivKey);
}

function showExamImage(src, index) {
  const frame = document.getElementById('exam-image-frame');
  const img = document.getElementById('exam-image-el');
  const label = document.getElementById('exam-image-label');
  if (!frame || !img) return;
  frame.classList.remove('examimg-fading', 'examimg-full');
  closeExamImageViewer();
  if (!src) { frame.style.display = 'none'; img.removeAttribute('src'); return; }
  _bindExamImageZoom();
  img.src = src;
  if (label) label.textContent = `Câu ${index ?? ''}`;
  frame.style.display = 'flex';
}

/** Fades the figure out over 0.2s, then hides it; resolves once done (doc §3). */
function hideExamImageForAttack() {
  const frame = document.getElementById('exam-image-frame');
  closeExamImageViewer();
  if (!frame || frame.style.display === 'none') return Promise.resolve();
  frame.classList.remove('examimg-full');
  frame.classList.add('examimg-fading');
  return new Promise((resolve) => setTimeout(() => {
    frame.style.display = 'none';
    resolve();
  }, 200));
}

/** For scene.js: every mode hides the question figure before any combat plays. */
export function hideQuestionImage() { return hideExamImageForAttack(); }

function preloadNextExamImage() {
  const qs = window.gameState?.questions;
  const i = (window.gameState?.currentQuestionIndex ?? -1) + 1;
  const next = qs && qs[i];
  if (next && next.image) { const pre = new Image(); pre.src = next.image; }
}

// ─────────────────────────────────────────────────────────────────────────────
// Show question
// ─────────────────────────────────────────────────────────────────────────────
export function showQuestion(data) {
  try {
    const idx = Number.isInteger(data?.index) ? data.index - 1 : -1;
    if (idx >= 0 && idx === shownIndex && shownAnswered
        && shownQuestion && shownQuestion.question === (data.question || '')) {
      console.warn('[hud] Ignored a repeat of question', data.index);
      return;
    }
    shownIndex    = idx;
    shownAnswered = false;
    myAnswer     = null;
    _answerLock  = false;   // ← reset lock for new question
    restoreQuizCard();

    // ── Hard-reset all buttons: override any lingering disabled/opacity state ──
    const container = document.getElementById('answer-btns') || document.getElementById('quiz-options');
    if (container) container.style.pointerEvents = 'auto';
    ['a','b','c','d'].forEach(l => {
      const btn = document.getElementById(`btn-answer-${l}`);
      if (!btn) return;
      btn.disabled = false;
      btn.style.pointerEvents = 'auto';
      btn.style.opacity = '1';
      btn.className = 'answer-btn';
    });

    const qNum = document.getElementById('question-number');
    if (qNum) qNum.textContent = `Q ${data.index ?? '?'} / ${data.total ?? '?'}`;

    const qText = document.getElementById('question-text');
    if (qText) qText.textContent = data.question || '(Câu hỏi không có nội dung)';
    Notebook.hideExplanation();

    const LABELS  = ['A', 'B', 'C', 'D'];
    const CLASSES = ['opt-a', 'opt-b', 'opt-c', 'opt-d'];

    // data.options is a plain array after shuffle: ["text0","text1","text2","text3"]
    // Fallback to object form {A,B,C,D} for any unshuffled edge case
    const optsArray = Array.isArray(data.options)
      ? data.options
      : LABELS.map(l => (data.options && data.options[l]) || '');
    shownQuestion = { question: data.question || '', options: optsArray.map(o => String(o ?? '')), image: data.image || '' };
    showExamImage(data.image || '', data.index);
    preloadNextExamImage();

    LABELS.forEach((opt, i) => {
      const btn = document.getElementById(`btn-answer-${opt.toLowerCase()}`);
      if (!btn) return;
      const rawText = (optsArray[i] != null ? String(optsArray[i]) : '') || `—`;
      btn.innerHTML = '';
      const badge = document.createElement('span');
      badge.className = `opt-badge ${CLASSES[i]}`;
      badge.textContent = opt;
      const content = document.createElement('span');
      content.className = 'opt-text';
      content.textContent = rawText;
      btn.appendChild(badge);
      btn.appendChild(content);
      btn.disabled = false;
      btn.style.pointerEvents = 'auto';
      btn.style.opacity = '1';
      btn.className = 'answer-btn';
    });

    clearFeedback();
    if (_knockedOut) lockForKnockout();
    startTimer(data.timeLimit || 30, () => {
      if (!myAnswer && !_knockedOut) {
        if (currentState && currentState.isSinglePlayer) {
          disableButtons();
          evaluateSinglePlayerAnswer(null);
        } else {
          socket.emit('submit_answer', { code: currentState.code, answer: null, index: shownIndex + 1 });
          shownAnswered = true;
          disableButtons();
        }
      }
    });
  } catch(err) {
    console.error('[hud] showQuestion error:', err);
    // Fallback: force-enable all buttons so player isn't stuck
    enableButtons();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Show answer result + milestone drops
// ─────────────────────────────────────────────────────────────────────────────
export function showResult(data) {
  stopTimer();
  const opts = ['A', 'B', 'C', 'D'];
  opts.forEach(opt => {
    const btn = document.getElementById(`btn-answer-${opt.toLowerCase()}`);
    if (!btn) return;
    if (opt === data.correctAnswer) btn.classList.add('correct');
    else btn.classList.add('dimmed');
  });

  if (data.hp) updateHpBars(data.hp, null);

  const isThunder = window.gameState?.thunderSet;
  const dmg       = window.gameState?.damagePerHit || 1;

  explainAndRecord(data);

  if (myAnswer === data.correctAnswer) {
    showFeedback(true);
    try { Audio.playCorrect(); } catch(e) {}
    if (isThunder) {
      showCombatText(`⚡ CHÉM SÉT! -${dmg}`, '#00ffff');
    } else {
      showCombatText(`⚔ HIT! -${dmg}`, '#06d6a0');
    }
  } else if (!_knockedOut) {
    showFeedback(false);
    try { Audio.playWrong(); } catch(e) {}
    showCombatText('💥 MISS', '#ef233c');
  }

  // Victory fanfare ONLY when boss is defeated on final question
  const isFinal = data.questionIndex !== undefined && data.totalQuestions !== undefined
    ? (data.questionIndex >= data.totalQuestions - 1)
    : false;
  if (data.bossHp === 0 && isFinal) {
    setTimeout(() => {
      try {
        Audio.stopBGM();
        Audio.playVictory();
      } catch (e) {}
    }, 400);
  }

  // Handle milestone loot drops
  if (data.milestones && data.milestones.length > 0) {
    // Delay slightly so combat animation can play first
    setTimeout(() => {
      data.milestones.forEach(ms => {
        if (ms.playerId === window.gameState?.myId || data.milestones.length === 1) {
          showMilestoneDrop(ms);
        }
      });
    }, 900);
  }
}

export function getMyAnswer() { return myAnswer; }

// Explanation sheet + notebook entry for the answer just given.
// Returns a promise that resolves when the player may move on (single player
// waits for "Đã hiểu" after a wrong answer; multiplayer never blocks).
let explanationGate = Promise.resolve();
export function whenExplanationRead() { return explanationGate; }

function explainAndRecord(data) {
  const correctIdx = LETTERS_ABCD.indexOf(String(data.correctAnswer || '').toUpperCase());
  const chosenIdx  = myAnswer ? LETTERS_ABCD.indexOf(myAnswer) : null;
  const isCorrect  = myAnswer != null && myAnswer === data.correctAnswer;
  const q = shownQuestion || { question: '', options: [] };
  const element = window.gameState?.bossElement || window.gameState?.stage || '';
  const isExam = window.gameState?.mode === 'exam' || window.gameState?.difficulty === 'exam';
  // A fallen teammate only watches: show the explanation, but don't log a "wrong" answer
  const reported = _knockedOut ? false : Notebook.recordAnswer({
    game: isExam ? 'exam' : 'battle', element, question: q.question, options: q.options,
    correctIndex: correctIdx, chosenIndex: chosenIdx, correct: isCorrect, image: q.image,
  });
  const saved = reported && !isCorrect;
  if (!_knockedOut) { try { window.__arenaReact?.(isCorrect ? 'correct' : 'wrong'); } catch (e) { /* no crowd here */ } }
  const isSingle = Boolean(currentState && currentState.isSinglePlayer);
  explanationGate = Notebook.showExplanation({
    isCorrect,
    timedOut: myAnswer == null,
    correctLetter: correctIdx >= 0 ? LETTERS_ABCD[correctIdx] : '',
    correctText: q.options[correctIdx] || '',
    explanation: data.explanation || '',
    blocking: isSingle && !isCorrect,
    saved,
  });
}
const LETTERS_ABCD = ['A', 'B', 'C', 'D'];

// ─────────────────────────────────────────────────────────────────────────────
// ⚡ MILESTONE LOOT DROP POPUP
// ─────────────────────────────────────────────────────────────────────────────
export function showMilestoneDrop(milestone) {
  const isFullSet = milestone.count === 50;
  const popup = document.createElement('div');

  popup.style.cssText = `
    position: fixed;
    top: 50%; left: 50%;
    transform: translate(-50%, -50%);
    z-index: 9500;
    display: flex; flex-direction: column; align-items: center; gap: 10px;
    background: rgba(10, 8, 28, 0.96);
    border: 3px solid ${isFullSet ? '#00ffff' : '#ffcc00'};
    border-radius: 12px;
    padding: 24px 32px;
    box-shadow: 0 0 40px ${isFullSet ? 'rgba(0,255,255,0.7)' : 'rgba(255,204,0,0.6)'}, 0 8px 32px rgba(0,0,0,0.8);
    pointer-events: none;
    font-family: 'Be Vietnam Pro', 'Nunito', sans-serif;
    text-align: center;
    animation: milestoneIn 0.4s cubic-bezier(0.175,0.885,0.32,1.275) both;
    min-width: 300px;
  `;

  const bigIcon = document.createElement('div');
  bigIcon.textContent = isFullSet ? '⚡' : '🎁';
  bigIcon.style.cssText = `font-size: 52px; line-height: 1; ${isFullSet ? 'filter: drop-shadow(0 0 16px #00ffff);' : ''}`;

  const titleEl = document.createElement('div');
  titleEl.textContent = isFullSet ? '🏆 FULL THUNDER SET!' : '🎁 LOOT DROP!';
  titleEl.style.cssText = `font-size: 18px; font-weight: 900; color: ${isFullSet ? '#00ffff' : '#ffcc00'}; text-shadow: 0 0 12px currentColor; letter-spacing: 1px;`;

  const itemEl = document.createElement('div');
  itemEl.textContent = milestone.itemName;
  itemEl.style.cssText = `font-size: ${isFullSet ? '15px' : '14px'}; font-weight: 700; color: #fff; padding: 6px 14px; background: rgba(255,255,255,0.07); border-radius: 6px; border: 1px solid rgba(255,255,255,0.15);`;

  const countEl = document.createElement('div');
  countEl.textContent = `${milestone.count} câu đúng liên tiếp!`;
  countEl.style.cssText = `font-size: 11px; color: #aaa; margin-top: 2px;`;

  popup.appendChild(bigIcon);
  popup.appendChild(titleEl);
  popup.appendChild(itemEl);
  popup.appendChild(countEl);

  if (isFullSet) {
    const unlockEl = document.createElement('div');
    unlockEl.textContent = '⚡ Lightning Slash — CHÉM SÉT — Unlocked!';
    unlockEl.style.cssText = 'font-size:13px; font-weight:800; color:#00ffff; text-shadow:0 0 10px #00ffff; margin-top:4px;';
    popup.appendChild(unlockEl);
    const dmgEl = document.createElement('div');
    dmgEl.textContent = 'Sát thương x2 | Boss HP x2';
    dmgEl.style.cssText = 'font-size:12px; color:#ffcc00; font-weight:700;';
    popup.appendChild(dmgEl);
  }

  // Inject keyframe if not already there
  if (!document.getElementById('milestone-style')) {
    const style = document.createElement('style');
    style.id = 'milestone-style';
    style.textContent = `
      @keyframes milestoneIn {
        0%   { opacity:0; transform:translate(-50%,-50%) scale(0.5); }
        100% { opacity:1; transform:translate(-50%,-50%) scale(1); }
      }
      @keyframes milestoneOut {
        0%   { opacity:1; transform:translate(-50%,-50%) scale(1); }
        100% { opacity:0; transform:translate(-50%,-60%) scale(0.9); }
      }
    `;
    document.head.appendChild(style);
  }

  document.body.appendChild(popup);

  // If full Thunder Set, activate after a short delay
  if (isFullSet) {
    setTimeout(() => {
      const element = window.gameState?.bossElement || 'thunder';
      window.__onThunderSetUnlocked?.();
      try { addUnlockedSet(element); } catch(e) {}
      if (window.gameState) {
        window.gameState.damagePerHit = 2;
        window.gameState.bossMaxHp    = (window.gameState.totalHp || 10) * 2;
      }
    }, 600);
  }

  // Fade out and remove after 3.5s
  setTimeout(() => {
    popup.style.animation = 'milestoneOut 0.5s ease-in forwards';
    setTimeout(() => popup.remove(), 520);
  }, 3500);
}

// ─────────────────────────────────────────────────────────────────────────────
// Timer
// ─────────────────────────────────────────────────────────────────────────────
export function startTimer(seconds, onExpire) {
  stopTimer();
  const timerFill = document.getElementById('timer-fill');
  if (!timerFill) return;

  timerFill.style.transition = 'none';
  timerFill.style.width = '100%';
  timerFill.style.backgroundColor = '#00ff00';

  currentTimer = Date.now() + seconds * 1000;
  const totalTime = seconds;

  timerInterval = setInterval(() => {
    const remaining = (currentTimer - Date.now()) / 1000;
    if (remaining <= 0) {
      stopTimer();
      timerFill.style.width = '0%';
      if (onExpire) onExpire();
      return;
    }
    const pct = (remaining / totalTime) * 100;
    timerFill.style.width = `${pct}%`;
    timerFill.style.backgroundColor = pct > 50 ? '#00ff00' : pct > 20 ? '#ffff00' : '#ff0000';
  }, 50);
}

function stopTimer() {
  if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
}

function disableButtons() {
  ['a','b','c','d'].forEach(l => {
    const btn = document.getElementById(`btn-answer-${l}`);
    if (btn) btn.disabled = true;
  });
}

function enableButtons() {
  ['a','b','c','d'].forEach(l => {
    const btn = document.getElementById(`btn-answer-${l}`);
    if (!btn) return;
    btn.disabled = false;
    btn.style.pointerEvents = 'auto';
    btn.style.opacity = '1';
  });
}

function clearFeedback() {
  const overlay = document.getElementById('answer-feedback');
  if (overlay) { overlay.style.display = 'none'; overlay.className = ''; overlay.textContent = ''; }
}

function showFeedback(isCorrect) {
  const overlay = document.getElementById('answer-feedback');
  if (overlay) {
    overlay.style.display = 'flex';
    overlay.className = isCorrect ? 'correct' : 'wrong';
    overlay.textContent = isCorrect ? '✓ ĐÚNG!' : '✗ SAI';
    setTimeout(() => { overlay.style.display = 'none'; }, 1100);
  }
}

function showCombatText(text, color) {
  const pop = document.createElement('div');
  pop.className = 'score-pop';
  pop.textContent = text;
  pop.style.cssText = `color:${color}; position:fixed; top:35%; left:50%; transform:translate(-50%,-50%);
      font-family:'Be Vietnam Pro',sans-serif; font-size:28px; font-weight:900;
      text-shadow:2px 2px 0 #000,0 0 12px ${color}; pointer-events:none; z-index:80;
      animation:damageFloat 1.3s ease-out forwards;`;
  document.body.appendChild(pop);
  setTimeout(() => pop.remove(), 1400);
}

export function resetHudState() {
  stopTimer();
  clearFeedback();
  enableButtons();
  _answerLock = false;
  ['a', 'b', 'c', 'd'].forEach(l => {
    const btn = document.getElementById(`btn-answer-${l}`);
    if (btn) {
      btn.classList.remove('selected', 'correct', 'wrong', 'dim');
    }
  });
  restoreQuizCard();
  visualBossHpPercent = 100;
  const hpFillPlayer = document.getElementById('hp-fill-player');
  const hpFillEnemy  = document.getElementById('hp-fill-enemy');
  if (hpFillPlayer) { hpFillPlayer.style.width = '100%'; hpFillPlayer.style.backgroundColor = '#06d6a0'; }
  if (hpFillEnemy)  { hpFillEnemy.style.width  = '100%'; hpFillEnemy.style.backgroundColor  = '#ef233c'; }
  const hpValPlayer = document.getElementById('hp-val-player');
  const hpValEnemy  = document.getElementById('hp-val-enemy');
  if (hpValPlayer) hpValPlayer.textContent = '100%';
  if (hpValEnemy)  hpValEnemy.textContent  = '100%';
}

export function evaluateSinglePlayerAnswer(selectedOpt) {
  if (!currentState || !currentState.isSinglePlayer) return;

  // Score the question that is actually on screen
  if (shownIndex < 0 && !shownQuestion) return;   // nothing shown yet: nothing to score
  const qIndex = shownIndex >= 0 ? shownIndex : (window.gameState?.currentQuestionIndex ?? 0);
  const q = window.gameState?.questions?.[qIndex];
  if (!q) return;
  if (shownAnswered) return;          // one answer per question
  shownAnswered = true;

  let correctAns = q.answer || 'A';
  if (typeof correctAns === 'number') {
    correctAns = ['A', 'B', 'C', 'D'][correctAns] || 'A';
  } else {
    correctAns = String(correctAns).trim().toUpperCase();
  }

  const isCorrect = (selectedOpt === correctAns);
  const myOutfit = (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('selectedOutfit'))
    || window.gameState?.equipped?.outfit || 'default';
  const isElemental = (myOutfit !== 'default' && ['thunder', 'fire', 'frost'].includes(myOutfit));

  // Boss HP is hidden and always drops by exactly 1 per correct answer (1/N of the
  // bar), whatever the outfit: every question of the match must be answered.
  // An elemental set still SHOWS two hits (slash + elemental proc), but they
  // share that single point. The outfit only matters when the player is hit.
  const playerDmg = 1;
  // Incoming damage from boss: Default takes 2 HP, Elemental armor reduces to 1 HP.
  const incomingDmg = isElemental ? 1 : 2;

  let currentBossHp = window.gameState.bossHp ?? window.gameState.totalHp;
  let currentPlayerHp = window.gameState.playerHp ?? window.gameState.totalHp;

  let events = [];
  if (isCorrect) {
    currentBossHp = Math.max(0, currentBossHp - playerDmg);
    window.gameState.bossHp = currentBossHp;
    events.push({
      type: 'attack',
      attackerId: 'single_player',
      victimId: 'boss',
      isCorrect: true,
      damage: playerDmg,
      hasElemental: isElemental,
      outfit: myOutfit,
      currentBossHp,
      totalQuestions: window.gameState.totalQuestions,
      questionNumber: qIndex + 1,
      questionIndex: qIndex
    });
  } else {
    currentPlayerHp = Math.max(0, currentPlayerHp - incomingDmg);
    window.gameState.playerHp = currentPlayerHp;
    events.push({
      type: 'boss_attack',
      attackerId: 'boss',
      victimId: 'single_player',
      isCorrect: false,
      damage: incomingDmg,
      hasElemental: isElemental,
      element: window.gameState.bossElement || 'thunder',
      remainingPlayerHp: currentPlayerHp,
      currentBossHp,
      totalQuestions: window.gameState.totalQuestions,
      questionNumber: qIndex + 1,
      questionIndex: qIndex
    });
  }

  // Update HUD
  showResult({
    explanation: q.explanation || '',
    correctAnswer: correctAns,
    hp: { single_player: currentPlayerHp },
    bossHp: currentBossHp,
    questionIndex: qIndex,
    totalQuestions: window.gameState.totalQuestions
  });

  // Luyện thi: the question's figure fades out, THEN the attack plays (doc §3).
  hideExamImageForAttack().then(() => {
    if (scene && scene.onCombatEvent) scene.onCombatEvent({ events });
  });

  // Auto-progress turn — only once the combat animation has fully played and the
  // HP bars have been updated (milestone turns with cut-in + slow motion take ~7 s).
  const matchState = window.gameState;
  const isLastTurn = (matchState.bossHp <= 0 || matchState.playerHp <= 0 || (qIndex + 1) >= matchState.totalQuestions);
  const turnStartedAt = Date.now();
  const advance = () => {
    if (window.gameState !== matchState) return; // a new match was started meanwhile
    if (isLastTurn) {
      if (typeof window.finishSinglePlayerMatch === 'function') {
        window.finishSinglePlayerMatch();
      }
    } else {
      if (typeof window.presentSinglePlayerQuestion === 'function') {
        window.presentSinglePlayerQuestion(qIndex + 1);
      }
    }
  };
  const afterAnimation = () => {
    // Keep at least the old 2.2 s rhythm; give the final blow an extra beat
    const minTurnMs = isLastTurn ? 3000 : 2200;
    const settleMs  = isLastTurn ? 900 : 300;
    setTimeout(advance, Math.max(settleMs, minTurnMs - (Date.now() - turnStartedAt)));
  };
  // ...and, after a wrong answer, once the player has read the explanation
  const gate = whenExplanationRead();
  const afterAnimationAndReading = () => gate.then(afterAnimation);
  if (scene && scene.whenCombatIdle) scene.whenCombatIdle(afterAnimationAndReading);
  else afterAnimationAndReading();
}


