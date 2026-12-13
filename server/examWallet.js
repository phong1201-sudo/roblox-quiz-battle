// server/examWallet.js
// Phone-time wallet earned from Exam mode (Luyện thi). Every PERFECT run adds
// 10 minutes; the total is shown broken into cards, largest denomination
// first, like change-making:
//   Cực phẩm (cuoi) = 30 phút, Khá khẩm (nho) = 20 phút, Phế phẩm (be) = 10 phút
//
// One document per player in the generic key/value store (MongoDB), key
// "wallet:<userId>"; without MongoDB it falls back to data/wallets.json.

const path = require('path');
const fs   = require('fs');

const LOCAL_FILE   = path.join(__dirname, '../data/wallets.json');
const KEY_PREFIX   = 'wallet:';
const MAX_HISTORY  = 300;
const PERFECT_MINUTES = 10;
const BOSSES = ['thunder', 'fire', 'frost', 'mutant'];

// Largest first, so breakdown() is a simple greedy change-making pass.
const TIERS = [
  { key: 'cuoi', minutes: 30, name: 'Cực phẩm' },
  { key: 'nho',  minutes: 20, name: 'Khá khẩm' },
  { key: 'be',   minutes: 10, name: 'Phế phẩm' },
];

let _store = null;
const _cache = new Map();
let _local = null;

function init(store) { _store = store || null; }

function _readLocal() {
  if (_local) return _local;
  try { _local = JSON.parse(fs.readFileSync(LOCAL_FILE, 'utf8')) || {}; }
  catch (e) { _local = {}; }
  return _local;
}

function _writeLocal() {
  try {
    const tmp = LOCAL_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(_local || {}, null, 1), 'utf8');
    fs.renameSync(tmp, LOCAL_FILE);
  } catch (e) {
    console.warn('[examWallet] Local write warning:', e.message);
  }
}

function _emptyWallet() {
  return { minutes: 0, stats: {}, history: [] };
}

function _coerce(wallet) {
  const w = (wallet && typeof wallet === 'object') ? wallet : _emptyWallet();
  w.minutes = Number(w.minutes) || 0;
  w.stats = (w.stats && typeof w.stats === 'object') ? w.stats : {};
  w.history = Array.isArray(w.history) ? w.history : [];
  return w;
}

async function _load(userId) {
  const id = String(userId);
  if (_cache.has(id)) return _cache.get(id);
  let wallet = null;
  if (_store && _store.kvGet) {
    try { wallet = await _store.kvGet(KEY_PREFIX + id); } catch (e) { /* fall back */ }
  }
  if (!wallet) wallet = _readLocal()[id];
  wallet = _coerce(wallet);
  _cache.set(id, wallet);
  return wallet;
}

async function _save(userId, wallet) {
  const id = String(userId);
  _cache.set(id, wallet);
  let saved = false;
  if (_store && _store.kvSet) {
    try { saved = await _store.kvSet(KEY_PREFIX + id, wallet); }
    catch (e) { console.warn('[examWallet] Could not save to the database:', e.message); }
  }
  if (!saved) { _readLocal()[id] = wallet; _writeLocal(); }
}

function _pushHistory(wallet, entry) {
  wallet.history.push({ at: new Date().toISOString(), ...entry });
  while (wallet.history.length > MAX_HISTORY) wallet.history.shift();
}

/** Total minutes broken into cards, largest first (greedy change-making). */
function breakdown(totalMinutes) {
  let rem = Math.max(0, Math.trunc(Number(totalMinutes) || 0));
  const out = {};
  for (const t of TIERS) {
    out[t.key] = Math.floor(rem / t.minutes);
    rem %= t.minutes;
  }
  return out;
}

function _publicWallet(wallet) {
  return { minutes: wallet.minutes, stats: wallet.stats, history: wallet.history, cards: breakdown(wallet.minutes) };
}

async function getWallet(userId) {
  return _publicWallet(await _load(userId));
}

/**
 * Record one finished exam match for a player: bumps plays/wins/perfects for
 * that boss, and on a PERFECT run adds 10 minutes to the wallet.
 * @returns {{ ok, wallet?, gained?, newTier?, error? }}
 */
