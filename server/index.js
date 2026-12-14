const express = require('express');
const http    = require('http');
const { Server } = require('socket.io');
const path    = require('path');
const multer  = require('multer');
const fs      = require('fs');
const crypto  = require('crypto');

// Last line of defence: one bad timer callback or a failed MongoDB write must not
// take the whole server (every room) down — Render reported "Exited with status 1"
// in the middle of matches. Log it and keep serving.
// Reconnect grace timers live HERE, never on the player object: a Node Timeout
// has circular references and player objects are sent to clients, which made
// socket.io's hasBinary() recurse until "Maximum call stack size exceeded".
const _dropTimers = new Map();   // socketId -> Timeout

process.on('uncaughtException', (err) => {
  console.error('[FATAL-CAUGHT] uncaughtException:', err && err.stack || err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[FATAL-CAUGHT] unhandledRejection:', reason && reason.stack || reason);
});

const roomManager    = require('./roomManager');
const questionParser = require('./questionParser');
const db             = require('./db');
const questionBank   = require('./questionBank');
const notebook       = require('./notebook');
const cards          = require('./cards');
const examWallet     = require('./examWallet');

const app    = express();
const server = http.createServer(app);
const io     = new Server(server);
const PORT   = process.env.PORT || 3000;

// ── Static / middleware ───────────────────────────────────────────────────────
const publicDir = path.resolve(__dirname, '../public');
const staticOptions = {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.glb')) {
      res.setHeader('Content-Type', 'model/gltf-binary');
    } else if (filePath.endsWith('.gltf')) {
      res.setHeader('Content-Type', 'model/gltf+json');
    }
  }
};

app.use('/assets', express.static(path.join(publicDir, 'assets'), staticOptions));
app.use('/assets/character', express.static(path.join(publicDir, 'assets/character'), staticOptions));
app.use('/assets/boss', express.static(path.join(publicDir, 'assets/boss'), staticOptions));
app.use('/assets/Boss', express.static(path.join(publicDir, 'assets/boss'), staticOptions));
app.use(express.static(publicDir, staticOptions));

// Hold API requests until the user database is ready. On a cold start the server
// accepts connections before MongoDB is connected; answering then would report
// existing accounts as missing and force players to register again.
// The question banks uploaded by the admin are restored from MongoDB as well.
const appReady = db.ready
  .then(() => notebook.init(db))
  .then(() => cards.init(db))
  .then(() => examWallet.init(db))
  .then(() => questionBank.hydrate(db))
  .then(() => questionBank.hydrateExam(db))
  .catch(err => console.error('[boot] startup restore failed:', err));
app.use('/api', (req, res, next) => { appReady.then(() => next()); });

// Direct diagnostic route to verify disk contents on Render / server
app.get('/api/debug-assets', (req, res) => {
  const charDir = path.join(publicDir, 'assets/character');
  const bossDir = path.join(publicDir, 'assets/boss');
  res.json({
    publicDir,
    characterFiles: fs.existsSync(charDir) ? fs.readdirSync(charDir) : 'DIR_NOT_FOUND',
    bossFiles: fs.existsSync(bossDir) ? fs.readdirSync(bossDir) : 'DIR_NOT_FOUND'
  });
});
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// ── Alias: serve kid drawing as a clean /assets/characters/fireblade.png URL ──
app.get('/assets/characters/fireblade.png', (req, res) => {
  const src = path.join(__dirname, '../public/assets/characters/fireblade(cho game)_0.jpg');
  if (fs.existsSync(src)) {
    res.setHeader('Content-Type', 'image/jpeg');
    res.sendFile(src);
  } else {
    res.status(404).end();
  }
});

// ── Admin: character image upload (thunder.png / fire.png / frost.png) ────────
const charImgStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = path.join(__dirname, '../public/assets/characters');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const element = (req.body?.element || req.query?.element || 'unknown').toLowerCase();
    const ext     = /\.(png|jpg|jpeg|gif|webp)$/i.test(file.originalname) ? file.originalname.match(/\.[^.]+$/)[0] : '.png';
    cb(null, `${element}${ext}`);
  },
});
const charImgUpload = multer({
  storage: charImgStorage,
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('Only image files accepted'));
  },
});

app.post('/api/admin/character/upload', charImgUpload.single('image'), (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No image uploaded' });
    const element = (req.body?.element || '').toLowerCase();
    if (!['thunder', 'fire', 'frost'].includes(element))
      return res.status(400).json({ error: 'Invalid element' });
    const ext = path.extname(req.file.filename);
    res.json({ ok: true, url: `/assets/characters/${element}${ext}`, element, filename: req.file.filename });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/admin/character/list', (req, res) => {
  const dir = path.join(__dirname, '../public/assets/characters');
  const result = {};
  for (const el of ['thunder', 'fire', 'frost']) {
    const found = ['.png', '.jpg', '.jpeg'].map(ext => path.join(dir, `${el}${ext}`)).find(f => fs.existsSync(f));
    result[el] = found ? `/assets/characters/${path.basename(found)}` : null;
  }
  res.json(result);
});

// ── Admin: dual art upload — body + weapon per element (Persistent Overwrite) ─
// POST /api/admin/art/upload  { element, type:'body'|'weapon', image }
// ALWAYS saves and overwrites directly to public/assets/characters/${element}_${type}.png
// Also accepts .glb / .gltf files and routes them to public/assets/models/
const artUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const isModelExt = /\.(glb|gltf)$/i.test(file.originalname);
    if (file.mimetype.startsWith('image/') || isModelExt || ['model/gltf-binary', 'model/gltf+json', 'application/octet-stream'].includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Chỉ chấp nhận file ảnh hoặc mô hình 3D (.glb, .gltf)'));
    }
  },
});

app.post('/api/admin/art/upload', artUpload.single('image'), (req, res) => {
  try {
    const file = req.file;
    if (!file) return res.status(400).json({ success: false, error: 'No file uploaded' });
    const element = (req.body?.element || req.query?.element || '').toLowerCase();
    const rawType = (req.body?.type    || req.query?.type    || '').toLowerCase();
    if (!['thunder', 'fire', 'frost', 'default'].includes(element))
      return res.status(400).json({ success: false, error: 'Invalid element' });
    if (!['body', 'character', 'weapon'].includes(rawType))
      return res.status(400).json({ success: false, error: 'Invalid type (must be body, character, or weapon)' });

    const isModel = /\.(glb|gltf)$/i.test(file.originalname) || ['model/gltf-binary', 'model/gltf+json'].includes(file.mimetype);
    if (isModel) {
      const ext = path.extname(file.originalname).toLowerCase() || '.glb';
      const modelType = (rawType === 'weapon') ? 'weapon' : 'character';
      const modelsDir = path.join(__dirname, '../public/assets/models');
      if (!fs.existsSync(modelsDir)) fs.mkdirSync(modelsDir, { recursive: true });
      const targetPath = path.join(modelsDir, `${element}_${modelType}${ext}`);
      fs.writeFileSync(targetPath, file.buffer);
      const url = `/assets/models/${element}_${modelType}${ext}?t=${Date.now()}`;
      console.log(`[model] Saved 3D model: ${targetPath}`);
      return res.json({ success: true, url, element, type: modelType, is3DModel: true });
    }

    const type = rawType === 'character' ? 'body' : rawType;
    const dir = path.join(__dirname, '../public/assets/characters');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    // Always overwrite exact filename: ${element}_${type}.png
    const targetPath = path.join(dir, `${element}_${type}.png`);
    fs.writeFileSync(targetPath, file.buffer);

    const url = `/assets/characters/${element}_${type}.png?t=${Date.now()}`;
    console.log(`[art] Saved & overwritten: ${targetPath}`);
    res.json({ success: true, url, element, type, is3DModel: false });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

// ── Admin: Dedicated 3D GLB/GLTF Model Upload ────────────────────────────────
// POST /api/admin/models/upload and /api/admin/model/upload { element, type:'character'|'weapon', model/file }
const modelUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB
  fileFilter: (req, file, cb) => {
    const isModel = /\.(glb|gltf)$/i.test(file.originalname) ||
      ['model/gltf-binary', 'model/gltf+json', 'application/octet-stream', 'application/json'].includes(file.mimetype);
    if (isModel) cb(null, true);
    else cb(new Error('Chỉ chấp nhận file định dạng .glb hoặc .gltf'));
  },
});

const handleModelUpload = (req, res) => {
  modelUpload.any()(req, res, (err) => {
    if (err) return res.status(400).json({ success: false, error: err.message });
    try {
      const file = req.files?.[0];
      if (!file) return res.status(400).json({ success: false, error: 'Chưa chọn file mô hình 3D (.glb / .gltf)' });
      const element = (req.body?.element || req.query?.element || '').toLowerCase();
      let type      = (req.body?.type    || req.query?.type    || '').toLowerCase();
      if (!['thunder', 'fire', 'frost', 'default'].includes(element))
        return res.status(400).json({ success: false, error: 'Invalid element' });
      if (type === 'body') type = 'character';
      if (!['character', 'weapon'].includes(type))
        return res.status(400).json({ success: false, error: 'Type phải là character hoặc weapon' });

      const modelsDir = path.join(__dirname, '../public/assets/models');
      if (!fs.existsSync(modelsDir)) fs.mkdirSync(modelsDir, { recursive: true });

      const ext = path.extname(file.originalname).toLowerCase() || '.glb';
      const targetFilename = `${element}_${type}${ext}`;
      const targetPath = path.join(modelsDir, targetFilename);
      fs.writeFileSync(targetPath, file.buffer);

      const url = `/assets/models/${targetFilename}?t=${Date.now()}`;
      console.log(`[model] Saved 3D model: ${targetPath}`);
      res.json({ success: true, url, element, type, filename: targetFilename });
    } catch (e) {
      res.status(500).json({ success: false, error: e.message });
    }
  });
};

app.post('/api/admin/model/upload', handleModelUpload);
app.post('/api/admin/models/upload', handleModelUpload);

// GET /api/admin/model/status & /api/admin/models/status: checks 3D models on disk
const handleModelStatus = (req, res) => {
  const dir = path.join(__dirname, '../public/assets/models');
  const result = {};
  for (const el of ['default', 'thunder', 'fire', 'frost']) {
    result[el] = {
      character: ['.glb', '.gltf'].some(ext => fs.existsSync(path.join(dir, `${el}_character${ext}`))),
      weapon:    ['.glb', '.gltf'].some(ext => fs.existsSync(path.join(dir, `${el}_weapon${ext}`))),
    };
  }
  res.json(result);
};

app.get('/api/admin/model/status', handleModelStatus);
app.get('/api/admin/models/status', handleModelStatus);

// GET /api/admin/model/list & /api/admin/models/list: returns URLs for existing 3D models
const handleModelList = (req, res) => {
  const dir = path.join(__dirname, '../public/assets/models');
  const result = {};
  for (const el of ['default', 'thunder', 'fire', 'frost']) {
    const charExt = ['.glb', '.gltf'].find(ext => fs.existsSync(path.join(dir, `${el}_character${ext}`)));
    const weapExt = ['.glb', '.gltf'].find(ext => fs.existsSync(path.join(dir, `${el}_weapon${ext}`)));
    result[el] = {
      character: charExt ? `/assets/models/${el}_character${charExt}` : null,
      weapon:    weapExt ? `/assets/models/${el}_weapon${weapExt}` : null,
    };
  }
  res.json(result);
};

app.get('/api/admin/model/list', handleModelList);
app.get('/api/admin/models/list', handleModelList);

// ── Admin: 3D Elemental Boss Upload (boss_thunder, boss_fire, boss_frost) ───
// POST /api/admin/boss/upload { element: 'thunder'|'fire'|'frost', file }
const bossUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB
  fileFilter: (req, file, cb) => {
    const isModel = /\.(glb|gltf|png|jpg|jpeg|webp)$/i.test(file.originalname) ||
      file.mimetype.startsWith('image/') ||
      ['model/gltf-binary', 'model/gltf+json', 'application/octet-stream', 'application/json'].includes(file.mimetype);
    if (isModel) cb(null, true);
    else cb(new Error('Chỉ chấp nhận file định dạng 3D (.glb, .gltf) hoặc ảnh (.png, .jpg, .webp)'));
  },
});

