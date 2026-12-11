import * as Arena         from './arena.js';
import * as Backdrops     from './backdrops.js';
import * as Player        from './player.js';
import * as PlayerManager from './playerManager.js';
import * as AnswerPads    from './answerPads.js';
import * as Effects       from './effects.js';
import * as Boss          from './boss.js';
// PERFECT with one miss leaves the boss on its last HP: knock it out anyway.
window.__nearMissBossDefeat = () => { try { Boss.triggerBossDefeat(Boss.getBossElement()); } catch (e) {} };
import { socket }         from '../socket.js';
import * as hud           from '../ui/hud.js';
import * as Audio         from '../audio.js';
import * as Combat        from './combat.js';

let scene, camera, renderer;
let clock    = new THREE.Clock();
let socketMoveInterval = null;

let gameMode   = 'pve';
let totalHp    = 10;
let bossActive = false;
let currentGameState = null;

let combatBusy    = false;
let pendingEvents = [];

// ── Fighter instances & positions ─────────────────────────────────────────────
let player1Instance = null;
let player2Instance = null;

const PLAYER_HOME = new THREE.Vector3(-4.5, 0.0, 0);
const BOSS_HOME   = new THREE.Vector3( 4.8, 0.0, 0);

// ── Arena Center & Camera Focus Target ────────────────────────────────────────
export const ARENA_CENTER = new THREE.Vector3(0, 1.8, 0);

// ── Camera Positions for Modes ───────────────────────────────────────────────
const CAM_POS_SINGLE = new THREE.Vector3(0, 3.8, 11.5);
const CAM_POS_TEAM   = new THREE.Vector3(0, 4.5, 14.5);
const CAM_POS_PVP    = new THREE.Vector3(0, 3.8, 12.0);
const CAM_POS        = CAM_POS_SINGLE.clone();

export function getDefaultCamPos() {
  const isTeam = (gameMode === 'team_vs_boss' || (gameMode === 'pve' && player2Instance));
  const isPvP  = (gameMode === 'pvp_1v1' || gameMode === 'pvp');
  if (isTeam) return CAM_POS_TEAM.clone();
  if (isPvP)  return CAM_POS_PVP.clone();
  return CAM_POS_SINGLE.clone();
}

export function getFighterInstance(playerId) {
  if (player2Instance && player2Instance.id === playerId) return player2Instance;
  if (player1Instance && (player1Instance.id === playerId || !playerId)) return player1Instance;
  return player1Instance;
}

// After a reconnect the server gives the player a new id (socket.js)
export function remapFighterId(oldId, newId) {
  if (player1Instance && player1Instance.id === oldId) player1Instance.id = newId;
  if (player2Instance && player2Instance.id === oldId) player2Instance.id = newId;
}
if (typeof window !== 'undefined') window.__remapFighterId = remapFighterId;

export function getFighters() {
  return { p1: player1Instance, p2: player2Instance };
}

// ── Scene Lights Reference ───────────────────────────────────────────────────
let sceneLights = null;

// ── Boss hit position for VFX ─────────────────────────────────────────────────
const BOSS_VFX_POS = new THREE.Vector3(4.8, 4.0, 0);

// ─────────────────────────────────────────────────────────────────────────────
// INIT SCENE
// ─────────────────────────────────────────────────────────────────────────────
function getViewportDimensions() {
  const vp = document.getElementById('arena-viewport') || document.body;
  const W  = Math.max(320, vp.clientWidth  || window.innerWidth  || 800);
  const H  = Math.max(240, vp.clientHeight || Math.floor((window.innerHeight || 600) * 0.75));
  return { W, H };
}

