const THREE = (typeof window !== 'undefined' && window.THREE) ? window.THREE : null;
import * as Effects from './effects.js';
import * as Audio from '../audio.js';
import { getVariant } from './bossVariants.js';
import { buildRig, aim, applyPose } from './rigSplit.js';

// ─────────────────────────────────────────────────────────────────────────────
// Boss Roster — 3 elemental stages + 1 bonus
// ─────────────────────────────────────────────────────────────────────────────
const BOSS_ROSTER = [
  // Stage 1 — Thunder Golem: dark rocky body, cyan/yellow seam cracks, lightning rod horns
  {
    name: 'Thunder Golem',
    element: 'thunder',
    stage: 1,
    bodyColor:   0x3a3a4a,   // dark slate-grey rock
    accentColor: 0x00ffdd,   // cyan seam glow
    eyeColor:    0xffee00,   // yellow lightning iris
    crackColor:  0x00ffff,   // electric seam crack
    emissive:    0x001010,
    scaleX:1.3, scaleY:1.0, scaleZ:1.1,
  },
  // Stage 2 — Flame Demon: fiery crimson/charcoal, magma shoulders, lava horns
  {
    name: 'Inferno Demon',
    element: 'fire',
    stage: 2,
    bodyColor:   0x2a0a00,   // charcoal-black
    accentColor: 0xff5500,   // lava orange
    eyeColor:    0xffee00,   // yellow inferno
    crackColor:  0xff2200,   // magma red
    emissive:    0x220500,
    scaleX:1.0, scaleY:1.05, scaleZ:1.0,
  },
  // Stage 3 — Frost Titan: glacial light-blue, semi-transparent ice pauldrons
  {
    name: 'Frost Titan',
    element: 'frost',
    stage: 3,
    bodyColor:   0x4488aa,   // glacial blue
    accentColor: 0xbbeeFF,   // ice crystal
    eyeColor:    0xffffff,   // blizzard white
    crackColor:  0x88ccff,   // ice vein blue
    emissive:    0x000818,
    scaleX:1.1, scaleY:1.1, scaleZ:1.0,
  },
  // Stage 4 — Shadow King (unchanged)
  {
    name: 'Shadow King',
    element: null,
    stage: 4,
    bodyColor:   0x1a0030,
    accentColor: 0xdaa520,
    eyeColor:    0x9b30ff,
    crackColor:  0x9b30ff,
    emissive:    0x0a0015,
    scaleX:1.0, scaleY:1.15, scaleZ:0.9,
  },
];

// ─── Module state ─────────────────────────────────────────────────────────────
export let bossGroup = null;
let bossScene = null;
let proceduralRoot = null;
let customBossModel = null;
let customBossRoot = null;
let isCustomBoss = false;
let is2DBoss = false;
let isDefeated = false;
let customBossMaterials = [];
let customBossOrigColors = [];
let customBossOrigEmissives = [];

let allBodyParts = [], originalColors = [], accentParts = [];
let idleTime = 0;
let currentBossData = BOSS_ROSTER[0];
let bossSkinPlane = null;
let elementalLightRef = null;
let bossArmLeftPivot = null;
let bossArmRightPivot = null;
let customBossBone = null;
let defeatCompleteCallbacks = [];

// Multi-Mesh Pose Switching State for Boss
export const BOSS_POSE_NAMES = ['idle', 'angry', 'attack', 'hit'];
let currentBossPose = 'idle';
export const bossPoses = {
  idle: null,
  angry: null,
  attack: null,
  hit: null
};
export const bossPoseMeshes = bossPoses;

export function getBossPose() {
  return currentBossPose;
}

let bossAngryAura = null;

export function startBossSuperSaiyanAura() {
  if (bossAngryAura) {
    bossAngryAura.dispose();
    bossAngryAura = null;
  }
  if (bossGroup && Effects.createBossSuperSaiyanAura) {
    bossAngryAura = Effects.createBossSuperSaiyanAura(bossGroup, currentBossData?.element || 'thunder');
  }
}

export function stopBossSuperSaiyanAura() {
  if (bossAngryAura) {
    bossAngryAura.dispose();
    bossAngryAura = null;
  }
}

export function setBossPose(poseName = 'idle') {
  currentBossPose = poseName;
  if (bossRig) {
    // Rigged boss: 'angry' plays the boss's own weapon-raise pose, held
    // briefly by playBossAttack's own timing (doc section 2.3); 'attack' has
    // no pose of its own — playBossAttack drives raise->chop/cast/smash
    // directly, so it's treated as idle if ever set on its own.
    const key = poseName === 'angry' ? 'raise' : poseName;
    const defs = getBossPoseDefs()[bossEl] || {};
    const target = defs[key] ? key : 'idle';
    if (!(target === toPoseName && poseBlendT >= 1)) {
      fromPoseName = toPoseName; toPoseName = target; poseBlendT = 0;
    }
  } else {
    const targetMesh = bossPoses[poseName] || bossPoses.idle;
    for (const name of BOSS_POSE_NAMES) {
      const mesh = bossPoses[name];
      if (mesh) {
        mesh.visible = (mesh === targetMesh);
      }
    }
  }

  // The aura flares up instantly when setBossPose('angry') is triggered
  // and smoothly dissipates when transitioning to attack or idle.
  if (poseName === 'angry') {
    startBossSuperSaiyanAura();
  } else {
    stopBossSuperSaiyanAura();
  }
}
if (typeof window !== 'undefined') window.setBossPose = setBossPose;

// Universal Procedural Boss Arm Pivot & Compound Limb Hierarchy
export let bossCombatArmCompound = null;
export let bossArmPivot = null;
export function getBossCombatArmCompound() {
  return bossCombatArmCompound || bossArmPivot || getBossArmPivot();
}
export function getBossArmPivot() {
  return bossCombatArmCompound || bossArmPivot || bossArmRightPivot || customBossBone;
}

// Internal Tween engine for bulletproof hammer slam kinematics
const _bossActiveTweens = [];
class MiniTween {
  constructor(target) {
    this.target = target;
    this.toValues = {};
    this.fromValues = {};
    this.duration = 100;
    this.onCompleteCb = null;
    this.onUpdateCb = null;
    this.startTime = null;
    this._easing = null;
  }
  to(values, duration) {
    this.toValues = values;
    this.duration = duration || 100;
    return this;
  }
  easing(fn) {
    this._easing = fn;
    return this;
  }
  onUpdate(cb) {
    this.onUpdateCb = cb;
    return this;
  }
  onComplete(cb) {
    this.onCompleteCb = cb;
    return this;
  }
  start() {
    this.startTime = performance.now();
    for (const k in this.toValues) {
      if (this.target && this.target[k] !== undefined) {
        this.fromValues[k] = this.target[k];
      }
    }
    _bossActiveTweens.push(this);
    return this;
  }
  update(now) {
    const elapsed = now - this.startTime;
    const t = Math.min(1, Math.max(0, elapsed / Math.max(1, this.duration)));
    const ease = this._easing ? this._easing(t) : (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t);
    for (const k in this.toValues) {
      if (this.target && this.fromValues[k] !== undefined) {
        this.target[k] = this.fromValues[k] + (this.toValues[k] - this.fromValues[k]) * ease;
      }
    }
    if (this.onUpdateCb) this.onUpdateCb(ease);
    if (t >= 1) {
      if (this.onCompleteCb) this.onCompleteCb();
      return true;
    }
    return false;
  }
}

const TWEEN = {
  Tween: MiniTween,
  Easing: {
    Quadratic: {
      In: (t) => t * t,
      Out: (t) => t * (2 - t),
      InOut: (t) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
    }
  },
  update() {
    const now = performance.now();
    for (let i = _bossActiveTweens.length - 1; i >= 0; i--) {
      if (_bossActiveTweens[i].update(now)) {
        _bossActiveTweens.splice(i, 1);
      }
    }
  }
};

let anim = { active:false, type:null, t:0, duration:0, dodgeDir:1 };
const BOSS_HOME = { x:4.8, y:0.0, z:0.0 };   // face-to-face with player at x:-4.5

// ─────────────────────────────────────────────────────────────────────────────
// RIGGED 3D BOSSES (docs/AG_BOSS_3D.md) — fire / frost / thunder / mutant
// Single GLB per boss, cut into rigid parts by rigSplit.buildRig(), same
// pipeline as the player's characters3d. Replaces the old 4-GLB pose-swap
// system for all 4 bosses.
// ─────────────────────────────────────────────────────────────────────────────
let bossRig = null;        // buildRig() result for the currently-loaded boss
let bossEl = 'thunder';    // which model/rig is loaded: fire | frost | thunder | mutant
let fromPoseName = 'idle', toPoseName = 'idle', poseBlendT = 1;
const POSE_BLEND_DUR = 0.15;
const BOSS_EASE = t => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

// Sword rest direction (shoulder->hand) and blade direction, at rig rest pose
// — doc section 1. Thunder and "Băng nhân đột biến" share the same formula,
// only the rest directions differ (mutant's sword sits slightly differently).
const SWORD_REST = {
  thunder: { arm: [-0.07, -0.24, 0.08], blade: [-0.01, 0.32, 0.5] },
  mutant:  { arm: [-0.05, -0.22, 0.14], blade: [0.47, 0.32, 0.49] },
};