async function earn(userId, boss, verdict, meta = {}) {
  const b = String(boss || '').toLowerCase();
  if (!userId || !BOSSES.includes(b)) return { ok: false, error: 'userId và boss (thunder|fire|frost|mutant) là bắt buộc' };
  const wallet = await _load(userId);
  wallet.stats[b] = wallet.stats[b] || { plays: 0, wins: 0, perfects: 0 };
  wallet.stats[b].plays++;
  const isWin = verdict === 'VICTORY' || verdict === 'PERFECT';
  if (isWin) wallet.stats[b].wins++;

  let gained = 0;
  let newTier = null;
  if (verdict === 'PERFECT') {
    wallet.stats[b].perfects++;
    const before = breakdown(wallet.minutes);
    gained = PERFECT_MINUTES;
    wallet.minutes += gained;
    const after = breakdown(wallet.minutes);
    if (after.cuoi > before.cuoi) newTier = 'cuoi';
    else if (after.nho > before.nho) newTier = 'nho';
    else if (after.be > before.be) newTier = 'be';
    _pushHistory(wallet, { type: 'earn', minutes: gained, boss: b, balance: wallet.minutes });
  }
  await _save(userId, wallet);
  return { ok: true, wallet: _publicWallet(wallet), gained, newTier };
}

/** Spend one card's worth of minutes (tier: be|nho|cuoi). */
async function use(userId, tierKey) {
  const tier = TIERS.find(t => t.key === tierKey);
  if (!userId || !tier) return { ok: false, error: 'userId và tier (be|nho|cuoi) là bắt buộc' };
  const wallet = await _load(userId);
  if (wallet.minutes < tier.minutes) return { ok: false, error: 'Ví không đủ phút cho loại thẻ này' };
  wallet.minutes -= tier.minutes;
  _pushHistory(wallet, { type: 'use', minutes: tier.minutes, tier: tier.key, balance: wallet.minutes });
  await _save(userId, wallet);
  return { ok: true, wallet: _publicWallet(wallet) };
}

/** Parent adjusts a child's minutes by hand, with a reason (admin page). */
async function adminAdjust(userId, deltaMinutes, reason = '') {
  const delta = Math.trunc(Number(deltaMinutes));
  if (!userId || !delta) return { ok: false, error: 'userId và số phút khác 0 là bắt buộc' };
  const wallet = await _load(userId);
  wallet.minutes = Math.max(0, wallet.minutes + delta);
  _pushHistory(wallet, {
    type: delta > 0 ? 'earn' : 'use',
    minutes: Math.abs(delta),
    reason: String(reason || '').slice(0, 200),
    admin: true,
    balance: wallet.minutes,
  });
  await _save(userId, wallet);
  return { ok: true, wallet: _publicWallet(wallet) };
}

/**
 * Merge guest-session exam rewards into a logged-in user's wallet.
 * Clamps minutes to [0, 200] and merges valid per-boss stats.
 */
async function mergeGuest(userId, { minutes = 0, stats = {} } = {}) {
  if (!userId) return { ok: false, error: 'userId là bắt buộc' };
  const wallet = await _load(userId);
  const addMin = Math.max(0, Math.min(200, Math.trunc(Number(minutes) || 0)));
  let statsChanged = false;
  if (stats && typeof stats === 'object') {
    for (const b of BOSSES) {
      const s = stats[b];
      if (!s || typeof s !== 'object') continue;
      const plays = Math.max(0, Math.min(50, Math.trunc(Number(s.plays) || 0)));
      const wins = Math.max(0, Math.min(plays, Math.trunc(Number(s.wins) || 0)));
      const perfects = Math.max(0, Math.min(wins, Math.trunc(Number(s.perfects) || 0)));
      if (plays > 0 || wins > 0 || perfects > 0) {
        wallet.stats[b] = wallet.stats[b] || { plays: 0, wins: 0, perfects: 0 };
        wallet.stats[b].plays += plays;
        wallet.stats[b].wins += wins;
        wallet.stats[b].perfects += perfects;
        statsChanged = true;
      }
    }
  }
  if (addMin > 0) {
    wallet.minutes += addMin;
    _pushHistory(wallet, {
      type: 'earn',
      minutes: addMin,
      reason: 'Chuyển từ phiên Khách',
      balance: wallet.minutes,
    });
  }
  if (addMin > 0 || statsChanged) {
    await _save(userId, wallet);
  }
  return { ok: true, wallet: _publicWallet(wallet), addedMinutes: addMin };
}

/** Every player's wallet, for the admin page. */
async function allWallets() {
  const out = new Map();
  if (_store && _store.kvList) {
    try {
      for (const { key, value } of await _store.kvList(KEY_PREFIX)) {
        out.set(key.slice(KEY_PREFIX.length), _publicWallet(_coerce(value)));
      }
    } catch (e) { console.warn('[examWallet] Could not list wallets:', e.message); }
  }
  for (const [id, wallet] of Object.entries(_readLocal())) if (!out.has(id)) out.set(id, _publicWallet(_coerce(wallet)));
  for (const [id, wallet] of _cache) out.set(id, _publicWallet(wallet));
  return out;
}

module.exports = { init, getWallet, earn, use, adminAdjust, mergeGuest, allWallets, breakdown, TIERS, BOSSES };
