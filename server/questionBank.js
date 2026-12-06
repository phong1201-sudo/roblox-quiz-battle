// server/questionBank.js
// Question banks, one per element, stored in data/question/{element}.json.
//
// Questions accumulate in numbered batches ("đợt", e.g. one per school chapter):
//   - every upload in "append" mode adds a new batch on top of the existing bank
//   - the admin chooses per element what a battle draws from:
//       scope 'latest' -> only the newest batch   (practise the new chapter)
//       scope 'all'    -> the whole bank          (revision before an exam)
//
// Render's disk is wiped on every restart, so when MongoDB is connected the
// banks and the scope settings are mirrored there and restored on boot.

const path = require('path');
const fs   = require('fs');

const BANK_DIR = path.join(__dirname, '../data/question');
const UNIFIED_BANK_FILE = path.join(__dirname, '../data/question_bank.json');
const SETTINGS_FILE = path.join(__dirname, '../data/question_settings.json');

// 'mutant' = Băng nhân đột biến, the 4th boss (advanced biology); it reuses the frost boss model
const ELEMENTS = ['thunder', 'fire', 'frost', 'mutant'];
const SCOPES = ['all', 'latest'];
const LETTERS = ['A', 'B', 'C', 'D'];

// ── Difficulty configuration ───────────────────────────────────────────────────
const DIFFICULTY_CONFIG = {
  easy:   { count: 20, bossHpMultiplier: 1 },
  medium: { count: 30, bossHpMultiplier: 1 },
  hard:   { count: 50, bossHpMultiplier: 1 },
  dev:    { count:  5, bossHpMultiplier: 1 },  // God Father quick test: 5 questions
};

// Set by hydrate(): the db module, used to mirror changes to MongoDB
let _store = null;

function _persist(key, value) {
  if (!_store || !_store.kvSet) return;
  Promise.resolve(_store.kvSet(key, value))
    .catch(err => console.warn(`[questionBank] Could not save "${key}" to the database:`, err.message));
}

// ── Internal: sync unified question_bank.json on disk ──────────────────────────
function _syncUnifiedBankFile(element, questionsArray) {
  try {
    let current = {};
    if (fs.existsSync(UNIFIED_BANK_FILE)) {
      try { current = JSON.parse(fs.readFileSync(UNIFIED_BANK_FILE, 'utf8')); } catch(e) {}
    }
    current[element] = questionsArray;
    const tmp = UNIFIED_BANK_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(current, null, 2), 'utf8');
    fs.renameSync(tmp, UNIFIED_BANK_FILE);
  } catch (err) {
    console.error('[questionBank] Failed to sync unified bank file:', err.message);
  }
}

// ── Internal: find element file in directory case-insensitively ───────────────
function _findElementFile(dir, element) {
  if (!fs.existsSync(dir)) return null;
  const files = fs.readdirSync(dir);
  const target = `${element.toLowerCase()}.json`;
  const match = files.find(f => f.toLowerCase() === target);
  return match ? path.join(dir, match) : null;
}

// ── Internal: load raw bank from disk ────────────────────────────────────────
function _loadBank(element) {
  const el = (element || '').toLowerCase();
  // 1. Check data/question/ directory
  const file = _findElementFile(BANK_DIR, el);
  if (file && fs.existsSync(file)) {
    try {
      const content = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (Array.isArray(content) && content.length > 0) return content;
    } catch (e) {}
  }

  // 2. Check unified bank file
  if (fs.existsSync(UNIFIED_BANK_FILE)) {
    try {
      const all = JSON.parse(fs.readFileSync(UNIFIED_BANK_FILE, 'utf8'));
      if (Array.isArray(all[el]) && all[el].length > 0) {
        return all[el];
      }
    } catch(e) {}
  }

  return [];
}