app.post('/api/admin/boss/upload', (req, res) => {
  bossUpload.any()(req, res, (err) => {
    if (err) return res.status(400).json({ success: false, error: err.message });
    try {
      const file = req.files?.[0];
      if (!file) return res.status(400).json({ success: false, error: 'Chưa chọn file mô hình Boss' });
      const element = (req.body?.element || req.query?.element || '').toLowerCase();
      if (!['thunder', 'fire', 'frost'].includes(element))
        return res.status(400).json({ success: false, error: 'Hệ không hợp lệ (phải là thunder, fire hoặc frost)' });

      const charDir = path.join(__dirname, '../public/assets/character');
      if (!fs.existsSync(charDir)) fs.mkdirSync(charDir, { recursive: true });

      const modelsDir = path.join(__dirname, '../public/assets/models');
      if (!fs.existsSync(modelsDir)) fs.mkdirSync(modelsDir, { recursive: true });

      const ext = path.extname(file.originalname).toLowerCase() || '.glb';
      const targetFilename = `boss_${element}${ext}`;
      const charPath = path.join(charDir, targetFilename);
      const modelPath = path.join(modelsDir, targetFilename);

      // Overwrite file permanently in public/assets/character/
      fs.writeFileSync(charPath, file.buffer);
      // Mirror to modelsDir for fallback
      fs.writeFileSync(modelPath, file.buffer);

      const url = `/assets/character/${targetFilename}?t=${Date.now()}`;
      console.log(`[boss-model] Saved Boss asset permanently to: ${charPath}`);
      res.json({
        success: true,
        message: `Đã cập nhật mô hình Boss ${element}`,
        filePath: charPath,
        url,
        element,
        filename: targetFilename
      });
    } catch (e) {
      res.status(500).json({ success: false, error: e.message });
    }
  });
});

app.get('/api/admin/boss/status', (req, res) => {
  const charDir = path.join(__dirname, '../public/assets/character');
  const modelsDir = path.join(__dirname, '../public/assets/models');
  const result = {};
  for (const el of ['thunder', 'fire', 'frost']) {
    const glbCharExt = ['.glb', '.gltf'].find(ext => fs.existsSync(path.join(charDir, `boss_${el}${ext}`)));
    const glbModelExt = ['.glb', '.gltf'].find(ext => fs.existsSync(path.join(modelsDir, `boss_${el}${ext}`)));
    const imgCharExt = ['.png', '.jpg', '.jpeg', '.webp'].find(ext => fs.existsSync(path.join(charDir, `boss_${el}${ext}`)));

    if (glbCharExt) {
      result[el] = { exists: true, type: '3d', ext: glbCharExt, url: `/assets/character/boss_${el}${glbCharExt}` };
    } else if (glbModelExt) {
      result[el] = { exists: true, type: '3d', ext: glbModelExt, url: `/assets/models/boss_${el}${glbModelExt}` };
    } else if (imgCharExt) {
      result[el] = { exists: true, type: 'image', ext: imgCharExt, url: `/assets/character/boss_${el}${imgCharExt}` };
    } else {
      result[el] = { exists: false, type: null, ext: null, url: null };
    }
  }
  res.json(result);
});

// GET /api/admin/art/status: checks physical existence on disk
app.get('/api/admin/art/status', (req, res) => {
  const dir = path.join(__dirname, '../public/assets/characters');
  const result = {};
  for (const el of ['thunder', 'fire', 'frost']) {
    result[el] = {
      body:   fs.existsSync(path.join(dir, `${el}_body.png`)),
      weapon: fs.existsSync(path.join(dir, `${el}_weapon.png`)),
    };
  }
  res.json(result);
});

app.get('/api/admin/art/list', (req, res) => {
  const dir = path.join(__dirname, '../public/assets/characters');
  const result = {};
  for (const el of ['thunder', 'fire', 'frost']) {
    result[el] = {
      body:   fs.existsSync(path.join(dir, `${el}_body.png`))   ? `/assets/characters/${el}_body.png`   : null,
      weapon: fs.existsSync(path.join(dir, `${el}_weapon.png`)) ? `/assets/characters/${el}_weapon.png` : null,
    };
  }
  res.json(result);
});

// ── Admin: Visual Socket & Pivot Calibration System ────────────────────────
const socketsFilePath = path.join(__dirname, '../data/sockets.json');

const DEFAULT_SOCKETS = {
  player: {
    armMeshName: 'Arm_L',
    shoulderX: -0.65,
    shoulderY: 1.2,
    shoulderZ: 0.0,
    shoulderPivot: { x: -0.65, y: 1.2, z: 0.0 },
    weapon: {
      offsetX: 0.0,
      offsetY: -0.4,
      offsetZ: 0.1,
      rotX: 0.0,
      rotY: 1.5708,
      rotZ: -0.7854,
      angle: -45
    },
    weaponOffset: {
      offsetX: 0.0,
      offsetY: -0.4,
      offsetZ: 0.1,
      rotX: 0.0,
      rotY: 1.5708,
      rotZ: -0.7854,
      angle: -45
    },
    slashArc: {
      idleAngle: 0,
      windupAngle: 60,
      slashAngle: -75,
      arc: 135
    },
    slashPoses: {
      pose1: { degX: 0, degY: 0, degZ: 60, rotX: 0, rotY: 0, rotZ: 1.0472 },
      pose2: { degX: 0, degY: 0, degZ: -75, rotX: 0, rotY: 0, rotZ: -1.309 },
      pose3: { degX: 0, degY: 0, degZ: 0, rotX: 0, rotY: 0, rotZ: 0 }
    },
    default: { handX: 0.65, handY: 0.85, handZ: 0.1, weaponAngle: -45 },
    thunder: { handX: 0.65, handY: 0.85, handZ: 0.1, weaponAngle: -45 },
    fire:    { handX: 0.65, handY: 0.85, handZ: 0.1, weaponAngle: -45 },
    frost:   { handX: 0.65, handY: 0.85, handZ: 0.1, weaponAngle: -45 }
  },
  boss: {
    armMeshName: 'Arm_R',
    shoulderX: -1.8,
    shoulderY: 2.2,
    shoulderZ: 0.2,
    shoulderPivot: { x: -1.8, y: 2.2, z: 0.2 },
    weapon: {
      offsetX: 0.0,
      offsetY: -0.6,
      offsetZ: 0.5,
      rotX: 0.0,
      rotY: -1.5708,
      rotZ: 0.5236,
      angle: 30
    },
    weaponOffset: {
      offsetX: 0.0,
      offsetY: -0.6,
      offsetZ: 0.5,
      rotX: 0.0,
      rotY: -1.5708,
      rotZ: 0.5236,
      angle: 30
    },
    slashArc: {
      idleAngle: 0,
      windupAngle: 80,
      slashAngle: -80,
      arc: 160
    },
    thunder: { handX: -0.8, handY: 1.2, handZ: 0.1 },
    fire:    { handX: -0.9, handY: 1.3, handZ: 0.1 },
    frost:   { handX: -0.9, handY: 1.3, handZ: 0.1 }
  },
  weapon: {
    player_sword: { hiltX: 0.0, hiltY: -0.5, hiltZ: 0.0 },
    boss_hammer:  { hiltX: 0.0, hiltY: -0.6, hiltZ: 0.0 }
  }
};

function readSocketsConfig() {
  try {
    if (!fs.existsSync(socketsFilePath)) {
      const dataDir = path.dirname(socketsFilePath);
      if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(socketsFilePath, JSON.stringify(DEFAULT_SOCKETS, null, 2), 'utf8');
      return DEFAULT_SOCKETS;
    }
    const raw = fs.readFileSync(socketsFilePath, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      player: { ...DEFAULT_SOCKETS.player, ...(parsed.player || {}) },
      boss:   { ...DEFAULT_SOCKETS.boss,   ...(parsed.boss || {}) },
      weapon: { ...DEFAULT_SOCKETS.weapon, ...(parsed.weapon || {}) }
    };
  } catch (e) {
    console.error('[sockets] Error reading sockets.json:', e);
    return DEFAULT_SOCKETS;
  }
}

app.get(['/api/admin/sockets', '/api/sockets'], (req, res) => {
  const config = readSocketsConfig();
  res.json({ success: true, sockets: config });
});

app.post('/api/admin/sockets', (req, res) => {
  try {
    const newConfig = req.body;
    if (!newConfig || typeof newConfig !== 'object') {
      return res.status(400).json({ success: false, error: 'Invalid sockets configuration' });
    }
    const current = readSocketsConfig();
    const merged = {
      player: { ...(current.player || {}), ...(newConfig.player || {}) },
      boss:   { ...(current.boss || {}),   ...(newConfig.boss || {}) },
      weapon: { ...(current.weapon || {}), ...(newConfig.weapon || {}) },
    };
    const dataDir = path.dirname(socketsFilePath);
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(socketsFilePath, JSON.stringify(merged, null, 2), 'utf8');
    console.log('[sockets] Successfully updated sockets.json');
    res.json({ success: true, message: 'Cập nhật cấu hình khớp tay & chuôi vũ khí thành công', sockets: merged });
  } catch (e) {
    console.error('[sockets] Error writing sockets.json:', e);
    res.status(500).json({ success: false, error: e.message });
  }
});

// ── Admin: Dedicated 3-Viewport Compound Rigging Save & Get Endpoints ────────
app.post('/api/admin/rigging/save', (req, res) => {
  try {
    const payload = req.body;
    if (!payload || !payload.target) {
      return res.status(400).json({ success: false, error: 'Target (player or boss) is required' });
    }
    const current = readSocketsConfig();
    const target = payload.target === 'boss' ? 'boss' : 'player';
    if (!current[target]) current[target] = {};

    const armMeshName = payload.armMeshName || current[target].armMeshName || (target === 'player' ? 'Arm_L' : 'Arm_R');
    const shoulderPivot = payload.shoulderPivot || {
      x: current[target].shoulderX ?? (target === 'player' ? -0.65 : -1.8),
      y: current[target].shoulderY ?? (target === 'player' ? 1.2 : 2.2),
      z: current[target].shoulderZ ?? (target === 'player' ? 0.0 : 0.2),
    };
    const weaponOffset = payload.weaponOffset || current[target].weapon || {};
    const slashArc = payload.slashArc || current[target].slashArc || {
      idleAngle: 0,
      windupAngle: target === 'player' ? 60 : 80,
      slashAngle: target === 'player' ? -75 : -80,
      arc: target === 'player' ? 135 : 160
    };

    current[target].armMeshName = armMeshName;
    current[target].shoulderPivot = shoulderPivot;
    current[target].shoulderX = shoulderPivot.x;
    current[target].shoulderY = shoulderPivot.y;
    current[target].shoulderZ = shoulderPivot.z;

    const angle = weaponOffset.angle ?? (target === 'player' ? -45 : 30);
    const rotX = weaponOffset.rotX ?? 0.0;
    const rotY = weaponOffset.rotY ?? (target === 'player' ? Math.PI / 2 : -Math.PI / 2);
    const rotZ = weaponOffset.rotZ ?? ((angle * Math.PI) / 180);

    const mergedWeapon = {
      ...(current[target].weapon || {}),
      ...weaponOffset,
      offsetX: weaponOffset.offsetX ?? 0.0,
      offsetY: weaponOffset.offsetY ?? (target === 'player' ? -0.4 : -0.6),
      offsetZ: weaponOffset.offsetZ ?? (target === 'player' ? 0.1 : 0.5),
      angle,
      rotX,
      rotY,
      rotZ
    };

    current[target].weapon = mergedWeapon;
    current[target].weaponOffset = mergedWeapon;
    current[target].slashArc = slashArc;
    if (payload.slashPoses) current[target].slashPoses = payload.slashPoses;
    if (payload.slashKeyframes) current[target].slashKeyframes = payload.slashKeyframes;

    // Sync legacy keys
    if (target === 'player') {
      ['default', 'thunder', 'fire', 'frost'].forEach(k => {
        if (!current.player[k]) current.player[k] = {};
        current.player[k].handX = -shoulderPivot.x;
        current.player[k].handY = shoulderPivot.y;
        current.player[k].handZ = shoulderPivot.z;
        current.player[k].weaponAngle = angle;
      });
    } else {
      ['thunder', 'fire', 'frost'].forEach(k => {
        if (!current.boss[k]) current.boss[k] = {};
        current.boss[k].handX = shoulderPivot.x;
        current.boss[k].handY = shoulderPivot.y;
        current.boss[k].handZ = shoulderPivot.z;
      });
    }

    const dataDir = path.dirname(socketsFilePath);
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(socketsFilePath, JSON.stringify(current, null, 2), 'utf8');
    console.log(`[rigging] Saved rigging configuration for ${target}:`, { armMeshName, shoulderPivot, weaponOffset: mergedWeapon, slashArc });
    res.json({ success: true, message: `Lưu cấu hình khớp & đòn chém cho ${target === 'player' ? 'Nhân vật' : 'Boss'} thành công!`, sockets: current, config: current });
  } catch (e) {
    console.error('[rigging] Error saving rigging:', e);
    res.status(500).json({ success: false, error: e.message });
  }
});

