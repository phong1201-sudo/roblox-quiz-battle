// server/cards.js
// "Lá bài trùm" — reward cards won by beating Băng nhân đột biến (the special
// boss) with a PERFECT run. Each card is worth phone time the child can claim
// from their parents:
//   easy   → Lá bài Trùm bé   (10 phút)
//   medium → Lá bài Trùm nhỡ  (20 phút)
//   hard   → Lá bài Trùm cuối (30 phút)
//
// A card is "unused" until the child shows it to a parent and presses "Dùng"
// (use); used cards stay in the collection as history.
//
// One document per player in the generic key/value store (MongoDB), key
// "cards:<userId>"; without MongoDB it falls back to data/cards.json.

const path   = require('path');
const fs     = require('fs');
const crypto = require('crypto');

const LOCAL_FILE = path.join(__dirname, '../data/cards.json');
const KEY_PREFIX = 'cards:';
const MAX_CARDS  = 300;

const CARD_TYPES = {
  easy:   { tier: 'be',   name: 'Lá bài Trùm bé',   minutes: 10, note: "Con đạt được giải thưởng phế phẩm: +10' chơi, bỏ qua sự gào thét của quái vật mẹ" },
  medium: { tier: 'nho',  name: 'Lá bài Trùm nhỡ',  minutes: 20, note: "Con đạt giải thưởng khá khẩm +20' chơi, bỏ qua sự gào thét của quái vật mẹ" },
  hard:   { tier: 'cuoi', name: 'Lá bài Trùm cuối', minutes: 30, note: "Con đạt được giải thưởng cực phẩm +30' chơi, bỏ qua sự gào thét của quái vật mẹ" },
};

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
    console.warn('[cards] Local write warning:', e.message);
  }
}

async function _load(userId) {
  const id = String(userId);
  if (_cache.has(id)) return _cache.get(id);
  let cards = null;
  if (_store && _store.kvGet) {
    try { cards = await _store.kvGet(KEY_PREFIX + id); } catch (e) { /* fall back */ }
  }
  if (!Array.isArray(cards)) cards = _readLocal()[id];
  if (!Array.isArray(cards)) cards = [];
  _cache.set(id, cards);
  return cards;
}

async function _save(userId, cards) {
  const id = String(userId);
  _cache.set(id, cards);
  let saved = false;
  if (_store && _store.kvSet) {
    try { saved = await _store.kvSet(KEY_PREFIX + id, cards); }
    catch (e) { console.warn('[cards] Could not save to the database:', e.message); }
  }
  if (!saved) { _readLocal()[id] = cards; _writeLocal(); }
}

/**
 * Give a player the card for a PERFECT run at this difficulty.
 * @returns {{ ok, card? , error? }}
 */
async function grant(userId, difficulty, meta = {}) {
  const type = CARD_TYPES[difficulty];
  if (!userId || !type) return { ok: false, error: 'userId and difficulty (easy|medium|hard) required' };
  const cards = await _load(userId);
  const card = {
    id: crypto.randomBytes(6).toString('hex'),
    difficulty,
    tier: type.tier,
    name: type.name,
    minutes: type.minutes,
    note: type.note,
    questions: Number(meta.questions) || 0,
    mode: String(meta.mode || 'solo').slice(0, 20),
    wonAt: new Date().toISOString(),
    usedAt: null,
  };
  cards.push(card);
  // Keep the newest cards; used ones are dropped first when the list is full
  while (cards.length > MAX_CARDS) {
    const i = cards.findIndex(c => c.usedAt);
    cards.splice(i >= 0 ? i : 0, 1);
  }
  await _save(userId, cards);
  return { ok: true, card };
}

/** Mark a card as used (the phone time was claimed). */
async function use(userId, cardId) {
  const cards = await _load(userId);
  const card = cards.find(c => c.id === String(cardId));
  if (!card) return { ok: false, error: 'card not found' };
  if (card.usedAt) return { ok: false, error: 'card already used', card };
  card.usedAt = new Date().toISOString();
  await _save(userId, cards);
  return { ok: true, card };
}

/** A player's cards, unused first (newest first), then used ones. */
async function list(userId) {
  const cards = await _load(userId);
  const newest = (a, b) => String(b.wonAt).localeCompare(String(a.wonAt));
  return [
    ...cards.filter(c => !c.usedAt).sort(newest),
    ...cards.filter(c => c.usedAt).sort((a, b) => String(b.usedAt).localeCompare(String(a.usedAt))),
  ];
}

/** Every player's cards, for the admin page. */
async function allCards() {
  const out = new Map();
  if (_store && _store.kvList) {
    try {
      for (const { key, value } of await _store.kvList(KEY_PREFIX)) {
        if (Array.isArray(value)) out.set(key.slice(KEY_PREFIX.length), value);
      }
    } catch (e) { console.warn('[cards] Could not list cards:', e.message); }
  }
  for (const [id, cards] of Object.entries(_readLocal())) if (!out.has(id)) out.set(id, cards);
  for (const [id, cards] of _cache) out.set(id, cards);
  return out;
}

module.exports = { init, grant, use, list, allCards, CARD_TYPES };