// ── Internal: Fisher-Yates shuffle (returns new array) ───────────────────────
function _shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ── Internal: normalise text for dedup comparison ─────────────────────────────
function _norm(str) {
  return String(str || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

// ── Internal: don't put two look-alike questions in one match ─────────────────
// Some pairs differ only by a number or a few words (e.g. "1 cm³" vs "1 kg",
// "Thể tích của vật là" vs "Trọng lượng riêng của vật là") and have different
// answers; in the same match they read as one question with two answers.
const LOOKALIKE = 0.9;
function _bigrams(text) {
  const s = _norm(text);
  const out = new Map();
  for (let i = 0; i < s.length - 1; i++) {
    const g = s.slice(i, i + 2);
    out.set(g, (out.get(g) || 0) + 1);
  }
  return { grams: out, size: Math.max(0, s.length - 1) };
}
function _similarity(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const [g, n] of a.grams) inter += Math.min(n, b.grams.get(g) || 0);
  return (2 * inter) / (a.size + b.size);
}
function _pickDistinct(shuffled, count, textOf = q => q.question || q.text) {
  const picked = [], held = [];
  for (const q of shuffled) {
    if (picked.length >= count) break;
    const g = _bigrams(textOf(q));
    if (q.group && picked.some(p => p.q.group === q.group)) { held.push(q); continue; }
    if (picked.some(p => _similarity(p.g, g) >= LOOKALIKE)) { held.push(q); continue; }
    picked.push({ q, g });
  }
  const out = picked.map(p => p.q);
  // A small bank may need the look-alikes to reach the question count
  for (const q of held) { if (out.length >= count) break; out.push(q); }
  return out;
}

// ── Public: index (0-3) of the correct option, whatever format the item uses ──
// Accepts correctIndex, a numeric answer (0-3) or a letter answer ('A'-'D').
function resolveCorrectIndex(q) {
  const inRange = n => Number.isInteger(n) && n >= 0 && n <= 3;
  if (inRange(q.correctIndex)) return q.correctIndex;
  if (inRange(q.answer)) return q.answer;
  if (typeof q.answer === 'string') {
    const s = q.answer.trim().toUpperCase();
    const letter = LETTERS.indexOf(s);
    if (letter !== -1) return letter;
    if (/^[0-3]$/.test(s)) return Number(s);
  }
  return 0;
}

function _batchOf(q) {
  return Number.isInteger(q.batch) && q.batch > 0 ? q.batch : 1;
}

// ── Internal: one shape for every consumer ────────────────────────────────────
// (the seed files use {question, answer:<index>}, uploads use {text, correctIndex})
function _normalise(q, i) {
  const options = Array.isArray(q.options)
    ? q.options
    : LETTERS.map(k => q.options?.[k] ?? '');
  const correctIndex = resolveCorrectIndex(q);
  const text = q.text || q.question || '';
  return {
    id:           q.id ?? i + 1,
    question:     text,
    text,
    options,
    answer:       correctIndex,
    correctIndex,
    batch:        _batchOf(q),
    batchLabel:   q.batchLabel || '',
    subject:      q.subject || '',
    explanation:  explanationOf(q),
    group:        q.group || '',   // same-knowledge questions: at most one per match
  };
}

// ── Public: the explanation of an item, whatever the field is called ─────────
function explanationOf(q) {
  const text = q && (q.explanation ?? q.giaiThich ?? q.giai_thich ?? q.explain);
  return typeof text === 'string' ? text.trim().slice(0, 600) : '';
}

// ── Settings: which part of the bank a battle draws from ─────────────────────
function _loadSettings() {
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch (e) {}
  return {};
}

function getScope(element) {
  const scope = _loadSettings()[(element || '').toLowerCase()]?.scope;
  return SCOPES.includes(scope) ? scope : 'all';
}

function setScope(element, scope) {
  const el = (element || '').toLowerCase();
  if (!ELEMENTS.includes(el)) throw new Error('element phải là thunder | fire | frost | mutant');
  if (!SCOPES.includes(scope)) throw new Error('scope phải là all | latest');
  const settings = _loadSettings();
  settings[el] = { ...(settings[el] || {}), scope };
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2), 'utf8');
  _persist('question_settings', settings);
  return scope;
}

// ── Public: batches of a bank, oldest first ──────────────────────────────────
function getBatches(element) {
  const byBatch = new Map();
  _loadBank(element).forEach((q) => {
    const b = _batchOf(q);
    const entry = byBatch.get(b) || { batch: b, label: '', count: 0 };
    entry.count++;
    if (!entry.label && q.batchLabel) entry.label = q.batchLabel;
    byBatch.set(b, entry);
  });
  return [...byBatch.values()].sort((a, b) => a.batch - b.batch);
}

// ── Public: everything the admin screens need about one bank ─────────────────
function getOverview(element) {
  const batches = getBatches(element);
  const latest = batches[batches.length - 1] || null;
  return {
    total:       batches.reduce((sum, b) => sum + b.count, 0),
    scope:       getScope(element),
    batches,
    latestBatch: latest ? latest.batch : 0,
    latestCount: latest ? latest.count : 0,
    latestLabel: latest ? latest.label : '',
  };
}

