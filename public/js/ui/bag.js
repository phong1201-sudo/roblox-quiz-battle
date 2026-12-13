// public/js/ui/bag.js
// "🎒 Túi đồ" — the ONE place to pick the character and see/use cards, opened
// from a single button on every lobby (Luyện tập solo + room, Luyện thi):
//   👕 Nhân vật       4 outfits, locked ones dark as before; tap to wear
//   🃏 Thẻ & lá bài   Lá bài Trùm row + Thẻ Luyện thi row, with counts
//   ✔ Xong / ✕       always back to the lobby it was opened from
import * as Auth from '../auth.js';
import * as Armory from '../armory.js';
import * as ExamWallet from './examWallet.js';
import * as Cards from './cards.js';

const OUTFIT_NAME = { default: 'Thường', frost: 'Băng', fire: 'Lửa', thunder: 'Sét' };
const OUTFIT_ICON = { default: '⚔️', frost: '❄️', fire: '🔥', thunder: '⚡' };

function currentOutfit() {
  try {
    const eq = JSON.parse(localStorage.getItem('player_equipped') || '{}');
    return eq.outfit || window.gameState?.equipped?.outfit || 'default';
  } catch (e) { return 'default'; }
}

/** The lobby button: "🎒 Túi đồ · ⚡ Sét". Refreshes itself when the bag closes. */
export function createBagButton(onClosed) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'bag-open-btn';
  const paint = () => {
    const o = currentOutfit();
    btn.innerHTML = `🎒 Túi đồ <span class="bag-open-sub">· Đang mặc: ${OUTFIT_ICON[o] || ''} ${OUTFIT_NAME[o] || o}</span>`;
  };
  paint();
  btn.onclick = () => openBag(() => { paint(); if (onClosed) onClosed(currentOutfit()); });
  return btn;
}

export function openBag(onClose = null) {
  if (typeof onClose === 'string') onClose = null;          // old callers passed a tab name
  document.getElementById('bag-modal')?.remove();
  const overlay = document.createElement('div');
  overlay.id = 'bag-modal';
  overlay.className = 'notebook-overlay';
  const panel = document.createElement('div');
  panel.className = 'notebook-panel lbt-panel bag-panel';
  overlay.appendChild(panel);

  const head = document.createElement('div');
  head.className = 'notebook-head';
  head.innerHTML = '<div class="notebook-title">🎒 Túi đồ</div>';
  const x = document.createElement('button');
  x.className = 'notebook-close'; x.type = 'button'; x.textContent = '✕'; x.setAttribute('aria-label', 'Đóng');
  head.appendChild(x);

  const body = document.createElement('div');
  body.className = 'notebook-body bag-body';
  const section = (title) => {
    const h = document.createElement('div'); h.className = 'bag-section-title'; h.textContent = title;
    const box = document.createElement('div'); box.className = 'bag-section';
    body.append(h, box); return box;
  };
  const outfitBox = section('👕 Nhân vật');
  const cardBox = section('🃏 Thẻ & lá bài');
  const trumBox = document.createElement('div'); trumBox.className = 'bag-cardrow';
  const examBox = document.createElement('div'); examBox.className = 'bag-cardrow';
  cardBox.append(trumBox, examBox);

  const foot = document.createElement('div');
  foot.className = 'bag-foot';
  const done = document.createElement('button');
  done.type = 'button'; done.className = 'bag-done-btn'; done.textContent = '✔ Xong';
  foot.appendChild(done);

  panel.append(head, body, foot);
  document.body.appendChild(overlay);

  const user = Auth.getCurrentUser ? Auth.getCurrentUser() : null;
  Armory.renderArmory(outfitBox, user, () => {
    try { window.updateLobbyReadyUI?.(window.gameState?.players); } catch (e) {}
  });
  Cards.renderTrumRow(trumBox);
  if (user?.id || user?.guest) ExamWallet.renderWalletStrip(examBox, user?.guest ? null : user.id);

  let closed = false;
  const close = () => {
    if (closed) return; closed = true;
    try { Armory.releasePreviews(); } catch (e) {}
    overlay.remove();
    if (onClose) onClose();
  };
  x.onclick = close;
  done.onclick = close;
  overlay.onclick = (e) => { if (e.target === overlay) close(); };
}
window.openBag = openBag;
