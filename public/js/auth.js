// public/js/auth.js — Client-side authentication & guest-session module
// Handles login/register modal, session persistence, guest in-memory rewards,
// reward-save prompt, and guest-to-account migration.

// ── Session state ─────────────────────────────────────────────────────────────
// Logged-in user: { id, username, role, unlockedSets, unlockedOutfits, inventory, highestStage }
// Guest user:     { guest: true, id: null, username: 'Khách-XXXX', role: 'player', ... }
// Guest state lives ONLY in page memory (never saved to localStorage/sessionStorage).
let _currentUser = null;
let _authToken = null;
let _guestPromptShownForMatch = false;

const VALID_ELEMENTS = ['thunder', 'fire', 'frost'];
const VALID_PIECES = ['weapon', 'outfit'];
const EXAM_BOSSES = ['thunder', 'fire', 'frost', 'mutant'];
const EXAM_PERFECT_MINUTES = 10;
const EXAM_TIERS = [
  { key: 'cuoi', minutes: 30, name: 'Cực phẩm' },
  { key: 'nho',  minutes: 20, name: 'Khá khẩm' },
  { key: 'be',   minutes: 10, name: 'Phế phẩm' },
];
const GUEST_CARD_TYPES = {
  easy:   { tier: 'be',   name: 'Lá bài Trùm bé',   minutes: 10, note: "Con đạt được giải thưởng phế phẩm: +10' chơi, bỏ qua sự gào thét của quái vật mẹ" },
  medium: { tier: 'nho',  name: 'Lá bài Trùm nhỡ',  minutes: 20, note: "Con đạt giải thưởng khá khẩm +20' chơi, bỏ qua sự gào thét của quái vật mẹ" },
  hard:   { tier: 'cuoi', name: 'Lá bài Trùm cuối', minutes: 30, note: "Con đạt được giải thưởng cực phẩm +30' chơi, bỏ qua sự gào thét của quái vật mẹ" },
};

function _emptyGuestRewards() {
  return {
    cards: [],
    examWallet: { minutes: 0, stats: {}, history: [] },
    notebook: [],
  };
}
let _guestRewards = _emptyGuestRewards();

export function breakdownMinutes(totalMinutes) {
  let rem = Math.max(0, Math.trunc(Number(totalMinutes) || 0));
  const out = {};
  for (const t of EXAM_TIERS) {
    out[t.key] = Math.floor(rem / t.minutes);
    rem %= t.minutes;
  }
  return out;
}

// Outfit/weapon choices are cached in this browser. They belong to ONE account:
// when another account logs in on the same device (or on logout / fresh guest)
// they are wiped, so the player starts in the default outfit instead of wearing
// the previous player's set. Real progress lives on the server (user record).
const LOADOUT_KEYS = ['player_equipped', 'selectedOutfit', 'unlockedSets', 'player_unlockedSets'];
function _resetLoadout(user, opts = {}) {
  let preserveUrlOutfit = false;
  if (opts.preserveUrlOutfit) {
    try {
      const p = new URLSearchParams(window.location.search);
      preserveUrlOutfit = Boolean(p.get('outfit'));
    } catch (e) {}
  }
  try {
    LOADOUT_KEYS.forEach(k => {
      if (preserveUrlOutfit && (k === 'player_equipped' || k === 'selectedOutfit')) return;
      localStorage.removeItem(k);
      sessionStorage.removeItem(k);
    });
  } catch (e) {}
  const gs = window.gameState;
  if (gs) {
    if (!preserveUrlOutfit) {
      gs.equipped = { outfit: 'default', weapon: 'default' };
      gs.equipment = { ...gs.equipped };
      gs.equippedSet = null;
      gs.thunderSet = false;
      gs.damagePerHit = 1;
      gs.selectedOutfit = 'default';
    }
    gs.inventory = (user && user.inventory) || { thunder: [], fire: [], frost: [] };
  }
}

function _createGuestUser() {
  const code = String(Math.floor(1000 + Math.random() * 9000));
  return {
    guest: true,
    id: null,
    username: `Khách-${code}`,
    role: 'player',
    scores: {},
    unlockedOutfits: ['default'],
    unlockedSets: [],
    inventory: { thunder: [], fire: [], frost: [] },
    highestStage: 1,
  };
}

function _startGuestSession(opts = {}) {
  _authToken = null;
  _guestRewards = _emptyGuestRewards();
  _guestPromptShownForMatch = false;
  _resetLoadout(null, opts);
  try {
    sessionStorage.removeItem('qb3d_user');
    localStorage.removeItem('qb3d_user');
    sessionStorage.removeItem('qb3d_token');
    localStorage.removeItem('qb3d_token');
    if (!opts.keepLastUser) localStorage.removeItem('qb3d_last_user');
  } catch (e) {}

  _currentUser = _createGuestUser();
  window._godFather = false;

  if (window.gameState) {
    window.gameState.userId       = null;
    window.gameState.username     = _currentUser.username;
    window.gameState.role         = 'player';
    window.gameState.unlockedSets = _currentUser.unlockedSets;
    window.gameState.inventory    = _currentUser.inventory;
  }

  const syncDom = () => {
    _renderUserBadge(_currentUser);
    const nameInput = document.getElementById('player-name');
    if (nameInput) nameInput.value = _currentUser.username;
    const avatarSection = document.getElementById('avatar-section');
    if (avatarSection && typeof window.__rebuildSetPicker === 'function') {
      window.__rebuildSetPicker(avatarSection);
    }
    if (opts.activateModeChoice) {
      document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
      const modeScreen = document.getElementById('screen-mode-choice');
      if (modeScreen) modeScreen.classList.add('active');
      window.dispatchEvent(new CustomEvent('auth:guest', { detail: _currentUser }));
    }
  };
  if (document.body) syncDom();
  else setTimeout(syncDom, 0);

  return _currentUser;
}