// ── Public: the questions battles may use, per the admin's scope ─────────────
function getPlayableQuestions(element) {
  const bank = _loadBank(element).map(_normalise);
  if (getScope(element) !== 'latest' || bank.length === 0) return bank;
  const latest = Math.max(...bank.map(q => q.batch));
  return bank.filter(q => q.batch === latest);
}

// ── Public: the whole bank (admin explorer) ───────────────────────────────────
function getAllQuestions(element) {
  return _loadBank(element).map(_normalise);
}

// ── Public: find a question by its text in any bank (notebook lookups) ────────
function findByText(text) {
  const key = _norm(text);
  if (!key) return null;
  for (const el of ELEMENTS) {
    const q = _loadBank(el).find(item => _norm(item.text || item.question) === key);
    if (q) return { element: el, subject: q.subject || '', explanation: explanationOf(q) };
  }
  return null;
}

// ── Public: get question count for a bank ────────────────────────────────────
function getBankSize(element) {
  return _loadBank(element).length;
}

// ── Public: sample N questions & shuffle their options ───────────────────────
// Returns array of { question, options:[A,B,C,D], correctIndex, answer } —
// the same shape roomManager.setQuestions() already stores.
function _formatSample(q, qIdx) {
  const tagged = q.options.map((text, i) => ({ text, isCorrect: i === q.correctIndex }));
  const shuffledOpts = _shuffle(tagged);
  const newCorrectIndex = shuffledOpts.findIndex(o => o.isCorrect);
  return {
    id:           q.id ?? qIdx + 1,
    question:     q.question,
    options:      shuffledOpts.map(o => o.text),
    correctIndex: newCorrectIndex,
    answer:       LETTERS[newCorrectIndex] || 'A',
    subject:      q.subject,
    explanation:  q.explanation,
  };
}

/**
 * Multiplayer: one question set PER player, with no question shared between
 * the sets while the bank is big enough (k × count). When it isn't, each set
 * still has `count` distinct questions and only the shortfall is borrowed.
 */
function sampleQuestionSets(element, difficulty, k = 2) {
  const cfg  = DIFFICULTY_CONFIG[difficulty] || DIFFICULTY_CONFIG.medium;
  const pool = getPlayableQuestions(element);
  if (pool.length === 0 || k < 1) return [];
  const per    = Math.min(cfg.count, pool.length);
  const picked = _pickDistinct(_shuffle(pool), Math.min(per * k, pool.length));
  const share  = Math.min(per, Math.floor(picked.length / k));
  const sets = [];
  for (let i = 0; i < k; i++) {
    const own = picked.slice(i * share, (i + 1) * share);
    if (own.length < per) {
      const taken = new Set(own);
      // borrow first from questions no set uses, then from the other sets
      const unused = _shuffle(pool.filter(q => !picked.includes(q)));
      const others = _shuffle(picked.filter(q => !taken.has(q)));
      for (const q of [...unused, ...others]) {
        if (own.length >= per) break;
        if (!taken.has(q)) { own.push(q); taken.add(q); }
      }
    }
    sets.push(_shuffle(own).map(_formatSample));
  }
  return sets;
}

function sampleQuestions(element, difficulty) {
  const cfg  = DIFFICULTY_CONFIG[difficulty] || DIFFICULTY_CONFIG.medium;
  const pool = getPlayableQuestions(element);
  if (pool.length === 0) return [];   // caller falls back to demo questions

  // Sample up to cfg.count from the pool (without replacement)
  const selected = _pickDistinct(_shuffle(pool), Math.min(cfg.count, pool.length));

  // For each question, shuffle its options & update correctIndex
  return selected.map((q, qIdx) => {
    const tagged = q.options.map((text, i) => ({ text, isCorrect: i === q.correctIndex }));
    const shuffledOpts = _shuffle(tagged);
    const newCorrectIndex = shuffledOpts.findIndex(o => o.isCorrect);
    return {
      id:           q.id ?? qIdx + 1,
      question:     q.question,
      options:      shuffledOpts.map(o => o.text),
      correctIndex: newCorrectIndex,
      answer:       LETTERS[newCorrectIndex] || 'A',
      subject:      q.subject,
      explanation:  q.explanation,
    };
  });
}

