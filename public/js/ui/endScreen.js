// public/js/ui/endScreen.js
// What happens between the last answer and the results table:
//   PERFECT  -> the boss's Perfect clip (/assets/clips/perfect_<boss>.mp4, if it
//               exists) plays full screen with a Skip button, then the results.
//   VICTORY / PERFECT -> the results sit over the arena (semi-transparent) while
//               the player's character hops with its weapon raised, with confetti.
//   DEFEAT   -> no "Game Over": a friendly "Suýt nữa rồi! Cố lên nhé" screen.
import * as Scene from '../game/scene.js';
import * as effects from '../game/effects.js';

const BOSSES = ['frost', 'fire', 'thunder', 'mutant'];
let intro = Promise.resolve();
let celebrating = null;

/** Run fn once the Perfect clip (if any) is over — card reveals etc. wait for it. */
export function afterIntro(fn, delayMs = 600) {
  intro.then(() => setTimeout(fn, delayMs));
}

/** Show the end of a PvE match. showResults() switches to and fills the results screen. */
export function present(data, gameState, showResults) {
  const boss = String(data.element || data.stage || gameState?.bossElement || '').toLowerCase();
  const perfect = data.mode === 'pve' && data.verdict === 'PERFECT';
  intro = perfect && BOSSES.includes(boss) ? playClip(`/assets/clips/perfect_${boss}.mp4`) : Promise.resolve();
  intro.then(() => {
    showResults();
    if (data.mode === 'pve' && (data.verdict === 'PERFECT' || data.verdict === 'VICTORY')) startCelebration();
  });
}

function playClip(url) {
  return fetch(url, { method: 'HEAD' }).then(r => (r.ok ? showVideo(url) : null)).catch(() => null);
}

function showVideo(url) {
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.id = 'perfect-clip';
    wrap.innerHTML = `<video playsinline preload="auto" src="${url}"></video>
      <button type="button" class="perfect-clip-skip">Bỏ qua ⏭</button>`;
    document.body.appendChild(wrap);
    const v = wrap.querySelector('video');
    let done = false;
    const finish = () => {
      if (done) return; done = true;
      try { v.pause(); } catch (e) {}
      wrap.classList.add('out');
      setTimeout(() => wrap.remove(), 350);
      resolve();
    };
    v.addEventListener('ended', finish);
    v.addEventListener('error', finish);
    wrap.querySelector('.perfect-clip-skip').addEventListener('click', finish);
    setTimeout(finish, 20000);                       // never block the game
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