function _saveSession(user, token = null) {
  // A different account than the last one on this device: drop its loadout
  try {
    const last = localStorage.getItem('qb3d_last_user');
    if (last !== String(user.id)) _resetLoadout(user);
    localStorage.setItem('qb3d_last_user', String(user.id));
  } catch (e) {}
  _currentUser = user;
  if (token) {
    _authToken = token;
    try {
      sessionStorage.setItem('qb3d_token', token);
      localStorage.setItem('qb3d_token', token);
    } catch (e) {}
  }
  try {
    sessionStorage.setItem('qb3d_user', JSON.stringify(user));
    localStorage.setItem('qb3d_user', JSON.stringify(user));
  } catch (e) {}
  // Keep window.gameState in sync
  if (window.gameState) {
    window.gameState.userId       = user.id;
    window.gameState.username     = user.username;
    window.gameState.role         = user.role;
    window.gameState.unlockedSets = user.unlockedSets || [];
    window.gameState.inventory    = user.inventory || { thunder: [], fire: [], frost: [] };
  }
  window._godFather = (user.role === 'admin');
}

function _clearSession() {
  _currentUser = null;
  _authToken = null;
  try {
    sessionStorage.removeItem('qb3d_user');
    localStorage.removeItem('qb3d_user');
    sessionStorage.removeItem('qb3d_token');
    localStorage.removeItem('qb3d_token');
  } catch (e) {}
  window._godFather = false;
  if (window.gameState) {
    window.gameState.userId = null;
    window.gameState.username = null;
    window.gameState.unlockedSets = [];
    window.gameState.inventory = { thunder: [], fire: [], frost: [] };
  }
}

export function getCurrentUser() { return _currentUser; }
export function isGuest() { return Boolean(_currentUser && _currentUser.guest); }
export function getAuthToken() { return _authToken; }

export function ensureGuest() {
  if (_currentUser) return _currentUser;
  return _startGuestSession();
}

export function getUnlockedSets() {
  if (!_currentUser) return [];
  return Array.isArray(_currentUser.unlockedSets) ? _currentUser.unlockedSets : [];
}

export function isAdmin() { return _currentUser?.role === 'admin'; }

// ── Guest in-memory rewards ───────────────────────────────────────────────────
export function addGuestPieces(element, pieces) {
  if (!isGuest()) return { ok: false, newPieces: [], fullSetUnlocked: false };
  const el = String(element || '').toLowerCase();
  if (!VALID_ELEMENTS.includes(el)) return { ok: false, newPieces: [], fullSetUnlocked: false };
  const list = (Array.isArray(pieces) ? pieces : [pieces])
    .map(p => String(p || '').toLowerCase())
    .filter(p => VALID_PIECES.includes(p));
  if (!list.length) return { ok: false, newPieces: [], fullSetUnlocked: false };

  if (!_currentUser.inventory) _currentUser.inventory = { thunder: [], fire: [], frost: [] };
  if (!Array.isArray(_currentUser.inventory[el])) _currentUser.inventory[el] = [];

  const newPieces = [];
  for (const p of list) {
    if (!_currentUser.inventory[el].includes(p)) {
      _currentUser.inventory[el].push(p);
      newPieces.push(p);
    }
  }
  const fullSetUnlocked = VALID_PIECES.every(p => _currentUser.inventory[el].includes(p));
  if (fullSetUnlocked) {
    if (!Array.isArray(_currentUser.unlockedSets)) _currentUser.unlockedSets = [];
    if (!_currentUser.unlockedSets.includes(el)) _currentUser.unlockedSets.push(el);
    if (!Array.isArray(_currentUser.unlockedOutfits)) _currentUser.unlockedOutfits = ['default'];
    if (!_currentUser.unlockedOutfits.includes(el)) _currentUser.unlockedOutfits.push(el);
  }
  if (window.gameState) {
    window.gameState.inventory = _currentUser.inventory;
    window.gameState.unlockedSets = _currentUser.unlockedSets;
  }
  return { ok: true, user: _currentUser, newPieces, fullSetUnlocked };
}

export function addGuestSet(setId) {
  return addGuestPieces(setId, VALID_PIECES);
}

export function addGuestCard(difficulty, meta = {}) {
  if (!isGuest()) return null;
  const diff = String(difficulty || '').toLowerCase();
  const type = GUEST_CARD_TYPES[diff];
  if (!type) return null;
  const card = {
    id: 'guest_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7),
    difficulty: diff,
    tier: type.tier,
    name: type.name,
    minutes: type.minutes,
    note: type.note,
    questions: Number(meta.questions) || 0,
    mode: String(meta.mode || 'solo').slice(0, 20),
    wonAt: new Date().toISOString(),
    usedAt: null,
  };
  _guestRewards.cards.push(card);
  return card;
}

export function getGuestCards() {
  const newest = (a, b) => String(b.wonAt).localeCompare(String(a.wonAt));
  return [
    ..._guestRewards.cards.filter(c => !c.usedAt).sort(newest),
    ..._guestRewards.cards.filter(c => c.usedAt).sort((a, b) => String(b.usedAt).localeCompare(String(a.usedAt))),
  ];
}