// ── Internal: save to data/question directory ────────────────────────────────
function _saveToDirs(element, questionsArray) {
  const el = (element || '').toLowerCase();
  if (!fs.existsSync(BANK_DIR)) fs.mkdirSync(BANK_DIR, { recursive: true });
  const existingFile = _findElementFile(BANK_DIR, el);
  const targetFile = existingFile || path.join(BANK_DIR, `${el}.json`);
  const tmp = targetFile + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(questionsArray, null, 2), 'utf8');
  fs.renameSync(tmp, targetFile);

  // Also ensure capitalized version exists if applicable (e.g. Fire.json, Frost.json)
  const capName = el.charAt(0).toUpperCase() + el.slice(1) + '.json';
  const capPath = path.join(BANK_DIR, capName);
  if (capPath !== targetFile) {
    try { fs.writeFileSync(capPath, JSON.stringify(questionsArray, null, 2), 'utf8'); } catch (e) {}
  }
}

function _save(element, questionsArray) {
  const el = (element || '').toLowerCase();
  _saveToDirs(el, questionsArray);
  _syncUnifiedBankFile(el, questionsArray);
  _persist(`questions:${el}`, questionsArray);
}

// ── Public: replace a bank atomically (everything becomes batch 1) ───────────
function replaceBank(element, questionsArray, label = '') {
  const numbered = questionsArray.map((q, i) => ({ ...q, id: i + 1, batch: 1, batchLabel: label || '' }));
  _save(element, numbered);
  return numbered.length;
}

// ── Public: add questions as a NEW batch (skip duplicates by normalised text) ─
function appendBank(element, newQuestions, label = '') {
  const existing = _loadBank(element).map(q => ({ ...q, batch: _batchOf(q) }));
  const seen = new Set(existing.map(q => _norm(q.text || q.question)));
  const toAdd = [];
  newQuestions.forEach((q) => {
    const key = _norm(q.text || q.question);
    if (!key || seen.has(key)) return;
    seen.add(key);
    toAdd.push(q);
  });

  const batch = existing.reduce((max, q) => Math.max(max, q.batch), 0) + 1;
  const merged = [
    ...existing,
    ...toAdd.map(q => ({ ...q, batch, batchLabel: label || '' })),
  ].map((q, i) => ({ ...q, id: i + 1 }));

  if (toAdd.length > 0) _save(element, merged);
  return {
    total:   merged.length,
    added:   toAdd.length,
    skipped: newQuestions.length - toAdd.length,
    batch:   toAdd.length > 0 ? batch : null,
  };
}

// ── Public: clear a bank completely ──────────────────────────────────────────
function clearBank(element) {
  _save(element, []);
}

// ── Public: get active questions directly from permanent bank ────────────────
function getActiveQuestionBank(element) {
  if (element) return _loadBank(element);
  return {
    thunder: _loadBank('thunder'),
    fire: _loadBank('fire'),
    frost: _loadBank('frost'),
    mutant: _loadBank('mutant'),
  };
}

// ── Public: restore banks & settings saved in MongoDB (call once at boot) ────
// Uploaded questions live on Render's ephemeral disk; without this they would
// fall back to the files shipped in the repository after every restart.
//
// Exception: when data/question/seed.json carries a version the database has
// not seen yet, the question files shipped in the repository win — they are
// written to the database (replacing the old banks) and scopes reset to 'all'.
// Bump that version whenever a new official question set is committed.
const SEED_FILE = path.join(BANK_DIR, 'seed.json');

function _repoSeedVersion() {
  try { return JSON.parse(fs.readFileSync(SEED_FILE, 'utf8')).version || null; }
  catch (e) { return null; }
}

function _repoSeedMode() {
  try { return JSON.parse(fs.readFileSync(SEED_FILE, 'utf8')).mode || 'replace'; }
  catch (e) { return 'replace'; }
}

// Optional "elements": ["fire"] in seed.json limits the install to those
// banks; the others keep whatever the database holds (admin uploads included).
function _repoSeedElements() {
  try {
    const list = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8')).elements;
    if (Array.isArray(list) && list.length) return list.map(e => String(e).toLowerCase()).filter(e => ELEMENTS.includes(e));
  } catch (e) {}
  return ELEMENTS.slice();
}

// Explanations and subjects added to the repository files later are copied
// onto the matching questions (same text) of a bank restored from MongoDB,
// without touching anything the admin uploaded. Returns how many were filled.
function _fillFromRepo(bank, repoBank) {
  const byText = new Map(repoBank.map(q => [_norm(q.text || q.question), q]));
  let added = 0;
  bank.forEach((q) => {
    const src = byText.get(_norm(q.text || q.question));
    if (!src) return;
    if (!explanationOf(q) && explanationOf(src)) { q.explanation = explanationOf(src); added++; }
    if (!q.subject && src.subject) q.subject = src.subject;
  });
  return added;
}