export function initScene(canvas) {
  if (renderer) {
    // Already initialised: a second renderer + render loop would double all animations
    onWindowResize();
    return;
  }
  const { W, H } = getViewportDimensions();

  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(W, H);
  Backdrops.resize(W, H);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type    = THREE.PCFSoftShadowMap;

  scene = new THREE.Scene();
  window.gameScene = scene;
  scene.background = new THREE.Color(0x0d0528);
  scene.fog = new THREE.FogExp2(0x0d0528, 0.022);

  camera = new THREE.PerspectiveCamera(fitCameraFov(W / H), W / H, 0.1, 500);
  camera.position.set(CAM_POS.x, CAM_POS.y, CAM_POS.z);
  camera.lookAt(ARENA_CENTER);

  // ── Lighting ──
  const ambient = new THREE.AmbientLight(0xffffff, 0.7);
  scene.add(ambient);

  const keyLight = new THREE.DirectionalLight(0xfff4cc, 1.0);
  keyLight.position.set(0, 15, 8); keyLight.castShadow = true;
  keyLight.shadow.mapSize.width = 1024; keyLight.shadow.mapSize.height = 1024;
  scene.add(keyLight);

  // Fill light from camera side to illuminate both fighters' faces
  const fillLight = new THREE.DirectionalLight(0x88aaff, 0.5);
  fillLight.position.set(0, 5, 8);
  scene.add(fillLight);

  // Rim light from behind for silhouette pop
  const rimLight = new THREE.DirectionalLight(0x4466ff, 0.35);
  rimLight.position.set(0, 6, -8);
  scene.add(rimLight);

  sceneLights = { ambient, keyLight, fillLight, rimLight };

  try {
    Arena.initArena(scene, sceneLights);
  } catch (err) {
    console.warn('[scene] initArena warning:', err);
  }
  try {
    Effects.initEffects(scene, camera);
  } catch (err) {
    console.warn('[scene] initEffects warning:', err);
  }

  window.addEventListener('resize', onWindowResize, false);
  // The quiz console under the arena grows/shrinks with each question, so the
  // arena (and the canvas) changes height without any window resize.
  const vpEl = document.getElementById('arena-viewport');
  if (vpEl && typeof ResizeObserver !== 'undefined') {
    let raf = 0;
    new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(onWindowResize); }).observe(vpEl);
  }
  animate();
}

// ─────────────────────────────────────────────────────────────────────────────
// START GAME
// ─────────────────────────────────────────────────────────────────────────────
let battleReady = false;
let isMatchInitiated = false;
let queuedQuestion = null;
let _lastQuestion = null;   // last question received, to re-show Q1 if a match (re)start wiped it

export function isBattleReady() {
  return battleReady;
}

export function queueFirstQuestion(data) {
  if (data) data.__queuedAt = Date.now();
  queuedQuestion = data;
}

export function displayQuestion(idx = 0) {
  if (queuedQuestion) {
    const qData = queuedQuestion;
    queuedQuestion = null;
    if (window.gameState) {
      window.gameState.currentQuestionIndex = (qData.index !== undefined ? qData.index - 1 : idx);
    }
    if (hud.showQuestion) hud.showQuestion(qData);
    internalOnQuestion(qData);
  }
}

// Normalize outfit key strictly to: 'default' | 'thunder' | 'fire' | 'frost'
export function getActivePlayerOutfit() {
  const raw = (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('selectedOutfit'))
    || (typeof localStorage !== 'undefined' && localStorage.getItem('selectedOutfit'))
    || 'default';
  const clean = raw.toLowerCase().trim();
  if (['default', 'thunder', 'fire', 'frost'].includes(clean)) {
    return clean;
  }
  return 'default';
}