export function useGuestCard(cardId) {
  const card = _guestRewards.cards.find(c => c.id === String(cardId));
  if (!card) return { ok: false, error: 'card not found' };
  if (card.usedAt) return { ok: false, error: 'card already used', card };
  card.usedAt = new Date().toISOString();
  return { ok: true, card };
}

export function getGuestExamWallet() {
  const w = _guestRewards.examWallet;
  return {
    minutes: w.minutes,
    stats: w.stats,
    history: w.history,
    cards: breakdownMinutes(w.minutes),
  };
}

export function recordGuestExamResult(boss, verdict) {
  if (!isGuest()) return null;
  const b = String(boss || '').toLowerCase();
  if (!EXAM_BOSSES.includes(b)) return null;
  const w = _guestRewards.examWallet;
  w.stats[b] = w.stats[b] || { plays: 0, wins: 0, perfects: 0 };
  w.stats[b].plays++;
  if (verdict === 'VICTORY' || verdict === 'PERFECT') w.stats[b].wins++;

  let gained = 0;
  let newTier = null;
  if (verdict === 'PERFECT') {
    w.stats[b].perfects++;
    const before = breakdownMinutes(w.minutes);
    gained = EXAM_PERFECT_MINUTES;
    w.minutes += gained;
    const after = breakdownMinutes(w.minutes);
    if (after.cuoi > before.cuoi) newTier = 'cuoi';
    else if (after.nho > before.nho) newTier = 'nho';
    else if (after.be > before.be) newTier = 'be';
    w.history.push({ at: new Date().toISOString(), type: 'earn', minutes: gained, boss: b, balance: w.minutes });
  }
  return { ok: true, wallet: getGuestExamWallet(), gained, newTier };
}

export function useGuestExamTier(tierKey) {
  const tier = EXAM_TIERS.find(t => t.key === tierKey);
  if (!tier) return { ok: false, error: 'invalid tier' };
  const w = _guestRewards.examWallet;
  if (w.minutes < tier.minutes) return { ok: false, error: 'Ví không đủ phút cho loại thẻ này' };
  w.minutes -= tier.minutes;
  w.history.push({ at: new Date().toISOString(), type: 'use', minutes: tier.minutes, tier: tier.key, balance: w.minutes });
  return { ok: true, wallet: getGuestExamWallet() };
}

export function recordGuestNotebookAnswer(a) {
  if (!isGuest() || !a || !a.question) return false;
  const norm = String(a.question).toLowerCase().replace(/\s+/g, ' ').trim();
  const options = Array.isArray(a.options) ? a.options : [];
  const correctText = options[a.correctIndex] ?? '';
  const chosenText = a.chosenIndex == null ? null : (options[a.chosenIndex] ?? null);
  const now = new Date().toISOString();
  let entry = _guestRewards.notebook.find(e => e.key === norm);

  if (!a.correct) {
    if (!entry) {
      entry = { key: norm, question: a.question, wrongCount: 0, streak: 0, firstWrongAt: now };
      _guestRewards.notebook.push(entry);
    }
    Object.assign(entry, {
      element: a.element || entry.element || '',
      game: a.game || entry.game || 'battle',
      subject: a.subject || entry.subject || '',
      options: options.slice(0, 4),
      correctText: correctText || entry.correctText || '',
      explanation: a.explanation || entry.explanation || '',
      image: a.image || entry.image || '',
      lastChosen: chosenText || '(hết giờ)',
      wrongCount: (entry.wrongCount || 0) + 1,
      streak: 0,
      mastered: false,
      masteredAt: null,
      lastWrongAt: now,
      lastSeenAt: now,
    });
  } else {
    if (!entry || entry.mastered) return true;
    entry.streak = (entry.streak || 0) + 1;
    entry.lastRightAt = now;
    entry.lastSeenAt = now;
    if (entry.streak >= 2) {
      entry.mastered = true;
      entry.masteredAt = now;
    }
  }
  return true;
}

export function getGuestNotebook() {
  const byWrong = (a, b) => String(b.lastWrongAt).localeCompare(String(a.lastWrongAt));
  return [
    ..._guestRewards.notebook.filter(e => !e.mastered).sort(byWrong),
    ..._guestRewards.notebook.filter(e => e.mastered).sort((a, b) => String(b.masteredAt).localeCompare(String(a.masteredAt))),
  ];
}

function _snapshotGuestRewards() {
  if (!isGuest()) return null;
  const unlockedSets = Array.isArray(_currentUser.unlockedSets)
    ? _currentUser.unlockedSets.filter(s => VALID_ELEMENTS.includes(s))
    : [];
  const pieces = {};
  let hasPieces = false;
  for (const el of VALID_ELEMENTS) {
    const arr = Array.isArray(_currentUser.inventory?.[el]) ? _currentUser.inventory[el].filter(p => VALID_PIECES.includes(p)) : [];
    if (arr.length) {
      pieces[el] = [...arr];
      hasPieces = true;
    }
  }
  const unusedCards = _guestRewards.cards
    .filter(c => !c.usedAt)
    .map(c => ({ difficulty: c.difficulty, questions: c.questions || 0, mode: c.mode || 'solo' }));
  const examMinutes = _guestRewards.examWallet.minutes || 0;
  const examStats = JSON.parse(JSON.stringify(_guestRewards.examWallet.stats || {}));
  const hasExamStats = Object.values(examStats).some(s => s && s.plays > 0);
  const hasActualRewards = unlockedSets.length > 0 || hasPieces || unusedCards.length > 0 || examMinutes > 0;
  const hasAnything = hasActualRewards || hasExamStats;
  if (!hasAnything) return null;
  return {
    unlockedSets,
    pieces,
    cards: unusedCards,
    exam: { minutes: examMinutes, stats: examStats },
    hasActualRewards,
  };
}

