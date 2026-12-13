// public/js/ui/cards.js
// "Lá bài trùm" — the phone-time reward cards of the special boss
// Băng nhân đột biến. A PERFECT run gives one card:
//   Dễ → Lá bài Trùm bé (10'), Trung bình → Trùm nhỡ (20'), Khó → Trùm cuối (30')
//
//   grantSoloCard(gameState)   single player, after a PERFECT run on 'mutant'
//   showCardReveal(card)       the big "you won a card" moment
//   openCardCollection()       the player's collection (with "Dùng")
//   openAdminCards()           every child's cards, for the parent

import * as Auth from '../auth.js';

const TIER_STYLE = {
  be:   { label: 'TRÙM BÉ', minutes: 10 },
  nho:  { label: 'TRÙM NHỠ', minutes: 20 },
  cuoi: { label: 'TRÙM CUỐI', minutes: 30 },
};
const CARD_IMAGE = {
  be:   '/assets/cards/trum_be.webp',
  nho:  '/assets/cards/trum_nho.webp',
  cuoi: '/assets/cards/trum_cuoi.webp',
};
const QUESTIONS_FOR = { easy: 20, medium: 30, hard: 50 };

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = text;
  return n;
};

function currentUserId() {
  const u = Auth.getCurrentUser ? Auth.getCurrentUser() : null;
  return u && !u.guest && u.id ? u.id : null;
}

const fmtDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

/** A card as a DOM element: the tier's artwork, image only. opts.compact = small version for the collection grid. */
export function renderCard(card, opts = {}) {
  const t = TIER_STYLE[card.tier] || TIER_STYLE.be;
  const root = el('div', `lbt-card lbt-${card.tier}${opts.compact ? ' lbt-compact' : ''}${card.usedAt ? ' lbt-used' : ''}`);
  const img = el('img', 'lbt-img');
  img.src = CARD_IMAGE[card.tier] || CARD_IMAGE.be;
  img.alt = t.label;
  root.appendChild(img);
  root.appendChild(el('div', 'lbt-shine'));
  if (card.usedAt) {
    const stamp = el('div', 'lbt-stamp');
    stamp.innerHTML = `ĐÃ DÙNG<small>${fmtDate(card.usedAt)}</small>`;
    root.appendChild(stamp);
  }
  return root;
}

/** The small caption line shown under (outside) the card: when it was won and for what. */
function renderCardCaption(card) {
  const questions = card.questions || QUESTIONS_FOR[card.difficulty] || '';
  return el('div', 'lbt-caption', `Nhận ${fmtDate(card.wonAt)} · ${questions} câu PERFECT`);
}

// ─────────────────────────────────────────────────────────────────────────────
// Winning a card
// ─────────────────────────────────────────────────────────────────────────────
/** Single player: ask the server for the card of a PERFECT run (or store in memory for guest). */
export async function grantSoloCard(gs) {
  const userId = currentUserId();
  const need = QUESTIONS_FOR[gs?.difficulty];
  if (!need || (gs.totalQuestions || 0) < need) return null;
  if (!userId && Auth.isGuest && Auth.isGuest()) {
    return Auth.addGuestCard(gs.difficulty, { questions: gs.totalQuestions, mode: 'solo' });
  }
  if (!userId) return null;
  try {
    const res = await fetch('/api/cards/grant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, difficulty: gs.difficulty, questions: gs.totalQuestions }),
    });
    const data = await res.json();
    if (!data.ok || !data.card) return null;
    return data.card;
  } catch (e) {
    console.warn('[cards] Could not save the card:', e);
    return null;
  }
}