// ── Admin: Dedicated 3D Brush Highlighter & In-Context Weapon Save Endpoint ──
app.post('/api/admin/rigging/brush-save', (req, res) => {
  try {
    const payload = req.body;
    if (!payload || !payload.target) {
      return res.status(400).json({ success: false, error: 'Target (player or boss) is required' });
    }
    const current = readSocketsConfig();
    const target = payload.target === 'boss' ? 'boss' : 'player';
    if (!current[target]) current[target] = {};

    const shoulderPivot = payload.shoulderPivot || {
      x: current[target].shoulderX ?? (target === 'player' ? -0.65 : -1.8),
      y: current[target].shoulderY ?? (target === 'player' ? 1.2 : 2.2),
      z: current[target].shoulderZ ?? (target === 'player' ? 0.0 : 0.2),
    };
    const weaponOffset = payload.weaponOffset || current[target].weapon || {};
    const slashArc = payload.slashArc || current[target].slashArc || {
      idleAngle: 0,
      windupAngle: target === 'player' ? 60 : 80,
      slashAngle: target === 'player' ? -75 : -80,
      arc: target === 'player' ? 135 : 160
    };

    current[target].shoulderPivot = shoulderPivot;
    current[target].shoulderX = shoulderPivot.x;
    current[target].shoulderY = shoulderPivot.y;
    current[target].shoulderZ = shoulderPivot.z;

    const angle = weaponOffset.angle ?? (target === 'player' ? -45 : 30);
    const rotX = weaponOffset.rotX ?? 0.0;
    const rotY = weaponOffset.rotY ?? (target === 'player' ? Math.PI / 2 : -Math.PI / 2);
    const rotZ = weaponOffset.rotZ ?? ((angle * Math.PI) / 180);

    const mergedWeapon = {
      ...(current[target].weapon || {}),
      ...weaponOffset,
      offsetX: weaponOffset.offsetX ?? 0.0,
      offsetY: weaponOffset.offsetY ?? (target === 'player' ? -0.4 : -0.6),
      offsetZ: weaponOffset.offsetZ ?? (target === 'player' ? 0.1 : 0.5),
      angle,
      rotX,
      rotY,
      rotZ
    };

    current[target].weapon = mergedWeapon;
    current[target].weaponOffset = mergedWeapon;
    current[target].slashArc = slashArc;

    if (payload.paintedArm) current[target].paintedArm = payload.paintedArm;
    if (payload.paintedWeapon) current[target].paintedWeapon = payload.paintedWeapon;
    if (payload.armMeshName) current[target].armMeshName = payload.armMeshName;
    if (payload.handSocket) current[target].handSocket = payload.handSocket;
    if (payload.normalizedPose) current[target].normalizedPose = payload.normalizedPose;
    if (payload.slashPoses) current[target].slashPoses = payload.slashPoses;
    if (payload.slashKeyframes) current[target].slashKeyframes = payload.slashKeyframes;

    // Sync legacy keys for backward compatibility
    if (target === 'player') {
      ['default', 'thunder', 'fire', 'frost'].forEach(k => {
        if (!current.player[k]) current.player[k] = {};
        current.player[k].handX = -shoulderPivot.x;
        current.player[k].handY = shoulderPivot.y;
        current.player[k].handZ = shoulderPivot.z;
        current.player[k].weaponAngle = angle;
      });
    } else {
      ['thunder', 'fire', 'frost'].forEach(k => {
        if (!current.boss[k]) current.boss[k] = {};
        current.boss[k].handX = shoulderPivot.x;
        current.boss[k].handY = shoulderPivot.y;
        current.boss[k].handZ = shoulderPivot.z;
      });
    }

    const dataDir = path.dirname(socketsFilePath);
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(socketsFilePath, JSON.stringify(current, null, 2), 'utf8');
    console.log(`[brush-save] Saved brush calibration for ${target}:`, { shoulderPivot, weaponOffset: mergedWeapon, slashArc });
    res.json({
      success: true,
      message: `Đã lưu cấu hình bút tô & khớp đòn đánh cho ${target === 'player' ? 'Nhân vật' : 'Boss'} thành công!`,
      sockets: current,
      config: current
    });
  } catch (e) {
    console.error('[brush-save] Error saving brush rigging:', e);
    res.status(500).json({ success: false, error: e.message });
  }
});

app.get(['/api/admin/rigging', '/api/rigging'], (req, res) => {
  const config = readSocketsConfig();
  res.json({ success: true, sockets: config, rigging: config });
});



// ── Ensure runtime directories exist (important for Render ephemeral FS) ─────
const uploadDir     = path.join(__dirname, 'uploads');
const skinsDir      = path.join(__dirname, '../public/skins');
const questionsDir  = path.join(__dirname, '../data/question');
const charactersDir = path.join(__dirname, '../public/assets/characters');
const modelsDir     = path.join(__dirname, '../public/assets/models');
[uploadDir, skinsDir, questionsDir, charactersDir, modelsDir].forEach(d => {
  if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
});


// Multer for .docx question files (temp dest, then deleted)
const docxUpload = multer({ dest: uploadDir });

// Multer for skin images (permanent, saved to public/skins with socket-id name)
const skinStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, skinsDir),
  filename: (req, file, cb) => {
    const ext = file.originalname.toLowerCase().endsWith('.png') ? '.png' : '.jpg';
    cb(null, `${req.query.playerId || 'unknown'}${ext}`);
  },
});
const skinUpload = multer({
  storage: skinStorage,
  limits: { fileSize: 4 * 1024 * 1024 }, // 4 MB max
  fileFilter: (req, file, cb) => {
    const ok = ['image/png', 'image/jpeg', 'image/jpg'].includes(file.mimetype);
    cb(null, ok);
  },
});

// ── Auth Endpoints ────────────────────────────────────────────────────────────
// NOTE: Persistent User Database with MongoDB Atlas & Local JSON Fallback.
// When MONGODB_URI is provided in Render Environment, users & passwords persist across spin-downs.

// Lightweight in-memory session tokens for authenticated endpoints (e.g. /api/guest/claim).
const _sessionTokens = new Map(); // token -> { userId, createdAt }
const MAX_SESSION_TOKENS = 5000;

function issueAuthToken(userId) {
  const token = crypto.randomBytes(24).toString('hex');
  _sessionTokens.set(token, { userId: Number(userId), createdAt: Date.now() });
  if (_sessionTokens.size > MAX_SESSION_TOKENS) {
    const oldestKey = _sessionTokens.keys().next().value;
    if (oldestKey) _sessionTokens.delete(oldestKey);
  }
  return token;
}

function getAuthenticatedUserId(req) {
  const header = String(req.headers.authorization || '');
  let token = '';
  if (header.startsWith('Bearer ')) token = header.slice(7).trim();
  else if (req.body && typeof req.body.authToken === 'string') token = req.body.authToken.trim();
  if (!token) return null;
  const entry = _sessionTokens.get(token);
  if (!entry || !knownUser(entry.userId)) return null;
  return entry.userId;
}