export function hasGuestRewards() {
  const snap = _snapshotGuestRewards();
  return Boolean(snap && snap.hasActualRewards);
}

export function resetGuestPromptForMatch() {
  _guestPromptShownForMatch = false;
}

// ── Toast helper ──────────────────────────────────────────────────────────────
function _showAuthToast(message) {
  document.getElementById('auth-reward-toast')?.remove();
  const t = document.createElement('div');
  t.id = 'auth-reward-toast';
  t.style.cssText = `
    position:fixed;bottom:24px;left:50%;transform:translateX(-50%);
    background:linear-gradient(135deg,#064e3b,#065f46);
    border:2px solid #34d399;color:#ecfdf5;
    font-family:'Be Vietnam Pro',sans-serif;font-size:13px;font-weight:800;
    padding:12px 22px;border-radius:10px;z-index:100001;
    box-shadow:0 6px 28px rgba(0,0,0,0.75);
    max-width:90vw;text-align:center;
  `;
  t.textContent = message;
  document.body.appendChild(t);
  setTimeout(() => { try { t.remove(); } catch (e) {} }, 4500);
}

// ── Server calls ──────────────────────────────────────────────────────────────
async function _post(url, body, extraHeaders = {}) {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...extraHeaders },
    body: JSON.stringify(body),
  });
  return r.json();
}

async function _migrateGuestRewardsIfAny(user, token, snapshot) {
  if (!snapshot) return { user, migrated: false };
  try {
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    const claim = await _post('/api/guest/claim', {
      unlockedSets: snapshot.unlockedSets,
      pieces: snapshot.pieces,
      cards: snapshot.cards,
      exam: snapshot.exam,
    }, headers);
    if (claim && claim.ok) {
      _guestRewards = _emptyGuestRewards();
      const updatedUser = claim.user || user;
      _saveSession(updatedUser, token);
      if (snapshot.hasActualRewards) {
        _showAuthToast(`Đã lưu phần thưởng vào nick ${updatedUser.username}`);
      }
      return { user: updatedUser, migrated: true };
    }
  } catch (e) {
    console.warn('[auth] Could not transfer guest rewards:', e);
  }
  return { user, migrated: false };
}

export async function loginUser(username, password) {
  const snapshot = _snapshotGuestRewards();
  const data = await _post('/api/login', { username, password });
  if (data.ok) {
    _saveSession(data.user, data.token || null);
    if (snapshot) {
      const res = await _migrateGuestRewardsIfAny(data.user, data.token || _authToken, snapshot);
      data.user = res.user;
    } else {
      _guestRewards = _emptyGuestRewards();
    }
  }
  return data;
}

export async function registerUser(username, password) {
  const snapshot = _snapshotGuestRewards();
  const data = await _post('/api/register', { username, password });
  if (data.ok) {
    _saveSession(data.user, data.token || null);
    if (snapshot) {
      const res = await _migrateGuestRewardsIfAny(data.user, data.token || _authToken, snapshot);
      data.user = res.user;
    } else {
      _guestRewards = _emptyGuestRewards();
    }
  }
  return data;
}

export function logoutUser() {
  _clearSession();
  _resetLoadout(null);
  try { localStorage.removeItem('qb3d_last_user'); } catch (e) {}
  // Return to a fresh guest session with an empty bag (no forced login modal)
  _startGuestSession({ activateModeChoice: true });
}

/** Call after earning a Perfect to permanently unlock a set. */
export async function persistUnlockSet(setId) {
  if (!_currentUser) return;
  if (_currentUser.guest) {
    return addGuestSet(setId);
  }
  const data = await _post('/api/unlock-set', { userId: _currentUser.id, setId });
  if (data.ok) {
    _currentUser.unlockedSets = data.user.unlockedSets;
    _currentUser.inventory = data.user.inventory || _currentUser.inventory;
    try {
      sessionStorage.setItem('qb3d_user', JSON.stringify(_currentUser));
      localStorage.setItem('qb3d_user', JSON.stringify(_currentUser));
    } catch (e) {}
    if (window.gameState) {
      window.gameState.unlockedSets = _currentUser.unlockedSets;
      window.gameState.inventory = _currentUser.inventory;
    }
  }
  return data;
}

function _suggestedRegisterName() {
  const inp = document.getElementById('player-name');
  const typed = inp && inp.value ? inp.value.trim() : '';
  if (typed && !typed.startsWith('Khách-')) return typed;
  return _currentUser?.username || '';
}