async function hydrate(store) {
  _store = store;
  if (!store || !store.kvGet) return;
  try {
    const repoSeed = _repoSeedVersion();
    let installed = [];
    // "mode": "append" — add the repository's NEW questions (by text) to the
    // banks in the database, keeping everything already there (admin uploads).
    if (repoSeed && _repoSeedMode() === 'append' && (await store.kvGet('question_seed')) !== repoSeed) {
      for (const el of _repoSeedElements()) {
        const repoBank = _loadBank(el);
        const saved = await store.kvGet(`questions:${el}`);
        if (!Array.isArray(saved)) { await store.kvSet(`questions:${el}`, repoBank); continue; }
        const have = new Set(saved.map(q => _norm(q.text || q.question)));
        let nextId = saved.reduce((m, q) => Math.max(m, Number(q.id) || 0), 0);
        const fresh = repoBank.filter(q => !have.has(_norm(q.text || q.question)))
          .map(q => ({ ...q, id: ++nextId }));
        if (fresh.length) await store.kvSet(`questions:${el}`, saved.concat(fresh));
        console.log(`[questionBank] Seed "${repoSeed}": +${fresh.length} new "${el}" questions appended.`);
      }
      await store.kvSet('question_seed', repoSeed);
    }
    if (repoSeed && (await store.kvGet('question_seed')) !== repoSeed) {
      installed = _repoSeedElements();
      for (const el of installed) await store.kvSet(`questions:${el}`, _loadBank(el));
      const prev = (await store.kvGet('question_settings')) || {};
      const settings = (installed.length === ELEMENTS.length) ? {} : { ...prev };
      installed.forEach(el => { settings[el] = { scope: 'all' }; });
      fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2), 'utf8');
      await store.kvSet('question_settings', settings);
      await store.kvSet('question_seed', repoSeed);
      console.log(`[questionBank] Installed question set "${repoSeed}" (${installed.join(', ')}) from the repository.`);
      if (installed.length === ELEMENTS.length) return;
    }
    for (const el of ELEMENTS) {
      if (installed.includes(el)) continue;
      const repoBank = _loadBank(el);   // the files shipped in the repository
      const saved = await store.kvGet(`questions:${el}`);
      if (Array.isArray(saved)) {
        const added = _fillFromRepo(saved, repoBank);
        _saveToDirs(el, saved);
        _syncUnifiedBankFile(el, saved);
        if (added > 0) await store.kvSet(`questions:${el}`, saved);
        console.log(`[questionBank] Restored ${saved.length} "${el}" questions from the database` +
          (added ? ` (+${added} explanations from the repository).` : '.'));
      }
    }
    if (installed.length) return;   // settings already written above
    const settings = await store.kvGet('question_settings');
    if (settings && typeof settings === 'object') {
      fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2), 'utf8');
    }
  } catch (err) {
    console.warn('[questionBank] Could not restore banks from the database:', err.message);
  }
}

// ── Exam mode (Luyện thi): separate 50-question banks per boss ───────────────
// Lives in data/exam/{boss}.json + data/exam/index.json, mirrored to MongoDB
// under its own key namespace ("exam:<boss>", "exam_seed") so it never shares
// storage with the practice banks above. Reinstalled from the repository
// whenever index.json's "version" field changes, same idea as seed.json.
const EXAM_DIR = path.join(__dirname, '../data/exam');
const EXAM_INDEX_FILE = path.join(EXAM_DIR, 'index.json');
const EXAM_BOSSES = ['thunder', 'fire', 'frost', 'mutant'];
const _examBanks = { thunder: [], fire: [], frost: [], mutant: [] };

function _loadExamIndexFile() {
  try {
    const parsed = JSON.parse(fs.readFileSync(EXAM_INDEX_FILE, 'utf8'));
    return (parsed && typeof parsed === 'object') ? parsed : null;
  } catch (e) { return null; }
}

function _loadExamRepoBank(boss) {
  try {
    const content = JSON.parse(fs.readFileSync(path.join(EXAM_DIR, `${boss}.json`), 'utf8'));
    return Array.isArray(content) ? content : [];
  } catch (e) { return []; }
}

// Same normalisation as _normalise(), plus the exam-only `image` field.
function _normaliseExam(q, i) {
  const n = _normalise(q, i);
  n.image = typeof q.image === 'string' ? q.image : '';
  return n;
}