// Multiplayer fires BOTH 'match_initialized' and 'game_started', so startGame
// can run twice at once. Each call gets a generation number; a call that is
// overtaken by a newer one throws away the fighters it loaded instead of
// leaving them in the scene (that was the "two bosses / four fighters" bug).
let _startGen = 0;
export async function startGame(gameState) {
  const myGen = ++_startGen;
  window.gameScene = scene;
  currentGameState = gameState;
  gameMode = gameState.mode || 'team_vs_boss';
  totalHp  = gameState.totalHp || 50;
  battleReady = false;
  isMatchInitiated = false;
  // A question left from the previous match must never open this one
  // (it showed up as a repeated question, scored against a different one).
  // But in multiplayer the server sends question 1 right after 'game_started',
  // BEFORE this runs (it waits a frame) — keep a fresh question 1 of this match.
  const freshQ1 = queuedQuestion && queuedQuestion.index === 1 &&
    (Date.now() - (queuedQuestion.__queuedAt || 0)) < 20000;
  if (!freshQ1) queuedQuestion = null;
  // Q1 may also have been shown already (scene still "ready" from an earlier
  // match) and then wiped by hud.init — queue it again so it's shown once loaded.
  if (!queuedQuestion && _lastQuestion && _lastQuestion.index === 1 &&
      (Date.now() - (_lastQuestion.__queuedAt || 0)) < 20000) {
    queuedQuestion = _lastQuestion;
  }
  _lastQuestion = null;

  const isPvP  = (gameMode === 'pvp_1v1' || gameMode === 'pvp');
  const isTeam = (gameMode === 'team_vs_boss' || gameMode === 'pve');

  // Show Pre-battle Loading Gate Overlay
  const loadingOverlay = document.getElementById('battle-loading-overlay');
  if (loadingOverlay) {
    loadingOverlay.style.display = 'flex';
    loadingOverlay.style.opacity = '1';
  }

  // 1. Players & Outfits setup
  const players = gameState.players || [];
  const myId    = socket.id || window.myId || gameState.myId;
  const p1Data  = players[0] || { name: gameState.myName, id: myId };
  const p2Data  = players[1] || null;

  const myOutfit = getActivePlayerOutfit();
  const p1Outfit = (p1Data.id === myId)
    ? myOutfit
    : (p1Data.equipped?.outfit || p1Data.equippedSet || 'default');
  const p2Outfit = (p2Data && p2Data.id === myId)
    ? myOutfit
    : (p2Data?.equipped?.outfit || p2Data?.equippedSet || 'default');

  // 2. Fighter Positions & Facing
  let p1Home, p2Home, p1Facing, p2Facing;
  if (isPvP) {
    // Mode B: 1 vs 1 PvP (Duels on Elemental Arena)
    // Player 1 at (-4.5, 0, 0) facing right (Math.PI / 2)
    // Player 2 at (4.5, 0, 0) facing left (-Math.PI / 2)
    p1Home   = { x: -4.5, y: 0, z: 0 };
    p1Facing = Math.PI / 2;
    p2Home   = { x: 4.5, y: 0, z: 0 };
    p2Facing = -Math.PI / 2;
  } else if (isTeam && p2Data) {
    // Mode A: Team vs Boss (2 Players vs 1 Elemental Boss)
    // Staggered so both are clearly visible from the front camera (they used to
    // share x = -4.5, one hidden behind the other):
    // Player 1 (Host) at (-5.6, 0, 1.4) — front left
    // Player 2 (Guest) at (-3.2, 0, -1.4) — back right
    p1Home   = { x: -5.6, y: 0, z: 1.4 };
    p1Facing = Math.PI / 2;
    p2Home   = { x: -3.2, y: 0, z: -1.4 };
    p2Facing = Math.PI / 2;
  } else {
    // Single Player vs Boss
    p1Home   = { x: -4.5, y: 0, z: 0 };
    p1Facing = Math.PI / 2;
    p2Home   = null;
    p2Facing = null;
  }

  // 3. Boss element determination
  const stageBossSelection = gameState.bossElement || gameState.stage || gameState.element || ((gameState.bossIndex !== undefined) ? gameState.bossIndex : 0);
  const activeBossType = (typeof stageBossSelection === 'string')
    ? stageBossSelection
    : (['thunder', 'fire', 'frost', 'mutant'][stageBossSelection] || 'thunder');

  console.log(`[BATTLE INIT] Mode: "${gameMode}" | P1: "${p1Outfit}" | P2: "${p2Outfit}" | Stage: "${activeBossType}"`);

  Arena.setArenaTheme(activeBossType);

  // Position Camera according to mode
  const defaultCam = getDefaultCamPos();
  camera.position.copy(defaultCam);
  camera.lookAt(ARENA_CENTER);

  // Clear old fighter instances
  if (player1Instance?.group) scene.remove(player1Instance.group);
  if (player2Instance?.group) scene.remove(player2Instance.group);
  player1Instance = null;
  player2Instance = null;

  const loadTasks = [];

  // Load Player 1
  loadTasks.push(
    Player.createPlayerInstance(scene, p1Outfit, p1Home, p1Facing).then(inst => {
      player1Instance = inst;
      player1Instance.id = p1Data.id;
      player1Instance.name = p1Data.name;
      return inst;
    })
  );

  // Load Player 2 (if present)
  if (p2Data && p2Home) {
    loadTasks.push(
      Player.createPlayerInstance(scene, p2Outfit, p2Home, p2Facing).then(inst => {
        player2Instance = inst;
        player2Instance.id = p2Data.id;
        player2Instance.name = p2Data.name;
        return inst;
      })
    );
  }

  // Load Boss (strictly if not PvP)
  if (!isPvP) {
    loadTasks.push(Boss.loadBossPoses(scene, activeBossType));
    bossActive = true;
  } else {
    bossActive = false;
    const oldBoss = Boss.getBossObject?.();
    if (oldBoss && scene.children.includes(oldBoss)) scene.remove(oldBoss);
  }

  let loaded = [];
  try {
    loaded = await Promise.all(loadTasks);
    console.log('[scene] Pre-battle gate: All 3D fighter assets mounted successfully!');
  } catch (err) {
    console.error('[scene] Pre-battle gate loading error:', err);
  }
  if (myGen !== _startGen) {
    // A newer startGame took over while we were loading: drop our fighters.
    for (const inst of loaded) {
      if (inst && inst.group && inst !== player1Instance && inst !== player2Instance) scene.remove(inst.group);
    }
    return;
  }

  // Position boss & setup boss HUD
  if (!isPvP) {
    const bossObj = Boss.getBossObject?.();
    if (bossObj) {
      // Boss positioned at (5.0, 0, 0) and scaled 2.0x in Team vs Boss
      const bossPos = (isTeam && p2Data) ? new THREE.Vector3(5.0, 0, 0) : BOSS_HOME;
      bossObj.position.copy(bossPos);
      // The rigged bosses are already built twice a player's height: no extra
      // 2x in team mode (it made the boss ~4x a player and clipped the frame).
      bossObj.scale.set(1.0, 1.0, 1.0);
      if (!scene.children.includes(bossObj)) scene.add(bossObj);
    }

    const bossData = Boss.getCurrentBossData?.() || { name: 'Boss', stage: 1, element: activeBossType };
    const bossInfoEl = document.getElementById('boss-info');
    if (bossInfoEl) {
      const elemEmoji = { thunder:'⚡', fire:'🔥', frost:'❄️', mutant:'🧬' }[activeBossType] || '👾';
      const stageNo   = { thunder:1, fire:2, frost:3, mutant:4 }[activeBossType] || bossData.stage || 1;
      const bossName  = { thunder:'Lôi Quái', fire:'Hỏa Ma Vương', frost:'Băng Tinh', mutant:'Băng nhân đột biến' }[activeBossType] || bossData.name;
      bossInfoEl.innerHTML =
        `<span class="boss-stage">${elemEmoji} Stage ${stageNo}</span>` +
        `<span class="boss-name">${bossName}</span>`;
      bossInfoEl.style.display = 'flex';
    }
  } else {
    const bossInfoEl = document.getElementById('boss-info');
    if (bossInfoEl) bossInfoEl.style.display = 'none';
  }

  // Fade out loading overlay
  battleReady = true;
  if (loadingOverlay) {
    loadingOverlay.style.opacity = '0';
    setTimeout(() => {
      loadingOverlay.style.display = 'none';
    }, 500);
  }

  // Start combat BGM once models are mounted in memory
  try {
    const combatBgmUrl = Audio.getActiveCombatBGMUrl(activeBossType);
    Audio.switchCombatBGM(combatBgmUrl);
  } catch (e) {}

  // Consolidate game initiation into a single entry point: Strictly display Question 1 first!
  if (!isMatchInitiated && queuedQuestion) {
    isMatchInitiated = true;
    if (window.gameState) window.gameState.currentQuestionIndex = 0;
    displayQuestion(0);
  }

  // Elemental set unlock hook - preserves chosen player outfit!
  window.__onThunderSetUnlocked = () => {
    if (window.gameState) {
      window.gameState.damagePerHit = 2;
      window.gameState.bossMaxHp    = (window.gameState.totalHp || totalHp) * 2;
    }
    const lightCols = { thunder:0x00ffff, fire:0xff4400, frost:0x88ccff };
    const flair = new THREE.PointLight(lightCols[activeBossType] || 0xffffff, 2.5, 16);
    flair.position.copy(PLAYER_HOME); flair.position.y = 3;
    scene.add(flair);
    setTimeout(() => scene.remove(flair), 4000);
    try {
      const saved = JSON.parse(localStorage.getItem('unlockedSets') || '[]');
      if (!saved.includes(setName)) { saved.push(setName); localStorage.setItem('unlockedSets', JSON.stringify(saved)); }
    } catch(e) {}
  };

  socketMoveInterval = setInterval(() => {
    const pos = Player.getPosition();
    socket.emit('player_move', { code: gameState.code, position:{x:pos.x,y:pos.y,z:pos.z}, rotation:{y:0} });
  }, 200);

  setTimeout(() => onWindowResize(), 60);
}