// ── Guest Reward-Save Invite Modal ────────────────────────────────────────────
export function showGuestSavePrompt() {
  if (!isGuest()) return;
  if (_guestPromptShownForMatch) return;
  _guestPromptShownForMatch = true;

  document.getElementById('guest-save-prompt')?.remove();

  const overlay = document.createElement('div');
  overlay.id = 'guest-save-prompt';
  overlay.style.cssText = `
    position:fixed;inset:0;z-index:99998;
    background:rgba(5,3,20,0.88);
    display:flex;align-items:center;justify-content:center;
    font-family:'Be Vietnam Pro','Nunito',sans-serif;
    backdrop-filter:blur(6px);
  `;

  const box = document.createElement('div');
  box.style.cssText = `
    background:linear-gradient(160deg,#0d0a24,#1a0a2e);
    border:2px solid #ffcc00;border-radius:14px;
    padding:26px 28px;width:360px;max-width:92vw;
    display:flex;flex-direction:column;gap:14px;text-align:center;
    box-shadow:0 0 60px rgba(255,204,0,0.22),0 8px 40px rgba(0,0,0,0.85);
  `;

  box.innerHTML = `
    <div style="font-size:18px;font-weight:900;color:#ffcc00;line-height:1.3;">🎉 Bạn vừa nhận phần thưởng!</div>
    <div style="font-size:13px;color:#e2e8f0;line-height:1.6;">
      Tạo nick (tên + mật khẩu) để giữ bộ đồ, lá bài và phút chơi. Không tạo thì tải lại game sẽ mất hết.
    </div>
    <div style="display:flex;flex-direction:column;gap:10px;margin-top:4px;">
      <button id="btn-guest-prompt-register" type="button" style="
        padding:11px 16px;border-radius:8px;border:none;cursor:pointer;
        font-family:'Be Vietnam Pro',sans-serif;font-size:14px;font-weight:800;
        background:linear-gradient(135deg,#ffcc00,#ff6b35);color:#111;
      ">Tạo nick ngay</button>
      <button id="btn-guest-prompt-login" type="button" style="
        padding:4px;border:none;background:transparent;cursor:pointer;
        font-family:'Be Vietnam Pro',sans-serif;font-size:12px;font-weight:700;
        color:#38bdf8;text-decoration:underline;
      ">Tôi đã có nick → Đăng nhập</button>
      <button id="btn-guest-prompt-later" type="button" style="
        padding:9px 16px;border-radius:8px;border:1.5px solid #444;cursor:pointer;
        font-family:'Be Vietnam Pro',sans-serif;font-size:13px;font-weight:700;
        background:rgba(255,255,255,0.06);color:#cbd5e1;
      ">Để sau</button>
    </div>
  `;

  overlay.appendChild(box);
  document.body.appendChild(overlay);

  box.querySelector('#btn-guest-prompt-register').onclick = () => {
    overlay.remove();
    showAuthModal({ mode: 'register', prefillName: _suggestedRegisterName() });
  };
  box.querySelector('#btn-guest-prompt-login').onclick = () => {
    overlay.remove();
    showAuthModal({ mode: 'login' });
  };
  box.querySelector('#btn-guest-prompt-later').onclick = () => {
    overlay.remove();
  };
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) overlay.remove();
  });
}

