// public/js/ui/bag.js
// "🎒 Túi đồ" — one bag for everything the child owns, opened from a single
// button (Luyện thi lobby and the Luyện tập menu) instead of long lists on
// the lobby screens:
//   👕 Bộ đồ           the outfit picker (same grid as the Luyện tập lobby)
//   🎯 Thẻ Luyện thi   the minutes wallet (Cực phẩm / Khá khẩm / Phế phẩm)
//   🃏 Lá bài Trùm     the Luyện tập reward cards
import * as Auth from '../auth.js';
import * as Armory from '../armory.js';
import * as ExamWallet from './examWallet.js';
import * as Cards from './cards.js';

const TABS = [
  { id: 'outfit', label: '👕 Bộ đồ' },
  { id: 'exam',   label: '🎯 Thẻ Luyện thi' },
  { id: 'cards',  label: '🃏 Lá bài Trùm' },
];

export function openBag(startTab = 'outfit', onClose = null) {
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

  const tabs = document.createElement('div');
  tabs.className = 'bag-tabs';
  const body = document.createElement('div');
  body.className = 'notebook-body bag-body';
  panel.append(head, tabs, body);
  document.body.appendChild(overlay);

  const close = () => {
    try { Armory.releasePreviews(); } catch (e) {}
    overlay.remove();
    if (onClose) onClose();
  };
  x.onclick = close;
  overlay.onclick = (e) => { if (e.target === overlay) close(); };

  const show = (id) => {
    [...tabs.children].forEach(b => b.classList.toggle('active', b.dataset.tab === id));
    try { Armory.releasePreviews(); } catch (e) {}
    body.innerHTML = '';
    const user = Auth.getCurrentUser ? Auth.getCurrentUser() : null;
    if (id === 'outfit') {
      Armory.renderArmory(body, user, () => { try { window.updateLobbyReadyUI?.(window.gameState?.players); } catch (e) {} });
    } else if (id === 'exam') {
      if (!user?.id) { body.innerHTML = '<p class="notebook-empty">Hãy đăng nhập để xem thẻ.</p>'; return; }
      ExamWallet.renderWalletStrip(body, user.id);
    } else {
      Cards.renderCollectionInto(body);
    }
  };
  TABS.forEach(t => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'bag-tab'; b.dataset.tab = t.id; b.textContent = t.label;
    b.onclick = () => show(t.id);
    tabs.appendChild(b);
  });
  show(TABS.some(t => t.id === startTab) ? startTab : 'outfit');
}
window.openBag = openBag;