let _bossPoseDefsCache = null;
function getBossPoseDefs() {
  if (_bossPoseDefsCache) return _bossPoseDefsCache;
  const T = THREE || (typeof window !== 'undefined' ? window.THREE : null);
  const E = (x, y, z) => new T.Quaternion().setFromEuler(new T.Euler(x, y, z));
  // L(qArm, from, to) = qArm⁻¹ · aim(from, to) — weapon direction in the arm's
  // own frame, same formula as player.js's `local()` (doc section 1).
  const L = (qArm, from, to) => qArm.clone().invert().multiply(aim(from, to));

  // Shared across all 4 bosses (doc section 1): tilt back on hit, fling arms
  // out if the rig has them (applyPose silently skips joints a rig lacks).
  const HIT = {
    torso: E(-0.35, 0, 0), head: E(-0.3, 0, 0),
    armR: E(-0.4, 0, -0.3), armL: E(-0.4, 0, 0.3),
  };

  const defs = {};

  defs.fire = {
    idle: {},
    raise: { weapon: E(-0.5, 0, -1.1), torso: E(-0.25, 0, 0), head: E(-0.15, 0, 0) },
    smash: { weapon: E(1.7, 0, -1.1), torso: E(0.45, 0, 0), head: E(0.2, 0, 0), legR: E(-0.3, 0, 0), legL: E(0.25, 0, 0) },
    hit: HIT,
  };

  defs.frost = {
    idle: {},
    raise: { armR: E(-2.6, 0, 0.15), weapon: E(2.6, 0, 0), torso: E(-0.1, 0, 0) },
    cast: { armR: E(-1.3, 0, 0), weapon: E(2.55, 0, 0), torso: E(0.1, 0, 0), armL: E(-0.6, 0, 0.4) },
    hit: HIT,
  };

  for (const key of ['thunder', 'mutant']) {
    const { arm, blade } = SWORD_REST[key];
    const qU = aim(arm, [-0.15, 1, -0.25]);
    const qD = aim(arm, [0, -0.35, 1]);
    defs[key] = {
      idle: {},
      raise: { armR: qU, weapon: L(qU, blade, [0.1, 0.5, -0.85]), torso: E(-0.2, 0, 0), head: E(-0.1, 0, 0), armL: E(-0.6, 0, 0.5) },
      chop: { armR: qD, weapon: L(qD, blade, [0.05, -0.55, 1]), torso: E(0.4, 0, 0), head: E(0.15, 0, 0), legR: E(-0.4, 0, 0), legL: E(0.3, 0, 0), armL: E(0.3, 0, 0.3) },
      hit: HIT,
    };
  }

  _bossPoseDefsCache = defs;
  return defs;
}

/** Advance the current boss's pose blend + idle breathing. Called from updateBoss(dt). */
function tickBossPose(dt) {
  if (!bossRig) return;
  const defs = getBossPoseDefs()[bossEl] || {};
  poseBlendT = Math.min(1, poseBlendT + dt / POSE_BLEND_DUR);
  applyPose(bossRig, defs[fromPoseName] || {}, defs[toPoseName] || {}, BOSS_EASE(poseBlendT));
  // "Thở" nhẹ: torso nhún theo sin, biên độ ~0.5% chiều cao (6.4 * 0.005).
  bossRig.joints.torso.position.y += Math.sin(performance.now() * 0.003) * (6.4 * 0.005);
}