// ── Auth Modal UI ─────────────────────────────────────────────────────────────
export function showAuthModal(opts = {}) {
  const mode = opts?.mode === 'register' ? 'register' : 'login';
  const prefillName = typeof opts?.prefillName === 'string' ? opts.prefillName : '';

  // Remove any existing modal
  document.getElementById('auth-modal')?.remove();

  const overlay = document.createElement('div');
  overlay.id = 'auth-modal';
  overlay.style.cssText = `
    position:fixed;inset:0;z-index:99999;
    background:rgba(5,3,20,0.92);
    display:flex;align-items:center;justify-content:center;
    font-family:'Be Vietnam Pro','Nunito',sans-serif;
    backdrop-filter:blur(6px);
  `;

  const box = document.createElement('div');
  box.style.cssText = `
    position:relative;
    background:linear-gradient(160deg,#0d0a24,#1a0a2e);
    border:2px solid #ffcc00;border-radius:14px;
    padding:32px 36px;width:320px;max-width:92vw;
    display:flex;flex-direction:column;gap:14px;
    box-shadow:0 0 60px rgba(255,204,0,0.15),0 8px 40px rgba(0,0,0,0.8);
  `;

  // Close button so guests can dismiss and keep playing
  const closeX = document.createElement('button');
  closeX.type = 'button';
  closeX.textContent = '✕';
  closeX.setAttribute('aria-label', 'Đóng');
  closeX.style.cssText = `
    position:absolute;top:10px;right:12px;
    background:transparent;border:none;color:#94a3b8;
    font-size:16px;font-weight:800;cursor:pointer;padding:4px 8px;
  `;
  closeX.onclick = () => overlay.remove();
  box.appendChild(closeX);

  // Title
  const isReg = mode === 'register';
  const title = document.createElement('div');
  title.innerHTML = `<div style="font-size:28px;text-align:center;">⚔️</div>
    <div style="font-size:16px;font-weight:900;color:#ffcc00;text-align:center;letter-spacing:1px;">Quiz Battle 3D</div>
    <div id="auth-mode-label" style="font-size:11px;color:#aaa;text-align:center;margin-top:2px;">${isReg ? 'Tạo nick mới để lưu phần thưởng' : 'Đăng nhập để tiếp tục'}</div>`;
  box.appendChild(title);

  // Fields
  const mkInput = (id, placeholder, type='text') => {
    const el = document.createElement('input');
    el.id = id; el.type = type; el.placeholder = placeholder;
    el.style.cssText = `width:100%;box-sizing:border-box;padding:9px 12px;border-radius:7px;border:1.5px solid #333;background:#0a0820;color:#fff;font-family:'Be Vietnam Pro',sans-serif;font-size:13px;outline:none;`;
    el.addEventListener('focus', () => { el.style.borderColor = '#ffcc00'; });
    el.addEventListener('blur',  () => { el.style.borderColor = '#333'; });
    return el;
  };

  const usernameInput = mkInput('auth-username', '👤 Tên đăng nhập');
  if (prefillName) usernameInput.value = prefillName;
  const passwordInput = mkInput('auth-password', '🔑 Mật khẩu', 'password');
  box.appendChild(usernameInput);
  box.appendChild(passwordInput);

  // Error/status
  const statusEl = document.createElement('div');
  statusEl.id = 'auth-status';
  statusEl.style.cssText = 'font-size:11px;color:#ef233c;text-align:center;min-height:16px;';
  box.appendChild(statusEl);

  // Buttons
  const btnRow = document.createElement('div');
  btnRow.style.cssText = 'display:flex;flex-direction:column;gap:8px;';

  const mkBtn = (text, primary) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.style.cssText = `
      padding:10px;border-radius:7px;border:none;cursor:pointer;
      font-family:'Be Vietnam Pro',sans-serif;font-size:13px;font-weight:700;
      ${primary
        ? 'background:linear-gradient(135deg,#ffcc00,#ff6b35);color:#111;'
        : 'background:rgba(255,255,255,0.07);color:#aaa;border:1.5px solid #444;'}
    `;
    return b;
  };

  const loginBtn    = mkBtn(isReg ? 'Tôi đã có nick → Đăng nhập' : '🔑 Đăng nhập', !isReg);
  const registerBtn = mkBtn(isReg ? '📝 Tạo nick ngay' : '📝 Đăng ký tài khoản mới', isReg);
  if (isReg) {
    btnRow.appendChild(registerBtn);
    btnRow.appendChild(loginBtn);
  } else {
    btnRow.appendChild(loginBtn);
    btnRow.appendChild(registerBtn);
  }
  box.appendChild(btnRow);

  // Divider hint
  const hint = document.createElement('div');
  hint.style.cssText = 'font-size:9px;color:#555;text-align:center;';
  hint.textContent = 'Admin: God Father / 123';
  box.appendChild(hint);

  overlay.appendChild(box);
  document.body.appendChild(overlay);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });

  // Focus username (select prefilled text so player can overwrite or Tab to password)
  setTimeout(() => {
    usernameInput.focus();
    if (prefillName) usernameInput.select();
  }, 50);

  const setStatus = (msg, color = '#ef233c') => {
    statusEl.textContent = msg;
    statusEl.style.color = color;
  };

  const setLoading = (busy) => {
    loginBtn.disabled = registerBtn.disabled = busy;
    loginBtn.style.opacity = registerBtn.style.opacity = busy ? '0.6' : '1';
  };

  loginBtn.onclick = async () => {
    const u = usernameInput.value.trim();
    const p = passwordInput.value;
    if (!u || !p) { setStatus('Vui lòng nhập tên đăng nhập và mật khẩu.'); return; }
    setLoading(true); setStatus('Đang đăng nhập…', '#aaa');
    const res = await loginUser(u, p);
    setLoading(false);
    if (res.ok) {
      overlay.remove();
      _onLoginSuccess(res.user);
    } else {
      setStatus(res.error || 'Đăng nhập thất bại.');
      passwordInput.value = '';
      passwordInput.focus();
    }
  };

  registerBtn.onclick = async () => {
    const u = usernameInput.value.trim();
    const p = passwordInput.value;
    if (!u || !p) { setStatus('Vui lòng nhập tên và mật khẩu.'); return; }
    setLoading(true); setStatus('Đang đăng ký…', '#aaa');
    const res = await registerUser(u, p);
    setLoading(false);
    if (res.ok) {
      overlay.remove();
      _onLoginSuccess(res.user);
    } else {
      setStatus(res.error || 'Đăng ký thất bại.');
    }
  };

  // Allow Enter key
  [usernameInput, passwordInput].forEach(inp => {
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') (isReg ? registerBtn : loginBtn).click();
    });
  });
}

// ── Post-login setup ──────────────────────────────────────────────────────────
function _onLoginSuccess(user) {
  // ── 1. Show the mode-choice screen ────────────────────────────────────────
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  const modeScreen = document.getElementById('screen-mode-choice');
  if (modeScreen) modeScreen.classList.add('active');

  // ── 2. Render top-right user badge ────────────────────────────────────────
  _renderUserBadge(user);

  // ── 3. Pre-fill name field ────────────────────────────────────────────────
  const nameInput = document.getElementById('player-name');
  if (nameInput) nameInput.value = user.username;

  // ── 4. Sync gameState if it already exists ────────────────────────────────
  if (window.gameState) {
    window.gameState.userId       = user.id;
    window.gameState.username     = user.username;
    window.gameState.role         = user.role;
    window.gameState.unlockedSets = user.unlockedSets || [];
    window.gameState.inventory    = user.inventory || { thunder: [], fire: [], frost: [] };
  }

  // ── 5. Rebuild elemental set picker if lobby is already open ─────────────
  const avatarSection = document.getElementById('avatar-section');
  if (avatarSection && typeof window.__rebuildSetPicker === 'function')
    window.__rebuildSetPicker(avatarSection);

  // ── 6. Dispatch event so main.js can do its own sync ─────────────────────
  window.dispatchEvent(new CustomEvent('auth:login', { detail: user }));
}

export async function changePassword(oldPassword, newPassword) {
  if (!_currentUser || _currentUser.guest || !_currentUser.username) {
    return { success: false, error: 'Chưa đăng nhập.' };
  }
  return await _post('/api/auth/change-password', {
    username: _currentUser.username,
    oldPassword,
    newPassword,
  });
}