export function onQuestion(data) {
  if (data) { data.__queuedAt = Date.now(); _lastQuestion = data; }
  if (!battleReady) {
    if (data) data.__queuedAt = Date.now();
    queuedQuestion = data;
    console.log('[scene] Pre-battle gate active: Queuing Question 1 until models are ready');
    return;
  }
  queuedQuestion = null;
  isMatchInitiated = true;
  // Multiplayer: the next question (and its figure) only appears once the last
  // turn's animations have finished; the timer shows what is left of the
  // server's countdown, which started when the question was sent.
  const receivedAt = Date.now();
  const show = () => {
    const waited = (Date.now() - receivedAt) / 1000;
    if (waited > 0.3 && data && data.timeLimit) data.timeLimit = Math.max(5, Math.round(data.timeLimit - waited));
    if (hud.showQuestion) hud.showQuestion(data);
    internalOnQuestion(data);
  };
  whenCombatIdle(show, 12000);
}

function internalOnQuestion(data) {
  // Flush any stale combat events from the previous question cycle
  pendingEvents.length = 0;
  combatBusy = false;
  flushCombatIdleWaiters();
  if (window.gameState) {
    window.gameState.currentQuestionIndex = (data.index !== undefined ? data.index - 1 : 0);
    window.gameState.totalQuestions = data.total || window.gameState.totalHp;
  }
}
export function onAnswerResult(data) {
  if (hud.updateHpBars && data.hp) hud.updateHpBars(data.hp, null);
}
export function onPlayerMoved(data) {}