/** Full-screen reveal: the card flips over from its back. Resolves when closed. */
export function showCardReveal(card) {
  return new Promise((resolve) => {
    document.getElementById('lbt-reveal')?.remove();
    const overlay = el('div', 'lbt-overlay lbt-reveal');
    overlay.id = 'lbt-reveal';

    overlay.appendChild(el('div', 'lbt-reveal-title', '🎉 PERFECT! Em nhận được một lá bài!'));
    const flip = el('div', 'lbt-flip');
    const back = el('div', 'lbt-back');
    back.innerHTML = '<div class="lbt-back-inner"><span>🧬</span><b>LÁ BÀI TRÙM</b></div>';
    const front = renderCard(card);
    front.classList.add('lbt-front');
    flip.append(back, front);
    overlay.appendChild(flip);

    const hint = el('div', 'lbt-reveal-hint', 'Lá bài đã được cất vào "Bộ sưu tập lá bài". Khi muốn dùng, hãy mở bộ sưu tập và đưa cho bố mẹ xem nhé!');
    overlay.appendChild(hint);
    const ok = el('button', 'lbt-btn lbt-btn-gold', 'Cất vào bộ sưu tập');
    ok.type = 'button';
    const close = () => { overlay.remove(); resolve(); };
    ok.onclick = close;
    overlay.appendChild(ok);

    document.body.appendChild(overlay);
    requestAnimationFrame(() => setTimeout(() => flip.classList.add('lbt-flipped'), 450));
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Collection
// ─────────────────────────────────────────────────────────────────────────────
function modal(title) {
  document.getElementById('lbt-modal')?.remove();
  const overlay = el('div', 'notebook-overlay');
  overlay.id = 'lbt-modal';
  const close = () => overlay.remove();
  overlay.onclick = (e) => { if (e.target === overlay) close(); };
  const panel = el('div', 'notebook-panel lbt-panel');
  const head = el('div', 'notebook-head');
  head.appendChild(el('div', 'notebook-title', title));
  const x = el('button', 'notebook-close', '✕');
  x.type = 'button';
  x.setAttribute('aria-label', 'Đóng');
  x.onclick = close;
  head.appendChild(x);
  const body = el('div', 'notebook-body');
  panel.append(head, body);
  overlay.appendChild(panel);
  document.body.appendChild(overlay);
  return body;
}

/** Fill any container with the player's Lá bài Trùm collection (used by the Túi đồ bag). */
export async function renderCollectionInto(body) {
  const userId = currentUserId();
  const isGuest = !userId && Auth.isGuest && Auth.isGuest();
  body.innerHTML = '';
  if (isGuest) {
    renderCollection(body, Auth.getGuestCards(), null);
    return;
  }
  if (!userId) { body.appendChild(el('p', 'notebook-empty', 'Hãy đăng nhập để giữ lá bài của em.')); return; }
  body.appendChild(el('p', 'notebook-empty', 'Đang mở bộ sưu tập…'));
  try {
    const data = await (await fetch(`/api/cards/${userId}`)).json();
    if (!data.ok) throw new Error(data.error);
    renderCollection(body, data.cards || [], userId);
  } catch (e) {
    body.innerHTML = '';
    body.appendChild(el('p', 'notebook-empty', 'Không mở được bộ sưu tập, em thử lại sau nhé.'));
  }
}

/**
 * One row of the three Lá bài Trùm (be / nho / cuoi) with how many unused cards
 * of each the child has — same look as the Luyện thi card row. "Dùng" (two
 * taps) uses the oldest unused card of that kind.
 */
export async function renderTrumRow(container) {
  const userId = currentUserId();
  const isGuest = !userId && Auth.isGuest && Auth.isGuest();
  container.innerHTML = '';
  if (!userId && !isGuest) { container.appendChild(el('p', 'notebook-empty', 'Hãy đăng nhập để giữ lá bài của em.')); return; }
  let cards = [];
  if (isGuest) {
    cards = Auth.getGuestCards();
  } else {
    try {
      const data = await (await fetch(`/api/cards/${userId}`)).json();
      if (!data.ok) throw new Error(data.error);
      cards = data.cards || [];
    } catch (e) {
      container.appendChild(el('p', 'notebook-empty', 'Không tải được lá bài, em thử lại sau nhé.'));
      return;
    }
  }
  const unused = cards.filter(c => !c.usedAt).sort((a, b) => String(a.wonAt).localeCompare(String(b.wonAt)));
  const minutes = unused.reduce((m, c) => m + (c.minutes || 0), 0);
  container.appendChild(el('div', 'examw-total', `Lá bài Trùm · tổng ${minutes} phút`));
  const grid = el('div', 'lbt-grid examw-grid');
  ['cuoi', 'nho', 'be'].forEach((tier) => {
    const mine = unused.filter(c => c.tier === tier);
    const cell = el('div', 'lbt-cell examw-cell');
    if (!mine.length) cell.classList.add('examw-empty');
    const sample = mine[0] || { tier, minutes: TIER_STYLE[tier]?.minutes || 0 };
    cell.appendChild(renderCard(sample, { compact: true }));
    cell.appendChild(el('div', 'lbt-caption', `${TIER_STYLE[tier]?.label || tier} × ${mine.length}`));
    const label = `Dùng ${sample.minutes || TIER_STYLE[tier]?.minutes || ''}'`;
    const btn = el('button', 'lbt-btn examw-use-btn', label);
    btn.type = 'button';
    btn.disabled = !mine.length;
    let armed = false;
    btn.onclick = async () => {
      if (!armed) {
        armed = true;
        btn.textContent = 'Bố mẹ đã xem? Bấm lần nữa';
        btn.classList.add('lbt-btn-warn');
        setTimeout(() => {
          if (!btn.isConnected || btn.disabled) return;
          armed = false; btn.textContent = label; btn.classList.remove('lbt-btn-warn');
        }, 4000);
        return;
      }
      btn.disabled = true;
      if (isGuest) {
        Auth.useGuestCard(mine[0].id);
      } else {
        try {
          await fetch('/api/cards/use', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId, cardId: mine[0].id }),
          });
        } catch (e) { /* keep it */ }
      }
      renderTrumRow(container);
    };
    cell.appendChild(btn);
    grid.appendChild(cell);
  });
  container.appendChild(grid);
}