// ── Public: index.json (title, version, the 4 sets) ─────────────────────────
function getExamIndex() {
  const idx = _loadExamIndexFile();
  return idx ? { title: idx.title || '', version: idx.version || '', sets: idx.sets || [] } : null;
}

// ── Public: how many questions a boss's exam bank currently has ─────────────
function getExamBankSize(boss) {
  const b = (boss || '').toLowerCase();
  const bank = (_examBanks[b] && _examBanks[b].length) ? _examBanks[b] : _loadExamRepoBank(b);
  return bank.length;
}

// ── Public: the full 50, question order and each question's options shuffled ─
function getExamQuestions(boss) {
  const b = (boss || '').toLowerCase();
  if (!EXAM_BOSSES.includes(b)) return [];
  const raw = (_examBanks[b] && _examBanks[b].length) ? _examBanks[b] : _loadExamRepoBank(b);
  const shuffled = _shuffle(raw.map(_normaliseExam));
  return shuffled.map((q, qIdx) => {
    const tagged = q.options.map((text, i) => ({ text, isCorrect: i === q.correctIndex }));
    const shuffledOpts = _shuffle(tagged);
    const newCorrectIndex = shuffledOpts.findIndex(o => o.isCorrect);
    return {
      id:           q.id ?? qIdx + 1,
      question:     q.question,
      options:      shuffledOpts.map(o => o.text),
      correctIndex: newCorrectIndex,
      answer:       LETTERS[newCorrectIndex] || 'A',
      subject:      q.subject,
      explanation:  q.explanation,
      image:        q.image || '',
    };
  });
}

// ── Public: admin upload replaces one boss's 50 questions outright ──────────
function replaceExamBank(boss, questionsArray) {
  const b = (boss || '').toLowerCase();
  if (!EXAM_BOSSES.includes(b)) throw new Error('boss phải là thunder | fire | frost | mutant');
  const numbered = questionsArray.map((q, i) => ({ ...q, id: i + 1 }));
  _examBanks[b] = numbered;
  _persist(`exam:${b}`, numbered);
  try {
    const tmp = path.join(EXAM_DIR, `${b}.json.tmp`);
    fs.writeFileSync(tmp, JSON.stringify(numbered, null, 2), 'utf8');
    fs.renameSync(tmp, path.join(EXAM_DIR, `${b}.json`));
  } catch (err) {
    console.error('[questionBank] Failed to write exam bank file:', err.message);
  }
  return numbered.length;
}

// ── Public: restore exam banks from MongoDB (call once at boot, alongside hydrate) ─
async function hydrateExam(store) {
  _store = _store || store;
  if (!store || !store.kvGet) {
    EXAM_BOSSES.forEach(b => { _examBanks[b] = _loadExamRepoBank(b); });
    return;
  }
  try {
    const idx = _loadExamIndexFile();
    const repoVersion = idx && idx.version;
    if (repoVersion && (await store.kvGet('exam_seed')) !== repoVersion) {
      for (const b of EXAM_BOSSES) {
        const bank = _loadExamRepoBank(b);
        _examBanks[b] = bank;
        await store.kvSet(`exam:${b}`, bank);
      }
      await store.kvSet('exam_seed', repoVersion);
      console.log(`[questionBank] Installed exam set "${repoVersion}" from the repository.`);
      return;
    }
    for (const b of EXAM_BOSSES) {
      const saved = await store.kvGet(`exam:${b}`);
      _examBanks[b] = (Array.isArray(saved) && saved.length) ? saved : _loadExamRepoBank(b);
    }
  } catch (err) {
    console.warn('[questionBank] Could not restore exam banks from the database:', err.message);
    EXAM_BOSSES.forEach(b => { _examBanks[b] = _loadExamRepoBank(b); });
  }
}

module.exports = {
  sampleQuestions,
  sampleQuestionSets,
  getBankSize,
  getBatches,
  getOverview,
  getScope,
  setScope,
  getPlayableQuestions,
  getAllQuestions,
  resolveCorrectIndex,
  explanationOf,
  findByText,
  replaceBank,
  appendBank,
  clearBank,
  getActiveQuestionBank,
  hydrate,
  ELEMENTS,
  DIFFICULTY_CONFIG,
  getExamIndex,
  getExamBankSize,
  getExamQuestions,
  replaceExamBank,
  hydrateExam,
  EXAM_BOSSES
};