/** World-space point near the weapon's business end, for VFX anchoring. */
function bossWeaponTip(localOffset) {
  const wj = bossRig?.joints?.weapon;
  if (!wj) return bossGroup ? bossGroup.position.clone() : new THREE.Vector3();
  wj.updateMatrixWorld(true);
  return wj.localToWorld(new THREE.Vector3(...localOffset));
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function makeMat(color, emissive) {
  return new THREE.MeshLambertMaterial({ color, emissive: emissive||0 });
}
function box(w,h,d,mat) { return new THREE.Mesh(new THREE.BoxGeometry(w,h,d), mat); }
function trackBody(mesh) { allBodyParts.push(mesh); originalColors.push(mesh.material.color.getHex()); }
function addToBoss(mesh) {
  if (proceduralRoot) proceduralRoot.add(mesh);
  else if (bossGroup) bossGroup.add(mesh);
}

// ─── Clean Boss Interface & No Accessory Meshes ──────────────────────────────
export function playGuaranteedBossHammerSlam(element, onImpact, onComplete) {
  if (onImpact) onImpact();
  if (onComplete) onComplete();
}

// ─────────────────────────────────────────────────────────────────────────────
// STAGE 1 — Thunder Golem
// Dark slate-grey rocky body, glowing cyan seam cracks, twin lightning-rod horns
// ─────────────────────────────────────────────────────────────────────────────
function buildThunderGolem(d) {
  const rock  = makeMat(d.bodyColor, d.emissive);
  const crack = makeMat(d.crackColor);
  const eye   = makeMat(d.eyeColor);
  const dark  = makeMat(0x111111);

  // Head — square and massive
  const head = box(2.8, 2.6, 2.6, rock.clone());
  head.position.set(0, 6.2, 0);
  trackBody(head); addToBoss(head);

  // Lightning-rod horns (tall thin prisms, yellow tips)
  for (const s of [-1,1]) {
    const rod = box(0.22, 2.2, 0.22, makeMat(0x555566));
    rod.position.set(s*0.7, 2.1, 0); head.add(rod);
    const tip = box(0.32, 0.5, 0.32, makeMat(d.eyeColor));
    tip.position.set(0, 1.3, 0); rod.add(tip);
    // Electric arc connector between horns
    if (s===1) {
      const arc = box(1.4*2, 0.1, 0.1, makeMat(d.crackColor));
      arc.position.set(0, 2.2, 0); head.add(arc); accentParts.push(arc);
    }
  }

  // V-brow (angry)
  for (const s of [-1,1]) {
    const brow = box(1.1,0.45,0.55, dark.clone());
    brow.position.set(s*0.6, 0.72, 1.36); brow.rotation.z = s*-0.35;
    head.add(brow);
  }

  // Glowing eyes — cyan/yellow
  for (const s of [-1,1]) {
    const e = box(0.55,0.42,0.15, eye.clone());
    e.position.set(s*0.7, 0.12, 1.35); head.add(e);
  }

  // Seam cracks on face
  const crackH = box(2.0,0.08,0.12, crack.clone());
  crackH.position.set(0,0,1.35); head.add(crackH); accentParts.push(crackH);
  const crackV = box(0.08,1.4,0.12, crack.clone());
  crackV.position.set(0,0.1,1.35); head.add(crackV); accentParts.push(crackV);

  // Angry mouth — dark slit
  const mouth = box(1.6,0.22,0.12, dark.clone());
  mouth.position.set(0,-0.62,1.35); head.add(mouth);
  for (let i=-1;i<=1;i++) {
    const tooth = box(0.26,0.28,0.12, makeMat(0xddddcc));
    tooth.position.set(i*0.44,-0.44,1.35); head.add(tooth);
  }

  // Torso — heavy, with glowing seam stripes
  const torso = box(3.4, 3.8, 1.6, rock.clone());
  torso.position.set(0, 2.4, 0); trackBody(torso); addToBoss(torso);

  // Seam cracks on torso
  const tCrack = box(3.4,0.1,1.65, crack.clone());
  tCrack.position.set(0,0.4,0); torso.add(tCrack); accentParts.push(tCrack);
  const tCrack2 = box(3.4,0.1,1.65, crack.clone());
  tCrack2.position.set(0,-0.9,0); torso.add(tCrack2); accentParts.push(tCrack2);

  // Boulder shoulder pads with cyan trim
  for (const s of [-1,1]) {
    const pad = box(1.4,1.4,1.4, rock.clone());
    pad.position.set(s*2.6,3.6,0); addToBoss(pad); trackBody(pad);
    const trim = box(1.45,0.12,1.45, crack.clone());
    trim.position.set(0,0.65,0); pad.add(trim); accentParts.push(trim);
  }

  // Arms — thick rocky
  for (const s of [-1,1]) {
    const arm = box(1.2,3.2,1.2, rock.clone());
    arm.position.set(s*2.5,1.8,0); trackBody(arm); addToBoss(arm);
    // Seam on arm
    const aCrack = box(1.25,0.08,1.25, crack.clone());
    aCrack.position.set(0,0,0); arm.add(aCrack); accentParts.push(aCrack);
  }

  // Legs — stocky
  for (const s of [-1,1]) {
    const leg = box(1.3,2.8,1.3, rock.clone());
    leg.position.set(s*0.85,-1.4,0); trackBody(leg); addToBoss(leg);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// STAGE 2 — Inferno Demon
// Fiery charcoal/crimson body, magma-glow shoulders, curved lava horns
// ─────────────────────────────────────────────────────────────────────────────
function buildInfernoDemon(d) {
  const body  = makeMat(d.bodyColor, d.emissive);
  const magma = makeMat(d.crackColor);
  const lava  = makeMat(d.accentColor);
  const eye   = makeMat(d.eyeColor);
  const dark  = makeMat(0x100000);

  // Head
  const head = box(2.4,2.4,2.4, body.clone());
  head.position.set(0,5.8,0); trackBody(head); addToBoss(head);

  // Curved lava horns — two segments each
  for (const s of [-1,1]) {
    const h1 = box(0.5,1.6,0.5, lava.clone());
    h1.position.set(s*0.8,1.7,0); h1.rotation.z = s*0.45; head.add(h1); accentParts.push(h1);
    const h2 = box(0.32,1.0,0.32, eye.clone());
    h2.position.set(0,0.95,0); h1.add(h2); accentParts.push(h2);
    // Ember tip
    const tip = box(0.2,0.3,0.2, makeMat(0xffffff));
    tip.position.set(0,0.6,0); h2.add(tip);
  }

  // V-brow (dark)
  for (const s of [-1,1]) {
    const brow = box(0.85,0.3,0.14, dark.clone());
    brow.position.set(s*0.48,0.55,1.27); brow.rotation.z = -s*0.45;
    head.add(brow);
  }

  // Glowing eyes
  for (const s of [-1,1]) {
    const e = box(0.6,0.5,0.15, eye.clone());
    e.position.set(s*0.6,0.12,1.25); head.add(e);
    // Inner pupil slit
    const sl = box(0.12,0.55,0.1, dark.clone());
    sl.position.set(0,0,0.05); e.add(sl);
  }

  // Angry mouth + flame fangs
  const mouthBg = box(1.7,0.55,0.12, dark.clone());
  mouthBg.position.set(0,-0.55,1.27); head.add(mouthBg);
  for (let i=-1;i<=1;i++) {
    const fang = box(0.22,0.35,0.1, lava.clone());
    fang.position.set(i*0.5,-0.32,1.28); head.add(fang); accentParts.push(fang);
  }

  // Torso — charcoal with magma lines
  const torso = box(3.0,3.6,1.5, body.clone());
  torso.position.set(0,2.2,0); trackBody(torso); addToBoss(torso);

  // Magma crack lines on torso
  for (const yOff of [0.5,-0.5]) {
    const mc = box(3.05,0.1,1.55, magma.clone());
    mc.position.set(0,yOff,0); torso.add(mc); accentParts.push(mc);
  }
  // Magma chest glow
  const chest = box(1.4,1.4,0.2, makeMat(0xff3300));
  chest.position.set(0,0.4,0.8); torso.add(chest); accentParts.push(chest);

  // Magma shoulders (glowing rounded pads)
  for (const s of [-1,1]) {
    const pad = box(1.3,0.9,1.3, lava.clone());
    pad.position.set(s*2.15,3.8,0); addToBoss(pad); accentParts.push(pad);
    // Molten surface dimple
    const core = box(0.6,0.4,0.6, eye.clone());
    core.position.set(0,0.35,0); pad.add(core); accentParts.push(core);
  }

  // Dynamic Shoulders & Arms with hammer kinematics
  bossArmLeftPivot = new THREE.Group();
  bossArmLeftPivot.name = 'BossArmLeftPivot';
  bossArmLeftPivot.position.set(-2.15, 3.4, 0);

  bossArmRightPivot = new THREE.Group();
  bossArmRightPivot.name = 'BossArmRightPivot';
  bossArmRightPivot.position.set(2.15, 3.4, 0);

  addToBoss(bossArmLeftPivot);
  addToBoss(bossArmRightPivot);

  // Left arm
  const armL = box(1.1, 3.2, 1.1, body.clone());
  armL.position.set(0, -1.4, 0);
  trackBody(armL);
  bossArmLeftPivot.add(armL);
  for (const c of [-1, 1]) {
    const claw = box(0.3, 0.6, 0.3, lava.clone());
    claw.position.set(c * 0.25, -1.8, 0); armL.add(claw); accentParts.push(claw);
  }

  // Right arm holding Fire Warhammer
  const armR = box(1.1, 3.2, 1.1, body.clone());
  armR.position.set(0, -1.4, 0);
  trackBody(armR);
  bossArmRightPivot.add(armR);
  for (const c of [-1, 1]) {
    const claw = box(0.3, 0.6, 0.3, lava.clone());
    claw.position.set(c * 0.25, -1.8, 0); armR.add(claw); accentParts.push(claw);
  }

  // Legs
  for (const s of [-1,1]) {
    const leg = box(1.2,3.0,1.2, body.clone());
    leg.position.set(s*0.75,-1.5,0); trackBody(leg); addToBoss(leg);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// STAGE 3 — Frost Titan
// Glacial light-blue body, jagged crystalline ice pauldrons, cold-white eyes
// ─────────────────────────────────────────────────────────────────────────────
function buildFrostTitan(d) {
  const ice    = makeMat(d.bodyColor, d.emissive);
  const shard  = makeMat(d.accentColor);
  const vein   = makeMat(d.crackColor);
  const eye    = makeMat(d.eyeColor);
  const dark   = makeMat(0x001828);

  // Head — slightly wider, glacial
  const head = box(2.5,2.4,2.4, ice.clone());
  head.position.set(0,5.9,0); trackBody(head); addToBoss(head);

  // Ice crown — jagged crystal spikes
  for (let i=0;i<5;i++) {
    const angle = (i/5)*Math.PI*2;
    const cr = box(0.28, 0.7+Math.random()*0.8, 0.28, shard.clone());
    cr.position.set(Math.cos(angle)*0.9, 1.5+Math.random()*0.4, Math.sin(angle)*0.5);
    cr.rotation.z = (Math.random()-0.5)*0.4;
    head.add(cr); accentParts.push(cr);
  }

  // Ice-blue vein lines on face
  const vH = box(2.0,0.07,0.1, vein.clone());
  vH.position.set(0,0.05,1.26); head.add(vH); accentParts.push(vH);

  // V-brow (dark ice)
  for (const s of [-1,1]) {
    const brow = box(0.9,0.28,0.14, dark.clone());
    brow.position.set(s*0.48,0.52,1.27); brow.rotation.z = -s*0.42; head.add(brow);
  }

  // Eyes — white, cold, piercing
  for (const s of [-1,1]) {
    const e = box(0.55,0.48,0.15, eye.clone());
    e.position.set(s*0.62,0.1,1.26); head.add(e);
    // Ice-blue pupil
    const pu = box(0.2,0.48,0.1, vein.clone());
    pu.position.set(0,0,0.05); e.add(pu);
  }

  // Icy snarl mouth
  const mBar = box(1.5,0.2,0.1, dark.clone());
  mBar.position.set(0,-0.5,1.27); head.add(mBar);
  for (let i=-2;i<=2;i++) {
    if(i===0) continue;
    const tooth = box(0.18,0.3,0.1, shard.clone());
    tooth.position.set(i*0.28,-0.32,1.28); head.add(tooth); accentParts.push(tooth);
  }

  // Torso — glacial with ice vein lines
  const torso = box(3.2,3.6,1.5, ice.clone());
  torso.position.set(0,2.2,0); trackBody(torso); addToBoss(torso);

  // Veins on torso
  const tv = box(3.25,0.06,1.55, vein.clone());
  tv.position.set(0,0.2,0); torso.add(tv); accentParts.push(tv);
  const tv2 = box(3.25,0.06,1.55, vein.clone());
  tv2.position.set(0,-0.8,0); torso.add(tv2); accentParts.push(tv2);

  // Jagged crystalline ice pauldrons
  for (const s of [-1,1]) {
    const base = box(1.6,1.0,1.6, ice.clone());
    base.position.set(s*2.3,3.6,0); addToBoss(base); trackBody(base);
    // Crystal spikes on pauldrons
    for (let j=0;j<4;j++) {
      const sp = box(0.22,0.55+j*0.18,0.22, shard.clone());
      sp.position.set((j%2-0.5)*0.6, 0.6+j*0.1, (j<2?0.5:-0.5));
      sp.rotation.z = s*(0.2+j*0.1);
      base.add(sp); accentParts.push(sp);
    }
  }

  // Dynamic Shoulders & Arms with hammer kinematics
  bossArmLeftPivot = new THREE.Group();
  bossArmLeftPivot.name = 'BossArmLeftPivot';
  bossArmLeftPivot.position.set(-2.15, 3.4, 0);

  bossArmRightPivot = new THREE.Group();
  bossArmRightPivot.name = 'BossArmRightPivot';
  bossArmRightPivot.position.set(2.15, 3.4, 0);

  addToBoss(bossArmLeftPivot);
  addToBoss(bossArmRightPivot);

  // Left arm
  const armL = box(1.15, 3.0, 1.15, ice.clone());
  armL.position.set(0, -1.4, 0);
  trackBody(armL);
  bossArmLeftPivot.add(armL);
  const avL = box(1.2, 0.07, 1.2, vein.clone());
  avL.position.set(0, 0, 0); armL.add(avL); accentParts.push(avL);

  // Right arm holding Glacial Frost Warhammer
  const armR = box(1.15, 3.0, 1.15, ice.clone());
  armR.position.set(0, -1.4, 0);
  trackBody(armR);
  bossArmRightPivot.add(armR);
  const avR = box(1.2, 0.07, 1.2, vein.clone());
  avR.position.set(0, 0, 0); armR.add(avR); accentParts.push(avR);

  // Legs
  for (const s of [-1,1]) {
    const leg = box(1.25,2.8,1.25, ice.clone());
    leg.position.set(s*0.82,-1.4,0); trackBody(leg); addToBoss(leg);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// STAGE 4 — Shadow King (preserved)
// ─────────────────────────────────────────────────────────────────────────────
function buildShadowKing(d) {
  const mat  = makeMat(d.bodyColor, d.emissive);
  const gold = makeMat(d.accentColor);
  const eyeM = makeMat(d.eyeColor);
  const dark = makeMat(0x050008);

  const head = box(2.4,2.4,2.4, mat.clone());
  head.position.set(0,5.8,0); trackBody(head); addToBoss(head);

  const hood = box(2.8,1.0,2.8, mat.clone());
  hood.position.set(0,1.6,0); head.add(hood); trackBody(hood);

  for (let i=-1;i<=1;i++) {
    const spike = box(0.4,0.9,0.4, gold.clone());
    spike.position.set(i*0.75,2.2,0); head.add(spike); accentParts.push(spike);
  }
  for (const s of [-1,1]) {
    const brow = box(0.8,0.22,0.14, gold.clone());
    brow.position.set(s*0.46,0.44,1.27); brow.rotation.z = -s*0.5;
    head.add(brow); accentParts.push(brow);
    const eye2 = box(0.55,0.55,0.15, eyeM.clone());
    eye2.position.set(s*0.55,0.12,1.25); head.add(eye2);
  }
  const smirkL = box(0.7,0.18,0.1, dark.clone()); smirkL.position.set(-0.32,-0.48,1.27); smirkL.rotation.z=0.25; head.add(smirkL);
  const smirkR = box(0.5,0.14,0.1, dark.clone()); smirkR.position.set(0.36,-0.4,1.27); smirkR.rotation.z=-0.1; head.add(smirkR);
  const fang = box(0.16,0.28,0.1, gold.clone()); fang.position.set(-0.16,-0.32,1.28); head.add(fang); accentParts.push(fang);

  const torso = box(3.2,4.0,1.4, mat.clone());
  torso.position.set(0,2.0,0); trackBody(torso); addToBoss(torso);
  [[-2.05,0],[2.05,0]].forEach(([y,_])=>{ const t=box(3.4,0.3,1.5,gold.clone()); t.position.set(0,y,0); torso.add(t); accentParts.push(t); });

  for (const s of [-1,1]) {
    const arm = box(1.2,3.2,1.2, mat.clone());
    arm.position.set(s*2.2,2.0,0); trackBody(arm); addToBoss(arm);
  }
  const staffPole = box(0.2,5.0,0.2, gold.clone());
  staffPole.position.set(3.5,3.5,0); accentParts.push(staffPole); addToBoss(staffPole);
  const staffOrb = box(0.7,0.7,0.7, eyeM.clone());
  staffOrb.position.set(0,2.6,0); staffPole.add(staffOrb);

  for (const s of [-1,1]) {
    const leg = box(1.1,2.8,1.1, mat.clone());
    leg.position.set(s*0.7,-1.4,0); trackBody(leg); addToBoss(leg);
  }
}



function _loadGLTF(url) {
  return new Promise((resolve) => {
    try {
      const GLTFLoaderClass = (typeof THREE !== 'undefined' && THREE.GLTFLoader)
        ? THREE.GLTFLoader
        : (typeof window !== 'undefined' ? window.THREE?.GLTFLoader : null);
      if (!GLTFLoaderClass) {
        console.warn('[boss] GLTFLoader not available');
        return resolve(null);
      }
      console.log(`[GLTF Load Attempt] Requesting model: ${url}`);
      const loader = new GLTFLoaderClass();
      loader.load(
        url,
        (gltf) => {
          console.log(`[GLTF Success] Loaded GLTF model: ${url}`);
          resolve(gltf);
        },
        undefined,
        (err) => {
          console.error(`[GLTF Error] Failed to load model at ${url}:`, err);
          resolve(null);
        }
      );
    } catch (e) {
      console.error(`[GLTF Error] Exception in _loadGLTF for ${url}:`, e);
      resolve(null);
    }
  });
}

function _checkImageExists(el) {
  return new Promise((resolve) => {
    const urls = [
      `/assets/character/boss_${el}.png`,
      `/assets/character/boss_${el}.jpg`,
      `/assets/character/boss_${el}.webp`,
      `/assets/models/boss_${el}.png`,
      `/assets/models/boss_${el}.jpg`,
      `/assets/character/${el === 'fire' ? 'Fire' : el === 'frost' ? 'Ice' : 'Lightning'}%20boss.png`
    ];
    let idx = 0;
    const tryNext = () => {
      if (idx >= urls.length) return resolve(null);
      const url = urls[idx++];
      const img = new window.Image();
      img.onload = () => resolve(url);
      img.onerror = tryNext;
      img.src = url;
    };
    tryNext();
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// EMERGENCY FALLBACK BLOCK BOSS (Guarantees visible boss on stage)
// ─────────────────────────────────────────────────────────────────────────────
export function createFallbackBlockBoss(bossType = 'thunder') {
  const currentTHREE = THREE || (typeof window !== 'undefined' ? window.THREE : null);
  const group = new currentTHREE.Group();

  const configs = {
    thunder: { color: 0x1e1e2f, emissive: 0x00ffee, eye: 0xffff00 },
    fire:    { color: 0x330d00, emissive: 0xff4400, eye: 0xffcc00 },
    frost:   { color: 0x0a223a, emissive: 0x00b4d8, eye: 0xffffff }
  };
  const cfg = configs[bossType] || configs.thunder;
  const mat = new currentTHREE.MeshLambertMaterial({
    color: cfg.color,
    emissive: cfg.emissive,
    emissiveIntensity: 0.35
  });
  const hornMat = new currentTHREE.MeshLambertMaterial({
    color: cfg.emissive,
    emissive: cfg.emissive,
    emissiveIntensity: 0.7
  });
  const eyeMat = new currentTHREE.MeshBasicMaterial({ color: cfg.eye });

  // Big Torso
  const torso = new currentTHREE.Mesh(new currentTHREE.BoxGeometry(2.4, 2.6, 1.4), mat);
  torso.position.y = 2.4;
  group.add(torso);

  // Head
  const head = new currentTHREE.Mesh(new currentTHREE.BoxGeometry(1.6, 1.6, 1.6), mat);
  head.position.y = 4.4;
  group.add(head);

  // Glowing Horns
  const hornL = new currentTHREE.Mesh(new currentTHREE.BoxGeometry(0.35, 1.0, 0.35), hornMat);
  hornL.position.set(-0.8, 5.3, 0);
  hornL.rotation.z = -0.3;
  group.add(hornL);

  const hornR = new currentTHREE.Mesh(new currentTHREE.BoxGeometry(0.35, 1.0, 0.35), hornMat);
  hornR.position.set(0.8, 5.3, 0);
  hornR.rotation.z = 0.3;
  group.add(hornR);

  // Glowing Eyes
  const eyeL = new currentTHREE.Mesh(new currentTHREE.BoxGeometry(0.35, 0.2, 0.1), eyeMat);
  eyeL.position.set(-0.4, 4.4, 0.82);
  group.add(eyeL);

  const eyeR = new currentTHREE.Mesh(new currentTHREE.BoxGeometry(0.35, 0.2, 0.1), eyeMat);
  eyeR.position.set(0.4, 4.4, 0.82);
  group.add(eyeR);

  // Thick Arms
  const armL = new currentTHREE.Mesh(new currentTHREE.BoxGeometry(0.8, 2.4, 0.8), mat);
  armL.position.set(-1.8, 2.4, 0);
  group.add(armL);

  const armR = new currentTHREE.Mesh(new currentTHREE.BoxGeometry(0.8, 2.4, 0.8), mat);
  armR.position.set(1.8, 2.4, 0);
  group.add(armR);

  // Heavy Legs
  const legL = new currentTHREE.Mesh(new currentTHREE.BoxGeometry(0.9, 2.0, 0.9), mat);
  legL.position.set(-0.7, 1.0, 0);
  group.add(legL);

  const legR = new currentTHREE.Mesh(new currentTHREE.BoxGeometry(0.9, 2.0, 0.9), mat);
  legR.position.set(0.7, 1.0, 0);
  group.add(legR);

  return group;
}

export function getCurrentBossData() { return currentBossData; }

let _bossLoadGen = 0;
export async function loadBossPoses(scene, element = 'thunder') {
  const myLoad = ++_bossLoadGen;
  let el = element;
  if (typeof element === 'number') {
    el = ['thunder', 'fire', 'frost', 'thunder'][element] || 'thunder';
  } else if (!el) {
    el = 'thunder';
  }
  el = String(el).toLowerCase();

  // Doc section 2.1: mutant has its own model now — only variants that
  // AREN'T one of the 4 real rigs would need to borrow another's model.
  const variant = getVariant(el);
  const modelEl = ['fire', 'frost', 'thunder', 'mutant'].includes(el) ? el : (variant ? variant.base : el);
  currentBossData = BOSS_ROSTER.find(b => b.element === (variant ? variant.base : el)) || currentBossData;
  currentBossData = { ...currentBossData, element: el, ...(variant ? { name: variant.name, variant: true } : {}) };

  const currentTHREE = (typeof window !== 'undefined' && window.THREE) ? window.THREE : THREE;
  if (!currentTHREE) {
    console.error('[Boss Loader] THREE not available');
    return null;
  }

  if (!bossGroup) {
    bossGroup = new currentTHREE.Group();
  }
  while (bossGroup.children.length > 0) {
    bossGroup.remove(bossGroup.children[0]);
  }
  for (const p of BOSS_POSE_NAMES) bossPoses[p] = null;
  bossRig = null;
  bossEl = modelEl;
  fromPoseName = toPoseName = 'idle';
  poseBlendT = 1;

  customBossMaterials = [];
  customBossOrigColors = [];
  customBossOrigEmissives = [];

  const GLTFLoaderClass = currentTHREE.GLTFLoader || (typeof window !== 'undefined' ? window.THREE?.GLTFLoader : null);
  const loader = GLTFLoaderClass ? new GLTFLoaderClass() : null;
  // No Draco on these GLBs (doc section 0): no DRACOLoader needed.
  if (loader && !loader.loadAsync) {
    loader.loadAsync = function(url) {
      return new Promise((resolve, reject) => loader.load(url, resolve, undefined, reject));
    };
  }

  let gltf = null, rigJson = null;
  if (loader) {
    try {
      [gltf, rigJson] = await Promise.all([
        loader.loadAsync(`/assets/bosses3d/${modelEl}_boss.glb`),
        fetch(`/assets/bosses3d/${modelEl}_boss.rig.json`).then(r => r.json()),
      ]);
      console.log(`[Asset Success] Loaded rigged boss: ${modelEl}_boss.glb`);
    } catch (err) {
      console.error(`[Asset Error] FAILED loading rigged boss "${modelEl}":`, err);
    }
  }

  // A newer load started while this one was downloading: let that one build
  // the boss, otherwise both rigs end up in bossGroup (two bosses on top of
  // each other).
  if (myLoad !== _bossLoadGen) return bossGroup;
  while (bossGroup.children.length > 0) bossGroup.remove(bossGroup.children[0]);

  if (gltf && gltf.scene && rigJson) {
    const r = buildRig(gltf.scene, rigJson, 6.4);
    bossRig = r;
    // Lệch 35°-ish về phía camera (doc section 2.2); straightened to 0 by
    // playBossAttack while jumping toward the player, restored afterwards.
    r.root.rotation.y = 0.5;
    bossGroup.add(r.root);
    tickBossPose(0);

    // Hook the rig's material(s) into the existing hit/defeat colour-flash
    // system (doc section 2.4). Every part shares one cloned material from
    // the source mesh, so this is usually a single entry.
    const seen = new Set();
    for (const name of Object.keys(r.parts)) {
      const m = r.parts[name].material;
      if (!m || seen.has(m)) continue;
      seen.add(m);
      customBossMaterials.push(m);
      customBossOrigColors.push(m.color ? m.color.getHex() : undefined);
      customBossOrigEmissives.push(m.emissive ? m.emissive.getHex() : undefined);
    }
  } else {
    // Doc section 2.6: fall back to the simple procedural block boss.
    const fallback = createFallbackBlockBoss(modelEl === 'mutant' ? 'frost' : modelEl);
    bossPoses.idle = fallback;
    bossGroup.add(fallback);
  }

  isCustomBoss = true;
  is2DBoss = false;
  window.bossModel = bossGroup;
  currentBossPose = 'idle';

  bossGroup.position.set(BOSS_HOME.x, BOSS_HOME.y, BOSS_HOME.z);
  bossGroup.rotation.y = -Math.PI / 2; // Face towards Player (-X)

  const targetScene = scene || (typeof window !== 'undefined' ? window.gameScene : null);
  bossScene = targetScene;
  if (targetScene && !targetScene.children.includes(bossGroup)) {
    targetScene.add(bossGroup);
  }

  return bossGroup;
}

async function _loadCustomBoss(el) {
  return loadBossPoses(bossScene, el);
}


// ─── Public API ───────────────────────────────────────────────────────────────
export function createBoss(scene, bossIdentifier = 0) {
  if (bossGroup) removeBoss(scene);
  bossScene = scene;

  if (typeof bossIdentifier === 'string') {
    currentBossData = BOSS_ROSTER.find(b => b.element === bossIdentifier) || BOSS_ROSTER[0];
  } else if (typeof bossIdentifier === 'number') {
    currentBossData = BOSS_ROSTER[Math.min(bossIdentifier, BOSS_ROSTER.length - 1)];
  } else {
    currentBossData = BOSS_ROSTER[0];
  }

  bossGroup = new THREE.Group();
  bossGroup.position.set(BOSS_HOME.x, BOSS_HOME.y, BOSS_HOME.z);
  bossGroup.rotation.y = -Math.PI / 2; // Face towards Player (-X)
  scene.add(bossGroup);

  allBodyParts = []; originalColors = []; accentParts = [];
  customBossMaterials = []; customBossOrigColors = []; customBossOrigEmissives = [];
  customBossModel = null; customBossRoot = null;
  isCustomBoss = true; is2DBoss = false; isDefeated = false;
  bossSkinPlane = null; idleTime = 0; anim.active = false;
  bossGroup.scale.set(1, 1, 1);
  bossGroup.visible = true;

  const el = currentBossData.element || 'thunder';

  // Elemental ambient light on boss
  if (elementalLightRef) scene.remove(elementalLightRef);
  if (el) {
    const lightCol = { thunder:0x00ffee, fire:0xff4400, frost:0x88ccff }[el] || 0xffffff;
    elementalLightRef = new THREE.PointLight(lightCol, 1.6, 14);
    elementalLightRef.position.set(BOSS_HOME.x, 5, 2);
    scene.add(elementalLightRef);
  }

  // Load 4-poses asynchronously directly
  loadBossPoses(scene, el);

  return currentBossData;
}

export function getBossObject()  { return bossGroup; }
/** The rig's own root (child of bossGroup) — the right object to animate
 * a hit reaction on, so it never fights a concurrent tween on bossGroup
 * itself (doc AG_HIEU_UNG_TRUNG_DON.md section 3). Falls back to bossGroup
 * for the procedural block boss, which has no rig. */
export function getBossRigRoot() { return bossRig ? bossRig.root : bossGroup; }
export function getBossName()    { return currentBossData?.name||'Boss'; }
export function getBossStage()   { return currentBossData?.stage||1; }
export function getBossElement() { return currentBossData?.element||null; }

export let isBossPositionOverridden = false;
export function setBossPositionOverride(val) {
  isBossPositionOverridden = !!val;
}

export function updateBoss(deltaTime) {
  if (!bossGroup) return;
  TWEEN.update();
  idleTime += deltaTime;
  tickBossPose(deltaTime);

  if (bossAngryAura && typeof bossAngryAura.update === 'function') {
    bossAngryAura.update(deltaTime);
  }

  // Elemental idle: accent parts pulse with emissive (procedural)
  if (!isCustomBoss && currentBossData.element && Math.floor(idleTime*10)%2===0) {
    const pulse = 0.5+0.5*Math.sin(idleTime*3.5);
    accentParts.forEach(p=>{ if(p.material?.emissive) p.material.emissive.setScalar(pulse*0.3); });
  }

  let baseY = BOSS_HOME.y + Math.sin(idleTime*1.2)*0.15;
  let posX  = BOSS_HOME.x;

  if (anim.active) {
    anim.t += deltaTime;
    const prog = Math.min(anim.t/anim.duration,1.0);
    if (anim.type==='hurt') {
      const flinch = Math.sin(prog * Math.PI * 4) * 0.08;
      posX = prog<0.4 ? BOSS_HOME.x+prog/0.4*2.2 : BOSS_HOME.x+(1-(prog-0.4)/0.6)*2.2;
      bossGroup.rotation.z = flinch;
      if (prog>=1.0) {
        anim.active = false;
        bossGroup.rotation.z = 0;
        restoreColors();
        setBossPose('angry');
        setTimeout(() => {
          if (!anim.active && !isDefeated) {
            setBossPose('idle');
          }
        }, 350);
      }
    } else if (anim.type === 'defeat') {
      const el = anim.defeatElement || currentBossData?.element || 'thunder';

      if (el === 'frost') {
        // ❄️ Boss Băng (Shatter into Ice Shards):
        // 1. Freezes solid and turns into bright white-cyan crystal (~200ms)
        if (prog < 0.15) {
          if (!anim.crystalized) {
            anim.crystalized = true;
            turnBossToCrystal();
            try { Audio.playIceShatter?.(); } catch (e) {}
            Effects.screenFlash('rgba(180,240,255,0.5)', 0.25);
          }
          posX = BOSS_HOME.x + (Math.random() - 0.5) * 0.05;
        } else {
          // 2. Hide original boss mesh instantly & spawn crystalline ice shard meshes scattering outward
          if (!anim.shattered) {
            anim.shattered = true;
            bossGroup.visible = false;
            Effects.spawnIceShardsExplosion(new THREE.Vector3(BOSS_HOME.x, 2.5, BOSS_HOME.z));
          }
        }
      } else if (el === 'fire') {
        // 🔥 Boss Lửa (Flame Engulf & Explosive Detonation):
        // 1. Staggers in place + massive swirling fire tornado wraps around body (~600ms)
        if (prog < 0.40) {
          posX = BOSS_HOME.x + (Math.random() - 0.5) * 0.35;
          bossGroup.position.z = BOSS_HOME.z + (Math.random() - 0.5) * 0.35;
          bossGroup.rotation.z = Math.sin(prog * 40) * 0.14;
          if (!anim.vortexFired) {
            anim.vortexFired = true;
            try { Audio.playFire?.(); } catch (e) {}
            Effects.spawnFireVortexAroundBoss(new THREE.Vector3(BOSS_HOME.x, 2.5, BOSS_HOME.z));
          }
        } else {
          // 2. Big flash of light + spherical explosion burst + boss scales down to 0
          if (!anim.exploded) {
            anim.exploded = true;
            try { Audio.playExplosion?.(); } catch (e) {}
            Effects.screenFlash('rgba(255,120,0,0.7)', 0.4);
            Effects.triggerShake(0.55, 0.45);
            Effects.spawnFireExplosionBurst(new THREE.Vector3(BOSS_HOME.x, 2.5, BOSS_HOME.z));
          }
          const s = Math.max(0, 1 - (prog - 0.40) / 0.25);
          bossGroup.scale.set(s, s, s);
          if (s <= 0.01) bossGroup.visible = false;
        }
      } else {
        // ⚡ Boss Sét (Sky Lightning Strike, Charred & Burst):
        // 1. Locks in place, trembling (~400ms)
        if (prog < 0.28) {
          posX = BOSS_HOME.x + (Math.random() - 0.5) * 0.16;
          bossGroup.position.z = BOSS_HOME.z + (Math.random() - 0.5) * 0.16;
          if (Math.random() < 0.35) {
            Effects.triggerElectricSparks(new THREE.Vector3(BOSS_HOME.x, 3.2, 0));
          }
        } else {
          // 2. Giant vertical thunderbolt strikes down + pitch black charred material
          if (!anim.struck) {
            anim.struck = true;
            Effects.spawnSkyThunderbolt(new THREE.Vector3(BOSS_HOME.x, 3.5, BOSS_HOME.z));
            Effects.screenFlash('rgba(255,255,255,0.92)', 0.35);
            try { Audio.playHeavyThunder?.(); } catch (e) {}
            Effects.triggerShake(0.65, 0.45);
            turnBossCharred();
            Effects.spawnCharredBurst(new THREE.Vector3(BOSS_HOME.x, 2.5, BOSS_HOME.z));
          }
          // 3. Charred remains crumble, sink down, dissolve into thin air
          if (prog >= 0.42) {
            baseY = BOSS_HOME.y - (prog - 0.42) * 2.8;
            const s = Math.max(0, 1 - (prog - 0.42) / 0.58);
            bossGroup.scale.set(s, s, s);
            if (s <= 0.01) bossGroup.visible = false;
          }
        }
      }

      if (prog >= 1.0) {
        anim.active = false;
        bossGroup.visible = false;
        if (anim.onComplete) {
          const cb = anim.onComplete;
          anim.onComplete = null;
          cb();
        }
        defeatCompleteCallbacks.forEach(cb => { try { cb(); } catch (e) {} });
        defeatCompleteCallbacks = [];
      }
    } else if (anim.type==='dodge') {
      if (prog<0.5) { baseY=BOSS_HOME.y+Math.sin(prog/0.5*Math.PI)*3.0; posX=BOSS_HOME.x+prog/0.5*3.0*anim.dodgeDir; }
      else { posX=BOSS_HOME.x+(1-(prog-0.5)/0.5)*3.0*anim.dodgeDir; }
      if (prog>=1.0) anim.active=false;
    }
    // 'attack' is no longer driven here — playBossAttack (doc section 3)
    // self-drives its own position tweens via the TWEEN engine above,
    // independent of this idle-sway/hurt/dodge/defeat state machine.
  }
  if (!isBossPositionOverridden) {
    bossGroup.position.set(posX, baseY, BOSS_HOME.z);
  }
}

function flashRed() {
  allBodyParts.forEach(p => { if (p.material?.color) p.material.color.setHex(0xFF2222); });
}

function restoreColors() {
  if (isCustomBoss && customBossMaterials.length > 0) {
    customBossMaterials.forEach((m, i) => {
      if (m.emissive && customBossOrigEmissives[i] !== undefined) {
        m.emissive.setHex(customBossOrigEmissives[i]);
      } else if (m.color && customBossOrigColors[i] !== undefined) {
        m.color.setHex(customBossOrigColors[i]);
      }
    });
  } else {
    allBodyParts.forEach((p, i) => {
      if (p.material?.color) p.material.color.setHex(originalColors[i]);
    });
  }
}

function turnBossToCrystal() {
  allBodyParts.forEach(p => {
    if (p.material) {
      if (p.material.color) p.material.color.setHex(0xd0f0ff);
      if (p.material.emissive) p.material.emissive.setHex(0x00e5ff);
      p.material.transparent = true;
      p.material.opacity = 0.95;
    }
  });
  if (customBossMaterials.length > 0) {
    customBossMaterials.forEach(m => {
      if (m.color) m.color.setHex(0xd0f0ff);
      if (m.emissive) m.emissive.setHex(0x00e5ff);
      m.transparent = true;
      m.opacity = 0.95;
    });
  }
}

function turnBossCharred() {
  allBodyParts.forEach(p => {
    if (p.material) {
      if (p.material.color) p.material.color.setHex(0x111111);
      if (p.material.emissive) p.material.emissive.setHex(0x000000);
      p.material.roughness = 1.0;
    }
  });
  if (customBossMaterials.length > 0) {
    customBossMaterials.forEach(m => {
      if (m.color) m.color.setHex(0x111111);
      if (m.emissive) m.emissive.setHex(0x000000);
      m.roughness = 1.0;
    });
  }
}

export function playBossHurt() {
  if (!bossGroup) return;
  setBossPose('hit');
  if (isCustomBoss && customBossMaterials.length > 0) {
    customBossMaterials.forEach(m => {
      if (m.emissive) {
        m.emissive.setHex(0xff2222);
      } else if (m.color) {
        m.color.setHex(0xff2222);
      }
    });
  } else {
    flashRed();
  }
  anim.active = true;
  anim.type = 'hurt';
  anim.t = 0;
  anim.duration = 0.5;
}

export function playBossDodge() {
  if (!bossGroup) return;
  anim.active=true; anim.type='dodge'; anim.t=0; anim.duration=0.6; anim.dodgeDir=1;
}

/**
 * Boss attacks the player (doc AG_BOSS_3D.md section 3). The choreography is
 * chosen by the boss's WEAPON (bossEl: the rig actually loaded), not by
 * `element`/visualElement — "Băng nhân đột biến" fights with a sword like
 * Sét, even though its sound/arena theme borrows from Frost.
 *
 * @param {string} element  visualElement-resolved stage, for audio cues only
 * @param {Function} onPeak  called exactly when the attack lands on the player
 * @param {Function} onComplete  called when the boss is back to idle
 * @param {{isMilestone?:boolean, setTimeScale?:Function, playerPos?:{x,y,z}}} opts
 */
export function playBossAttack(element, onPeak, onComplete, opts = {}) {
  if (!bossGroup) {
    if (onPeak) onPeak();
    if (onComplete) onComplete();
    return;
  }
  const soundEl = element || currentBossData?.element || 'thunder';
  const weapon = bossRig ? bossEl : 'thunder'; // fallback block boss: old thunder-beam feel
  const pPos = (opts.playerPos && opts.playerPos.x !== undefined) ? opts.playerPos : { x: -4.5, y: 0, z: 0 };
  const isMilestone = !!opts.isMilestone;
  const setTimeScale = opts.setTimeScale;

  setBossPositionOverride(true);
  let peakFired = false;
  let completeFired = false;
  const safePeak = () => { if (!peakFired) { peakFired = true; if (onPeak) onPeak(); } };
  const finish = () => {
    if (completeFired) return;
    completeFired = true;
    clearTimeout(anim._safetyTimer);
    safePeak();
    setBossPose('idle');
    if (bossRig) bossRig.root.rotation.y = 0.5;
    setBossPositionOverride(false);
    if (onComplete) onComplete();
  };

  // Doc section 3: safety timer raised from 1600ms to 3000ms (each attack
  // can now run up to ~1.8s, plus the jump-back for sword wielders).
  clearTimeout(anim._safetyTimer);
  anim._safetyTimer = setTimeout(() => {
    console.warn('[boss] playBossAttack safety timeout triggered');
    finish();
  }, 3000);

  setBossPose('angry'); // raise pose, held briefly

  setTimeout(() => {
    if (weapon === 'frost') {
      // ❄️ Stands still, points the staff, beam to the player's chest.
      if (isMilestone) setTimeScale?.(1.0); // no jump to peak at — snap here instead
      setBossPose('cast');
      try { Audio.playFrost?.(); } catch (e) {}
      const fx = Effects.createFrostBeamFX(bossScene);
      const target = new THREE.Vector3(pPos.x, (pPos.y || 0) + 1.6, pPos.z);
      const tipOffset = [0.02, 0.5, -0.01];
      const start = performance.now();
      const grow = () => {
        const k = Math.min(1, (performance.now() - start) / 150);
        fx.set(bossWeaponTip(tipOffset), target, k);
        if (k < 1) requestAnimationFrame(grow); else hold();
      };
      const hold = () => {
        safePeak();
        const holdStart = performance.now();
        const step = () => {
          const el2 = performance.now() - holdStart;
          if (el2 < 800) {
            fx.set(bossWeaponTip(tipOffset), target, 1);
            requestAnimationFrame(step);
          } else {
            const fadeStart = performance.now();
            const fade = () => {
              const fk = 1 - Math.min(1, (performance.now() - fadeStart) / 120);
              fx.set(bossWeaponTip(tipOffset), target, fk);
              if (fk > 0) requestAnimationFrame(fade);
              else { fx.dispose(); setBossPose('idle'); setTimeout(finish, 150); }
            };
            fade();
          }
        };
        step();
      };
      requestAnimationFrame(grow);

    } else if (weapon === 'fire') {
      // 🔥 Jumps straight up in place, hammer smashes the ground, fire runs
      // to the player's feet.
      setBossPose('raise');
      new TWEEN.Tween(bossGroup.position).to({ y: BOSS_HOME.y + 2.5 }, isMilestone ? 2800 : 400)
        .easing(TWEEN.Easing.Quadratic.Out)
        .onComplete(() => {
          if (isMilestone) setTimeScale?.(1.0);
          setBossPose('smash');
          new TWEEN.Tween(bossGroup.position).to({ y: BOSS_HOME.y }, 150)
            .easing(TWEEN.Easing.Quadratic.In)
            .onComplete(() => {
              try { Audio.playFire?.(); } catch (e) {}
              Effects.triggerShake(0.3, 0.25);
              const impact = bossWeaponTip([0, -0.3, 0.3]);
              impact.y = 0;
              const feet = { x: pPos.x, y: 0, z: pPos.z };
              Effects.spawnBossFireWave?.(impact, feet, () => {
                safePeak();
                setBossPose('idle');
                setTimeout(finish, 150);
              }, opts.playerObject, opts.playerHeight || 3.2);
            }).start();
        }).start();

    } else {
      // ⚡ Sét / 🧬 Băng nhân đột biến: jump to the player, chop down, jump
      // back in an arc. Only the lightning proc differs.
      if (bossRig) bossRig.root.rotation.y = 0; // face the player while airborne
      setBossPose('raise');
      const apex = { x: pPos.x + 3.5, y: 4.5, z: 0 };
      const strike = { x: pPos.x + 2.2, y: 0.5, z: 0 };
      const leapMs = isMilestone ? 2800 : 450;

      const goBack = () => {
        setBossPose('idle');
        new TWEEN.Tween(bossGroup.position)
          .to({ x: BOSS_HOME.x, y: BOSS_HOME.y, z: BOSS_HOME.z }, 450)
          .easing(TWEEN.Easing.Quadratic.Out)
          .onUpdate((k) => { bossGroup.position.y = BOSS_HOME.y + Math.sin(k * Math.PI) * 1.8; })
          .onComplete(() => {
            if (bossRig) bossRig.root.rotation.y = 0.5;
            setTimeout(finish, 150);
          }).start();
      };

      new TWEEN.Tween(bossGroup.position).to(apex, leapMs)
        .easing(TWEEN.Easing.Quadratic.Out)
        .onComplete(() => {
          if (isMilestone) setTimeScale?.(1.0);
          setBossPose('chop');
          new TWEEN.Tween(bossGroup.position).to(strike, 150)
            .easing(TWEEN.Easing.Quadratic.In)
            .onComplete(() => {
              if (weapon === 'thunder') {
                try { Audio.playThunder?.(); } catch (e) {}
                const headPos = new THREE.Vector3(pPos.x, (pPos.y || 0) + 2.2, pPos.z);
                Effects.spawnSkyThunderbolt?.(headPos);
                Effects.screenFlash?.('#ffffff', 0.18);
                setTimeout(() => {
                  Effects.spawnSkyThunderbolt?.(headPos);
                  safePeak();
                  goBack();
                }, 130);
              } else {
                // mutant: no lightning — a short white flare + light shake only.
                // Sound still follows visualElement (frost), per doc section 2.5.
                try { Audio[`play${soundEl[0].toUpperCase()}${soundEl.slice(1)}`]?.(); } catch (e) {}
                Effects.screenFlash?.('#ffffff', 0.1);
                Effects.triggerShake(0.25, 0.2);
                safePeak();
                goBack();
              }
            }).start();
        }).start();
    }
  }, 300);
}

/**
 * Boss sidesteps back ~1.5 units on x and returns — the "né" beat of
 * team_round's both_wrong outcome, just before it counters both players at
 * once (doc AG_DANH_CUNG_LUC.md §2b). Own position override, independent of
 * playBossAttack/playBossDoubleAttack's.
 */
export function playBossRetreat(onDone, { delayMs = 250, holdMs = 900 } = {}) {
  if (!bossGroup) { if (onDone) onDone(); return; }
  // Step back just before the players' blows land and stay out of reach until
  // they have swung (thunder hits at ~450 ms, fire/frost a little later),
  // otherwise the boss is already home again and seems to take the hits.
  setTimeout(() => {
    setBossPositionOverride(true);
    const home = { x: BOSS_HOME.x, y: BOSS_HOME.y, z: BOSS_HOME.z };
    new TWEEN.Tween(bossGroup.position).to({ x: BOSS_HOME.x + 1.8 }, 220)
      .easing(TWEEN.Easing.Quadratic.Out)
      .onComplete(() => {
        setTimeout(() => {
          new TWEEN.Tween(bossGroup.position).to(home, 280)
            .easing(TWEEN.Easing.Quadratic.InOut)
            .onComplete(() => {
              setBossPositionOverride(false);
              if (onDone) onDone();
            }).start();
        }, holdMs);
      }).start();
  }, delayMs);
}

/**
 * Boss attacks BOTH players at once — team_round's both_wrong outcome (doc
 * AG_DANH_CUNG_LUC.md §2c). Can't jump to one player since it must hit two
 * targets simultaneously: stands at the arena centre instead.
 * @param {string} element  boss weapon/element (bossEl), chooses the choreography
 * @param {Array<{playerPos, playerObject, playerHeight}>} targets  exactly 2
 * @param {(i:number)=>void} onPeak  called when the attack lands on targets[i]
 * @param {Function} onComplete  called once, when the boss is back to idle
 */
export function playBossDoubleAttack(element, targets, onPeak, onComplete) {
  if (!bossGroup || !targets || targets.length === 0) {
    (targets || []).forEach((_, i) => onPeak && onPeak(i));
    if (onComplete) onComplete();
    return;
  }
  const weapon = bossRig ? bossEl : 'thunder';
  const soundEl = element || currentBossData?.element || 'thunder';
  const peaked = targets.map(() => false);
  let completeFired = false;
  const safePeak = (i) => { if (!peaked[i]) { peaked[i] = true; if (onPeak) onPeak(i); } };
  const safePeakAll = () => targets.forEach((_, i) => safePeak(i));

  let safetyTimer; // own slot (not anim._safetyTimer) — never clobbered by a concurrent playBossAttack
  const finish = () => {
    if (completeFired) return;
    completeFired = true;
    clearTimeout(safetyTimer);
    safePeakAll();
    setBossPose('idle');
    if (bossRig) bossRig.root.rotation.y = 0.5;
    setBossPositionOverride(false);
    if (onComplete) onComplete();
  };

  setBossPositionOverride(true);
  safetyTimer = setTimeout(() => {
    console.warn('[boss] playBossDoubleAttack safety timeout triggered');
    finish();
  }, 3000);

  setBossPose('angry');

  setTimeout(() => {
    if (weapon === 'frost') {
      // ❄️ 2 tia cùng lúc, mỗi tia vào một người.
      setBossPose('cast');
      try { Audio.playFrost?.(); } catch (e) {}
      const fxs = targets.map(() => Effects.createFrostBeamFX(bossScene));
      const tipOffset = [0.02, 0.5, -0.01];
      const headOf = (t) => new THREE.Vector3(t.playerPos.x, (t.playerPos.y || 0) + 1.6, t.playerPos.z);
      const start = performance.now();
      const grow = () => {
        const k = Math.min(1, (performance.now() - start) / 150);
        targets.forEach((t, i) => fxs[i].set(bossWeaponTip(tipOffset), headOf(t), k));
        if (k < 1) requestAnimationFrame(grow); else hold();
      };
      const hold = () => {
        safePeakAll();
        const holdStart = performance.now();
        const step = () => {
          const el2 = performance.now() - holdStart;
          if (el2 < 800) {
            targets.forEach((t, i) => fxs[i].set(bossWeaponTip(tipOffset), headOf(t), 1));
            requestAnimationFrame(step);
          } else {
            const fadeStart = performance.now();
            const fade = () => {
              const fk = 1 - Math.min(1, (performance.now() - fadeStart) / 120);
              targets.forEach((t, i) => fxs[i].set(bossWeaponTip(tipOffset), headOf(t), fk));
              if (fk > 0) requestAnimationFrame(fade);
              else { fxs.forEach(fx => fx.dispose()); setBossPose('idle'); setTimeout(finish, 150); }
            };
            fade();
          }
        };
        step();
      };
      requestAnimationFrame(grow);

    } else if (weapon === 'fire') {
      // 🔥 2 luồng lửa chạy trên mặt đất tới 2 người.
      setBossPose('raise');
      new TWEEN.Tween(bossGroup.position).to({ y: BOSS_HOME.y + 2.5 }, 400)
        .easing(TWEEN.Easing.Quadratic.Out)
        .onComplete(() => {
          setBossPose('smash');
          new TWEEN.Tween(bossGroup.position).to({ y: BOSS_HOME.y }, 150)
            .easing(TWEEN.Easing.Quadratic.In)
            .onComplete(() => {
              try { Audio.playFire?.(); } catch (e) {}
              Effects.triggerShake(0.3, 0.25);
              const impact = bossWeaponTip([0, -0.3, 0.3]);
              impact.y = 0;
              let doneCount = 0;
              targets.forEach((t, i) => {
                const feet = { x: t.playerPos.x, y: 0, z: t.playerPos.z };
                Effects.spawnBossFireWave?.(impact, feet, () => {
                  safePeak(i);
                  doneCount++;
                  if (doneCount >= targets.length) { setBossPose('idle'); setTimeout(finish, 150); }
                }, t.playerObject, t.playerHeight || 3.2);
              });
            }).start();
        }).start();

    } else {
      // ⚡ Sét / 🧬 Đột biến: đứng tại chỗ (tiến ra giữa sân), chém, 2 luồng
      // sét đánh xuống 2 người. Chỉ lửa sét khác nhau giữa Sét và Đột biến.
      if (bossRig) bossRig.root.rotation.y = 0;
      setBossPose('raise');
      const center = { x: BOSS_HOME.x - 2.0, y: 4.5, z: BOSS_HOME.z };
      const strike = { x: BOSS_HOME.x - 2.0, y: 0.5, z: BOSS_HOME.z };

      const goBack = () => {
        setBossPose('idle');
        new TWEEN.Tween(bossGroup.position)
          .to({ x: BOSS_HOME.x, y: BOSS_HOME.y, z: BOSS_HOME.z }, 450)
          .easing(TWEEN.Easing.Quadratic.Out)
          .onUpdate((k) => { bossGroup.position.y = BOSS_HOME.y + Math.sin(k * Math.PI) * 1.8; })
          .onComplete(() => {
            if (bossRig) bossRig.root.rotation.y = 0.5;
            setTimeout(finish, 150);
          }).start();
      };

      new TWEEN.Tween(bossGroup.position).to(center, 450)
        .easing(TWEEN.Easing.Quadratic.Out)
        .onComplete(() => {
          setBossPose('chop');
          new TWEEN.Tween(bossGroup.position).to(strike, 150)
            .easing(TWEEN.Easing.Quadratic.In)
            .onComplete(() => {
              const headOf = (t) => new THREE.Vector3(t.playerPos.x, (t.playerPos.y || 0) + 2.2, t.playerPos.z);
              if (weapon === 'thunder') {
                try { Audio.playThunder?.(); } catch (e) {}
                targets.forEach((t) => Effects.spawnSkyThunderbolt?.(headOf(t)));
                Effects.screenFlash?.('#ffffff', 0.18);
                setTimeout(() => {
                  targets.forEach((t) => Effects.spawnSkyThunderbolt?.(headOf(t)));
                  safePeakAll();
                  goBack();
                }, 130);
              } else {
                // mutant: 2 vệt chém, không tia sét — flare trắng + rung nhẹ.
                try { Audio[`play${soundEl[0].toUpperCase()}${soundEl.slice(1)}`]?.(); } catch (e) {}
                Effects.screenFlash?.('#ffffff', 0.1);
                Effects.triggerShake(0.25, 0.2);
                safePeakAll();
                goBack();
              }
            }).start();
        }).start();
    }
  }, 300);
}

let currentHpPercent = 100;

export function triggerBossDefeat(element, onComplete) {
  if (isDefeated) {
    if (onComplete) {
      if (!anim.active || anim.type !== 'defeat') onComplete();
      else defeatCompleteCallbacks.push(onComplete);
    }
    return;
  }
  isDefeated = true;
  const el = element || currentBossData?.element || 'thunder';
  anim.active = true;
  anim.type = 'defeat';
  anim.defeatElement = el;
  anim.t = 0;
  anim.duration = 1.5;
  anim.onComplete = onComplete || null;
  anim.crystalized = false;
  anim.shattered = false;
  anim.vortexFired = false;
  anim.exploded = false;
  anim.struck = false;
}
export const onBossDefeat = triggerBossDefeat;

export function onBossDefeatDone(cb) {
  if (!isDefeated || !anim.active || anim.type !== 'defeat') {
    if (cb) cb();
  } else {
    defeatCompleteCallbacks.push(cb);
  }
}

export function isDefeatAnimating() {
  return isDefeated && anim.active && anim.type === 'defeat';
}

export function setBossHpPercent(pct, isFinalQuestion = false) {
  // CRITICAL: Under NO circumstances should defeat animations trigger while currentQuestionIndex < N - 1.
  if (!isFinalQuestion) {
    currentHpPercent = Math.max(1, Math.min(100, pct));
  } else {
    currentHpPercent = Math.max(0, Math.min(100, pct));
  }

  if (isFinalQuestion && currentHpPercent <= 0 && !isDefeated) {
    triggerBossDefeat(currentBossData?.element);
  }
}

export function deductBossHpPercent(amount, isFinalQuestion = false) {
  setBossHpPercent(currentHpPercent - amount, isFinalQuestion);
}

export function setBossHp(current, max, isFinalQuestion = false) {
  const pct = Math.max(0, Math.min(1, current / Math.max(1, max))) * 100;
  setBossHpPercent(pct, isFinalQuestion);
}

export function resetBossState() {
  isDefeated = false;
  anim.active = false;
  anim.type = null;
  anim.t = 0;
  currentHpPercent = 100;
  defeatCompleteCallbacks = [];
  isBossPositionOverridden = false;
  stopBossSuperSaiyanAura();
  clearTimeout(anim._safetyTimer);
  if (bossArmPivot) bossArmPivot.rotation.set(0, 0, 0);
  if (bossArmRightPivot) bossArmRightPivot.rotation.set(-Math.PI / 4, 0, 0);
  if (bossArmLeftPivot) bossArmLeftPivot.rotation.set(0, 0, 0);
  if (customBossBone && customBossBone._baseRotX !== undefined) {
    customBossBone.rotation.x = customBossBone._baseRotX;
  }
  // Rigged boss: back to idle pose and the camera-facing tilt.
  fromPoseName = toPoseName = 'idle';
  poseBlendT = 1;
  if (bossRig) bossRig.root.rotation.y = 0.5;
  if (bossGroup) {
    bossGroup.position.set(BOSS_HOME.x, BOSS_HOME.y, BOSS_HOME.z);
    bossGroup.rotation.set(0, -Math.PI / 2, 0);
    bossGroup.scale.set(1, 1, 1);
    bossGroup.visible = true;
    if (customBossRoot) {
      customBossRoot.position.set(0, 0, 0);
      customBossRoot.rotation.set(0, -Math.PI / 2, 0);
    }
  }
  restoreColors();
  setBossHpPercent(100, false);
}

export function removeBoss(scene) {
  stopBossSuperSaiyanAura();
  if (bossGroup&&scene) scene.remove(bossGroup);
  if (elementalLightRef&&scene) scene.remove(elementalLightRef);
  bossGroup=null; bossScene=null; elementalLightRef=null;
  proceduralRoot = null; customBossRoot = null; customBossModel = null;
  bossArmPivot = null;
  bossArmLeftPivot = null; bossArmRightPivot = null;
  customBossBone = null; defeatCompleteCallbacks = [];
}

export function applyBossSkin(imageUrl) {
  if (!bossGroup) return;
  new THREE.TextureLoader().load(imageUrl,(tex)=>{
    tex.colorSpace=THREE.SRGBColorSpace;
    if(bossSkinPlane) bossGroup.remove(bossSkinPlane);
    const geo=new THREE.PlaneGeometry(2.8,3.4);
    const mat=new THREE.MeshBasicMaterial({map:tex,transparent:true,depthTest:false});
    bossSkinPlane=new THREE.Mesh(geo,mat);
    bossSkinPlane.position.set(0,2.4,-0.76);
    bossGroup.add(bossSkinPlane);
  });
}
