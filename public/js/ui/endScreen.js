// public/js/ui/endScreen.js
// What happens between the last answer and the results table:
//   Solo PERFECT -> /assets/clips/perfect_<boss>.mp4
//   2 vs Boss (PERFECT or VICTORY, practice or exam) -> /assets/clips/team_<boss>.mp4
//   1 vs 1 PvP (winner only, practice or exam)       -> /assets/clips/pvp_win.mp4
//   Missing clip (404) -> skipped silently, straight to the results screen.
//   VICTORY / PERFECT -> the results sit over the arena (semi-transparent) while
//               the player's character hops with its weapon raised, with confetti.
//   DEFEAT   -> no "Game Over": a friendly "Suýt nữa rồi! Cố lên nhé" screen.
import * as Scene from '../game/scene.js';
import * as effects from '../game/effects.js';
import { socket } from '../socket.js';

const BOSSES = ['frost', 'fire', 'thunder', 'mutant'];
let intro = Promise.resolve();
let celebrating = null;

/** Run fn once the end-of-match clip (if any) is over — card reveals etc. wait for it. */
export function afterIntro(fn, delayMs = 600) {
  intro.then(() => setTimeout(fn, delayMs));
}

/** Decide which end-of-match clip (if any) should play for this player. */
export function resolveClip(data, gameState) {
  if (!data) return null;
  const boss = String(data.element || data.stage || gameState?.bossElement || '').toLowerCase();
  const mode = String(data.mode || '').toLowerCase();
  const isPvP = (mode === 'pvp_1v1' || mode === 'pvp');
  const isMultiTeam = !gameState?.isSinglePlayer && (mode === 'team_vs_boss' || (mode === 'pve' && Boolean(gameState?.code)));
  const isSoloPve = !isPvP && !isMultiTeam && (mode === 'pve' || Boolean(gameState?.isSinglePlayer));

  if (isPvP) {
    if (data.isDraw || !data.winner) return null;
    const myId = socket?.id || gameState?.myId || window.myId;
    const winnerId = (typeof data.winner === 'object') ? data.winner.id : data.winner;
    if (!myId || winnerId !== myId) return null;
    return { url: '/assets/clips/pvp_win.mp4', word: 'CHIẾN THẮNG!', nearMiss: false };
  }

  if (isMultiTeam) {
    const won = data.verdict === 'PERFECT' || data.verdict === 'VICTORY';
    if (!won || !BOSSES.includes(boss)) return null;
    return {
      url: `/assets/clips/team_${boss}.mp4`,
      word: data.verdict === 'PERFECT' ? 'PERFECT!' : 'CHIẾN THẮNG!',
      nearMiss: data.verdict === 'PERFECT' && !!data.nearMiss,
    };
  }

  if (isSoloPve && data.verdict === 'PERFECT' && BOSSES.includes(boss)) {
    return {
      url: `/assets/clips/perfect_${boss}.mp4`,
      word: 'PERFECT!',
      nearMiss: !!data.nearMiss,
    };
  }

  return null;
}

/** Show the end of a match. showResults() switches to and fills the results screen. */
export function present(data, gameState, showResults) {
  const clip = resolveClip(data, gameState);
  intro = clip ? playClip(clip.url, { word: clip.word, nearMiss: clip.nearMiss }) : Promise.resolve();
  intro.then(() => {
    showResults();
    const isBossMode = data.mode === 'pve' || data.mode === 'team_vs_boss';
    if (isBossMode && (data.verdict === 'PERFECT' || data.verdict === 'VICTORY')) startCelebration();
  });
}

function playClip(url, opts = {}) {
  const normalized = (typeof opts === 'boolean')
    ? { word: 'PERFECT!', nearMiss: opts }
    : { word: opts?.word || 'PERFECT!', nearMiss: !!opts?.nearMiss };
  return fetch(url, { method: 'HEAD' }).then(r => (r.ok ? showVideo(url, normalized) : null)).catch(() => null);
}

