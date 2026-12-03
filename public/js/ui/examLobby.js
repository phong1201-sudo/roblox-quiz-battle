// public/js/ui/examLobby.js
// The Luyện thi lobby: title + wallet strip from /api/exam/sets, 4 boss cards
// with the player's own stats, "Vào đánh" starts a fixed 50-question match.
// Single player only — no difficulty picker, no multiplayer entry (doc
// AG_LUYEN_THI.md §2).

import * as Auth from '../auth.js';
import * as ExamWallet from './examWallet.js';

const BOSS_BG = {
  thunder: '/assets/ui/cutin_boss_thunder.webp',
  fire:    '/assets/ui/cutin_boss_fire.webp',
  frost:   '/assets/ui/cutin_boss_frost.webp',
  mutant:  '/assets/ui/cutin_boss_mutant.webp',
};

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = text;
  return n;
};

function currentUserId() {
  const u = Auth.getCurrentUser ? Auth.getCurrentUser() : null;
  return u && u.id ? u.id : null;
}

function renderBossCard(set, onEnter) {
  const card = el('div', 'examboss-card');
  card.style.backgroundImage = `url('${BOSS_BG[set.boss] || ''}')`;
  const inner = el('div', 'examboss-inner');
  inner.appendChild(el('div', 'examboss-label', set.label));
  inner.appendChild(el('div', 'examboss-subjects', set.subjects.join(' · ')));
  const s = set.stats || { plays: 0, wins: 0, perfects: 0 };
  inner.appendChild(el('div', 'examboss-stats', `${s.plays} trận · ${s.wins} thắng · ${s.perfects} PERFECT`));
  const btn = el('button', 'examboss-enter-btn', '⚔️ Vào đánh');
  btn.type = 'button';
  btn.onclick = () => onEnter(set.boss);
  inner.appendChild(btn);
  card.appendChild(inner);
  return card;
}

/** Fills #screen-exam-lobby: title, wallet strip, the 4 boss cards. */
export async function openExamLobby(onEnter) {
  const titleEl = document.getElementById('exam-lobby-title');
  const grid = document.getElementById('exam-boss-grid');
  const walletHost = document.getElementById('exam-wallet-strip');
  if (!grid) return;
  grid.innerHTML = '';
  grid.appendChild(el('p', 'notebook-empty', 'Đang tải sảnh Luyện thi…'));

  const userId = currentUserId();
  if (walletHost) {
    walletHost.innerHTML = '';
    const bagBtn = el('button', 'bag-open-btn', '🎒 Túi đồ');
    bagBtn.type = 'button';
    bagBtn.onclick = () => import('./bag.js').then(m => m.openBag('exam', () => openExamLobby(onEnter)));
    walletHost.appendChild(bagBtn);
    if (userId) ExamWallet.fetchWallet(userId).then(w => { if (w) bagBtn.textContent = `🎒 Túi đồ · ${w.minutes} phút`; });
  }

  let payload;
  try {
    const url = userId ? `/api/exam/sets?userId=${userId}` : '/api/exam/sets';
    payload = await (await fetch(url)).json();
    if (!payload.ok) throw new Error(payload.error);
  } catch (e) {
    grid.innerHTML = '';
    grid.appendChild(el('p', 'notebook-empty', 'Không tải được sảnh Luyện thi, thử lại nhé.'));
    return;
  }

  if (titleEl) titleEl.textContent = payload.title || 'Luyện thi';
  grid.innerHTML = '';
  (payload.sets || []).forEach((set) => {
    grid.appendChild(renderBossCard(set, onEnter));
  });
}