// ─────────────────────────────────────────────────────────────────────────────
// COMBAT ORCHESTRATION
// ─────────────────────────────────────────────────────────────────────────────
// Every mode (solo, 1 vs 1, 2 vs Boss, exam): the question's figure covers the
// arena, so it fades out FIRST and only then does the attack / hit play.
let _imageGate = Promise.resolve();
export function onCombatEvent({ events }) {
  _imageGate = _imageGate.then(() => (hud.hideQuestionImage ? hud.hideQuestionImage() : null)).catch(() => {});
  _imageGate.then(() => {
    pendingEvents.push(...events);
    if (!combatBusy) processNextEvent();
  });
}

// Callbacks waiting for the current combat animations (and HP changes) to finish
let combatIdleWaiters = [];

function flushCombatIdleWaiters() {
  const waiters = combatIdleWaiters;
  combatIdleWaiters = [];
  waiters.forEach((fire) => { try { fire(); } catch (e) { console.warn('[scene] idle waiter error:', e); } });
}

/**
 * Calls `cb` once no combat animation is running or queued (immediately if idle).
 * `maxWaitMs` is a safety net so a stuck animation can never block the match.
 */
export function whenCombatIdle(cb, maxWaitMs = 12000) {
  if (!combatBusy && pendingEvents.length === 0) { cb(); return; }
  let done = false;
  let timer = null;
  const fire = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    cb();
  };
  timer = setTimeout(fire, maxWaitMs);
  combatIdleWaiters.push(fire);
}