export function showChangePasswordModal() {
  document.getElementById('change-password-modal')?.remove();

  if (!_currentUser || _currentUser.guest) {
    alert('Vui lòng đăng nhập trước khi đổi mật khẩu.');
    showAuthModal({ mode: 'login' });
    return;
  }

  const overlay = document.createElement('div');
  overlay.id = 'change-password-modal';
  overlay.style.cssText = `
    position: fixed; inset: 0; z-index: 99999;
    background: rgba(5, 3, 20, 0.92);
    display: flex; align-items: center; justify-content: center;
    font-family: 'Be Vietnam Pro', 'Nunito', sans-serif;
    backdrop-filter: blur(8px);
  `;

  const box = document.createElement('div');
  box.style.cssText = `
    background: linear-gradient(160deg, #0d0a24, #1a0a2e);
    border: 2px solid #ffcc00; border-radius: 14px;
    padding: 28px 32px; width: 340px; max-width: 92vw;
    display: flex; flex-direction: column; gap: 14px;
    box-shadow: 0 0 50px rgba(255, 204, 0, 0.2), 0 8px 32px rgba(0, 0, 0, 0.8);
  `;

  box.innerHTML = `
    <div style="text-align: center;">
      <div style="font-size: 26px;">🔑</div>
      <div style="font-size: 16px; font-weight: 900; color: #ffcc00; letter-spacing: 0.5px;">Đổi Mật Khẩu</div>
      <div style="font-size: 11px; color: #94a3b8; margin-top: 3px;">Tài khoản: <strong style="color:#fff;">${_currentUser.username}</strong></div>
    </div>
    <div style="display: flex; flex-direction: column; gap: 10px;">
      <input type="password" id="cp-old-pass" placeholder="Mật khẩu hiện tại" style="width:100%;box-sizing:border-box;padding:9px 12px;border-radius:7px;border:1.5px solid #333;background:#0a0820;color:#fff;font-family:'Be Vietnam Pro',sans-serif;font-size:13px;outline:none;">
      <input type="password" id="cp-new-pass" placeholder="Mật khẩu mới (tối thiểu 4 ký tự)" style="width:100%;box-sizing:border-box;padding:9px 12px;border-radius:7px;border:1.5px solid #333;background:#0a0820;color:#fff;font-family:'Be Vietnam Pro',sans-serif;font-size:13px;outline:none;">
      <input type="password" id="cp-confirm-pass" placeholder="Xác nhận mật khẩu mới" style="width:100%;box-sizing:border-box;padding:9px 12px;border-radius:7px;border:1.5px solid #333;background:#0a0820;color:#fff;font-family:'Be Vietnam Pro',sans-serif;font-size:13px;outline:none;">
    </div>
    <div id="cp-status" style="font-size: 11px; color: #ef233c; text-align: center; min-height: 16px;"></div>
    <div style="display: flex; gap: 8px;">
      <button id="btn-cp-submit" style="flex: 1; padding: 10px; border-radius: 7px; border: none; cursor: pointer; font-family: 'Be Vietnam Pro', sans-serif; font-size: 13px; font-weight: 700; background: linear-gradient(135deg, #ffcc00, #ff6b35); color: #111;">Xác nhận đổi</button>
      <button id="btn-cp-cancel" style="padding: 10px 16px; border-radius: 7px; border: 1.5px solid #444; cursor: pointer; font-family: 'Be Vietnam Pro', sans-serif; font-size: 13px; font-weight: 600; background: rgba(255,255,255,0.06); color: #aaa;">Hủy bỏ</button>
    </div>
  `;

  overlay.appendChild(box);
  document.body.appendChild(overlay);

  const oldInp = box.querySelector('#cp-old-pass');
  const newInp = box.querySelector('#cp-new-pass');
  const confInp = box.querySelector('#cp-confirm-pass');
  const statusEl = box.querySelector('#cp-status');
  const submitBtn = box.querySelector('#btn-cp-submit');
  const cancelBtn = box.querySelector('#btn-cp-cancel');

  setTimeout(() => oldInp?.focus(), 50);

  const setStatus = (msg, color = '#ef233c') => {
    statusEl.textContent = msg;
    statusEl.style.color = color;
  };

  cancelBtn.onclick = () => overlay.remove();
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) overlay.remove();
  });

  submitBtn.onclick = async () => {
    const oldP = oldInp.value;
    const newP = newInp.value;
    const confP = confInp.value;

    if (!oldP || !newP || !confP) {
      setStatus('Vui lòng điền đầy đủ tất cả các trường.');
      return;
    }
    if (newP.length < 4) {
      setStatus('Mật khẩu mới phải có ít nhất 4 ký tự.');
      return;
    }
    if (newP !== confP) {
      setStatus('Mật khẩu xác nhận không khớp!');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.style.opacity = '0.6';
    setStatus('Đang cập nhật mật khẩu...', '#94a3b8');

    try {
      const res = await changePassword(oldP, newP);
      if (res.success || res.ok) {
        setStatus('✓ Đổi mật khẩu thành công!', '#10b981');
        setTimeout(() => {
          overlay.remove();
        }, 1200);
      } else {
        setStatus(res.error || 'Đổi mật khẩu thất bại.');
        submitBtn.disabled = false;
        submitBtn.style.opacity = '1';
      }
    } catch (e) {
      setStatus('Lỗi kết nối máy chủ: ' + e.message);
      submitBtn.disabled = false;
      submitBtn.style.opacity = '1';
    }
  };

  [oldInp, newInp, confInp].forEach(inp => {
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submitBtn.click();
    });
  });
}