export async function openCardCollection() {
  const body = modal('🃏 Bộ sưu tập lá bài');
  const userId = currentUserId();
  const isGuest = !userId && Auth.isGuest && Auth.isGuest();
  if (isGuest) {
    renderCollection(body, Auth.getGuestCards(), null);
    return;
  }
  if (!userId) {
    body.appendChild(el('p', 'notebook-empty', 'Hãy đăng nhập để giữ lá bài của em.'));
    return;
  }
  body.appendChild(el('p', 'notebook-empty', 'Đang mở bộ sưu tập…'));
  let cards = [];
  try {
    const data = await (await fetch(`/api/cards/${userId}`)).json();
    if (!data.ok) throw new Error(data.error);
    cards = data.cards || [];
  } catch (e) {
    body.innerHTML = '';
    body.appendChild(el('p', 'notebook-empty', 'Không mở được bộ sưu tập, em thử lại sau nhé.'));
    return;
  }
  renderCollection(body, cards, userId);
}

function renderCollection(body, cards, userId) {
  body.innerHTML = '';
  const unused = cards.filter(c => !c.usedAt);
  const minutes = unused.reduce((m, c) => m + (c.minutes || 0), 0);

  const sum = el('div', 'lbt-summary');
  sum.innerHTML = unused.length
    ? `Em đang có <b>${unused.length}</b> lá bài chưa dùng — tổng <b>${minutes} phút</b> dùng điện thoại.`
    : 'Em chưa có lá bài nào chưa dùng.';
  body.appendChild(sum);
  body.appendChild(el('p', 'lbt-howto',
    'Đánh bại 🧬 Băng nhân đột biến với PERFECT (sai tối đa 1 câu): Dễ → Trùm bé 10\', Trung bình → Trùm nhỡ 20\', Khó → Trùm cuối 30\'.'));

  if (!cards.length) return;
  const grid = el('div', 'lbt-grid');
  cards.forEach(card => {
    const cell = el('div', 'lbt-cell');
    cell.appendChild(renderCard(card, { compact: true }));
    cell.appendChild(renderCardCaption(card));
    if (!card.usedAt) {
      const btn = el('button', 'lbt-btn', `📱 Dùng ${card.minutes} phút`);
      btn.type = 'button';
      let armed = false;
      btn.onclick = async () => {
        // Two taps, so a card is not used by accident (no browser dialog)
        if (!armed) {
          armed = true;
          btn.textContent = 'Bố mẹ đã xem? Bấm lần nữa';
          btn.classList.add('lbt-btn-warn');
          setTimeout(() => {
            if (!btn.isConnected || btn.disabled) return;
            armed = false;
            btn.textContent = `📱 Dùng ${card.minutes} phút`;
            btn.classList.remove('lbt-btn-warn');
          }, 4000);
          return;
        }
        btn.disabled = true;
        if (!userId && Auth.isGuest && Auth.isGuest()) {
          const data = Auth.useGuestCard(card.id);
          if (data.ok) Object.assign(card, data.card);
        } else {
          try {
            const data = await (await fetch('/api/cards/use', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ userId, cardId: card.id }),
            })).json();
            if (data.ok) Object.assign(card, data.card);
          } catch (e) { /* keep the card unused */ }
        }
        renderCollection(body, cards.sort(byUnusedFirst), userId);
      };
      cell.appendChild(btn);
    }
    grid.appendChild(cell);
  });
  body.appendChild(grid);
}