// The clip plays to its last frame (the boss blowing up), FREEZES there, and
// only then the result title (or the "May nhé..." line) pops up over it.
// Skip jumps straight to that frozen frame + title. Tap or ~3 s -> results.
function showVideo(url, { word = 'PERFECT!', nearMiss = false } = {}) {
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.id = 'perfect-clip';
    wrap.innerHTML = `<video playsinline preload="auto" src="${url}"></video>
      <div class="perfect-clip-title">
        <div class="perfect-clip-word">${word}</div>
        ${nearMiss ? '<div class="perfect-clip-near"><span>May nhé...Bạn suýt mất perfect đấy!!!</span></div>' : ''}
      </div>
      <button type="button" class="perfect-clip-skip">Bỏ qua ⏭</button>`;
    document.body.appendChild(wrap);
    const v = wrap.querySelector('video');
    const skip = wrap.querySelector('.perfect-clip-skip');
    let stage = 'play', done = false, timer = 0;
    const finish = () => {
      if (done) return; done = true; clearTimeout(timer);
      wrap.classList.add('out');
      setTimeout(() => wrap.remove(), 350);
      resolve();
    };
    const freeze = () => {                       // clip over: hold last frame, show title
      if (stage !== 'play') return; stage = 'title';
      try { v.pause(); } catch (e) {}
      skip.textContent = 'Tiếp tục ▶';
      wrap.classList.add('show-title');
      timer = setTimeout(finish, nearMiss ? 4200 : 3000);
    };
    v.addEventListener('ended', freeze);
    v.addEventListener('error', () => { if (stage === 'play') finish(); });
    skip.addEventListener('click', (e) => {
      e.stopPropagation();
      if (stage === 'play') {
        try { if (isFinite(v.duration)) v.currentTime = Math.max(0, v.duration - 0.05); } catch (err) {}
        freeze();
      } else finish();
    });
    wrap.addEventListener('click', () => { if (stage === 'title') finish(); });
    setTimeout(() => { if (stage === 'play') freeze(); }, 15000);   // never block the game
    // With sound if the browser allows (the answer tap counts), else muted
    v.play().catch(() => { v.muted = true; v.play().catch(finish); });
  });
}

function startCelebration() {
  stopCelebration();
  document.body.classList.add('results-over-arena');
  const inst = Scene.getFighterInstance && Scene.getFighterInstance();
  const g = inst?.group;
  const baseY = g ? g.position.y : 0;
  try { inst?.setPose?.(inst.poses?.raise !== undefined || inst._rig ? 'raise' : 'slash'); } catch (e) {}
  const t0 = performance.now();
  let raf = 0, confettiAt = 0;
  const tick = (now) => {
    const t = (now - t0) / 1000;
    if (g) g.position.y = baseY + Math.abs(Math.sin(t * 5)) * 0.7;        // victory hops
    if (now > confettiAt) { confettiAt = now + 900; try { effects.celebrateCorrect?.(); } catch (e) {} }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  celebrating = () => {
    cancelAnimationFrame(raf);
    if (g) g.position.y = baseY;
    try { inst?.setPose?.('idle'); } catch (e) {}
  };
}

export function stopCelebration() {
  document.body.classList.remove('results-over-arena');
  if (celebrating) { const c = celebrating; celebrating = null; c(); }
}
window.__stopCelebration = stopCelebration;

/** Friendly title + banner text for each verdict (no "Game Over"). */
export function titleFor(data) {
  if (data.mode !== 'pve') return { title: 'Kết thúc trận!', banner: null };
  switch (data.verdict) {
    case 'PERFECT': return { title: 'Hoàn hảo! 🌟', banner: 'PERFECT' };
    case 'VICTORY': return { title: 'Bạn đã chiến thắng! 🎉', banner: 'CHIẾN THẮNG' };
    default:        return { title: 'Suýt nữa rồi! Cố lên nhé 💪', banner: 'CỐ LÊN!' };
  }
}
