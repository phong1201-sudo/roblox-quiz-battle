// public/js/ui/examWallet.js
// Phone-time wallet earned in Luyện thi (exam mode). Every PERFECT run adds
// 10 minutes; the total is shown as cards, reusing the same artwork as the
// "lá bài Trùm" (Lá bài Trùm) reward cards but tagged "LUYỆN THI" so they're
// never confused with a Luyện tập reward:
//   be (Phế phẩm, 10') / nho (Khá khẩm, 20') / cuoi (Cực phẩm, 30')
//
//   renderWalletStrip(container, userId)   top-of-lobby summary + "Dùng"
//   showWalletReveal(gained, newTier)       the "+10 phút" moment after PERFECT
//   openAdminExam()                        every child's minutes, for the parent

import * as Auth from '../auth.js';

const TIER_STYLE = {
  be:   { label: 'PHẾ PHẨM', minutes: 10 },
  nho:  { label: 'KHÁ KHẨM', minutes: 20 },
  cuoi: { label: 'CỰC PHẨM', minutes: 30 },
};
const TIER_ORDER = ['cuoi', 'nho', 'be'];
const CARD_IMAGE = {
  be:   '/assets/cards/trum_be.webp',
  nho:  '/assets/cards/trum_nho.webp',
  cuoi: '/assets/cards/trum_cuoi.webp',
};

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

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const fmtDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

/** One wallet card, tagged "LUYỆN THI" in the corner so it reads apart from a Lá bài Trùm. */
function renderWalletCard(tier, opts = {}) {
  const t = TIER_STYLE[tier] || TIER_STYLE.be;
  const root = el('div', `lbt-card lbt-${tier}${opts.compact ? ' lbt-compact' : ''}`);
  const img = el('img', 'lbt-img');
  img.src = CARD_IMAGE[tier] || CARD_IMAGE.be;
  img.alt = t.label;
  root.appendChild(img);
  root.appendChild(el('div', 'lbt-shine'));
  root.appendChild(el('div', 'examw-tag', 'LUYỆN THI'));
  return root;
}

// ─────────────────────────────────────────────────────────────────────────────
// API (or guest in-memory fallback)
// ─────────────────────────────────────────────────────────────────────────────
export async function fetchWallet(userId) {
  if (!userId && Auth.isGuest && Auth.isGuest()) {
    return Auth.getGuestExamWallet();
  }
  try {
    const data = await (await fetch(`/api/exam/wallet/${userId}`)).json();
    return data.ok ? data.wallet : null;
  } catch (e) { return null; }
}

/** Report one finished exam match; returns { wallet, gained, newTier } or null. */
export async function reportExamResult(userId, boss, verdict) {
  if (!userId && Auth.isGuest && Auth.isGuest()) {
    return Auth.recordGuestExamResult(boss, verdict);
  }
  try {
    const data = await (await fetch('/api/exam/result', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, boss, verdict }),
    })).json();
    return data.ok ? data : null;
  } catch (e) { return null; }
}

async function useTier(userId, tier) {
  if (!userId && Auth.isGuest && Auth.isGuest()) {
    return Auth.useGuestExamTier(tier);
  }
  try {
    const data = await (await fetch('/api/exam/wallet/use', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, tier }),
    })).json();
    return data;
  } catch (e) { return { ok: false, error: 'network' }; }
}