const byUnusedFirst = (a, b) => (a.usedAt ? 1 : 0) - (b.usedAt ? 1 : 0)
  || String(b.usedAt || b.wonAt).localeCompare(String(a.usedAt || a.wonAt));

// ─────────────────────────────────────────────────────────────────────────────
// Admin (parent) view
// ─────────────────────────────────────────────────────────────────────────────
export async function openAdminCards() {
  const body = modal('🃏 Lá bài của các con');
  body.appendChild(el('p', 'notebook-empty', 'Đang tải…'));
  let players = [];
  try {
    const data = await (await fetch('/api/admin/cards')).json();
    if (!data.ok) throw new Error(data.error);
    players = data.players || [];
  } catch (e) {
    body.innerHTML = '';
    body.appendChild(el('p', 'notebook-empty', 'Không tải được dữ liệu.'));
    return;
  }
  body.innerHTML = '';
  if (!players.length) {
    body.appendChild(el('p', 'notebook-empty', 'Chưa con nào giành được lá bài.'));
    return;
  }
  players.forEach(p => {
    const box = el('div', 'lbt-admin-row');
    const h = el('div', 'lbt-admin-head');
    h.innerHTML = `<b>${escapeHtml(p.username)}</b><span>${p.unused} lá chưa dùng · ${p.unusedMinutes} phút · ${p.used} lá đã dùng</span>`;
    box.appendChild(h);
    const list = el('div', 'lbt-admin-list');
    p.cards.forEach(c => {
      const t = TIER_STYLE[c.tier] || TIER_STYLE.be;
      const line = el('div', `lbt-admin-card${c.usedAt ? ' is-used' : ''}`);
      line.innerHTML = `<img class="lbt-admin-thumb" src="${CARD_IMAGE[c.tier] || CARD_IMAGE.be}" alt="">`
        + `<span class="lbt-chip lbt-${c.tier}">${t.label} · ${c.minutes}'</span>`
        + `<span>Nhận ${fmtDate(c.wonAt)}</span>`
        + `<span>${c.usedAt ? 'Đã dùng ' + fmtDate(c.usedAt) : 'Chưa dùng'}</span>`;
      list.appendChild(line);
    });
    box.appendChild(list);
    body.appendChild(box);
  });
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

if (typeof window !== 'undefined') {
  window.openCardCollection = openCardCollection;
}
