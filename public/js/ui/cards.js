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
  be:   { stars: 1, label: 'TRÙM BÉ',   rank: 'Hạng Đồng' },
  nho:  { stars: 2, label: 'TRÙM NHỠ',  rank: 'Hạng Bạc' },
  cuoi: { stars: 3, label: 'TRÙM CUỐI', rank: 'Hạng Vàng' },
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
  return u && u.id ? u.id : null;
}

const fmtDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

// The mutant ice-man drawn as SVG: a crystal body with a DNA helix running through it
function bossArtSVG() {
  return `
<svg viewBox="0 0 120 120" class="lbt-art-svg" aria-hidden="true">
  <defs>
    <linearGradient id="lbtIce" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#d9fff0"/><stop offset=".55" stop-color="#5cf2a6"/><stop offset="1" stop-color="#0e7a4a"/>
    </linearGradient>
    <radialGradient id="lbtGlow" cx=".5" cy=".55" r=".5">
      <stop offset="0" stop-color="#7dffb8" stop-opacity=".55"/><stop offset="1" stop-color="#7dffb8" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <circle cx="60" cy="64" r="54" fill="url(#lbtGlow)"/>
  <polygon points="60,10 74,34 70,60 80,92 60,112 40,92 50,60 46,34" fill="url(#lbtIce)" stroke="#eafff4" stroke-width="1.5"/>
  <polygon points="46,34 26,46 34,58 50,52" fill="#a8f5cf" stroke="#eafff4" stroke-width="1"/>
  <polygon points="74,34 94,46 86,58 70,52" fill="#a8f5cf" stroke="#eafff4" stroke-width="1"/>
  <polygon points="40,92 30,108 46,104" fill="#5cf2a6"/>
  <polygon points="80,92 90,108 74,104" fill="#5cf2a6"/>
  <circle cx="54" cy="28" r="3" fill="#c084fc"/><circle cx="66" cy="28" r="3" fill="#c084fc"/>
  <path d="M52 44 C68 52, 52 60, 68 68 S52 84, 68 92" stroke="#c084fc" stroke-width="2.6" fill="none"/>
  <path d="M68 44 C52 52, 68 60, 52 68 S68 84, 52 92" stroke="#fef08a" stroke-width="2.6" fill="none"/>
  <g stroke="#ffffff" stroke-opacity=".75" stroke-width="1.4">
    <line x1="55" y1="48" x2="65" y2="48"/><line x1="55" y1="64" x2="65" y2="64"/>
    <line x1="55" y1="80" x2="65" y2="80"/><line x1="55" y1="88" x2="65" y2="88"/>
  </g>
</svg>`;
}

/** A card as a DOM element. opts.compact = small version for the collection grid. */
export function renderCard(card, opts = {}) {
  const t = TIER_STYLE[card.tier] || TIER_STYLE.be;
  const root = el('div', `lbt-card lbt-${card.tier}${opts.compact ? ' lbt-compact' : ''}${card.usedAt ? ' lbt-used' : ''}`);
  root.innerHTML = `
    <div class="lbt-shine"></div>
    <div class="lbt-inner">
      <div class="lbt-top">
        <span class="lbt-kicker">LÁ BÀI</span>
        <span class="lbt-title">${t.label}</span>
        <span class="lbt-stars">${'★'.repeat(t.stars)}${'☆'.repeat(3 - t.stars)}</span>
      </div>
      <div class="lbt-art">${bossArtSVG()}
        <div class="lbt-minutes"><span class="lbt-phone">📱</span><b>${card.minutes}'</b></div>
      </div>
      <div class="lbt-boss">🧬 Băng nhân đột biến · ${t.rank}</div>
      <div class="lbt-note">${card.note || ''}</div>
      <div class="lbt-foot">
        <span>${card.questions || QUESTIONS_FOR[card.difficulty] || ''} câu · PERFECT</span>
        <span>${fmtDate(card.wonAt)}</span>
      </div>
    </div>
    ${card.usedAt ? `<div class="lbt-stamp">ĐÃ DÙNG<small>${fmtDate(card.usedAt)}</small></div>` : ''}`;
  return root;
}

// ─────────────────────────────────────────────────────────────────────────────
// Winning a card
// ─────────────────────────────────────────────────────────────────────────────
/** Single player: ask the server for the card of a PERFECT run, then reveal it. */
export async function grantSoloCard(gs) {
  const userId = currentUserId();
  const need = QUESTIONS_FOR[gs?.difficulty];
  if (!userId || !need || (gs.totalQuestions || 0) < need) return null;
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

export async function openCardCollection() {
  const body = modal('🃏 Bộ sưu tập lá bài');
  const userId = currentUserId();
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
    'Đánh bại 🧬 Băng nhân đột biến mà không sai câu nào (PERFECT): Dễ → Trùm bé 10\', Trung bình → Trùm nhỡ 20\', Khó → Trùm cuối 30\'.'));

  if (!cards.length) return;
  const grid = el('div', 'lbt-grid');
  cards.forEach(card => {
    const cell = el('div', 'lbt-cell');
    cell.appendChild(renderCard(card, { compact: true }));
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
        try {
          const data = await (await fetch('/api/cards/use', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId, cardId: card.id }),
          })).json();
          if (data.ok) Object.assign(card, data.card);
        } catch (e) { /* keep the card unused */ }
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
      line.innerHTML = `<span class="lbt-chip lbt-${c.tier}">${t.label} · ${c.minutes}'</span>`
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