// ─────────────────────────────────────────────────────────────────────────────
// "+10 phút" reveal, shown after EndScreen.afterIntro like showCardReveal
// ─────────────────────────────────────────────────────────────────────────────
export function showWalletReveal(gained, newTier) {
  return new Promise((resolve) => {
    document.getElementById('examw-reveal')?.remove();
    const overlay = el('div', 'lbt-overlay lbt-reveal');
    overlay.id = 'examw-reveal';

    overlay.appendChild(el('div', 'lbt-reveal-title', '🎉 PERFECT! Ví Luyện thi được cộng phút!'));
    const flip = el('div', 'lbt-flip');
    const back = el('div', 'lbt-back');
    back.innerHTML = '<div class="lbt-back-inner"><span>🎯</span><b>VÍ LUYỆN THI</b></div>';
    const front = renderWalletCard(newTier || 'be');
    front.classList.add('lbt-front');
    flip.append(back, front);
    overlay.appendChild(flip);

    const lines = [`+${gained} phút`];
    if (newTier) lines.push(`Lên ${TIER_STYLE[newTier].label}!`);
    overlay.appendChild(el('div', 'lbt-reveal-hint', lines.join(' · ')));

    const ok = el('button', 'lbt-btn lbt-btn-gold', 'Tuyệt!');
    ok.type = 'button';
    const close = () => { overlay.remove(); resolve(); };
    ok.onclick = close;
    overlay.appendChild(ok);

    document.body.appendChild(overlay);
    requestAnimationFrame(() => setTimeout(() => flip.classList.add('lbt-flipped'), 450));
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Wallet strip: shown at the top of the Luyện thi lobby
// ─────────────────────────────────────────────────────────────────────────────
/** Renders into `container`; call again (e.g. after a match) to refresh. */
export async function renderWalletStrip(container, userId) {
  container.innerHTML = '';
  const wallet = await fetchWallet(userId);
  if (!wallet) {
    container.appendChild(el('p', 'notebook-empty', 'Không tải được ví Luyện thi.'));
    return;
  }
  const strip = el('div', 'examw-strip');
  strip.appendChild(el('div', 'examw-total', `Thẻ Luyện thi · tổng ${wallet.minutes} phút`));
  const grid = el('div', 'lbt-grid examw-grid');
  TIER_ORDER.forEach((tier) => {
    const count = wallet.cards[tier] || 0;
    const cell = el('div', 'lbt-cell examw-cell');
    if (!count) cell.classList.add('examw-empty');
    const card = renderWalletCard(tier, { compact: true });
    cell.appendChild(card);
    cell.appendChild(el('div', 'lbt-caption', `${TIER_STYLE[tier].label} × ${count}`));
    const btn = el('button', 'lbt-btn examw-use-btn', `Dùng ${TIER_STYLE[tier].minutes}'`);
    btn.type = 'button';
    if (wallet.minutes < TIER_STYLE[tier].minutes) btn.disabled = true;
    let armed = false;
    btn.onclick = async () => {
      if (!armed) {
        armed = true;
        btn.textContent = 'Bố mẹ đã xem? Bấm lần nữa';
        btn.classList.add('lbt-btn-warn');
        setTimeout(() => {
          if (!btn.isConnected || btn.disabled) return;
          armed = false;
          btn.textContent = `Dùng ${TIER_STYLE[tier].minutes}'`;
          btn.classList.remove('lbt-btn-warn');
        }, 4000);
        return;
      }
      btn.disabled = true;
      const data = await useTier(userId, tier);
      if (data.ok) await renderWalletStrip(container, userId);
    };
    cell.appendChild(btn);
    grid.appendChild(cell);
  });
  strip.appendChild(grid);
  container.appendChild(strip);
}

// ─────────────────────────────────────────────────────────────────────────────
// Admin (parent) view
// ─────────────────────────────────────────────────────────────────────────────
function modal(title) {
  document.getElementById('examw-modal')?.remove();
  const overlay = el('div', 'notebook-overlay');
  overlay.id = 'examw-modal';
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

const BOSS_DEFS = [
  { id: 'thunder', label: '⚡ Bộ 1 – KHTN' },
  { id: 'fire',    label: '🔥 Bộ 2 – Công nghệ' },
  { id: 'frost',   label: '❄️ Bộ 3 – Lịch sử & Địa lí' },
  { id: 'mutant',  label: '🧬 Bộ 4 – Tin học & GDCD' },
];

function _renderUploadSection(body) {
  const wrap = el('div', 'lbt-admin-row');
  wrap.appendChild(el('div', 'lbt-admin-head', '📚 Tải bộ đề Luyện thi mới (ghi đè bộ cũ)'));
  const grid = el('div', 'examw-upload-grid');
  BOSS_DEFS.forEach(({ id, label }) => {
    const card = el('div', 'examw-upload-card');
    card.appendChild(el('div', '', label));
    const file = el('input');
    file.type = 'file';
    file.accept = '.docx,.json';
    const btn = el('button', 'lbt-btn', '📤 Tải lên');
    btn.type = 'button';
    const status = el('span', 'examw-upload-status');
    btn.onclick = async () => {
      if (!file.files[0]) { status.textContent = 'Chọn file trước.'; return; }
      btn.disabled = true;
      status.textContent = 'Đang tải…';
      try {
        const fd = new FormData();
        fd.append('file', file.files[0]);
        fd.append('boss', id);
        const data = await (await fetch('/api/admin/exam/upload', { method: 'POST', body: fd })).json();
        status.textContent = data.ok ? `Xong: ${data.total} câu.` : `Lỗi: ${data.error}`;
      } catch (e) {
        status.textContent = 'Lỗi tải lên.';
      } finally {
        btn.disabled = false;
      }
    };
    card.append(file, btn, status);
    grid.appendChild(card);
  });
  wrap.appendChild(grid);
  body.appendChild(wrap);
}

export async function openAdminExam() {
  const body = modal('🎯 Luyện thi của các con');
  body.appendChild(el('p', 'notebook-empty', 'Đang tải…'));
  let players = [];
  try {
    const data = await (await fetch('/api/admin/exam')).json();
    if (!data.ok) throw new Error(data.error);
    players = data.players || [];
  } catch (e) {
    body.innerHTML = '';
    body.appendChild(el('p', 'notebook-empty', 'Không tải được dữ liệu.'));
    return;
  }
  body.innerHTML = '';
  _renderUploadSection(body);
  if (!players.length) {
    body.appendChild(el('p', 'notebook-empty', 'Chưa con nào chơi Luyện thi.'));
    return;
  }
  players.forEach(p => {
    const box = el('div', 'lbt-admin-row');
    const h = el('div', 'lbt-admin-head');
    const cardsLine = TIER_ORDER.map(t => `${p.cards[t] || 0} ${TIER_STYLE[t].label}`).join(' · ');
    h.innerHTML = `<b>${escapeHtml(p.username)}</b><span>${p.minutes} phút · ${cardsLine}</span>`;
    box.appendChild(h);

    const statsLine = el('div', 'examw-admin-stats');
    const bosses = ['thunder', 'fire', 'frost', 'mutant'];
    const bossLabel = { thunder: '⚡', fire: '🔥', frost: '❄️', mutant: '🧬' };
    statsLine.innerHTML = bosses.map(b => {
      const s = p.stats?.[b] || { plays: 0, wins: 0, perfects: 0 };
      return `<span>${bossLabel[b]} ${s.plays} trận · ${s.wins} thắng · ${s.perfects} PERFECT</span>`;
    }).join('');
    box.appendChild(statsLine);

    const adjust = el('div', 'examw-adjust');
    const input = el('input', 'examw-adjust-input');
    input.type = 'number';
    input.placeholder = 'Số phút (+/-)';
    const reason = el('input', 'examw-adjust-input');
    reason.type = 'text';
    reason.placeholder = 'Lí do';
    const btn = el('button', 'lbt-btn', 'Áp dụng');
    btn.type = 'button';
    btn.onclick = async () => {
      const minutes = Number(input.value);
      if (!minutes) return;
      btn.disabled = true;
      try {
        const data = await (await fetch('/api/admin/exam/wallet/adjust', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: p.userId, minutes, reason: reason.value }),
        })).json();
        if (data.ok) await openAdminExam();
      } finally { btn.disabled = false; }
    };
    adjust.append(input, reason, btn);
    box.appendChild(adjust);

    const histHead = el('div', 'examw-hist-head', 'Lịch sử gần đây');
    box.appendChild(histHead);
    const list = el('div', 'lbt-admin-list');
    (p.history || []).slice(0, 15).forEach(h2 => {
      const line = el('div', 'lbt-admin-card');
      const sign = h2.type === 'use' ? '-' : '+';
      const detail = h2.boss ? `boss ${h2.boss}` : (h2.tier ? `thẻ ${TIER_STYLE[h2.tier]?.label || h2.tier}` : (h2.reason || (h2.admin ? 'phụ huynh chỉnh' : '')));
      line.innerHTML = `<span>${fmtDate(h2.at)}</span><span>${sign}${h2.minutes}'</span><span>${escapeHtml(detail)}</span><span>Còn ${h2.balance}'</span>`;
      list.appendChild(line);
    });
    box.appendChild(list);
    body.appendChild(box);
  });
}

if (typeof window !== 'undefined') {
  window.openAdminExam = openAdminExam;
}