function processNextEvent() {
  if (pendingEvents.length === 0) { combatBusy = false; flushCombatIdleWaiters(); return; }
  combatBusy = true;
  const ev = pendingEvents.shift();
  if (ev && ev.questionNumber === undefined) {
    ev.questionNumber = window.gameState?.currentQuestionIndex !== undefined ? window.gameState.currentQuestionIndex + 1 : 1;
  }
  Combat.executeCombatTurn(ev, () => {
    combatBusy = false;
    processNextEvent();
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// HP UPDATE
// ─────────────────────────────────────────────────────────────────────────────
export function onHpUpdate({ hp, bossHp }) {
  if (hud.updateHpBars && hp) {
    hud.updateHpBars(hp, null);
  }
}

export function onSkinUploaded({ playerId, skinUrl, target }) {
  if (target === 'boss') Boss.applyBossSkin(skinUrl);
}

// ─────────────────────────────────────────────────────────────────────────────
// RESIZE
// ─────────────────────────────────────────────────────────────────────────────
// Narrow/tall arenas (portrait phones) keep the same horizontal field of view
// as a 1.6:1 arena, so both fighters stay in frame however tall the arena is.
const MIN_FRAMED_ASPECT = 1.6;
const BASE_FOV = 60;
function fitCameraFov(aspect) {
  if (aspect >= MIN_FRAMED_ASPECT) return BASE_FOV;
  const t = Math.tan(THREE.MathUtils.degToRad(BASE_FOV / 2)) * MIN_FRAMED_ASPECT / aspect;
  return Math.min(100, THREE.MathUtils.radToDeg(2 * Math.atan(t)));
}

export function onWindowResize() {
  if (!camera || !renderer) return;
  const { W, H } = getViewportDimensions();
  camera.aspect = W / H;
  camera.fov = fitCameraFov(camera.aspect);
  camera.updateProjectionMatrix();
  renderer.setSize(W, H);
  Backdrops.resize(W, H);
}

// ─────────────────────────────────────────────────────────────────────────────
// SLOW-MOTION & TIME SCALING
// ─────────────────────────────────────────────────────────────────────────────
let combatTimeScale = 1.0;
let slowMoTimer = null;

export function triggerCombatSlowMo(scale = 0.18, durationMs = 800) {
  combatTimeScale = scale;
  if (slowMoTimer) clearTimeout(slowMoTimer);
  slowMoTimer = setTimeout(() => {
    combatTimeScale = 1.0;
    slowMoTimer = null;
  }, durationMs);
}

export function setCombatTimeScale(scale = 1.0) {
  combatTimeScale = scale;
  if (slowMoTimer) {
    clearTimeout(slowMoTimer);
    slowMoTimer = null;
  }
}

export function getCombatTimeScale() {
  return combatTimeScale;
}

// ─────────────────────────────────────────────────────────────────────────────
// RENDER LOOP
// ─────────────────────────────────────────────────────────────────────────────
const _feet = new THREE.Vector3();
// Vertical lens shift (in NDC, + = up) that puts the fighters' feet on the
// arena picture's floor line. A view offset keeps perspective unchanged.
let _feetShiftNdc = 0;
function setFeetShift(ndc) {
  _feetShiftNdc = ndc;
  if (!camera) return;
  if (Math.abs(ndc) < 1e-4) { camera.clearViewOffset(); return; }
  camera.setViewOffset(1000, 1000, 0, ndc * 500, 1000, 1000);
}
function animate(time) {
  requestAnimationFrame(animate);
  if (typeof TWEEN !== 'undefined' && TWEEN.update) {
    try {
      TWEEN.update(time);
    } catch (e) {
      console.warn("TWEEN update error:", e);
    }
  }

  let dt = 0.016;
  try {
    if (clock) dt = Math.min(clock.getDelta(), 0.1) * combatTimeScale;
  } catch (e) {}

  try {
    if (Player.updatePlayer) Player.updatePlayer(dt, camera);
    if (Effects.update) Effects.update(dt);
    if (Arena.updateArena) Arena.updateArena(dt);
    if (bossActive && Boss.updateBoss) Boss.updateBoss(dt);
  } catch (err) {
    console.warn("[scene] Subsystem update error:", err);
  }

  try {
    if (camera) {
      camera.lookAt(ARENA_CENTER);
    }
    if (renderer && scene && camera) {
      if (Backdrops.isActive()) {
        // 2D animated arena picture first, then the 3D fighters on top of it
        // Feet row without our own lens shift (the shift is a constant NDC offset)
        _feet.set(0, 0, 0).project(camera);
        const baseFeet = _feet.y - _feetShiftNdc;
        renderer.autoClear = false;
        renderer.clear();
        Backdrops.render(renderer, dt, baseFeet);
        // If the picture could not bring its floor line to the feet (it is
        // already as low as it can go), bring the fighters down onto the floor.
        const row = Backdrops.getStandRow();
        const want = row == null ? 0 : (1 - 2 * row) - baseFeet;
        if (Math.abs(want - _feetShiftNdc) > 0.003) setFeetShift(want);
        renderer.clearDepth();
        renderer.render(scene, camera);
      } else {
        if (_feetShiftNdc) setFeetShift(0);
        renderer.autoClear = true;
        renderer.render(scene, camera);
      }
    }
  } catch (err) {
    console.error("Render loop error:", err);
  }
}

export function resetGameMatch() {
  pendingEvents = [];
  combatBusy = false;
  flushCombatIdleWaiters();
  isMatchInitiated = false;
  battleReady = false;
  queuedQuestion = null;
  _lastQuestion = null;
  if (socketMoveInterval) {
    clearInterval(socketMoveInterval);
    socketMoveInterval = null;
  }
  combatTimeScale = 1.0;
  if (slowMoTimer) clearTimeout(slowMoTimer);
  resetCameraToDefault(300);
  Player.resetPlayerState?.();
  Boss.resetBossState?.();
}

// ─────────────────────────────────────────────────────────────────────────────
// 5 DISTINCT CINEMATIC CAMERA SHOTS (PERFECT ARENA FOCUS & ZERO DRIFT)
// ─────────────────────────────────────────────────────────────────────────────
let activeCamTween = null;

export const CINEMATIC_SHOTS = [
  // Shot 1: Wide Orbit Sweep (210°) from Player to Boss
  { start: { x: -8.5, y: 4.2, z: 7.5 }, end: { x: 7.5, y: 3.8, z: -6.5 }, duration: 2500 },
  // Shot 2: Wide low-angle Hero Cam (player milestone 10-20-30-40-50).
  // Pulled far back on the player's side so the whole leap (up to y≈6) and the
  // downward slash on the boss stay in frame.
  { start: { x: -6.0, y: 2.2, z: 14.5 }, end: { x: -3.5, y: 2.8, z: 13.5 }, duration: 2200 },
  // Shot 3: Wide tilted Boss Cam (boss milestone 5-15-25-35-45).
  // High three-quarter view from the boss's side, sweeping toward the centre:
  // shows the whole arena floor, the boss from the side/front and the player.
  { start: { x: 7.0, y: 7.5, z: 14.5 }, end: { x: 3.5, y: 6.5, z: 14.0 }, duration: 2500 },
  // Shot 4: High Oblique Isometric Aerial (epic grand arena view)
  { start: { x: 0, y: 10.5, z: 10.5 }, end: { x: 2, y: 9.5, z: 9.5 }, duration: 2500 },
  // Shot 5: Side Action Tracking (gliding horizontally alongside combatants)
  { start: { x: -3.5, y: 3.2, z: 9.5 }, end: { x: 3.5, y: 3.2, z: 9.5 }, duration: 2200 }
];

let lastShotIndex = -1;

/**
 * Triggers one of 5 distinct cinematic camera shots.
 * When called with null, randomly picks one of the 5 shots (guaranteeing variety).
 * The focus target MUST ALWAYS stay locked to ARENA_CENTER (0, 1.8, 0)
 * so both Player and Boss NEVER leave the frame!
 *
 * @param {number|null} [shotNum=null] - 1 to 5 (or null for random)
 * @param {number|null} [durationOverride=null] - Custom duration in ms
 */
export function triggerCinematicShot(shotNum = null, durationOverride = null) {
  if (!camera || typeof TWEEN === 'undefined') return;

  if (activeCamTween) {
    activeCamTween.stop();
    activeCamTween = null;
  }

  let shot;
  if (shotNum !== null && shotNum >= 1 && shotNum <= CINEMATIC_SHOTS.length) {
    shot = CINEMATIC_SHOTS[shotNum - 1];
    lastShotIndex = shotNum - 1;
  } else {
    let idx = Math.floor(Math.random() * CINEMATIC_SHOTS.length);
    if (idx === lastShotIndex && CINEMATIC_SHOTS.length > 1) {
      idx = (idx + 1) % CINEMATIC_SHOTS.length;
    }
    lastShotIndex = idx;
    shot = CINEMATIC_SHOTS[idx];
  }

  const duration = durationOverride || shot.duration;
  const posObj = { x: shot.start.x, y: shot.start.y, z: shot.start.z };

  camera.position.set(posObj.x, posObj.y, posObj.z);
  camera.lookAt(ARENA_CENTER);

  const easeFunc = (TWEEN.Easing?.Sinusoidal?.InOut) || (TWEEN.Easing?.Quadratic?.InOut) || (TWEEN.Easing?.Linear?.None);

  activeCamTween = new TWEEN.Tween(posObj)
    .to({ x: shot.end.x, y: shot.end.y, z: shot.end.z }, duration)
    .easing(easeFunc)
    .onUpdate(() => {
      camera.position.set(posObj.x, posObj.y, posObj.z);
      camera.lookAt(ARENA_CENTER);
    })
    .onComplete(() => {
      activeCamTween = null;
    })
    .start();
}

/**
 * Smoothly interpolates the camera back to default arena viewing angle
 * @param {number} [duration=600]
 * @param {Function} [onDone]
 */
export function resetCameraToDefault(duration = 600, onDone = null) {
  if (!camera || typeof TWEEN === 'undefined') {
    if (onDone) onDone();
    return;
  }

  if (activeCamTween) {
    activeCamTween.stop();
    activeCamTween = null;
  }

  const startPos = camera.position.clone();
  const posObj = { x: startPos.x, y: startPos.y, z: startPos.z };
  const easeFunc = (TWEEN.Easing?.Sinusoidal?.InOut) || (TWEEN.Easing?.Quadratic?.Out);

  const targetCam = getDefaultCamPos();
  activeCamTween = new TWEEN.Tween(posObj)
    .to({ x: targetCam.x, y: targetCam.y, z: targetCam.z }, duration)
    .easing(easeFunc)
    .onUpdate(() => {
      camera.position.set(posObj.x, posObj.y, posObj.z);
      camera.lookAt(ARENA_CENTER);
    })
    .onComplete(() => {
      activeCamTween = null;
      if (onDone) onDone();
    })
    .start();
}