function _renderUserBadge(user) {
  if (!user || !document.body) return;
  document.getElementById('user-badge')?.remove();

  // Ensure the shared top-user-bar container exists
  let bar = document.querySelector('.top-user-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'top-user-bar';
    bar.style.cssText = `
      position: fixed;
      top: 10px; right: 12px;
      z-index: 9100;
      display: flex;
      align-items: center;
      gap: 8px;
    `;
    document.body.appendChild(bar);
  }

  const badge = document.createElement('div');
  badge.id = 'user-badge';

  if (user.guest) {
    badge.style.cssText = `
      display:flex;align-items:center;gap:8px;
      background:rgba(10,8,28,0.92);
      border:1.5px solid #38bdf8;
      border-radius:20px;padding:5px 12px 5px 8px;
      font-family:'Be Vietnam Pro',sans-serif;font-size:11px;
      box-shadow:0 2px 12px rgba(0,0,0,0.5);
      cursor:default;
    `;
    badge.innerHTML = `
      <span style="font-size:14px;">👤</span>
      <span style="color:#38bdf8;font-weight:700;">${user.username}</span>
      <button id="btn-guest-login" type="button" style="margin-left:4px;font-size:9px;padding:2px 8px;border:1px solid #38bdf8;background:rgba(56,189,248,0.12);color:#38bdf8;border-radius:10px;cursor:pointer;font-family:'Be Vietnam Pro',sans-serif;font-weight:700;">Đăng nhập</button>
      <button id="btn-guest-register" type="button" style="margin-left:2px;font-size:9px;padding:2px 8px;border:1px solid #ffcc00;background:rgba(255,204,0,0.14);color:#ffcc00;border-radius:10px;cursor:pointer;font-family:'Be Vietnam Pro',sans-serif;font-weight:700;">Tạo nick</button>
    `;
    bar.appendChild(badge);
    badge.querySelector('#btn-guest-login').onclick = () => {
      showAuthModal({ mode: 'login' });
    };
    badge.querySelector('#btn-guest-register').onclick = () => {
      showAuthModal({ mode: 'register', prefillName: _suggestedRegisterName() });
    };
    return;
  }

  const isAdm = user.role === 'admin';
  badge.style.cssText = `
    display:flex;align-items:center;gap:8px;
    background:rgba(10,8,28,0.92);
    border:1.5px solid ${isAdm ? '#ff4444' : '#ffcc00'};
    border-radius:20px;padding:5px 12px 5px 8px;
    font-family:'Be Vietnam Pro',sans-serif;font-size:11px;
    box-shadow:0 2px 12px rgba(0,0,0,0.5);
    cursor:default;
  `;
  badge.innerHTML = `
    <span style="font-size:14px;">${isAdm ? '⚡' : '👤'}</span>
    <span style="color:${isAdm ? '#ff6666' : '#ffcc00'};font-weight:700;">${user.username}</span>
    <span style="color:#666;font-size:9px;">${isAdm ? 'ADMIN' : `${(user.unlockedSets||[]).length}/3 bộ`}</span>
    <button id="btn-change-password" style="margin-left:4px;font-size:9px;padding:2px 7px;border:1px solid #ffcc00;background:rgba(255,204,0,0.1);color:#ffcc00;border-radius:10px;cursor:pointer;font-family:'Be Vietnam Pro',sans-serif;">Đổi mật khẩu</button>
    <button id="btn-logout" style="margin-left:4px;font-size:9px;padding:2px 7px;border:1px solid #444;background:rgba(255,255,255,0.06);color:#aaa;border-radius:10px;cursor:pointer;font-family:'Be Vietnam Pro',sans-serif;">Đăng xuất</button>
  `;
  bar.appendChild(badge);

  badge.querySelector('#btn-change-password').onclick = () => {
    showChangePasswordModal();
  };

  badge.querySelector('#btn-logout').onclick = () => {
    if (!confirm('Đăng xuất?')) return;
    logoutUser();
  };
}

// ── Auto-restore session (or start guest session immediately) ─────────────────
export function init() {
  try {
    const saved = sessionStorage.getItem('qb3d_user') || localStorage.getItem('qb3d_user');
    const savedToken = sessionStorage.getItem('qb3d_token') || localStorage.getItem('qb3d_token');
    if (saved) {
      const user = JSON.parse(saved);
      if (user?.id && user?.username && !user?.guest) {
        _saveSession(user, savedToken || null);
        // Defer so DOMContentLoaded finishes wiring event listeners first
        setTimeout(() => _onLoginSuccess(user), 0);

        // Validate session against server in background
        fetch('/api/auth/check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: user.id }),
        }).then(async r => ({ status: r.status, data: await r.json() })).then(({ status, data }) => {
          if (!data.ok && status !== 404) {
            console.warn('[auth] Session check failed (status ' + status + '), keeping local session');
            return;
          }
          if (!data.ok) {
            console.warn('[auth] Server session invalid — falling back to guest:', data.error);
            _clearSession();
            _startGuestSession({ activateModeChoice: true });
          } else {
            _saveSession(data.user, data.token || _authToken);
            _renderUserBadge(data.user);
            if (window.__rebuildSetPicker) {
              const avatarSection = document.getElementById('avatar-section');
              if (avatarSection) window.__rebuildSetPicker(avatarSection);
            }
          }
        }).catch(() => {
          // Network error — keep local session, don't disrupt UX
        });

        return true;
      }
    }
  } catch (e) {}

  // No logged-in account: start a fresh in-memory guest session right away
  _startGuestSession({ preserveUrlOutfit: true });
  return false;
}