/** POST /api/register  { username, password } → { ok, user, token } */
app.post('/api/register', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    const result = await db.register(username, password);
    if (!result.ok) return res.status(400).json(result);
    res.json({ ...result, token: issueAuthToken(result.user.id) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});
app.post('/api/auth/register', async (req, res) => {   // alias
  try {
    const { username, password } = req.body || {};
    const result = await db.register(username, password);
    if (!result.ok) return res.status(400).json(result);
    res.json({ ...result, token: issueAuthToken(result.user.id) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

/** POST /api/login  { username, password } → { ok, user, token } */
app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    const result = await db.login(username, password);
    if (!result.ok) return res.status(401).json(result);
    res.json({ ...result, token: issueAuthToken(result.user.id) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});
app.post('/api/auth/login', async (req, res) => {      // alias
  try {
    const { username, password } = req.body || {};
    const result = await db.login(username, password);
    if (!result.ok) return res.status(401).json(result);
    res.json({ ...result, token: issueAuthToken(result.user.id) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

/** POST /api/auth/check  { userId } → { ok, user, token } — validate a cached session */
app.post('/api/auth/check', async (req, res) => {
  const { userId } = req.body || {};
  if (!userId) return res.status(400).json({ ok: false, error: 'userId required' });
  const result = await db.getUserAsync(Number(userId));
  if (!result) return res.status(404).json({ ok: false, error: 'Session expired — please log in again.' });
  res.json({ ok: true, user: result, token: issueAuthToken(result.id) });
});

/**
 * POST /api/guest/claim
 * Authenticated transfer of guest-session rewards into the logged-in account.
 * Requires Authorization: Bearer <token> issued by /api/login or /api/register.
 * Caps: max 4 outfit sets, max 4 boss cards, max 200 exam minutes.
 */
const GUEST_VALID_SETS = ['thunder', 'fire', 'frost'];
const GUEST_VALID_PIECES = ['weapon', 'outfit'];
const GUEST_VALID_CARD_DIFFS = ['easy', 'medium', 'hard'];
const MAX_GUEST_SETS = 4;
const MAX_GUEST_CARDS = 4;
const MAX_GUEST_MINUTES = 200;

app.post('/api/guest/claim', async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      return res.status(401).json({ ok: false, error: 'Cần đăng nhập để lưu phần thưởng.' });
    }
    const body = req.body || {};

    // 1. Unlocked sets (valid sets only, max 4)
    const claimedSets = [];
    const rawSets = Array.isArray(body.unlockedSets) ? body.unlockedSets : [];
    const seenSets = new Set();
    for (const s of rawSets) {
      const id = String(s || '').toLowerCase();
      if (!GUEST_VALID_SETS.includes(id) || seenSets.has(id)) continue;
      if (seenSets.size >= MAX_GUEST_SETS) break;
      seenSets.add(id);
      const r = db.unlockSet(userId, id);
      if (r.ok) claimedSets.push(id);
    }

    // 2. Individual pieces (valid element + valid pieces, capped by MAX_GUEST_SETS elements)
    const claimedPieces = {};
    if (body.pieces && typeof body.pieces === 'object') {
      let elemCount = 0;
      for (const [elRaw, list] of Object.entries(body.pieces)) {
        const el = String(elRaw || '').toLowerCase();
        if (!GUEST_VALID_SETS.includes(el)) continue;
        if (elemCount >= MAX_GUEST_SETS) break;
        const valid = (Array.isArray(list) ? list : [])
          .map(p => String(p || '').toLowerCase())
          .filter(p => GUEST_VALID_PIECES.includes(p));
        const uniq = [...new Set(valid)];
        if (uniq.length === 0) continue;
        elemCount++;
        const r = db.unlockPiece(userId, el, uniq);
        if (r.ok) claimedPieces[el] = uniq;
      }
    }

    // 3. Boss cards (valid difficulties only, max 4)
    let claimedCards = 0;
    const rawCards = Array.isArray(body.cards) ? body.cards : [];
    for (const c of rawCards) {
      if (claimedCards >= MAX_GUEST_CARDS) break;
      const diff = String((c && c.difficulty) || '').toLowerCase();
      if (!GUEST_VALID_CARD_DIFFS.includes(diff)) continue;
      const r = await cards.grant(userId, diff, {
        questions: Number(c.questions) || 0,
        mode: 'guest',
      });
      if (r.ok) claimedCards++;
    }

    // 4. Exam wallet (minutes clamped 0..200 + per-boss stats)
    let claimedMinutes = 0;
    if (body.exam && typeof body.exam === 'object') {
      const rawMin = Math.max(0, Math.min(MAX_GUEST_MINUTES, Math.trunc(Number(body.exam.minutes) || 0)));
      const rawStats = (body.exam.stats && typeof body.exam.stats === 'object') ? body.exam.stats : {};
      const hasStats = Object.values(rawStats).some(s => s && Number(s.plays) > 0);
      if (rawMin > 0 || hasStats) {
        const r = await examWallet.mergeGuest(userId, { minutes: rawMin, stats: rawStats });
        if (r.ok) claimedMinutes = r.addedMinutes || 0;
      }
    }

    const updatedUser = await db.getUserAsync(userId);
    res.json({
      ok: true,
      user: updatedUser,
      claimed: {
        sets: claimedSets,
        pieces: claimedPieces,
        cardsCount: claimedCards,
        examMinutes: claimedMinutes,
      },
    });
  } catch (err) {
    console.error('[guest/claim]', err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

/** POST /api/auth/change-password  { username, oldPassword, newPassword } */
const handleChangePassword = async (req, res) => {
  try {
    const { username, oldPassword, newPassword } = req.body || {};
    if (!username || !oldPassword || !newPassword) {
      return res.status(400).json({ success: false, error: 'Vui lòng điền đầy đủ thông tin.' });
    }
    const result = await db.changePassword(username, oldPassword, newPassword);
    if (!result.ok) {
      return res.status(400).json({ success: false, error: result.error });
    }
    return res.json({ success: true, message: result.message });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
};
app.post('/api/auth/change-password', handleChangePassword);
app.post('/api/change-password', handleChangePassword); // alias

// ── Diagnostic Persistence Endpoints ──────────────────────────────────────────
/** GET /api/debug/users-count */
app.get('/api/debug/users-count', async (req, res) => {
  try {
    const info = await db.getUsersCount();
    res.json({
      success: true,
      ...info,
      serverUptime: Math.floor(process.uptime()),
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/** GET /api/debug/storage-status */
app.get('/api/debug/storage-status', async (req, res) => {
  try {
    const info = await db.getUsersCount();
    res.json({
      success: true,
      storage: info.storage,
      mongoConnected: info.mongoConnected,
      hasMongoUri: info.hasMongoUri,
      userCount: info.count,
      users: info.users
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/** POST /api/unlock-set  { userId, setId } → { ok, user } (full set, legacy) */
app.post('/api/unlock-set', (req, res) => {
  const { userId, setId } = req.body || {};
  if (!userId || !setId) return res.status(400).json({ ok: false, error: 'userId and setId required' });
  const result = db.unlockSet(Number(userId), setId);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

/** POST /api/unlock-piece  { userId, element, pieces: str|str[] } → { ok, user, newPieces, fullSetUnlocked } */
app.post('/api/unlock-piece', (req, res) => {
  const { userId, element, pieces } = req.body || {};
  if (!userId || !element || !pieces)
    return res.status(400).json({ ok: false, error: 'userId, element, pieces required' });
  const result = db.unlockPiece(Number(userId), element, pieces);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

/** POST /api/update-stage  { userId, stage } → { ok } */
app.post('/api/update-stage', (req, res) => {
  const { userId, stage } = req.body || {};
  if (userId && stage) db.updateStage(Number(userId), Number(stage));
  res.json({ ok: true });
});

/** POST /api/unlock-outfit  { userId, outfitId } → { ok, user } */
app.post('/api/unlock-outfit', (req, res) => {
  const { userId, outfitId } = req.body || {};
  if (!userId || !outfitId) return res.status(400).json({ ok: false, error: 'userId and outfitId required' });
  const result = db.unlockOutfit(Number(userId), outfitId);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

/** POST /api/save-score  { userId, element, score } → { ok, user } */
app.post('/api/save-score', (req, res) => {
  const { userId, element, score } = req.body || {};
  if (!userId || !element || score === undefined)
    return res.status(400).json({ ok: false, error: 'userId, element, and score required' });
  const result = db.updateScores(Number(userId), element, Number(score));
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

// ── Sổ ghi nhớ (notebook of wrong answers, shared by every game) ──────────────

const knownUser = (userId) => Number(userId) > 0 && !!db.getUser(Number(userId));

/**
 * POST /api/notebook/answer
 * { userId, element, game, question, options[], correctText, chosenText, correct }
 * Report one answer: a wrong one is written to the notebook, a right one counts
 * towards ticking off a question already in it. Explanation and subject are
 * taken from the question bank when the question is found there.
 */
app.post('/api/notebook/answer', async (req, res) => {
  try {
    const b = req.body || {};
    if (!knownUser(b.userId)) return res.status(400).json({ ok: false, error: 'unknown user' });
    const fromBank = questionBank.findByText(b.question);
    const result = await notebook.record(Number(b.userId), {
      element:     b.element || (fromBank && fromBank.element),
      game:        b.game,
      question:    b.question,
      options:     b.options,
      correctText: b.correctText,
      chosenText:  b.chosenText,
      correct:     Boolean(b.correct),
      subject:     (fromBank && fromBank.subject) || b.subject,
      explanation: (fromBank && fromBank.explanation) || b.explanation,
      image:       b.image,
    });
    res.status(result.ok ? 200 : 400).json(result);
  } catch (e) {
    console.error('[notebook/answer]', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});

/** GET /api/notebook/:userId → { ok, entries } (to review first, then mastered) */
app.get('/api/notebook/:userId', async (req, res) => {
  if (!knownUser(req.params.userId)) return res.status(400).json({ ok: false, error: 'unknown user' });
  try {
    res.json({ ok: true, streakToMaster: notebook.STREAK_TO_MASTER, entries: await notebook.list(Number(req.params.userId)) });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

/** GET /api/admin/notebooks → per player: counts and the questions missed most */
app.get('/api/admin/notebooks', async (req, res) => {
  try {
    const rows = [];
    for (const [id, entries] of await notebook.allNotebooks()) {
      const user = db.getUser(Number(id));
      const open = entries.filter(e => !e.mastered);
      rows.push({
        userId: Number(id),
        username: user ? user.username : `#${id}`,
        toReview: open.length,
        mastered: entries.length - open.length,
        lastWrongAt: entries.reduce((m, e) => (String(e.lastWrongAt) > m ? String(e.lastWrongAt) : m), ''),
        topMissed: open.slice().sort((a, b) => (b.wrongCount || 0) - (a.wrongCount || 0)).slice(0, 10)
          .map(e => ({ question: e.question, correctText: e.correctText, wrongCount: e.wrongCount, subject: e.subject, element: e.element })),
      });
    }
    rows.sort((a, b) => b.toReview - a.toReview);
    res.json({ ok: true, players: rows });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ── Lá bài trùm (reward cards of the special boss Băng nhân đột biến) ─────────

/**
 * POST /api/cards/grant { userId, difficulty, questions }
 * Single player: called by the client after a PERFECT run against the special
 * boss. (Multiplayer cards are granted by the server at game over.)
 */
app.post('/api/cards/grant', async (req, res) => {
  try {
    const b = req.body || {};
    if (!knownUser(b.userId)) return res.status(400).json({ ok: false, error: 'unknown user' });
    const result = await cards.grant(Number(b.userId), b.difficulty, { questions: b.questions, mode: 'solo' });
    res.status(result.ok ? 200 : 400).json(result);
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

/** POST /api/cards/use { userId, cardId } → { ok, card } */
app.post('/api/cards/use', async (req, res) => {
  try {
    const b = req.body || {};
    if (!knownUser(b.userId)) return res.status(400).json({ ok: false, error: 'unknown user' });
    const result = await cards.use(Number(b.userId), b.cardId);
    res.status(result.ok ? 200 : 400).json(result);
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

/** GET /api/cards/:userId → { ok, cards } (unused first) */
app.get('/api/cards/:userId', async (req, res) => {
  if (!knownUser(req.params.userId)) return res.status(400).json({ ok: false, error: 'unknown user' });
  try {
    res.json({ ok: true, cards: await cards.list(Number(req.params.userId)) });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

/** GET /api/admin/cards → per player: the cards won, unused and used */
app.get('/api/admin/cards', async (req, res) => {
  try {
    const rows = [];
    for (const [id, list] of await cards.allCards()) {
      if (!list.length) continue;
      const user = db.getUser(Number(id));
      const unused = list.filter(c => !c.usedAt);
      rows.push({
        userId: Number(id),
        username: user ? user.username : `#${id}`,
        unused: unused.length,
        unusedMinutes: unused.reduce((m, c) => m + (c.minutes || 0), 0),
        used: list.length - unused.length,
        cards: list.slice().sort((a, b) => String(b.wonAt).localeCompare(String(a.wonAt))).slice(0, 30),
      });
    }
    rows.sort((a, b) => b.unusedMinutes - a.unusedMinutes);
    res.json({ ok: true, players: rows });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ── Luyện thi (exam mode: fixed 50-question matches, phone-time wallet) ──────

/** GET /api/exam/sets?userId= → index.json's 4 sets, with the player's own stats */
app.get('/api/exam/sets', async (req, res) => {
  try {
    const idx = questionBank.getExamIndex();
    if (!idx) return res.status(500).json({ ok: false, error: 'exam index not found' });
    let stats = {};
    if (knownUser(req.query.userId)) {
      const wallet = await examWallet.getWallet(Number(req.query.userId));
      stats = wallet.stats || {};
    }
    const sets = idx.sets.map(s => ({ ...s, stats: stats[s.boss] || { plays: 0, wins: 0, perfects: 0 } }));
    res.json({ ok: true, title: idx.title, version: idx.version, sets });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

/** GET /api/exam/questions/:boss → all 50, question order + options shuffled */
app.get('/api/exam/questions/:boss', (req, res) => {
  const boss = (req.params.boss || '').toLowerCase();
  if (!questionBank.EXAM_BOSSES.includes(boss)) {
    return res.status(400).json({ ok: false, error: 'boss phải là thunder | fire | frost | mutant' });
  }
  const questions = questionBank.getExamQuestions(boss);
  res.json({ ok: true, boss, questions });
});

/**
 * POST /api/exam/result { userId, boss, verdict }
 * verdict: 'PERFECT' | 'VICTORY' | 'DEFEAT'. Bumps that boss's stats and, on a
 * PERFECT run, adds 10 minutes to the wallet.
 */
app.post('/api/exam/result', async (req, res) => {
  try {
    const b = req.body || {};
    if (!knownUser(b.userId)) return res.status(400).json({ ok: false, error: 'unknown user' });
    const result = await examWallet.earn(Number(b.userId), b.boss, b.verdict);
    res.status(result.ok ? 200 : 400).json(result);
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

/** GET /api/exam/wallet/:userId → { ok, wallet } */
app.get('/api/exam/wallet/:userId', async (req, res) => {
  if (!knownUser(req.params.userId)) return res.status(400).json({ ok: false, error: 'unknown user' });
  try {
    res.json({ ok: true, wallet: await examWallet.getWallet(Number(req.params.userId)) });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

/** POST /api/exam/wallet/use { userId, tier } → { ok, wallet } (tier: be|nho|cuoi) */
app.post('/api/exam/wallet/use', async (req, res) => {
  try {
    const b = req.body || {};
    if (!knownUser(b.userId)) return res.status(400).json({ ok: false, error: 'unknown user' });
    const result = await examWallet.use(Number(b.userId), b.tier);
    res.status(result.ok ? 200 : 400).json(result);
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

/** POST /api/admin/exam/wallet/adjust { userId, minutes, reason } — parent +/- by hand */
app.post('/api/admin/exam/wallet/adjust', async (req, res) => {
  try {
    const b = req.body || {};
    if (!knownUser(b.userId)) return res.status(400).json({ ok: false, error: 'unknown user' });
    const result = await examWallet.adminAdjust(Number(b.userId), b.minutes, b.reason);
    res.status(result.ok ? 200 : 400).json(result);
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

/** GET /api/admin/exam → per player: minutes, cards, 4-boss stats, history */
app.get('/api/admin/exam', async (req, res) => {
  try {
    const rows = [];
    for (const [id, wallet] of await examWallet.allWallets()) {
      const user = db.getUser(Number(id));
      rows.push({
        userId: Number(id),
        username: user ? user.username : `#${id}`,
        minutes: wallet.minutes,
        cards: wallet.cards,
        stats: wallet.stats,
        history: wallet.history.slice(-30).reverse(),
      });
    }
    rows.sort((a, b) => b.minutes - a.minutes);
    res.json({ ok: true, players: rows });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

/**
 * POST /api/admin/exam/upload — multipart form: file (.docx or .json), boss.
 * Overwrites that boss's 50-question exam bank. Questions with an `image`
 * field (figures) must come from a prepared .json for now — the .docx path
 * carries no image, matching the practice-bank uploader.
 */
app.post('/api/admin/exam/upload', docxUpload.single('file'), async (req, res) => {
  const boss = (req.body.boss || '').toLowerCase();
  if (!questionBank.EXAM_BOSSES.includes(boss)) {
    return res.status(400).json({ ok: false, error: 'boss phải là thunder | fire | frost | mutant' });
  }
  if (!req.file) return res.status(400).json({ ok: false, error: 'Không có file được tải lên' });

  try {
    let parsed = [];
    let dropped = [];
    if (req.file.originalname.toLowerCase().endsWith('.json')) {
      const content = fs.readFileSync(req.file.path, 'utf8');
      fs.unlinkSync(req.file.path);
      const rawData = JSON.parse(content);
      parsed = Array.isArray(rawData) ? rawData : (rawData.questions || []);
    } else {
      const resDocx = await questionParser.parseDocx(req.file.path);
      parsed = resDocx.questions;
      dropped = resDocx.dropped || [];
      fs.unlinkSync(req.file.path);
    }

    const incoming = parsed.map((q, i) => ({
      id:           i + 1,
      question:     q.question || q.text || '',
      options:      Array.isArray(q.options) ? q.options : ['A', 'B', 'C', 'D'].map(k => q.options?.[k] || ''),
      answer:       questionBank.resolveCorrectIndex(q),
      subject:      String(q.subject || q.mon || '').trim().slice(0, 40),
      explanation:  questionBank.explanationOf(q),
      image:        typeof q.image === 'string' ? q.image : '',
    }));

    if (incoming.length === 0) {
      return res.status(400).json({ ok: false, error: 'không đọc được câu hỏi nào trong file' });
    }

    const total = questionBank.replaceExamBank(boss, incoming);
    res.json({ ok: true, boss, total, permanent: db.isMongoConnected(), dropped });
  } catch (e) {
    console.error('[admin/exam/upload]', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ── Admin Question Bank Endpoints ─────────────────────────────────────────────

const VALID_ELEMENTS = ['thunder', 'fire', 'frost', 'mutant'];

/** GET /api/admin/questions/stats  — question counts per element */
app.get('/api/admin/questions/stats', (req, res) => {
  res.json({
    thunder: questionBank.getBankSize('thunder'),
    fire:    questionBank.getBankSize('fire'),
    frost:   questionBank.getBankSize('frost'),
    mutant:  questionBank.getBankSize('mutant'),
  });
});

/**
 * GET /api/questions/:element
 * Returns the array of questions for the specified element (case-insensitive)
 */
app.get('/api/questions/:element', (req, res) => {
  const element = (req.params.element || '').toLowerCase();
  if (!VALID_ELEMENTS.includes(element)) {
    return res.status(400).json({ ok: false, error: 'element must be thunder | fire | frost | mutant' });
  }
  // Battles only see what the admin enabled (newest batch or whole bank);
  // the admin explorer asks for everything with ?all=1.
  const questions = req.query.all === '1'
    ? questionBank.getAllQuestions(element)
    : questionBank.getPlayableQuestions(element);
  res.json({
    ok: true,
    element,
    scope: questionBank.getScope(element),
    total: questions.length,
    questions,
  });
});

/** GET /api/admin/questions/overview — totals, batches and battle scope per element */
app.get('/api/admin/questions/overview', (req, res) => {
  const out = {};
  VALID_ELEMENTS.forEach((el) => { out[el] = questionBank.getOverview(el); });
  res.json({ ok: true, storage: db.isMongoConnected() ? 'mongodb' : 'local_json', ...out });
});

/** POST /api/admin/questions/scope { element, scope: 'all' | 'latest' } */
app.post('/api/admin/questions/scope', (req, res) => {
  try {
    const { element, scope } = req.body || {};
    const saved = questionBank.setScope(element, scope);
    res.json({ ok: true, element, scope: saved, overview: questionBank.getOverview(element) });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

/**
 * GET /api/questions/active
 * Reads directly from data/question_bank.json (categorized by skill/element: Thunder, Fire, Frost)
 * Optional query: ?element=thunder|fire|frost
 */
app.get('/api/questions/active', (req, res) => {
  const { element } = req.query;
  const questionDir = path.resolve(__dirname, '../data/question');
  try {
    const loadFile = (name) => {
      const p = path.join(questionDir, name);
      return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : [];
    };
    const fire = loadFile('Fire.json');
    const frost = loadFile('Frost.json');
    const thunder = loadFile('thunder.json');
    const all = { fire, frost, thunder };

    if (element) {
      const el = element.toLowerCase();
      const list = all[el] || [];
      return res.json({
        ok: true,
        element: el,
        total: list.length,
        questions: list,
      });
    }

    return res.json({
      ok: true,
      categories: {
        thunder: thunder.length,
        fire: fire.length,
        frost: frost.length,
      },
      data: all,
    });
  } catch (err) {
    console.error('[questions/active]', err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

/** Legacy alias kept for existing client code */
app.get('/api/bank-info', (req, res) => {
  res.json({
    thunder: questionBank.getBankSize('thunder'),
    fire:    questionBank.getBankSize('fire'),
    frost:   questionBank.getBankSize('frost'),
    mutant:  questionBank.getBankSize('mutant'),
  });
});

/**
 * POST /api/admin/questions/upload
 * Multipart form fields:
 *   file    – .docx question file
 *   element – 'thunder' | 'fire' | 'frost' | 'mutant'
 *   mode    – 'replace' (default) | 'append'
 */
app.post('/api/admin/questions/upload', docxUpload.single('file'), async (req, res) => {
  const { element, mode = 'replace' } = req.body || {};
  if (!VALID_ELEMENTS.includes(element))
    return res.status(400).json({ ok: false, error: 'element phải là thunder | fire | frost | mutant' });
  if (!['replace', 'append'].includes(mode))
    return res.status(400).json({ ok: false, error: 'mode phải là replace | append' });
  if (!req.file)
    return res.status(400).json({ ok: false, error: 'Không có file được tải lên' });

  try {
    let parsed = [];
    let dropped = [];
    const isJson = req.file.originalname.toLowerCase().endsWith('.json');
    if (isJson) {
      const content = fs.readFileSync(req.file.path, 'utf8');
      fs.unlinkSync(req.file.path);
      const rawData = JSON.parse(content);
      const arr = Array.isArray(rawData) ? rawData : (rawData.questions || []);
      parsed = arr.map(item => {
        const qText = item.question || item.text || '';
        let opts = item.options || {};
        return {
          question: qText,
          options: opts,
          correctIndex: questionBank.resolveCorrectIndex(item),
          explanation: questionBank.explanationOf(item),
          subject: String(item.subject || item.mon || '').trim().slice(0, 40),
        };
      });
    } else {
      const resDocx = await questionParser.parseDocx(req.file.path);
      parsed = resDocx.questions;
      dropped = resDocx.dropped;
      fs.unlinkSync(req.file.path);
    }

    // Convert to bank format { id, text, options[], correctIndex }
    const incoming = parsed.map((q, i) => ({
      id:           i + 1,
      text:         q.question,
      options:      Array.isArray(q.options)
                      ? q.options
                      : ['A','B','C','D'].map(k => q.options?.[k] || ''),
      correctIndex: questionBank.resolveCorrectIndex(q),
      ...(questionBank.explanationOf(q) ? { explanation: questionBank.explanationOf(q) } : {}),
      ...(q.subject ? { subject: q.subject } : {}),
    }));

    // Optional name for this batch, e.g. "Chương 2"
    const label = String(req.body?.label || '').trim().slice(0, 60);

    let result;
    if (mode === 'append') {
      result = questionBank.appendBank(element, incoming, label);
    } else {
      const total = questionBank.replaceBank(element, incoming, label);
      result = { total, added: incoming.length, skipped: 0, batch: 1 };
    }

    res.json({
      ok: true, mode, element,
      total:   result.total,
      added:   result.added,
      skipped: result.skipped,
      batch:   result.batch,
      overview: questionBank.getOverview(element),
      permanent: db.isMongoConnected(),   // false = lost on the next server restart
      dropped: dropped || [],          // list of "Câu X" labels with no answer marker
    });
  } catch (e) {
    console.error('[admin/upload]', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});

/**
 * POST /api/admin/questions/upload-permanent
 * Overwrites and locks questions permanently directly into data/question/<element>.json
 * Accepts either:
 * - multipart file (.docx, .json) with field 'file' and 'element'
 * - JSON body { element, questions: [...] }
 */
app.post('/api/admin/questions/upload-permanent', (req, res) => {
  docxUpload.single('file')(req, res, async (uploadErr) => {
    if (uploadErr) return res.status(400).json({ ok: false, error: uploadErr.message });
    try {
      const element = (req.body?.element || req.query?.element || '').toLowerCase();
      if (!VALID_ELEMENTS.includes(element)) {
        return res.status(400).json({ ok: false, error: 'element phải là thunder | fire | frost | mutant' });
      }

      let parsed = [];
      let dropped = [];

      if (req.file) {
        const isJson = req.file.originalname.toLowerCase().endsWith('.json');
        if (isJson) {
          const content = fs.readFileSync(req.file.path, 'utf8');
          try { fs.unlinkSync(req.file.path); } catch (e) {}
          const rawData = JSON.parse(content);
          const arr = Array.isArray(rawData) ? rawData : (rawData.questions || []);
          parsed = arr.map(item => {
            const qText = item.question || item.text || '';
            let opts = item.options || {};
            return {
              question: qText,
              options: opts,
              correctIndex: questionBank.resolveCorrectIndex(item),
              explanation: questionBank.explanationOf(item),
              subject: String(item.subject || item.mon || '').trim().slice(0, 40),
            };
          });
        } else {
          const resDocx = await questionParser.parseDocx(req.file.path);
          parsed = resDocx.questions;
          dropped = resDocx.dropped;
          try { fs.unlinkSync(req.file.path); } catch (e) {}
        }
      } else if (req.body && Array.isArray(req.body.questions)) {
        parsed = req.body.questions;
      } else {
        return res.status(400).json({ ok: false, error: 'Không có file hoặc dữ liệu câu hỏi được gửi lên' });
      }

      if (!parsed || parsed.length === 0) {
        return res.status(400).json({ ok: false, error: 'Không có câu hỏi hợp lệ để lưu' });
      }

      // Convert to bank format { id, text, options[], correctIndex }
      const incoming = parsed.map((q, i) => ({
        id:           i + 1,
        text:         q.question || q.text || '',
        options:      Array.isArray(q.options)
                        ? q.options
                        : ['A','B','C','D'].map(k => q.options?.[k] || ''),
        correctIndex: questionBank.resolveCorrectIndex(q),
        ...(questionBank.explanationOf(q) ? { explanation: questionBank.explanationOf(q) } : {}),
        ...(q.subject ? { subject: q.subject } : {}),
      }));

      // Overwrite and commit directly to data/question/ and data/questions/
      const total = questionBank.replaceBank(element, incoming);

      console.log(`[admin/permanent] Locked & saved ${total} questions to permanent bank: ${element}`);
      res.json({
        ok: true,
        permanent: true,
        element,
        total,
        added: incoming.length,
        dropped: dropped || [],
        message: `Đã khóa vĩnh viễn ${total} câu hỏi vào kho ${element.toUpperCase()}!`
      });
    } catch (e) {
      console.error('[admin/upload-permanent]', e.message);
      res.status(500).json({ ok: false, error: e.message });
    }
  });
});

/**
 * DELETE /api/admin/questions/clear?element=thunder
 * Wipes all questions from the specified bank.
 */
app.delete('/api/admin/questions/clear', (req, res) => {
  const { element } = req.query;
  if (!VALID_ELEMENTS.includes(element))
    return res.status(400).json({ ok: false, error: 'element phải là thunder | fire | frost | mutant' });
  questionBank.clearBank(element);
  res.json({ ok: true, element, total: 0 });
});

// ── Game Endpoints ────────────────────────────────────────────────────────────

/** POST /api/dev-questions?code=XXXX — God Father admin: inject 5 sample questions */
app.post('/api/dev-questions', (req, res) => {
  const { code } = req.query;
  const room = roomManager.getRoom(code);
  if (!room) return res.status(400).json({ error: 'Room not found' });

  const DEV_QUESTIONS = [
    { question:'1 + 1 = ?', options:{ A:'1', B:'2', C:'3', D:'4' }, correctIndex:1, answer:'B' },
    { question:'Thủ đô của Việt Nam là?', options:{ A:'TP.HCM', B:'Đà Nẵng', C:'Hà Nội', D:'Huế' }, correctIndex:2, answer:'C' },
    { question:'Màu của trời là?', options:{ A:'Đỏ', B:'Xanh lá', C:'Vàng', D:'Xanh dương' }, correctIndex:3, answer:'D' },
    { question:'2 × 3 = ?', options:{ A:'5', B:'6', C:'7', D:'8' }, correctIndex:1, answer:'B' },
    { question:'Con mèo kêu như thế nào?', options:{ A:'Gâu', B:'Meo', C:'Oink', D:'Moo' }, correctIndex:1, answer:'B' },
  ];

  roomManager.setQuestions(code, DEV_QUESTIONS);
  room.bossElement = null;
  res.json({ questionCount: DEV_QUESTIONS.length, bossIndex: 0 });
});

/** POST /upload?code=XXXX  — upload .docx question set */
app.post('/upload', docxUpload.single('file'), async (req, res) => {
  try {
    if (!req.file || !req.file.originalname.endsWith('.docx')) {
      return res.status(400).json({ error: 'Only .docx files are supported' });
    }
    const { code: roomCode } = req.query;
    if (!roomCode || !roomManager.getRoom(roomCode)) {
      return res.status(400).json({ error: 'Invalid room code' });
    }

    const { questions, dropped } = await questionParser.parseDocx(req.file.path);
    roomManager.setQuestions(roomCode, questions);
    roomManager.incrementPackIndex(roomCode);
    const room2 = roomManager.getRoom(roomCode);
    fs.unlinkSync(req.file.path);

    // Map bossIndex → element name for client-side awareness
    const BOSS_ELEMENTS = ['thunder', 'fire', 'frost', 'mutant'];
    const bossIdx = room2 ? room2.bossIndex : 0;
    const bossElement = BOSS_ELEMENTS[bossIdx] || null;

    // Store bossElement in room for combat event emission
    if (room2) room2.bossElement = bossElement;

    res.json({
      questionCount: questions.length,
      dropped: dropped || [],
      bossIndex: bossIdx,
      bossElement,
      packNumber: room2 ? room2.packIndex : 1,
    });
  } catch (error) {
    console.error('[upload]', error.message);
    res.status(500).json({ error: error.message || 'Failed to process file' });
  }
});

/** POST /api/upload-skin?code=XXXX&playerId=socketId&target=player|boss — upload hand-drawn skin */
app.post('/api/upload-skin', skinUpload.single('skin'), (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No image file provided' });

    const { code: roomCode, playerId, target = 'player' } = req.query;
    if (!roomCode || !roomManager.getRoom(roomCode)) {
      fs.unlinkSync(req.file.path);
      return res.status(400).json({ error: 'Invalid room code' });
    }

    const skinUrl = `/skins/${req.file.filename}`;
    // Notify everyone in the room — include target so clients know where to apply it
    io.to(roomCode).emit('skin_uploaded', { playerId, skinUrl, target });
    res.json({ skinUrl, target });
  } catch (err) {
    console.error('[upload-skin]', err.message);
    res.status(500).json({ error: 'Failed to save skin' });
  }
});

/** POST /api/parse-text?code=XXXX — parse pasted raw text and load into room */
app.post('/api/parse-text', express.text({ type: '*/*', limit: '1mb' }), (req, res) => {
  try {
    const { code: roomCode, preview } = req.query;
    const rawText = req.body;
    if (!rawText || typeof rawText !== 'string' || rawText.trim().length < 5) {
      return res.status(400).json({ error: 'No text provided' });
    }

    const questions = questionParser.parseText(rawText);
    if (questions.length < 1) {
      return res.status(400).json({ error: 'No questions could be parsed from the pasted text.' });
    }

    // preview=1 → just return parsed questions without loading them into the room
    if (preview === '1') {
      return res.json({ questionCount: questions.length, questions });
    }

    if (!roomCode || !roomManager.getRoom(roomCode)) {
      return res.status(400).json({ error: 'Invalid room code' });
    }
    roomManager.setQuestions(roomCode, questions);
    roomManager.incrementPackIndex(roomCode);
    const r3 = roomManager.getRoom(roomCode);
    res.json({ questionCount: questions.length, bossIndex: r3 ? r3.bossIndex : 0 });
  } catch (err) {
    console.error('[parse-text]', err.message);
    res.status(500).json({ error: err.message || 'Failed to parse text' });
  }
});


// ── Game helpers ──────────────────────────────────────────────────────────────

/** Broadcast the current question and start the server-side countdown. */
const sendQuestion = (code) => {
  const room = roomManager.getRoom(code);
  if (!room) return;

  const question  = room.questions[room.currentIndex];
  if (!question) return;

  const timeLimit = 30; // 30 seconds per question for both PvE and PvP

  // Every player gets THEIR question (own set); shared set when there's none
  for (const p of room.players.values()) {
    const q = roomManager.questionFor(room, p.id) || question;
    io.to(p.id).emit('question', {
      index:    room.currentIndex + 1,          // 1-based for display
      total:    room.questions.length,
      question: q.question,
      options:  q.options,
      image:    q.image || '',
      timeLimit,
    });
  }

  if (room.timer) clearTimeout(room.timer);
  room.questionDeadline = Date.now() + timeLimit * 1000;
  room.timer = setTimeout(() => {
    try { resolveQuestion(code); } catch (e) { console.error('[resolveQuestion timer]', e && e.stack || e); }
  }, timeLimit * 1000);
};

/** Evaluate answers, emit combat events, then advance or end the game. */
const resolveQuestion = (code) => {
  const room = roomManager.getRoom(code);
  if (!room || room.phase === 'REVIEW' || room.phase === 'GAME_OVER') return;
  if (room.timer) clearTimeout(room.timer);

  // Mark any player who never answered as timed-out
  roomManager.finaliseAnswers(code);

  const { correctAnswer, correctAnswers, answerCounts, combatEvents, hp, bossHp, bossMaxHp, questionIndex, totalQuestions } =
    roomManager.scoreQuestion(code);

  // ① Result, with the explanation of each player's OWN question
  let anyWrong = false, anyExplanation = false;
  for (const p of room.players.values()) {
    const answered = roomManager.questionFor(room, p.id) || {};
    const explanation = questionBank.explanationOf(answered);
    const myCorrect = (correctAnswers && correctAnswers[p.id]) || correctAnswer;
    if (String(p.answer || '').toUpperCase() !== myCorrect) anyWrong = true;
    if (explanation) anyExplanation = true;
    io.to(p.id).emit('answer_result', {
      correctAnswer: myCorrect, answerCounts, hp, bossHp, bossMaxHp, questionIndex, totalQuestions,
      explanation, subject: answered.subject || '',
    });
  }
  const explanation = anyExplanation;

  // ② Combat animations
  if (combatEvents.length > 0) {
    io.to(code).emit('combat_event', { events: combatEvents });
  }

  // ③ HP snapshot
  io.to(code).emit('hp_update', { hp, bossHp, bossMaxHp, questionIndex, totalQuestions });

  // Time left for the clients to play the combat animations before the next
  // question: a turn has at most two of them (one per player).
  // A wrong answer with an explanation gets 4 more seconds so it can be read.
  // The 2 vs Boss "both wrong" round (swing, boss dodges, double counter) is one
  // event but as long as two.
  const longRound = combatEvents.some(e => e.type === 'team_round' && e.outcome !== 'both_correct');
  const reviewMs = (combatEvents.length > 2 || longRound ? 9000 : 5000) + (anyWrong && explanation ? 4000 : 0);

  setTimeout(() => { try {
    // The match ends early when a side is out of HP:
    //  - 1v1: as soon as one player reaches 0 HP
    //  - Team vs Boss: when every player is at 0 HP, or the boss is
    const fighters = Array.from(room.players.values());
    const isPvpMatch = (room.mode === 'pvp_1v1' || room.mode === 'pvp');
    const matchOver = isPvpMatch
      ? fighters.some(p => (p.hp ?? 0) <= 0)
      : (fighters.every(p => (p.hp ?? 0) <= 0) || room.bossHp <= 0);
    const nextQ = matchOver ? null : roomManager.nextQuestion(code);
    if (nextQ) {
      sendQuestion(code);
    } else {
      // Build final payload
      const finalHp = {};
      for (const p of room.players.values()) finalHp[p.id] = p.hp;

      // Compute MVP and scores
      const mvpResult = roomManager.calculateMvp(code) || {};
      const { mvp, scores } = mvpResult;

      let winner = null;
      let maxHp = -1;
      for (const p of room.players.values()) {
        if ((p.hp ?? 0) > maxHp) {
          maxHp = p.hp ?? 0;
          winner = { id: p.id, name: p.name, hp: p.hp };
        }
      }
      // Equal HP at the end is a draw
      const hpValues = Array.from(room.players.values()).map(p => p.hp ?? 0);
      const isDraw = hpValues.length > 1 && hpValues.every(h => h === hpValues[0]);
      if (isDraw) winner = null;

      const verdict = (room.mode === 'team_vs_boss' || room.mode === 'pve')
        ? roomManager.getPveVerdict(code)
        : null;
      // Team vs Boss is judged per player: one knocked-out teammate must not
      // cost the other their PERFECT / reward.
      const verdicts = {};
      const nearMisses = {};
      if (verdict) {
        const nQ = room.questions.length;
        for (const p of room.players.values()) {
          verdicts[p.id] = roomManager.getPlayerVerdict(code, p.id);
          nearMisses[p.id] = verdicts[p.id] === 'PERFECT' && (p.correctAnswerCount || 0) < nQ;
        }
      }
      const isPerfectFor = (p) => verdicts[p.id] === 'PERFECT' && !p.knockedOut;

      // ── PERFECT loot grants ────────────────────────────────────────────────
      const lootGrants = [];
      const cardGrants = [];
      const examGrants = [];
      const examVerdicts = {};
      if (room.isExam) {
        // Luyện thi: no outfit pieces / boss cards — each player's result goes to
        // their exam wallet (plays/wins/perfects per boss, +10 minutes per PERFECT),
        // exactly like the single-player exam.
        const nQ = room.questions.length;
        for (const p of room.players.values()) {
          let v = verdicts[p.id];
          if (!v) {   // 1 vs 1: PERFECT by the same 1-miss rule, otherwise win/lose
            if ((p.correctAnswerCount || 0) >= nQ - 1) v = 'PERFECT';
            else v = (winner && (winner.id === p.id || winner === p.id)) ? 'VICTORY' : 'DEFEAT';
          }
          examVerdicts[p.id] = v;
          if (!p.userId) continue;
          const boss = room.bossElement || room.stage;
          examGrants.push(examWallet.earn(p.userId, boss, v)
            .then(r => (r && r.ok ? { playerId: p.id, verdict: v, gained: r.gained || 0, newTier: r.newTier || null } : null))
            .catch(() => null));
        }
      } else if (verdict === 'PERFECT' && room.bossElement === 'mutant') {
        // The special boss gives phone-time cards instead of outfit pieces
        for (const p of room.players.values()) {
          if (!p.userId) continue;
          if (!isPerfectFor(p)) continue;   // per player: 1 miss allowed, not knocked out
          cardGrants.push(cards.grant(p.userId, room.matchDifficulty || 'hard', {
            questions: room.questions.length, mode: room.mode,
          }).then(r => (r.ok ? { playerId: p.id, card: r.card } : null)).catch(() => null));
        }
      } else if (verdict === 'PERFECT' && room.bossElement) {
        const elem = room.bossElement;
        for (const p of room.players.values()) {
          if (!p.userId) continue;
          // A player keeps the reward with at most one wrong answer (and still standing)
          if (!isPerfectFor(p)) continue;
          // Same rule as single player: easy -> weapon, medium -> outfit, hard -> full set
          const piecesToGrant = PERFECT_REWARD_PIECES[room.matchDifficulty] || [];
          if (piecesToGrant.length === 0) continue;
          const grant = db.unlockPiece(p.userId, elem, piecesToGrant);
          if (grant.ok && grant.newPieces.length > 0) {
            lootGrants.push({
              playerId: p.id,
              element: elem,
              newPieces: grant.newPieces,
              fullSetUnlocked: grant.fullSetUnlocked,
              updatedUser: grant.user,
            });
          }
        }
      }

      const gameOver = {
        hp: finalHp,
        bossHp: room.bossHp,
        bossMaxHp: room.bossMaxHp || room.totalHp,
        totalHp: room.totalHp,
    playerMaxHp: room.playerMaxHp || room.totalHp,
        winner,
        isDraw,
        mvp,
        scores,
        verdict,
        nearMiss: verdict === 'PERFECT' && !!room.perfectNearMiss,
        verdicts,
        nearMisses,
        knockedOut: Array.from(room.players.values()).filter(p => p.knockedOut).map(p => p.id),
        mode: room.mode,
        stage: room.stage || room.bossElement || 'thunder',
        element: room.bossElement || room.stage || 'thunder',
        difficulty: room.matchDifficulty || room.difficulty || 'hard',
        totalQuestions: room.questions?.length || room.totalHp || 0,
        lootGrants,
        cardGrants: [],
        isExam: !!room.isExam,
        examVerdicts,
        examGrants: [],
      };
      room.phase = 'GAME_OVER';
      if (cardGrants.length === 0 && examGrants.length === 0) {
        io.to(code).emit('game_over', gameOver);
      } else {
        // Card / wallet saves are async (MongoDB); wait so every player sees their reward
        Promise.all([Promise.all(cardGrants), Promise.all(examGrants)]).then(([cg, eg]) => {
          gameOver.cardGrants = cg.filter(Boolean);
          gameOver.examGrants = eg.filter(Boolean);
          io.to(code).emit('game_over', gameOver);
        }).catch((e) => {
          // a reward save failed (e.g. MongoDB hiccup): still end the match for everyone
          console.error('[game_over rewards]', e && e.stack || e);
          io.to(code).emit('game_over', gameOver);
        });
      }
    }
  } catch (e) {
    console.error('[review timeout]', e && e.stack || e);
  } }, reviewMs);
};

// Pieces remembered for a PERFECT match, by difficulty (dev runs grant nothing)
const PERFECT_REWARD_PIECES = {
  easy:   ['weapon'],
  medium: ['outfit'],
  hard:   ['weapon', 'outfit'],
};

/** Centralized function to start match for a room */
function startMatchForRoom(code, options = {}) {
  const room = roomManager.getRoom(code);
  if (!room || room.phase === 'QUESTION') return;

  roomManager.startGame(code, room.hostId);
  room.matchDifficulty = options.difficulty || 'hard';
  // Luyện thi in multiplayer: the room's "difficulty" is 'exam' -> the boss's
  // fixed exam set (all its questions, with figures), shuffled per player.
  room.isExam = room.matchDifficulty === 'exam';

  const BOSS_ELEMENTS = ['thunder', 'fire', 'frost', 'mutant'];
  const stage = options.element || room.stage || room.bossElement || 'thunder';
  const bossIdx = BOSS_ELEMENTS.indexOf(stage);

  // Load questions for the selected stage (50 questions hard bank)
  let bankQuestions = questionBank.sampleQuestions(stage, options.difficulty || 'hard');
  if (!bankQuestions || bankQuestions.length === 0) {
    bankQuestions = questionBank.getActiveQuestionBank(stage);
  }
  if (!bankQuestions || bankQuestions.length === 0) {
    bankQuestions = questionParser.getDemoQuestions();
  }

  if (room.isExam) {
    const examQs = questionBank.getExamQuestions(stage);
    if (examQs.length) bankQuestions = examQs;
  }
  roomManager.setQuestions(code, bankQuestions);
  // Each player gets their own set from this boss's bank (no shared questions,
  // so teammates/opponents can't prompt each other).
  const playerIds = Array.from(room.players.keys());
  // Exam: the set is fixed, so everyone gets the same questions but in their own
  // order with their own option order (still no prompting each other).
  const sets = room.isExam
    ? playerIds.map(() => questionBank.getExamQuestions(stage))
    : questionBank.sampleQuestionSets(stage, options.difficulty || 'hard', playerIds.length);
  if (sets.length === playerIds.length && sets.every(s => s.length === room.questions.length)) {
    room.playerQuestions = {};
    playerIds.forEach((id, i) => { room.playerQuestions[id] = sets[i]; });
    room.questions = sets[0];
  }
  room.stage = stage;
  room.bossElement = stage;
  room.bossIndex = bossIdx >= 0 ? bossIdx : 0;

  // Initialize 50 HP for players and boss
  roomManager.initHp(code);

  io.to(code).emit('game_started');
  io.to(code).emit('game_mode_set', {
    mode: room.mode,
    stage: room.stage,
    bossElement: room.stage,
    element: room.stage,
    isExam: !!room.isExam,
    totalHp: room.totalHp,
    playerMaxHp: room.playerMaxHp || room.totalHp,
    bossHp: room.bossHp,
    bossMaxHp: room.bossMaxHp || room.totalHp,
    players: roomManager.getPlayers(code),
  });

  const nextQ = roomManager.nextQuestion(code);
  if (nextQ) sendQuestion(code);
}

// ── Socket.io ─────────────────────────────────────────────────────────────────
io.on('connection', (socket) => {

  socket.on('create_room', ({ playerName, color, userId, equippedSet, inventory, equipped, mode, stage }) => {
    try {
      let serverInventory = inventory || { thunder: [], fire: [], frost: [] };
      if (userId) {
        try {
          const u = db.getUser(userId);
          if (u?.inventory) serverInventory = u.inventory;
        } catch(e) {}
      }
      const { code, players, hostId, mode: rMode, stage: rStage } = roomManager.createRoom(
        socket.id, playerName, color, userId, equippedSet || null, serverInventory, equipped || null, mode, stage
      );
      socket.join(code);
      socket.emit('room_created', { code, players, hostId, mode: rMode, stage: rStage });
    } catch (e) {
      console.error('[create_room]', e.message);
      socket.emit('error', { message: e.message });
    }
  });

  socket.on('join_room', ({ code, playerName, color, userId, equippedSet, inventory, equipped }) => {
    try {
      const cleanCode = (code || '').trim().toUpperCase();

      // Auto-dismantle any previous room where this user/socket was host
      for (const [rCode, room] of roomManager.rooms.entries()) {
        if (rCode !== cleanCode) {
          let isHost = (room.hostId === socket.id);
          if (!isHost) {
            for (const p of room.players.values()) {
              if (p.name === playerName || (userId && p.userId === userId)) {
                if (room.hostId === p.id) { isHost = true; break; }
              }
            }
          }
          if (isHost) {
            console.log(`[Room Cleanup] Auto-dismantling previous room ${rCode} for user ${playerName}`);
            io.to(rCode).emit('room_closed', { reason: 'Chủ phòng đã thoát hoặc tham gia phòng khác.' });
            roomManager.dismantleRoom(rCode);
          }
        }
      }

      let serverInventory = inventory || { thunder: [], fire: [], frost: [] };
      if (userId) {
        try {
          const u = db.getUser(userId);
          if (u?.inventory) serverInventory = u.inventory;
        } catch(e) {}
      }
      const { players, hostId, isFull, mode, stage } = roomManager.joinRoom(
        cleanCode, socket.id, playerName, color, userId, equippedSet || null, serverInventory, equipped || null
      );
      socket.join(cleanCode);
      socket.to(cleanCode).emit('player_joined', { players });
      socket.emit('room_joined', { code: cleanCode, players, hostId, mode, stage });

      // Broadcast updated player list so both clients see each other
      io.to(cleanCode).emit('player_joined', { players });
    } catch (e) {
      console.error('[join_room]', e.message);
      socket.emit('error', { message: e.message });
      socket.emit('join_error', { message: e.message });
    }
  });

  /** Helper to handle player ready state update */
  const handleReadyUpdate = (cleanCode, socketId, ready, equippedSet, equipped) => {
    const result = roomManager.setPlayerReady(cleanCode, socketId, ready, equippedSet, equipped);
    const { allReady, players, room } = result;

    // Broadcast room_state_update and player_ready_changed to both sockets
    io.to(cleanCode).emit('room_state_update', {
      code: cleanCode,
      mode: room.mode,
      stage: room.stage,
      host: room.host,
      guest: room.guest,
      players,
    });

    io.to(cleanCode).emit('player_ready_changed', {
      playerId: socketId,
      ready: Boolean(ready),
      players,
    });

    if (allReady) {
      console.log(`[Ready] Both players ready in room ${cleanCode}. Starting countdown!`);
      io.to(cleanCode).emit('match_countdown', {
        seconds: 3,
        code: cleanCode,
        mode: room.mode,
        stage: room.stage,
        players,
      });

      if (room.countdownTimer) clearTimeout(room.countdownTimer);
      room.countdownTimer = setTimeout(() => {
        const r = roomManager.getRoom(cleanCode);
        if (r && r.phase === 'LOBBY') {
          io.to(cleanCode).emit('match_start', {
            mode: r.mode,
            stage: r.stage,
            hostUser: r.host,
            guestUser: r.guest
          });
          startMatchForRoom(cleanCode, { difficulty: r.difficulty || 'hard' });
        }
      }, 3200);
    } else {
      // If countdown was in progress and someone unreadied, cancel it!
      if (room.countdownTimer) {
        clearTimeout(room.countdownTimer);
        room.countdownTimer = null;
        console.log(`[Ready] Countdown cancelled in room ${cleanCode} because a player unreadied.`);
        io.to(cleanCode).emit('match_countdown_cancelled', {
          reason: 'Một người chơi đã hủy sẵn sàng để chọn lại đồ.'
        });
      }
    }
  };

  /** Ready button toggle for players (Dual event support) */
  socket.on('player_ready_toggle', ({ roomCode, isReady, outfit }) => {
    try {
      const cleanCode = (roomCode || '').trim().toUpperCase();
      handleReadyUpdate(cleanCode, socket.id, isReady, outfit, { outfit, weapon: outfit });
    } catch (e) {
      console.error('[player_ready_toggle]', e.message);
      socket.emit('error', { message: e.message });
    }
  });

  socket.on('set_ready', ({ code, ready, equippedSet, equipped }) => {
    try {
      const cleanCode = (code || '').trim().toUpperCase();
      handleReadyUpdate(cleanCode, socket.id, ready, equippedSet, equipped);
    } catch (e) {
      console.error('[set_ready]', e.message);
      socket.emit('error', { message: e.message });
    }
  });

  /** Equipment change sync in lobby */
  socket.on('update_equipment', ({ code, equippedSet, equipped }) => {
    try {
      const cleanCode = (code || '').trim().toUpperCase();
      roomManager.updatePlayerEquipment(cleanCode, socket.id, equippedSet, equipped);
      const room = roomManager.getRoom(cleanCode);
      if (room) {
        io.to(cleanCode).emit('player_joined', { players: roomManager.getPlayers(cleanCode) });
      }
    } catch (e) {
      console.error('[update_equipment]', e.message);
    }
  });

  socket.on('leave_room', ({ code } = {}) => {
    try {
      const cleanCode = (code || '').trim().toUpperCase();
      let room = cleanCode ? roomManager.getRoom(cleanCode) : null;
      if (!room) {
        room = roomManager.findRoomByHost(socket.id);
      }
      if (room) {
        const rCode = room.code;
        if (room.countdownTimer) {
          clearTimeout(room.countdownTimer);
          room.countdownTimer = null;
          io.to(rCode).emit('match_countdown_cancelled', { reason: 'Một người chơi đã rời phòng.' });
        }
        if (room.hostId === socket.id) {
          console.log(`[leave_room] Host canceled room ${rCode}`);
          io.to(rCode).emit('room_closed', { reason: 'Chủ phòng đã hủy phòng.' });
          roomManager.dismantleRoom(rCode);
        } else {
          roomManager.removePlayer(socket.id);
          io.to(rCode).emit('player_left', { playerId: socket.id, players: roomManager.getPlayers(rCode) });
        }
        socket.leave(rCode);
      }
      socket.emit('room_left', { ok: true, code: cleanCode });
    } catch (e) {
      console.error('[leave_room]', e.message);
    }
  });

  /** Host selects game mode */
  socket.on('set_mode', ({ code, mode }) => {
    try {
      roomManager.setMode(code, mode, socket.id);
      const r = roomManager.getRoom(code);
      io.to(code).emit('mode_changed', { mode: r ? r.mode : mode });
    } catch (e) {
      console.error('[set_mode]', e.message);
      socket.emit('error', { message: e.message });
    }
  });

  /** Host selects stage / element */
  socket.on('set_stage', ({ code, stage }) => {
    try {
      roomManager.setStage(code, stage, socket.id);
      const r = roomManager.getRoom(code);
      io.to(code).emit('stage_changed', { stage: r ? r.stage : stage });
    } catch (e) {
      console.error('[set_stage]', e.message);
      socket.emit('error', { message: e.message });
    }
  });

  /** Host selects difficulty */
  socket.on('set_difficulty', ({ code, difficulty }) => {
    try {
      const cleanCode = (code || '').trim().toUpperCase();
      const diff = roomManager.setDifficulty(cleanCode, difficulty, socket.id);
      io.to(cleanCode).emit('difficulty_changed', { difficulty: diff });
    } catch (e) {
      console.error('[set_difficulty]', e.message);
      socket.emit('error', { message: e.message });
    }
  });

  /** Centralized battle launch validator */
  const handleLaunchBattle = (cleanCode) => {
    const room = roomManager.getRoom(cleanCode);
    if (!room || !room.host) {
      socket.emit('launch_error', { message: 'Phòng không tồn tại!' });
      socket.emit('start_error', { message: 'Phòng không tồn tại!' });
      return;
    }
    if (room.hostId !== socket.id) {
      socket.emit('launch_error', { message: 'Chỉ chủ phòng mới có quyền bắt đầu trận đấu!' });
      socket.emit('start_error', { message: 'Chỉ chủ phòng mới có quyền bắt đầu trận đấu!' });
      return;
    }
    if (!room.guest) {
      socket.emit('launch_error', { message: 'Cần đủ 2 người chơi trong phòng mới có thể bắt đầu!' });
      socket.emit('start_error', { message: 'Cần đủ 2 người chơi trong phòng mới có thể bắt đầu!' });
      return;
    }
    if (room.host.isReady && room.guest.isReady) {
      console.log(`[BATTLE START] Room ${cleanCode} launching! Mode: ${room.mode}`);
      io.to(cleanCode).emit('match_initialized', {
        mode: room.mode,
        element: room.element || room.stage,
        stage: room.stage || room.element,
        difficulty: room.difficulty || 'hard',
        host: room.host,
        guest: room.guest
      });
      io.to(cleanCode).emit('match_start', {
        mode: room.mode,
        stage: room.stage,
        hostUser: room.host,
        guestUser: room.guest
      });
      startMatchForRoom(cleanCode, {
        element: room.element || room.stage,
        difficulty: room.difficulty || 'hard'
      });
    } else {
      socket.emit('launch_error', { message: 'Cả hai người chơi phải bấm Sẵn sàng!' });
      socket.emit('start_error', { message: 'Cả hai người chơi đều phải bấm Sẵn sàng!' });
    }
  };

  /** Host explicit request to launch battle */
  socket.on('host_launch_battle', ({ roomCode }) => {
    try {
      const cleanCode = (roomCode || '').trim().toUpperCase();
      handleLaunchBattle(cleanCode);
    } catch (e) {
      console.error('[host_launch_battle]', e.message);
      socket.emit('launch_error', { message: e.message });
    }
  });

  socket.on('start_game_request', ({ roomCode }) => {
    try {
      const cleanCode = (roomCode || '').trim().toUpperCase();
      handleLaunchBattle(cleanCode);
    } catch (e) {
      console.error('[start_game_request]', e.message);
      socket.emit('start_error', { message: e.message });
    }
  });

  socket.on('start_game', ({ code, element, difficulty, testGear }) => {
    try {
      const cleanCode = (code || '').trim().toUpperCase();
      const room = roomManager.getRoom(cleanCode);
      if (room && room.host && room.guest && (!room.host.isReady || !room.guest.isReady)) {
        socket.emit('start_error', { message: 'Cả hai người chơi đều phải bấm Sẵn sàng!' });
        return;
      }
      startMatchForRoom(cleanCode, { element, difficulty, testGear });
    } catch (e) {
      console.error('[start_game]', e.message);
      socket.emit('error', { message: e.message });
    }
  });


  socket.on('submit_answer', ({ code, answer, index }) => {
    try {
      // An answer meant for another question (a late tap on the previous one)
      // must not be scored against the current question.
      const r0 = roomManager.getRoom(code);
      if (r0 && Number.isInteger(index) && index !== r0.currentIndex + 1) return;
      const { allAnswered } = roomManager.submitAnswer(code, socket.id, answer);
      if (allAnswered) resolveQuestion(code);
    } catch (e) { console.error('[submit_answer]', e.message); }
  });

  socket.on('player_move', ({ code, position, rotation }) => {
    try {
      socket.to(code).emit('player_moved', { playerId: socket.id, position, rotation });
    } catch (e) { console.error('[player_move]', e.message); }
  });

  // A phone that dropped its connection mid-match reconnects with a new socket id
  socket.on('rejoin_room', ({ code, oldId }) => {
    try {
      const room = roomManager.getRoom(code);
      const p = room && room.players.get(oldId);
      if (!room || !p) { socket.emit('rejoin_failed', { code }); return; }
      if (_dropTimers.has(oldId)) { clearTimeout(_dropTimers.get(oldId)); _dropTimers.delete(oldId); }
      roomManager.renamePlayer(code, oldId, socket.id);
      socket.join(code);
      io.to(code).emit('player_id_changed', { oldId, newId: socket.id });
      const hp = {};
      for (const q of room.players.values()) hp[q.id] = q.hp;
      socket.emit('hp_update', { hp, bossHp: room.bossHp, bossMaxHp: room.bossMaxHp, questionIndex: room.currentIndex, totalQuestions: room.totalHp });
      // Still answering the current question: send it again with the time left
      if (room.phase === 'QUESTION' && !p.hasSubmitted) {
        const q = roomManager.questionFor(room, socket.id);
        const left = Math.max(5, Math.round(((room.questionDeadline || Date.now()) - Date.now()) / 1000));
        if (q) socket.emit('question', {
          index: room.currentIndex + 1, total: room.questions.length,
          question: q.question, options: q.options, image: q.image || '', timeLimit: left,
        });
      }
      console.log(`[rejoin] ${oldId} -> ${socket.id} in ${code}`);
    } catch (e) { console.error('[rejoin_room]', e.message); }
  });

  socket.on('disconnect', () => {
    try {
      // Mid-match: keep the seat for 60 s so the phone can reconnect (screen off,
      // app switch, flaky Wi-Fi) instead of throwing the player out at once.
      const roomMid = roomManager.findRoomBySocket(socket.id);
      const inMatch = roomMid && roomMid.phase && !['LOBBY', 'WAITING', 'GAME_OVER'].includes(roomMid.phase) && roomMid.questions && roomMid.questions.length;
      if (inMatch) {
        const p = roomMid.players.get(socket.id);
        if (p) {
          p.disconnected = true;
          const code = roomMid.code, sid = socket.id;
          if (_dropTimers.has(sid)) clearTimeout(_dropTimers.get(sid));
          _dropTimers.set(sid, setTimeout(() => {
            _dropTimers.delete(sid);
            const r = roomManager.getRoom(code);
            const still = r && r.players.get(sid);
            if (!still || !still.disconnected) return;
            const result = roomManager.removePlayer(sid);
            if (result) io.to(result.code).emit('player_left', { playerId: sid, players: result.players, newHostId: result.newHostId });
          }, 60000));
          // don't make the teammate wait for an answer that can't come
          const { allAnswered } = roomManager.submitAnswer(code, '__none__', null);
          if (roomMid.phase === 'QUESTION' && allAnswered) resolveQuestion(code);
          return;
        }
      }
      const room = roomManager.findRoomBySocket(socket.id);
      if (room && room.countdownTimer) {
        clearTimeout(room.countdownTimer);
        room.countdownTimer = null;
        io.to(room.code).emit('match_countdown_cancelled', { reason: 'Một người chơi đã mất kết nối.' });
      }
      const result = roomManager.removePlayer(socket.id);
      if (result) {
        const { code, players, newHostId } = result;
        io.to(code).emit('player_left', { playerId: socket.id, players, newHostId });
      }
    } catch (e) { console.error('[disconnect]', e.message); }
  });
});

// ── Start ─────────────────────────────────────────────────────────────────────
const HOST = '0.0.0.0';
server.listen(PORT, HOST, () => {
  console.log(`[Quiz-Battle 3D] Server listening on ${HOST}:${PORT}`);
  const fireQ = questionBank.getActiveQuestionBank('fire');
  const frostQ = questionBank.getActiveQuestionBank('frost');
  const thunderQ = questionBank.getActiveQuestionBank('thunder');
  const mutantQ = questionBank.getActiveQuestionBank('mutant');
  console.log(`[VERIFY QUESTIONS] Fire: ${fireQ.length}, Frost: ${frostQ.length}, Thunder: ${thunderQ.length}, Mutant: ${mutantQ.length}`);
});
