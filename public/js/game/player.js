// Pure 3D GLB Character & Combat Pipeline with 4-Pose Swapping
// Uses global window.THREE loaded via CDN
import { playerPosesToLoad, loadPoses } from './deviceProfile.js';
import { buildRig, aim, applyPose } from './rigSplit.js';
import { getBossObject } from './boss.js';
import * as Effects from './effects.js';

const THREE = (typeof window !== 'undefined' && window.THREE) ? window.THREE : null;

// Multi-Mesh Pose State & Group Exports (Required by Arena Architecture)
export const playerPoses = { idle: null, dodge: null, slash: null, hit: null };
export let playerGroup = (typeof THREE !== 'undefined' && THREE) ? new THREE.Group() : null;

// Backwards-compatible aliases
export const poseMeshes = playerPoses;
let activeElement = 'default';
let characterRoot = null;
let currentCharacterMesh = null;
let currentWeaponMesh = null;

// Universal 3D Arm Pivot & Compound Limb Hierarchy
export let combatArmCompound = null;
export let playerArmPivot = null;

export function getCombatArmCompound() {
  return combatArmCompound || playerArmPivot;
}
export function getPlayerArmPivot() {
  return combatArmCompound || playerArmPivot;
}
export function getWeaponHandNode() {
  return combatArmCompound || playerArmPivot;
}

// Layout constants
const HOME_X = -4.5;
const HOME_Y = 0.0;
const HOME_Z = 0.0;
const FACE_ROT_Y = Math.PI / 2; // Face towards Boss (+X)

// Default shoulder and weapon offsets
let shoulderPivotPos = { x: 0.65, y: 1.10, z: 0.0 };
let weaponOffsetPos  = { offsetX: 0.0, offsetY: -0.4, offsetZ: 0.1, angle: -64 };

// Active Animation Flags
let isDashing = false;
let isSlashing = false;
let isDodging = false;
let isHurt = false;

export function getPlayerPose() {
  for (const k in playerPoses) {
    if (playerPoses[k] && playerPoses[k].visible) return k;
  }
  return 'idle';
}

export function setPlayerPose(poseName = 'idle') {
  // poseName: 'idle' | 'dodge' | 'slash' | 'hit'
  // Rigged frost/fire/thunder player 1 (doc section 1.3): redirect instead of
  // touching the legacy pose-visibility meshes, which don't exist for it.
  if (activeRiggedP1) { activeRiggedP1.setPose(poseName === 'slash' ? activeRiggedP1.attackPoseName : poseName); return; }
  const targetMesh = playerPoses[poseName] || playerPoses.idle;
  for (const k of ['idle', 'dodge', 'slash', 'hit']) {
    if (playerPoses[k]) {
      playerPoses[k].visible = (playerPoses[k] === targetMesh);
    }
  }
}
if (typeof window !== 'undefined') window.setPlayerPose = setPlayerPose;

// ─────────────────────────────────────────────────────────────────────────────
// EMERGENCY FALLBACK BLOCK AVATAR (Guarantees visible character on stage)
// ─────────────────────────────────────────────────────────────────────────────
export function createFallbackBlockCharacter(outfit = 'default') {
  const currentTHREE = THREE || (typeof window !== 'undefined' ? window.THREE : null);
  const group = new currentTHREE.Group();

  const colors = {
    fire: 0xff4400,
    frost: 0x00cfff,
    thunder: 0xffd700,
    default: 0xff6b35
  };
  const bodyColor = colors[outfit] || colors.default;
  const mat = new currentTHREE.MeshLambertMaterial({ color: bodyColor });
  const darkMat = new currentTHREE.MeshLambertMaterial({ color: 0x222233 });
  const skinMat = new currentTHREE.MeshLambertMaterial({ color: 0xffddbb });

  // Torso
  const torso = new currentTHREE.Mesh(new currentTHREE.BoxGeometry(1.2, 1.4, 0.6), mat);
  torso.position.y = 1.9;
  group.add(torso);

  // Head
  const head = new currentTHREE.Mesh(new currentTHREE.BoxGeometry(0.85, 0.85, 0.85), skinMat);
  head.position.y = 3.0;
  group.add(head);

  // Hair / Helmet
  const hair = new currentTHREE.Mesh(new currentTHREE.BoxGeometry(0.9, 0.35, 0.9), mat);
  hair.position.y = 3.35;
  group.add(hair);

  // Left Arm
  const leftArm = new currentTHREE.Mesh(new currentTHREE.BoxGeometry(0.38, 1.3, 0.38), mat);
  leftArm.position.set(-0.85, 1.85, 0);
  group.add(leftArm);

  // Right Arm
  const rightArm = new currentTHREE.Mesh(new currentTHREE.BoxGeometry(0.38, 1.3, 0.38), mat);
  rightArm.position.set(0.85, 1.85, 0);
  group.add(rightArm);

  // Left Leg
  const leftLeg = new currentTHREE.Mesh(new currentTHREE.BoxGeometry(0.44, 1.2, 0.44), darkMat);
  leftLeg.position.set(-0.32, 0.6, 0);
  group.add(leftLeg);

  // Right Leg
  const rightLeg = new currentTHREE.Mesh(new currentTHREE.BoxGeometry(0.44, 1.2, 0.44), darkMat);
  rightLeg.position.set(0.32, 0.6, 0);
  group.add(rightLeg);

  return group;
}

/**
 * Loads the 4 distinct pose meshes directly for the active outfit:
 * idle, dodge, slash, hit with robust multi-step fallback chain
 */
export async function loadPlayerOutfitPoses(scene, outfit) {
  const raw = outfit
    || (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('selectedOutfit'))
    || (typeof localStorage !== 'undefined' && localStorage.getItem('selectedOutfit'))
    || 'default';
  const clean = (typeof raw === 'string') ? raw.toLowerCase().trim() : 'default';
  const activeOutfit = ['default', 'thunder', 'fire', 'frost'].includes(clean) ? clean : 'default';
  activeElement = activeOutfit;
  const currentTHREE = THREE || (typeof window !== 'undefined' ? window.THREE : null);
  if (!currentTHREE) {
    console.error('[Player Loader] THREE not available');
    return null;
  }

  if (!playerGroup) {
    playerGroup = new currentTHREE.Group();
  }

  // Clear any existing models completely
  while (playerGroup.children.length > 0) {
    playerGroup.remove(playerGroup.children[0]);
  }

  // Reset poses map completely
  playerPoses.idle = null;
  playerPoses.dodge = null;
  playerPoses.slash = null;
  playerPoses.hit = null;

  const GLTFLoaderClass = currentTHREE.GLTFLoader || (typeof window !== 'undefined' ? window.THREE?.GLTFLoader : null);
  const DracoLoaderClass = currentTHREE.DRACOLoader || (typeof window !== 'undefined' ? window.THREE?.DRACOLoader : null);
  const loader = GLTFLoaderClass ? new GLTFLoaderClass() : null;
  if (loader && DracoLoaderClass) {
    try {
      const dracoLoader = new DracoLoaderClass();
      dracoLoader.setDecoderPath('https://www.gstatic.com/draco/v1/decoders/');
      loader.setDRACOLoader(dracoLoader);
    } catch (e) {
      console.warn('[Player] DRACOLoader init warning:', e);
    }
  }
  if (loader && !loader.loadAsync) {
    loader.loadAsync = function(url) {
      return new Promise((resolve, reject) => loader.load(url, resolve, undefined, reject));
    };
  }

  const loadSinglePose = async (pose) => {
    const primaryUrl = `/assets/character/player_${activeElement}_${pose}.glb`;
    const fallbackUrl = `/assets/character/player_${activeElement}_idle.glb`;
    const emergencyUrl = `/assets/character/player_default_idle.glb`;

    let gltf = null;
    if (loader) {
      try {
        gltf = await loader.loadAsync(primaryUrl);
        console.log(`[Asset Success] Loaded player model: ${primaryUrl}`);
      } catch (err) {
        console.warn(`[Asset Warning] Missing ${primaryUrl}, trying fallback...`);
        try {
          gltf = await loader.loadAsync(fallbackUrl);
          console.log(`[Asset Success] Loaded player fallback: ${fallbackUrl}`);
        } catch (err2) {
          try {
            gltf = await loader.loadAsync(emergencyUrl);
            console.log(`[Asset Success] Loaded player emergency: ${emergencyUrl}`);
          } catch (err3) {
            console.error(`[Asset Error] FAILED loading player pose ${pose}:`, err3);
          }
        }
      }
    }

    if (gltf && gltf.scene) {
      const mesh = gltf.scene;
      mesh.traverse((c) => {
        if (c.isMesh) {
          c.castShadow = true;
          c.receiveShadow = true;
          if (c.material) {
            c.material.transparent = false;
            c.material.opacity = 1.0;
          }
        }
      });

      // Compute precise bounding box
      mesh.updateMatrixWorld(true);
      const box = new currentTHREE.Box3().setFromObject(mesh);
      const size = box.getSize(new currentTHREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z) || 1;
      const targetHeight = 3.2; // Standardized player height
      const scale = targetHeight / maxDim;
      mesh.scale.set(scale, scale, scale);

      // Recalculate bounding box after scaling to clamp bottom vertex exactly to floor
      mesh.updateMatrixWorld(true);
      const scaledBox = new currentTHREE.Box3().setFromObject(mesh);
      mesh.position.y = -scaledBox.min.y;
      mesh.position.x = 0;
      mesh.position.z = 0;

      mesh.visible = (pose === 'idle');
      playerPoses[pose] = mesh;
      playerGroup.add(mesh);
      return mesh;
    }
    return null;
  };

  // Await the poses this device can afford (all 4, or idle only for a dense outfit on iOS)
  await loadPoses(playerPosesToLoad(activeElement), loadSinglePose);

  if (!playerPoses.idle) {
    const fallback = createFallbackBlockCharacter(activeElement);
    playerPoses.idle = fallback;
    playerGroup.add(fallback);
  }

  // Ensure every pose has a valid mesh
  for (const pose of ['dodge', 'slash', 'hit']) {
    if (!playerPoses[pose]) {
      playerPoses[pose] = playerPoses.idle;
    }
  }

  // Set explicit initial visibility to idle
  setPlayerPose('idle');

  playerGroup.position.set(-4.5, 0, 0);
  playerGroup.rotation.y = Math.PI / 2; // Facing Boss (+X)

  const targetScene = scene || (typeof window !== 'undefined' ? window.gameScene : null);
  if (targetScene && !targetScene.children.includes(playerGroup)) {
    targetScene.add(playerGroup);
  }

  window.playerModel = playerGroup;
  console.log(`[Player Loader] Strictly loaded 4 poses for "${activeElement}"`);
  return playerGroup;
}

export function loadPlayerModel(targetScene, outfitElement = 'default', onLoaded) {
  return loadPlayerOutfitPoses(targetScene, outfitElement).then((group) => {
    if (onLoaded) onLoaded(group);
    return group;
  });
}

/**
 * Creates an independent 3D Character Instance for multiplayer co-op and PvP
 */
export async function createPlayerInstance(scene, outfit = 'default', homePos = { x: -4.5, y: 0, z: 0 }, facingY = Math.PI / 2) {
  const currentTHREE = THREE || (typeof window !== 'undefined' ? window.THREE : null);
  const group = new currentTHREE.Group();
  const poses = { idle: null, dodge: null, slash: null, hit: null };

  const clean = (typeof outfit === 'string') ? outfit.toLowerCase().trim() : 'default';
  const activeOutfit = ['default', 'thunder', 'fire', 'frost'].includes(clean) ? clean : 'default';

  // Rigged 3D character (doc AG_NHAN_VAT_3D.md section 1.2): frost/fire/thunder
  // use the child's drawing-derived model instead of the old 4-pose GLB set.
  // "default" keeps the legacy path below until it has its own drawing.
  if (RIGGED_OUTFITS.includes(activeOutfit)) {
    // Face the boss but turned 35° towards the camera so the drawing reads
    // clearly (doc section 1.1). Mirrored for the player on the right (P2).
    const towardCamera = homePos.x <= -4.0 ? -0.6 : 0.6;
    const riggedInst = await createRiggedPlayerInstance(scene, activeOutfit, homePos, facingY + towardCamera);
    return riggedInst;
  }

  const GLTFLoaderClass = currentTHREE.GLTFLoader || (typeof window !== 'undefined' ? window.THREE?.GLTFLoader : null);
  const DracoLoaderClass = currentTHREE.DRACOLoader || (typeof window !== 'undefined' ? window.THREE?.DRACOLoader : null);
  const loader = GLTFLoaderClass ? new GLTFLoaderClass() : null;
  if (loader && DracoLoaderClass) {
    try {
      const dracoLoader = new DracoLoaderClass();
      dracoLoader.setDecoderPath('https://www.gstatic.com/draco/v1/decoders/');
      loader.setDRACOLoader(dracoLoader);
    } catch (e) {}
  }
  if (loader && !loader.loadAsync) {
    loader.loadAsync = function(url) {
      return new Promise((resolve, reject) => loader.load(url, resolve, undefined, reject));
    };
  }

  const loadSinglePose = async (pose) => {
    const primaryUrl = `/assets/character/player_${activeOutfit}_${pose}.glb`;
    const fallbackUrl = `/assets/character/player_${activeOutfit}_idle.glb`;
    const emergencyUrl = `/assets/character/player_default_idle.glb`;

    let gltf = null;
    if (loader) {
      try {
        gltf = await loader.loadAsync(primaryUrl);
      } catch (err) {
        try {
          gltf = await loader.loadAsync(fallbackUrl);
        } catch (err2) {
          try {
            gltf = await loader.loadAsync(emergencyUrl);
          } catch (err3) {}
        }
      }
    }

    if (gltf && gltf.scene) {
      const mesh = gltf.scene;
      mesh.traverse((c) => {
        if (c.isMesh) {
          c.castShadow = true;
          c.receiveShadow = true;
          if (c.material) {
            c.material.transparent = false;
            c.material.opacity = 1.0;
          }
        }
      });
      mesh.updateMatrixWorld(true);
      const box = new currentTHREE.Box3().setFromObject(mesh);
      const size = box.getSize(new currentTHREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z) || 1;
      const targetHeight = 3.2;
      const scale = targetHeight / maxDim;
      mesh.scale.set(scale, scale, scale);

      mesh.updateMatrixWorld(true);
      const scaledBox = new currentTHREE.Box3().setFromObject(mesh);
      mesh.position.y = -scaledBox.min.y;
      mesh.position.x = 0;
      mesh.position.z = 0;

      mesh.visible = (pose === 'idle');
      poses[pose] = mesh;
      group.add(mesh);
      return mesh;
    }
    return null;
  };

  // All 4 poses, or idle only for a dense outfit on a low-memory device (see deviceProfile.js)
  await loadPoses(playerPosesToLoad(activeOutfit), loadSinglePose);

  if (!poses.idle) {
    const fallback = createFallbackBlockCharacter(activeOutfit);
    poses.idle = fallback;
    group.add(fallback);
  }
  for (const pose of ['dodge', 'slash', 'hit']) {
    if (!poses[pose]) poses[pose] = poses.idle;
  }

  const setPose = (poseName = 'idle') => {
    const targetMesh = poses[poseName] || poses.idle;
    for (const k in poses) {
      if (poses[k]) poses[k].visible = (poses[k] === targetMesh);
    }
  };
  setPose('idle');

  group.position.set(homePos.x, homePos.y, homePos.z);
  group.rotation.y = facingY;

  // Sync main player references so global animation & pose functions target the active character
  if (homePos.x <= -4.0 && Math.abs(homePos.z) < 2.0) {
    playerGroup = group;
    Object.assign(playerPoses, poses);
    if (typeof window !== 'undefined') window.playerModel = group;
  }

  const targetScene = scene || (typeof window !== 'undefined' ? window.gameScene : null);
  if (targetScene && !targetScene.children.includes(group)) {
    targetScene.add(group);
  }

  // Combat animation handlers: Parabolic Leap Arc Tween Sequence
  // flinchBoss: false for a missed slash or a duel, where the boss must not react
  const playSlash = ({ targetApex = { x: 1.8, y: 3.2, z: homePos.z }, targetStrike = { x: 3.2, y: 0.6, z: homePos.z }, flinchBoss = true, onHit, onDone } = {}) => {
    isSlashing = true;
    setPose('dodge');
    group.position.set(homePos.x, homePos.y, homePos.z);

    const TWEEN_LIB = (typeof TWEEN !== 'undefined' && TWEEN) ? TWEEN : (typeof window !== 'undefined' ? window.TWEEN : null);

    if (TWEEN_LIB && TWEEN_LIB.Tween) {
      // 1. Leap up in parabolic curve to apex: (-4.5, 0, z) -> (1.8, 3.2, z) in 400ms (Quadratic.Out)
      new TWEEN_LIB.Tween(group.position)
        .to(targetApex, 400)
        .easing(TWEEN_LIB.Easing.Quadratic.Out)
        .onComplete(() => {
          // 2. At apex over Boss: set slash pose
          setPose('slash');

          // 3. Fast downward strike tween to (3.2, 0.6, z) in 150ms (Quadratic.In)
          new TWEEN_LIB.Tween(group.position)
            .to(targetStrike, 150)
            .easing(TWEEN_LIB.Easing.Quadratic.In)
            .onComplete(() => {
              // Trigger strike VFX, damage floating text, screen shake
              if (onHit) onHit();

              // Switch boss pose: setBossPose('hit') -> hold 300ms -> setBossPose('idle')
              try {
                if (flinchBoss && typeof window !== 'undefined' && window.setBossPose) {
                  window.setBossPose('hit');
                  setTimeout(() => { try { window.setBossPose('idle'); } catch(e){} }, 300);
                }
              } catch(e) {}

              // 4. Leap back to home position in 350ms (Quadratic.Out)
              new TWEEN_LIB.Tween(group.position)
                .to({ x: homePos.x, y: homePos.y, z: homePos.z }, 350)
                .easing(TWEEN_LIB.Easing.Quadratic.Out)
                .onComplete(() => {
                  group.position.set(homePos.x, homePos.y, homePos.z);
                  setPose('idle');
                  isSlashing = false;
                  if (onDone) onDone();
                })
                .start();
            })
            .start();
        })
        .start();
    } else {
      // Fallback if TWEEN is unavailable
      if (onHit) onHit();
      setTimeout(() => {
        setPose('idle');
        isSlashing = false;
        if (onDone) onDone();
      }, 500);
    }
  };

  const playHurt = ({ onDone } = {}) => {
    setPose('hit');
    const origMaterials = [];
    group.traverse((c) => {
      if (c.isMesh && c.material) {
        origMaterials.push({ mat: c.material, color: c.material.color.clone() });
        c.material.color.setHex(0xff2222);
      }
    });

    const startX = homePos.x;
    const startTime = performance.now();
    function shake(now) {
      const elapsed = now - startTime;
      if (elapsed < 350) {
        const offset = Math.sin(elapsed * 0.05) * 0.15;
        group.position.x = startX + offset;
        requestAnimationFrame(shake);
      } else {
        group.position.set(homePos.x, homePos.y, homePos.z);
        origMaterials.forEach(m => m.mat.color.copy(m.color));
        setPose('idle');
        if (onDone) onDone();
      }
    }
    requestAnimationFrame(shake);
  };

  const playDodge = ({ onDone } = {}) => {
    setPose('dodge');
    setTimeout(() => {
      setPose('idle');
      if (onDone) onDone();
    }, 400);
  };

  return {
    group,
    poses,
    setPose,
    homePos: { ...homePos },
    facingY,
    outfit: activeOutfit,
    playSlash,
    playHurt,
    playDodge,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// RIGGED 3D CHARACTERS (docs/AG_NHAN_VAT_3D.md) — frost / fire / thunder
// Single GLB per outfit, cut into rigid parts by rigSplit.buildRig(). Replaces
// the old 4-GLB pose-swap system for these 3 outfits only; "default" is
// untouched until a drawing exists for it (see doc section 1.2).
// ─────────────────────────────────────────────────────────────────────────────

// outfit -> Promise<{ scene: THREE.Object3D, rigJson: object }>, shared so two
// players wearing the same outfit load the GLB once and each call buildRig()
// again from the same gltf.scene (cheap: same vertex buffers, see doc section 5).
const riggedSourceCache = new Map();
// Outfits with a drawing-based GLB + rig today. Extend this list as more are added.
const RIGGED_OUTFITS = ['frost', 'fire', 'thunder'];
// Rigged instances currently in the scene, ticked from updatePlayer(dt) for
// idle breathing + pose-blend animation. Self-prunes when its group is
// detached (battle reset removes player1Instance.group / player2Instance.group
// from the scene without calling back into player.js).
const activeRiggedInstances = new Set();
// When the rigged instance is player 1 (home x <= -4), the legacy global
// Player.setPlayerPose(...) that combat.js already calls must reach it.
let activeRiggedP1 = null;

function loadRiggedSource(outfit) {
  let p = riggedSourceCache.get(outfit);
  if (p) return p;
  const currentTHREE = THREE || (typeof window !== 'undefined' ? window.THREE : null);
  const GLTFLoaderClass = currentTHREE.GLTFLoader || (typeof window !== 'undefined' ? window.THREE?.GLTFLoader : null);
  const loader = GLTFLoaderClass ? new GLTFLoaderClass() : null;
  if (loader && !loader.loadAsync) {
    loader.loadAsync = function (url) {
      return new Promise((resolve, reject) => loader.load(url, resolve, undefined, reject));
    };
  }
  // No Draco on these GLBs (doc section 0), so no DRACOLoader needed here.
  p = Promise.all([
    loader.loadAsync(`/assets/characters3d/${outfit}.glb`),
    fetch(`/assets/characters3d/${outfit}.rig.json`).then(r => r.json()),
  ]).then(([gltf, rigJson]) => ({ scene: gltf.scene, rigJson }));
  riggedSourceCache.set(outfit, p);
  return p;
}

// Rest direction of the holding hand (shoulder -> hand) and of the weapon,
// at rig rest pose, from docs/AG_NHAN_VAT_3D.md section 0. Used with aim()
// to point the arm/weapon at a world-space direction for a pose.
const REST_DIR = {
  frost:   { armJoint: 'armR', arm: [-0.22, -0.15, 0], weapon: [0.095, 0.55, 0] },
  // doc AG_DON_DANH_V2.md section 2a: weapon rest re-measured from the model
  // ([-0.43,0.36,0] was the old approximation); armR now has its own rest
  // direction too, for the new idle stance.
  fire:    { armJoint: 'armL', arm: [0.17, -0.01, 0], weapon: [-0.75, 0.62, -0.22], armR: [-0.49, -0.86, -0.15] },
  thunder: { armJoint: 'armL', arm: [0.13, -0.24, 0], weapon: [0.30, 0.31, 0] },
};

/** The idle pose for a rigged outfit (fire's is a real pose now, not {} — doc
 * AG_DON_DANH_V2.md section 2a). Used by armory.js so the wardrobe card shows
 * the same stance as the game, not the model's raw rest pose. */
export function getRiggedIdlePose(outfit) {
  return getPoseDefs()[outfit]?.idle || {};
}

let _poseDefsCache = null;
function getPoseDefs() {
  if (_poseDefsCache) return _poseDefsCache;
  const T = THREE || (typeof window !== 'undefined' ? window.THREE : null);
  const E = (x, y, z) => new T.Quaternion().setFromEuler(new T.Euler(x, y, z));
  const V = (x, y, z) => new T.Vector3(x, y, z);
  // Shared hit/dodge: same joints exist on all 3 rigs, so one template fits
  // all three characters (doc section 2: "dùng chung cho cả ba nhân vật").
  const HIT = {
    torso: E(-0.3, 0, 0.08), head: E(-0.35, 0, 0),
    armR: E(-0.5, 0, -0.3), armL: E(-0.5, 0, 0.3),
    legL: E(0.2, 0, 0), $offset: V(0, 0, -0.12),
  };
  const DODGE = {
    torso: E(-0.15, 0, 0.35), head: E(0, 0, 0.2),
    armR: E(-0.9, 0, -0.5), armL: E(-0.9, 0, 0.5),
    legR: E(0, 0, -0.25), legL: E(0, 0, 0.15), $offset: V(-0.06, -0.08, -0.25),
  };
  // Bare-hand swing used when the outfit has no weapon piece (doc section 3).
  const UNARMED = { torso: E(0, 0.3, 0), armR: E(0.6, 0, -0.4), armL: E(-0.2, 0, 0.2) };

  const local = (qArm, weaponRestDir, worldDir) =>
    qArm.clone().invert().multiply(aim(weaponRestDir, worldDir));

  const defs = {};

  // ❄️ Frost — one-hand staff, ported verbatim from the approved prototype
  // (art-src/prototypes/frost_cast_proof.html), which is the "mẫu chuẩn".
  {
    const { arm, weapon } = REST_DIR.frost;
    const qUp = aim(arm, [0.15, 1, 0.35]);
    const qFwd = aim(arm, [0.05, 0.12, 1]);
    defs.frost = {
      idle: {},
      raise: { armR: qUp, weapon: local(qUp, weapon, [0, 1, 0.1]), torso: E(-0.08, -0.15, 0), head: E(-0.1, 0, 0), armL: E(-0.3, 0, 0.2) },
      cast: { armR: qFwd, weapon: local(qFwd, weapon, [0, 0.25, 1]), torso: E(0.12, 0.2, 0), head: E(0.05, 0.1, 0), armL: E(0.4, 0, 0.35), legR: E(-0.25, 0, 0), legL: E(0.2, 0, 0), $offset: V(0, -0.02, 0.04) },
      hit: HIT, dodge: DODGE, unarmed: UNARMED,
    };
  }

  // 🔥 Fire — two-hand hammer held in armL. New idle stance (doc section 2a,
  // hướng chốt từ docs/img/fire_idle_stance.png): hammer held crossed in front
  // of the body. armR now also has its own rest direction, aimed the same way.
  {
    const { arm, weapon, armR: armRRest } = REST_DIR.fire;
    const qUp = aim(arm, [-0.1, 1, -0.3]);     // overhead, leaning back
    const qDown = aim(arm, [0.05, -0.3, 1]);   // smashed down in front
    const qIdleArmL = aim(arm, [0.3, -0.95, 0.1]);
    const idleWeapon = local(qIdleArmL, weapon, [-0.6, 0.6, 0.55]);
    const qIdleArmR = aim(armRRest, [0.3, -0.75, 0.6]);
    const idle = { armL: qIdleArmL, weapon: idleWeapon, armR: qIdleArmR };
    defs.fire = {
      idle,
      raise: { armL: qUp, weapon: local(qUp, weapon, [0, 1, -0.15]), armR: E(-1.1, 0, -0.25), torso: E(-0.35, 0, 0), head: E(-0.2, 0, 0) },
      smash: { armL: qDown, weapon: local(qDown, weapon, [0, -1, 0.3]), armR: E(0.9, 0, 0.25), torso: E(0.5, 0, 0), head: E(0.3, 0, 0), legR: E(-0.15, 0, 0), legL: E(0.15, 0, 0), $offset: V(0, -0.03, 0.05) },
      // Hit/dodge keep the new idle grip (armL/weapon/armR) so the hammer
      // never snaps back to the drawing's resting pose; only torso/head/legs
      // and $offset come from the shared HIT/DODGE template (doc section 2a).
      hit: { ...HIT, armL: idle.armL, weapon: idle.weapon, armR: idle.armR },
      dodge: { ...DODGE, armL: idle.armL, weapon: idle.weapon, armR: idle.armR },
      unarmed: UNARMED,
    };
  }

  // ⚡ Thunder — one-hand sword held in armL.
  {
    const { arm, weapon } = REST_DIR.thunder;
    const qUp = aim(arm, [0.3, 1, 0.15]);           // raised overhead
    const qChop = aim(arm, [-0.2, -0.6, 0.9]);      // diagonal downward chop
    defs.thunder = {
      idle: {},
      raise: { armL: qUp, weapon: local(qUp, weapon, [0.1, 1, 0.3]), armR: E(-0.25, 0, 0.1), torso: E(-0.08, 0, -0.1), head: E(-0.05, 0, -0.05) },
      chop: { armL: qChop, weapon: local(qChop, weapon, [-0.3, -0.8, 0.6]), armR: E(0.3, 0, -0.15), torso: E(0.25, 0, 0.15), head: E(0.15, 0, 0.1), legR: E(-0.1, 0, 0), legL: E(0.1, 0, 0) },
      hit: HIT, dodge: DODGE, unarmed: UNARMED,
    };
  }

  _poseDefsCache = defs;
  return defs;
}

const EASE = t => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

function bossFeetPos() {
  const b = getBossObject && getBossObject();
  return b ? b.position.clone() : new THREE.Vector3(4.8, 0, 0);
}
function bossHeadPos() {
  return bossFeetPos().add(new THREE.Vector3(0, 3.0, 0));
}

/**
 * ❄️ Frost beam: staff tip -> boss, lifted as-is from frost_cast_proof.html
 * (trụ sáng + lõi trắng + mảnh băng chạy dọc + quả cầu sáng ở boss).
 */
function createFrostBeamFX(scene) {
  const T = THREE;
  const beamMat = new T.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false });
  const beam = new T.Mesh(new T.CylinderGeometry(0.12, 0.22, 1, 16, 1, true), beamMat);
  const coreMat = new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false });
  const core = new T.Mesh(new T.CylinderGeometry(0.05, 0.08, 1, 8, 1, true), coreMat);
  const N = 90;
  const shardsMat = new T.PointsMaterial({ color: 0xd8f6ff, size: 0.18, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false });
  const shards = new T.Points(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(new Float32Array(N * 3), 3)), shardsMat);
  const burstMat = new T.MeshBasicMaterial({ color: 0xbff0ff, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false });
  const burst = new T.Mesh(new T.SphereGeometry(1, 20, 14), burstMat);
  scene.add(beam, core, shards, burst);
  const tmp = new T.Vector3(); const up = new T.Vector3(0, 1, 0);
  let tAcc = 0;
  function set(fromWorld, targetWorld, k) {
    tAcc += 1 / 60;
    const dir = tmp.copy(targetWorld).sub(fromWorld); const len = Math.max(0.01, dir.length()); dir.normalize();
    for (const m of [beam, core]) {
      m.position.copy(fromWorld).addScaledVector(dir, len / 2);
      m.quaternion.setFromUnitVectors(up, dir);
      const w = 1 + 0.15 * Math.sin(tAcc * 40);
      m.scale.set(w, len, w);
    }
    beamMat.opacity = 0.55 * k; coreMat.opacity = 0.9 * k;
    const a = shards.geometry.attributes.position.array;
    for (let i = 0; i < N; i++) {
      const f = ((i / N) + tAcc * 2.2) % 1;
      const p = fromWorld.clone().addScaledVector(dir, len * f);
      p.x += Math.sin(i * 7.1 + tAcc * 20) * 0.18;
      p.y += Math.cos(i * 3.3 + tAcc * 17) * 0.18;
      a.set([p.x, p.y, p.z], i * 3);
    }
    shards.geometry.attributes.position.needsUpdate = true; shardsMat.opacity = k;
    burst.position.copy(targetWorld); burst.scale.setScalar(0.4 + 0.9 * k + 0.1 * Math.sin(tAcc * 30)); burstMat.opacity = 0.45 * k;
  }
  function dispose() {
    scene.remove(beam, core, shards, burst);
    beam.geometry.dispose(); core.geometry.dispose(); shards.geometry.dispose(); burst.geometry.dispose();
    beamMat.dispose(); coreMat.dispose(); shardsMat.dispose(); burstMat.dispose();
  }
  return { set, dispose };
}

/**
 * Creates a rigged (single-GLB, puppet-cut) character instance for the
 * frost/fire/thunder outfits. Returns the same shape as createPlayerInstance
 * so scene.js / combat.js do not need to change (doc section 1.1).
 */
async function createRiggedPlayerInstance(scene, outfit, homePos = { x: -4.5, y: 0, z: 0 }, facingY = Math.PI / 2) {
  const { scene: srcScene, rigJson } = await loadRiggedSource(outfit);
  const r = buildRig(srcScene, rigJson, 3.2);
  const group = r.root;

  const inv = (typeof window !== 'undefined') ? window.gameState?.inventory?.[outfit] : null;
  // No inventory info at all (normal equip flow outside the test-gear switch):
  // treat as a fully-owned set, matching current damage rules (doc section 3).
  const hasOutfit = !inv || inv.includes('outfit');
  const hasWeapon = !inv || inv.includes('weapon');
  if (r.parts.weapon) r.parts.weapon.visible = hasWeapon;

  const P = getPoseDefs()[outfit];
  let fromName = 'idle', toName = 'idle', blendT = 1, blendDur = 0.15;
  const setPose = (name = 'idle') => {
    const target = P[name] ? name : 'idle';
    if (target === toName && blendT >= 1) return;
    fromName = toName; toName = target; blendT = 0;
  };
  const tick = (dt) => {
    blendT = Math.min(1, blendT + dt / Math.max(0.001, blendDur));
    applyPose(r, P[fromName] || P.idle, P[toName] || P.idle, EASE(blendT));
    // Idle "breathing" — applied every frame, as in frost_cast_proof.html.
    r.joints.torso.position.y += Math.sin(performance.now() * 0.003) * 0.004;
  };
  tick(0);

  group.position.set(homePos.x, homePos.y, homePos.z);
  group.rotation.y = facingY;
  const targetScene = scene || (typeof window !== 'undefined' ? window.gameScene : null);
  if (targetScene && !targetScene.children.includes(group)) targetScene.add(group);

  const isP1 = homePos.x <= -4.0 && Math.abs(homePos.z) < 2.0;

  const ATTACK = {
    frost: { seq: ['raise', 0.35, 'cast', 0.15], holdMs: 1000 },
    fire: { seq: ['raise', 0.40, 'smash', 0.15], holdMs: 100 },
    thunder: { seq: ['raise', 0.30, 'chop', 0.12], holdMs: 150 },
  }[outfit];

  // Pure vertical offset back to homePos, arcing like the old playLeapBack
  // (doc section 1.4 / 2b.4: "giống playLeapBack cũ").
  const leapArcBack = (durationMs, arcHeight, onDone) => {
    const from = group.position.clone();
    const startTime = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      group.position.set(
        THREE.MathUtils.lerp(from.x, homePos.x, t),
        THREE.MathUtils.lerp(from.y, homePos.y, t) + Math.sin(t * Math.PI) * arcHeight,
        THREE.MathUtils.lerp(from.z, homePos.z, t)
      );
      if (t < 1) requestAnimationFrame(step);
      else { group.position.set(homePos.x, homePos.y, homePos.z); if (onDone) onDone(); }
    };
    requestAnimationFrame(step);
  };
  // "Straight at the boss" facing, before the 35°-towards-camera tilt added
  // in createPlayerInstance (doc section 1.5: only Sét re-faces mid-leap).
  const towardCameraTilt = homePos.x <= -4.0 ? -0.6 : 0.6;
  const straightFacingY = facingY - towardCameraTilt;
  // One guarded tween helper for every leap/strike step below, so a missing
  // TWEEN library (shouldn't happen — it's loaded on every page) degrades to
  // an instant position set + callback at every step, not just the first.
  const tweenGroupTo = (target, ms, easingOut, cb) => {
    const TWEEN_LIB = (typeof TWEEN !== 'undefined' && TWEEN) ? TWEEN : (typeof window !== 'undefined' ? window.TWEEN : null);
    if (TWEEN_LIB && TWEEN_LIB.Tween) {
      const ease = easingOut ? TWEEN_LIB.Easing.Quadratic.Out : TWEEN_LIB.Easing.Quadratic.In;
      new TWEEN_LIB.Tween(group.position).to(target, ms).easing(ease).onComplete(cb).start();
    } else {
      group.position.set(target.x, target.y, target.z);
      if (cb) cb();
    }
  };

  const playSlash = ({ onHit, onDone, isMilestone, setTimeScale } = {}) => {
    const weaponless = hasOutfit && !hasWeapon;
    if (weaponless || !ATTACK) {
      setPose('unarmed');
      setTimeout(() => { if (onHit) onHit(); }, 180);
      setTimeout(() => { setPose('idle'); if (onDone) onDone(); }, 420);
      return;
    }

    if (outfit === 'thunder') return thunderSlash({ onHit, onDone, isMilestone, setTimeScale });
    if (outfit === 'fire') return fireSlash({ onHit, onDone });

    // ❄️ Frost: stays home, casts (unchanged — "giữ nguyên Băng").
    const [poseA, msA, poseB] = ATTACK.seq;
    setPose(poseA);
    setTimeout(() => {
      setPose(poseB);
      const fx = createFrostBeamFX(targetScene || scene);
      // Beam starts at the orb on the STAFF TIP, not the hand/weapon-joint
      // origin — same orbLocal trick as frost_cast_proof.html: an
      // absolute-model-space point re-based into the weapon joint's local
      // space by subtracting the weapon part's own pivot.
      const weaponPivot = new THREE.Vector3(...(rigJson.parts.find(p => p.name === 'weapon')?.pivot || [0, 0, 0]));
      const orbLocal = new THREE.Vector3(-0.25, 1.0, 0).sub(weaponPivot);
      const start = performance.now();
      const grow = () => {
        const k = Math.min(1, (performance.now() - start) / 150);
        const wj = r.joints.weapon || r.joints.armR;
        wj.updateMatrixWorld(true);
        const from = wj.localToWorld(orbLocal.clone());
        fx.set(from, bossHeadPos().add(new THREE.Vector3(0, -0.6, 0)), k);
        if (k < 1) requestAnimationFrame(grow); else holdBeam();
      };
      const holdBeam = () => {
        if (onHit) onHit();
        const holdStart = performance.now();
        const step = () => {
          const el = performance.now() - holdStart;
          const wj = r.joints.weapon || r.joints.armR;
          wj.updateMatrixWorld(true);
          const from = wj.localToWorld(orbLocal.clone());
          if (el < ATTACK.holdMs) {
            fx.set(from, bossHeadPos().add(new THREE.Vector3(0, -0.6, 0)), 1);
            requestAnimationFrame(step);
          } else {
            const fadeStart = performance.now();
            const fade = () => {
              const fk = 1 - Math.min(1, (performance.now() - fadeStart) / 120);
              fx.set(from, bossHeadPos().add(new THREE.Vector3(0, -0.6, 0)), fk);
              if (fk > 0) requestAnimationFrame(fade); else { fx.dispose(); finish(); }
            };
            fade();
          }
        };
        step();
      };
      requestAnimationFrame(grow);
    }, msA * 1000);

    function finish() {
      setPose('idle');
      setTimeout(() => { if (onDone) onDone(); }, blendDur * 1000);
    }
  };

  // ⚡ Sét (doc section 1): leap up facing the boss, chop down on hit, keep
  // the existing double-thunderbolt + flash proc, leap back, re-tilt to the
  // camera-facing angle. Numbers ported from combat.js's old single-player
  // handleCorrectAnswer leap (same relative offsets from homePos so a
  // mirrored teammate on the other side leaps the right way).
  const thunderSlash = ({ onHit, onDone, isMilestone, setTimeScale }) => {
    const bossPos = bossFeetPos();
    const dir = Math.sign(bossPos.x - homePos.x) || 1;
    const apex = { x: homePos.x + dir * 6.0, y: 3.8, z: homePos.z };
    const strike = { x: homePos.x + dir * 7.7, y: 0.8, z: homePos.z };
    const leapMs = isMilestone ? 2800 : 450;

    group.rotation.y = straightFacingY;
    setPose('raise');

    const toApex = () => {
      // Exactly when the strike starts at the apex: snap slow-mo back to
      // normal speed (doc section 1.1's "lượt mốc có slow-mo thì theo đúng
      // thời lượng cũ" — matching the old leap's timing exactly).
      if (isMilestone) setTimeScale?.(1.0);
      setPose('chop');
      Effects.spawnSkyThunderbolt?.(bossHeadPos());
      Effects.screenFlash?.('#ffffff', 0.18);
      if (onHit) onHit();
      setTimeout(() => {
        Effects.spawnSkyThunderbolt?.(bossHeadPos());
        tweenGroupTo(strike, 150, false, goBack);
      }, 130);
    };
    const goBack = () => {
      setPose('dodge');
      leapArcBack(450, 1.8, () => {
        group.rotation.y = facingY;
        setPose('idle');
        setTimeout(() => { if (onDone) onDone(); }, blendDur * 1000);
      });
    };

    tweenGroupTo(apex, leapMs, true, toApex);
  };

  // 🔥 Lửa (doc section 2b): small hop forward, hammer smashes the ground in
  // front (not the boss), fire catches at the impact point, then the ground
  // fire-wave travels from there to the boss feet (reusing spawnBossFireWave).
  const fireSlash = ({ onHit, onDone }) => {
    const bossPos = bossFeetPos();
    const dir = Math.sign(bossPos.x - homePos.x) || 1;
    const hopX = homePos.x + dir * 1.0;
    const apex = { x: hopX, y: 3.0, z: homePos.z };
    const landed = { x: hopX, y: homePos.y, z: homePos.z };

    setPose('raise');

    const slam = () => {
      setPose('smash');
      tweenGroupTo(landed, 150, false, onImpact);
    };
    const onImpact = () => {
      // The fire wave's own first step ignites right at this impact point
      // (doc section 2b.3's "ngọn lửa bùng lên tại chỗ búa chạm").
      const impactPos = group.position.clone();
      Effects.triggerShake(0.3, 0.25);
      const bossFeet = bossFeetPos();
      Effects.spawnBossFireWave?.(impactPos, bossFeet, () => {
        if (onHit) onHit();
        setPose('dodge');
        leapArcBack(450, 1.2, () => { setPose('idle'); setTimeout(() => { if (onDone) onDone(); }, blendDur * 1000); });
      });
    };

    tweenGroupTo(apex, 400, true, slam);
  };

  const playHurt = ({ onDone } = {}) => {
    setPose('hit');
    setTimeout(() => { setPose('idle'); if (onDone) onDone(); }, 400);
  };
  const playDodge = ({ onDone } = {}) => {
    setPose('dodge');
    setTimeout(() => { setPose('idle'); if (onDone) onDone(); }, 500);
  };

  const inst = {
    group, poses: null, setPose, homePos: { ...homePos }, facingY, outfit,
    playSlash, playHurt, playDodge, _rig: r, _tick: tick,
    attackPoseName: ATTACK ? ATTACK.seq[2] : 'unarmed',
  };
  activeRiggedInstances.add(inst);
  if (isP1) activeRiggedP1 = inst;
  return inst;
}

// ─────────────────────────────────────────────────────────────────────────────
// PERSISTENT ELEMENTAL WEAPON AURA PARTICLE VFX (FIRE, FROST, THUNDER)
// ─────────────────────────────────────────────────────────────────────────────
let currentWeaponAura = null;

function getOrCreateParticleTexture(type = 'glow') {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');

  if (type === 'spark') {
    // Sharp diamond sparkle for electric sparks & frost crystals
    const grad = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.3, 'rgba(200, 245, 255, 0.85)');
    grad.addColorStop(1, 'rgba(0, 180, 255, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    // Cross rays
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(32, 2); ctx.lineTo(32, 62);
    ctx.moveTo(2, 32); ctx.lineTo(62, 32);
    ctx.stroke();
  } else {
    // Soft radial glow for fire embers and cold mist
    const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.4, 'rgba(255, 255, 255, 0.7)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }

  const texture = new THREE.CanvasTexture(canvas);
  return texture;
}

export function disposeWeaponAura() {
  if (!currentWeaponAura) return;
  try {
    if (currentWeaponAura.parent) {
      currentWeaponAura.parent.remove(currentWeaponAura);
    }
    if (currentWeaponAura.light && currentWeaponAura.light.parent) {
      currentWeaponAura.light.parent.remove(currentWeaponAura.light);
    }
    if (currentWeaponAura.particles && currentWeaponAura.particles.geometry) {
      currentWeaponAura.particles.geometry.dispose();
    }
    if (currentWeaponAura.particles && currentWeaponAura.particles.material) {
      currentWeaponAura.particles.material.dispose();
    }
    if (currentWeaponAura.lightningLines) {
      currentWeaponAura.lightningLines.geometry.dispose();
      currentWeaponAura.lightningLines.material.dispose();
    }
  } catch (e) {
    console.warn('[player] Error disposing weapon aura:', e);
  }
  currentWeaponAura = null;
}

export function attachElementalAura(swordMesh, element = activeElement) {
  disposeWeaponAura();
  if (!swordMesh || !THREE) return;

  const normElem = (element || '').toLowerCase();
  if (!['fire', 'frost', 'thunder'].includes(normElem)) {
    // Default outfit: Clean metallic sheen without elemental particle glow
    return;
  }

  const auraGroup = new THREE.Group();
  auraGroup.name = 'ElementalWeaponAura';

  let auraLight = null;
  let particleMesh = null;
  let particleData = [];
  let lightningMesh = null;
  let lightningTimer = 0;
  let auraClock = 0;

  const BLADE_MIN_Y = 0.25;
  const BLADE_MAX_Y = 1.95;

  if (normElem === 'fire') {
    // 🔥 Kiếm Lửa (Fire Sword):
    // Subdued pulsating orange point light (color: 0xff5500, intensity: 1.5, distance: 3.0) mounted at center of blade
    auraLight = new THREE.PointLight(0xff5500, 1.5, 3.0);
    auraLight.position.set(0, 1.0, 0);
    auraGroup.add(auraLight);

    // Continuous rising flame particles and glowing orange/red embers floating upwards from blade length
    const count = 40;
    const geom = new THREE.BufferGeometry();
    const posArray = new Float32Array(count * 3);
    const colArray = new Float32Array(count * 3);

    const baseCols = [
      new THREE.Color(0xff4400),
      new THREE.Color(0xff7700),
      new THREE.Color(0xffbb00),
      new THREE.Color(0xff2200),
    ];

    for (let i = 0; i < count; i++) {
      const y = BLADE_MIN_Y + Math.random() * (BLADE_MAX_Y - BLADE_MIN_Y);
      const x = (Math.random() - 0.5) * 0.12;
      const z = (Math.random() - 0.5) * 0.08;
      posArray[i * 3]     = x;
      posArray[i * 3 + 1] = y;
      posArray[i * 3 + 2] = z;

      const c = baseCols[Math.floor(Math.random() * baseCols.length)];
      colArray[i * 3]     = c.r;
      colArray[i * 3 + 1] = c.g;
      colArray[i * 3 + 2] = c.b;

      particleData.push({
        baseX: x,
        baseZ: z,
        y: y,
        vy: 0.9 + Math.random() * 1.4, // Rising speed
        jitterPhase: Math.random() * Math.PI * 2,
        jitterSpeed: 6.0 + Math.random() * 8.0,
        life: Math.random() * 1.0,
        maxLife: 0.6 + Math.random() * 0.6,
      });
    }

    geom.setAttribute('position', new THREE.BufferAttribute(posArray, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colArray, 3));

    const mat = new THREE.PointsMaterial({
      size: 0.18,
      vertexColors: true,
      map: getOrCreateParticleTexture('glow'),
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    particleMesh = new THREE.Points(geom, mat);
    auraGroup.add(particleMesh);

  } else if (normElem === 'frost') {
    // ❄️ Kiếm Băng (Frost Sword):
    // Cool cyan point light (color: 0x88eeff, intensity: 1.2, distance: 3.0)
    auraLight = new THREE.PointLight(0x88eeff, 1.2, 3.0);
    auraLight.position.set(0, 1.0, 0);
    auraGroup.add(auraLight);

    // Shimmering ice crystals and cold cyan/white mist particles slowly radiating outwards from blade
    const count = 36;
    const geom = new THREE.BufferGeometry();
    const posArray = new Float32Array(count * 3);
    const colArray = new Float32Array(count * 3);

    const baseCols = [
      new THREE.Color(0x88eeff),
      new THREE.Color(0x00d4ff),
      new THREE.Color(0xffffff),
      new THREE.Color(0xccf5ff),
    ];

    for (let i = 0; i < count; i++) {
      const y = BLADE_MIN_Y + Math.random() * (BLADE_MAX_Y - BLADE_MIN_Y);
      const x = (Math.random() - 0.5) * 0.08;
      const z = (Math.random() - 0.5) * 0.06;
      posArray[i * 3]     = x;
      posArray[i * 3 + 1] = y;
      posArray[i * 3 + 2] = z;

      const c = baseCols[Math.floor(Math.random() * baseCols.length)];
      colArray[i * 3]     = c.r;
      colArray[i * 3 + 1] = c.g;
      colArray[i * 3 + 2] = c.b;

      const radAngle = Math.random() * Math.PI * 2;
      particleData.push({
        baseY: y,
        x: x,
        y: y,
        z: z,
        vx: Math.cos(radAngle) * (0.08 + Math.random() * 0.14),
        vz: Math.sin(radAngle) * (0.08 + Math.random() * 0.14),
        vy: 0.05 + Math.random() * 0.2, // Gentle cold mist drift
        life: Math.random() * 1.2,
        maxLife: 0.9 + Math.random() * 0.8,
        twinklePhase: Math.random() * Math.PI * 2,
      });
    }

    geom.setAttribute('position', new THREE.BufferAttribute(posArray, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colArray, 3));

    const mat = new THREE.PointsMaterial({
      size: 0.14,
      vertexColors: true,
      map: getOrCreateParticleTexture('spark'),
      transparent: true,
      opacity: 0.8,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    particleMesh = new THREE.Points(geom, mat);
    auraGroup.add(particleMesh);

  } else if (normElem === 'thunder') {
    // ⚡ Kiếm Sét (Thunder Sword):
    // Vibrant blue/electric-violet point light (color: 0x00d4ff, intensity: 1.6, distance: 3.5) flashing randomly
    auraLight = new THREE.PointLight(0x00d4ff, 1.6, 3.5);
    auraLight.position.set(0, 1.0, 0);
    auraGroup.add(auraLight);

    // Crackling electric sparks dancing along blade ridge
    const count = 30;
    const geom = new THREE.BufferGeometry();
    const posArray = new Float32Array(count * 3);
    const colArray = new Float32Array(count * 3);

    const baseCols = [
      new THREE.Color(0x00ffff),
      new THREE.Color(0x88eeff),
      new THREE.Color(0xffffff),
      new THREE.Color(0x3399ff),
    ];

    for (let i = 0; i < count; i++) {
      const y = BLADE_MIN_Y + Math.random() * (BLADE_MAX_Y - BLADE_MIN_Y);
      const x = (Math.random() - 0.5) * 0.14;
      const z = (Math.random() - 0.5) * 0.08;
      posArray[i * 3]     = x;
      posArray[i * 3 + 1] = y;
      posArray[i * 3 + 2] = z;

      const c = baseCols[Math.floor(Math.random() * baseCols.length)];
      colArray[i * 3]     = c.r;
      colArray[i * 3 + 1] = c.g;
      colArray[i * 3 + 2] = c.b;

      particleData.push({
        y: y,
        life: Math.random() * 0.4,
        maxLife: 0.15 + Math.random() * 0.25,
      });
    }

    geom.setAttribute('position', new THREE.BufferAttribute(posArray, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colArray, 3));

    const mat = new THREE.PointsMaterial({
      size: 0.20,
      vertexColors: true,
      map: getOrCreateParticleTexture('spark'),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    particleMesh = new THREE.Points(geom, mat);
    auraGroup.add(particleMesh);

    // Jittery lightning arcs (THREE.LineSegments) dancing along the blade ridge
    const lineSegCount = 8;
    const lineGeom = new THREE.BufferGeometry();
    const linePositions = new Float32Array(lineSegCount * 2 * 3);
    lineGeom.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));

    const lineMat = new THREE.LineBasicMaterial({
      color: 0x88eeff,
      linewidth: 2,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    lightningMesh = new THREE.LineSegments(lineGeom, lineMat);
    auraGroup.add(lightningMesh);
  }

  // Update routine executed every frame in updatePlayer
  auraGroup.update = (dt) => {
    auraClock += dt;

    if (normElem === 'fire') {
      // Subdued pulsating orange point light
      if (auraLight) {
        auraLight.intensity = 1.5 + Math.sin(auraClock * 8.0) * 0.45;
      }

      // Rising flame particles & edge jitter
      if (particleMesh) {
        const positions = particleMesh.geometry.attributes.position.array;
        for (let i = 0; i < particleData.length; i++) {
          const p = particleData[i];
          p.life += dt;
          p.y += p.vy * dt;

          if (p.life >= p.maxLife || p.y > BLADE_MAX_Y + 0.3) {
            // Respawn along blade edge
            p.y = BLADE_MIN_Y + Math.random() * 0.4;
            p.life = 0;
            p.baseX = (Math.random() - 0.5) * 0.12;
            p.baseZ = (Math.random() - 0.5) * 0.08;
            p.vy = 0.9 + Math.random() * 1.4;
          }

          // Edge jitter
          const jitterX = Math.sin(auraClock * p.jitterSpeed + p.jitterPhase) * 0.04;
          const jitterZ = Math.cos(auraClock * p.jitterSpeed + p.jitterPhase) * 0.03;

          positions[i * 3]     = p.baseX + jitterX;
          positions[i * 3 + 1] = p.y;
          positions[i * 3 + 2] = p.baseZ + jitterZ;
        }
        particleMesh.geometry.attributes.position.needsUpdate = true;
      }

    } else if (normElem === 'frost') {
      // Cool cyan point light
      if (auraLight) {
        auraLight.intensity = 1.2 + Math.sin(auraClock * 4.0) * 0.25;
      }

      // Shimmering ice crystals radiating outwards & sparkle twinkle
      if (particleMesh) {
        const positions = particleMesh.geometry.attributes.position.array;
        for (let i = 0; i < particleData.length; i++) {
          const p = particleData[i];
          p.life += dt;
          p.x += p.vx * dt;
          p.z += p.vz * dt;
          p.y += p.vy * dt;

          if (p.life >= p.maxLife || Math.abs(p.x) > 0.35 || Math.abs(p.z) > 0.35) {
            // Respawn near blade center
            p.y = BLADE_MIN_Y + Math.random() * (BLADE_MAX_Y - BLADE_MIN_Y);
            p.x = (Math.random() - 0.5) * 0.08;
            p.z = (Math.random() - 0.5) * 0.06;
            p.life = 0;
            const radAngle = Math.random() * Math.PI * 2;
            p.vx = Math.cos(radAngle) * (0.08 + Math.random() * 0.14);
            p.vz = Math.sin(radAngle) * (0.08 + Math.random() * 0.14);
          }

          positions[i * 3]     = p.x;
          positions[i * 3 + 1] = p.y;
          positions[i * 3 + 2] = p.z;
        }
        particleMesh.geometry.attributes.position.needsUpdate = true;
        // Subtle frost sparkle twinkle effect
        particleMesh.material.opacity = 0.65 + Math.sin(auraClock * 6.0) * 0.25;
      }

    } else if (normElem === 'thunder') {
      // Vibrant blue/electric-violet point light flashing randomly to mimic electric current
      if (auraLight) {
        auraLight.intensity = (Math.random() > 0.3) ? (1.5 + Math.random() * 0.8) : 0.5;
        if (Math.random() < 0.15) {
          auraLight.color.setHex(0xa855f7); // Flash electric-violet
        } else {
          auraLight.color.setHex(0x00d4ff); // Vibrant electric blue
        }
      }

      // Crackling electric sparks dancing along the blade ridge
      if (particleMesh) {
        const positions = particleMesh.geometry.attributes.position.array;
        for (let i = 0; i < particleData.length; i++) {
          const p = particleData[i];
          p.life += dt;
          if (p.life >= p.maxLife) {
            p.life = 0;
            p.y = BLADE_MIN_Y + Math.random() * (BLADE_MAX_Y - BLADE_MIN_Y);
            positions[i * 3]     = (Math.random() - 0.5) * 0.14;
            positions[i * 3 + 1] = p.y;
            positions[i * 3 + 2] = (Math.random() - 0.5) * 0.08;
          }
        }
        particleMesh.geometry.attributes.position.needsUpdate = true;
      }

      // Jittery lightning arcs (THREE.LineSegments) dancing along the blade ridge
      if (lightningMesh) {
        lightningTimer += dt;
        if (lightningTimer > 0.05) { // Retrigger jagged arcs every ~50ms
          lightningTimer = 0;
          const linePos = lightningMesh.geometry.attributes.position.array;
          for (let s = 0; s < 8; s++) {
            const y1 = BLADE_MIN_Y + Math.random() * (BLADE_MAX_Y - BLADE_MIN_Y);
            const y2 = y1 + (Math.random() - 0.3) * 0.4;
            const x1 = (Math.random() - 0.5) * 0.08;
            const x2 = (Math.random() - 0.5) * 0.14;
            const z1 = (Math.random() - 0.5) * 0.06;
            const z2 = (Math.random() - 0.5) * 0.10;

            const idx = s * 6;
            linePos[idx]     = x1;
            linePos[idx + 1] = y1;
            linePos[idx + 2] = z1;
            linePos[idx + 3] = x2;
            linePos[idx + 4] = y2;
            linePos[idx + 5] = z2;
          }
          lightningMesh.geometry.attributes.position.needsUpdate = true;
          lightningMesh.visible = (Math.random() > 0.15);
        }
      }
    }
  };

  currentWeaponAura = auraGroup;
  currentWeaponAura.light = auraLight;
  currentWeaponAura.particles = particleMesh;
  currentWeaponAura.lightningLines = lightningMesh;
  swordMesh.add(auraGroup);
}

/**
 * Standardized Hand Grip & Blade Direction across all 4 outfits
 * @param {THREE.Object3D} targetModel 
 * @param {THREE.Object3D} swordMesh 
 * @param {string} [outfitElement]
 * @returns {THREE.Group}
 */
export function mountWeaponUniformly(targetModel, swordMesh, outfitElement = activeElement) {
  if (!targetModel || !swordMesh) return null;

  // Clean up any existing anchor
  const existingAnchor = targetModel.getObjectByName('RightHandAnchor');
  if (existingAnchor && existingAnchor.parent) {
    existingAnchor.parent.remove(existingAnchor);
  }

  const handAnchor = new THREE.Group();
  handAnchor.name = 'RightHandAnchor';
  // Target wrist/hand base coordinates
  handAnchor.position.set(0.65, 0.85, 0.25);

  // Position sword so hilt sits firmly inside handAnchor
  swordMesh.position.set(0, 0, 0);

  // Orient sword blade pointing forward towards Boss (+X axis) at a ready 45-60 degree tilt
  swordMesh.rotation.set(0, 0, -Math.PI / 3.2);

  handAnchor.add(swordMesh);
  targetModel.add(handAnchor);

  combatArmCompound = handAnchor;
  playerArmPivot = handAnchor;
  currentWeaponMesh = swordMesh;

  // Attach persistent elemental aura to the sword blade
  attachElementalAura(swordMesh, outfitElement);

  return handAnchor;
}

/**
 * Loads the 3D GLB sword or falls back cleanly to procedural sword
 */
function loadAndMountWeapon(targetModel, outfitElement) {
  // Mount procedural sword immediately so model is NEVER weaponless
  const procSword = createProceduralSword(outfitElement);
  const anchor = mountWeaponUniformly(targetModel, procSword, outfitElement);

  const GLTFLoaderClass = (typeof THREE !== 'undefined' && THREE.GLTFLoader)
    ? THREE.GLTFLoader
    : (typeof window !== 'undefined' ? window.THREE?.GLTFLoader : null);

  if (!GLTFLoaderClass) return anchor;

  const swordPath = `/assets/character/sword_${outfitElement}.glb`;
  console.log(`[GLTF Load Attempt] Requesting model: ${swordPath}`);
  const loader = new GLTFLoaderClass();
  loader.load(
    swordPath,
    (gltf) => {
      try {
        const sword = gltf.scene;
        sword.traverse((child) => {
          if (child.isMesh) {
            child.visible = true;
            child.castShadow = true;
            child.receiveShadow = true;
            if (child.material) {
              child.material.transparent = false;
              child.material.opacity = 1.0;
              child.material.depthWrite = true;
            }
          }
        });

        const box = new THREE.Box3().setFromObject(sword);
        const size = box.getSize(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z);
        const scale = (maxDim > 0.01 && !isNaN(maxDim)) ? (1.9 / maxDim) : 1.0;
        sword.scale.set(scale, scale, scale);

        mountWeaponUniformly(targetModel, sword, outfitElement);
        console.log(`[GLTF Success] Weapon model mounted uniformly from ${swordPath} at scale ${scale}`);
      } catch (e) {
        console.warn('[player] Error scaling GLB sword:', e);
      }
    },
    undefined,
    (err) => {
      console.error(`[GLTF Error] Failed to load model at ${swordPath}:`, err);
    }
  );
  return anchor;
}

function createEmergencyPlaceholder(targetParent, onLoaded) {
  if (!THREE) return null;
  // Emergency Fallback: Obvious stylized colored block puppet so model is NEVER invisible
  const placeholder = new THREE.Group();
  placeholder.name = 'PlayerEmergencyPlaceholder';

  const torsoColor = activeElement === 'fire' ? 0xef233c : activeElement === 'thunder' ? 0x00b4d8 : activeElement === 'frost' ? 0x48cae4 : 0x2b6cb0;
  const torso = new THREE.Mesh(
    new THREE.BoxGeometry(1.2, 1.6, 0.7),
    new THREE.MeshStandardMaterial({ color: torsoColor, roughness: 0.5, metalness: 0.2 })
  );
  torso.position.y = 1.8;
  torso.castShadow = true;
  torso.receiveShadow = true;
  placeholder.add(torso);

  const head = new THREE.Mesh(
    new THREE.BoxGeometry(0.8, 0.8, 0.8),
    new THREE.MeshStandardMaterial({ color: 0xffd166, roughness: 0.7 })
  );
  head.position.y = 3.0;
  head.castShadow = true;
  head.receiveShadow = true;
  placeholder.add(head);

  for (const s of [-0.3, 0.3]) {
    const leg = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, 1.0, 0.45),
      new THREE.MeshStandardMaterial({ color: 0x1a202c, roughness: 0.7 })
    );
    leg.position.set(s, 0.5, 0);
    leg.castShadow = true;
    leg.receiveShadow = true;
    placeholder.add(leg);
  }

  const anchor = loadAndMountWeapon(placeholder, activeElement);
  combatArmCompound = anchor;
  playerArmPivot = anchor;

  if (characterRoot) {
    while (characterRoot.children.length > 0) {
      characterRoot.remove(characterRoot.children[0]);
    }
    characterRoot.add(placeholder);
  } else if (targetParent) {
    placeholder.position.set(-4.5, 0.0, 0.0);
    placeholder.rotation.y = Math.PI / 2;
    targetParent.add(placeholder);
  }

  currentCharacterMesh = placeholder;
  window.playerModel = playerGroup || placeholder;
  if (onLoaded) onLoaded(placeholder);
  return placeholder;
}

// ─────────────────────────────────────────────────────────────────────────────
// WEAPON & ARM COMPOUND SETUP
// ─────────────────────────────────────────────────────────────────────────────

function createProceduralSword(element) {
  if (!THREE) return new THREE.Group();
  const group = new THREE.Group();

  let bladeColor = 0xdddddd;
  let emissiveColor = 0x00b4d8;
  if (element === 'fire') {
    bladeColor = 0xff6600;
    emissiveColor = 0xff3300;
  } else if (element === 'thunder') {
    bladeColor = 0x00ffff;
    emissiveColor = 0x00e5ff;
  } else if (element === 'frost') {
    bladeColor = 0x99ddff;
    emissiveColor = 0x00aaff;
  }

  // Blade (tall and sharp, pointing +Y along group)
  const bladeGeo = new THREE.BoxGeometry(0.14, 1.8, 0.04);
  const bladeMat = new THREE.MeshStandardMaterial({
    color: bladeColor,
    metalness: 0.85,
    roughness: 0.2,
    emissive: emissiveColor,
    emissiveIntensity: 0.35,
  });
  const blade = new THREE.Mesh(bladeGeo, bladeMat);
  blade.position.y = 0.9;
  blade.castShadow = true;
  group.add(blade);

  // Crossguard
  const guardGeo = new THREE.BoxGeometry(0.45, 0.08, 0.12);
  const guardMat = new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 0.6, roughness: 0.3 });
  const guard = new THREE.Mesh(guardGeo, guardMat);
  guard.position.y = 0.04;
  group.add(guard);

  // Hilt
  const hiltGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.4, 8);
  const hiltMat = new THREE.MeshStandardMaterial({ color: 0x3d2b1f, roughness: 0.8 });
  const hilt = new THREE.Mesh(hiltGeo, hiltMat);
  hilt.position.y = -0.2;
  group.add(hilt);

  return group;
}

function buildArmAndWeapon(element) {
  if (!THREE) return;
  if (combatArmCompound && playerGroup) {
    playerGroup.remove(combatArmCompound);
    combatArmCompound = null;
  }

  combatArmCompound = new THREE.Group();
  combatArmCompound.position.set(shoulderPivotPos.x, shoulderPivotPos.y, shoulderPivotPos.z);

  // Right arm representation
  const rightArmGeo = new THREE.BoxGeometry(0.38, 1.3, 0.38);
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf5c4a0, roughness: 0.6 });
  const rightArmMesh = new THREE.Mesh(rightArmGeo, skinMat);
  rightArmMesh.position.set(0, -0.65, 0); // Hangs down from shoulder pivot
  rightArmMesh.castShadow = true;
  combatArmCompound.add(rightArmMesh);

  // Weapon socket inside arm, pointing forward toward Boss
  const weaponSocket = new THREE.Group();
  weaponSocket.position.set(weaponOffsetPos.offsetX, weaponOffsetPos.offsetY, weaponOffsetPos.offsetZ);
  weaponSocket.rotation.set(0, 0, (weaponOffsetPos.angle * Math.PI) / 180);

  currentWeaponMesh = createProceduralSword(element);
  weaponSocket.add(currentWeaponMesh);

  combatArmCompound.add(weaponSocket);
  playerGroup.add(combatArmCompound);

  playerArmPivot = combatArmCompound;
}

// ─────────────────────────────────────────────────────────────────────────────
// PUBLIC API: CREATE & MANAGE PLAYER
// ─────────────────────────────────────────────────────────────────────────────

export function createPlayer(color = '#ff6b35', element = 'default', equippedGear = null) {
  if (!THREE) {
    console.error('[player] THREE is not loaded in window!');
    return null;
  }

  const chosenOutfit = (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('selectedOutfit'))
    || (typeof localStorage !== 'undefined' && localStorage.getItem('selectedOutfit'))
    || 'default';
  activeElement = chosenOutfit;

  if (!playerGroup) {
    playerGroup = new THREE.Group();
  }

  // Clear existing children
  while (playerGroup.children.length > 0) {
    playerGroup.remove(playerGroup.children[0]);
  }

  playerGroup.position.set(HOME_X, HOME_Y, HOME_Z);
  playerGroup.rotation.y = FACE_ROT_Y; // Face +X (Boss)

  // Asynchronously load the 4 multi-mesh poses directly
  loadPlayerOutfitPoses(null, activeElement);

  return playerGroup;
}

export function createPlayerMesh(element, equippedGear) {
  const chosenOutfit = (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('selectedOutfit'))
    || (typeof localStorage !== 'undefined' && localStorage.getItem('selectedOutfit'))
    || 'default';
  activeElement = chosenOutfit;
  if (playerGroup) {
    loadPlayerOutfitPoses(null, activeElement);
  }
}

export function applyElementalSet(element) {
  if (!element) return;
  const chosenOutfit = (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('selectedOutfit'))
    || (typeof localStorage !== 'undefined' && localStorage.getItem('selectedOutfit'));
  if (chosenOutfit && chosenOutfit !== 'default') {
    console.log(`[Player] applyElementalSet ignored - user equipped outfit is: "${chosenOutfit}"`);
    return;
  }
  activeElement = element;
  if (playerGroup) {
    loadPlayerOutfitPoses(null, activeElement);
  }
}

export function getPlayerObject() {
  return playerGroup;
}

export function getPosition() {
  return playerGroup ? playerGroup.position : (THREE ? new THREE.Vector3(HOME_X, HOME_Y, HOME_Z) : { x: HOME_X, y: HOME_Y, z: HOME_Z });
}

export function getRotation() {
  return playerGroup ? playerGroup.rotation : (THREE ? new THREE.Euler(0, FACE_ROT_Y, 0) : { x: 0, y: FACE_ROT_Y, z: 0 });
}

export function getActiveElement() {
  return activeElement || 'default';
}

export function resetPlayerState() {
  activeRiggedP1 = null;
  if (playerGroup) {
    playerGroup.position.set(HOME_X, HOME_Y, HOME_Z);
    playerGroup.rotation.y = FACE_ROT_Y;
  }
  if (combatArmCompound) {
    combatArmCompound.rotation.set(0, 0, 0);
  }
  isDashing = false;
  isSlashing = false;
  isDodging = false;
  isHurt = false;
}

export function updatePlayer(deltaTime) {
  if (currentWeaponAura && typeof currentWeaponAura.update === 'function') {
    try {
      currentWeaponAura.update(deltaTime || 0.016);
    } catch (e) {
      console.warn('[player] Error updating weapon aura:', e);
    }
  }

  // Rigged frost/fire/thunder instances: idle breathing + smooth pose blend
  // (doc section 1.3). Self-prunes once its group is removed from the scene
  // (battle reset / new match in scene.js, which doesn't call back here).
  for (const inst of activeRiggedInstances) {
    if (!inst.group.parent) {
      activeRiggedInstances.delete(inst);
      if (activeRiggedP1 === inst) activeRiggedP1 = null;
      continue;
    }
    try { inst._tick(deltaTime || 0.016); } catch (e) { console.warn('[player] rigged tick error:', e); }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 3D COMBAT SLASHING ANIMATION
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Pure 3D combat slashing animation:
 * 1. Dash forward to Boss.
 * 2. Rotate 3D arm pivot:
 *    - Wind-up: rotation.z = Math.PI / 3 (~100ms)
 *    - Slash: rotation.z = -Math.PI / 2.5 (~120ms) -> Triggers onHit()
 *    - Return: rotation.z = 0 (~100ms)
 * 3. Dash back to initial position.
 * 4. Call onDone() when back at home.
 */
export function playCombatAnimation(animType, { onHit, onDone } = {}) {
  const currentTHREE = THREE || (typeof window !== 'undefined' ? window.THREE : null);
  const targetGroup = playerGroup || (typeof window !== 'undefined' ? window.playerModel : null);

  if (!targetGroup) {
    if (onHit) onHit();
    if (onDone) onDone();
    return;
  }

  isSlashing = true;
  setPlayerPose('dodge');
  targetGroup.position.set(-4.5, 0.0, 0.0);

  const TWEEN_LIB = (typeof TWEEN !== 'undefined' && TWEEN) ? TWEEN : (typeof window !== 'undefined' ? window.TWEEN : null);

  if (TWEEN_LIB && TWEEN_LIB.Tween) {
    // 1. Leap up in parabolic curve to apex: (-4.5, 0, 0) -> (1.8, 3.2, 0) in 400ms (Quadratic.Out)
    new TWEEN_LIB.Tween(targetGroup.position)
      .to({ x: 1.8, y: 3.2, z: 0 }, 400)
      .easing(TWEEN_LIB.Easing.Quadratic.Out)
      .onComplete(() => {
        // 2. At apex over Boss: Set player pose to 'slash'
        setPlayerPose('slash');

        // 3. Fast downward strike tween to (3.2, 0.6, 0) in 150ms (Quadratic.In)
        new TWEEN_LIB.Tween(targetGroup.position)
          .to({ x: 3.2, y: 0.6, z: 0 }, 150)
          .easing(TWEEN_LIB.Easing.Quadratic.In)
          .onComplete(() => {
            // Trigger strike VFX, damage floating text, screen shake
            if (onHit) onHit();

            // Switch boss pose: setBossPose('hit') -> hold 300ms -> setBossPose('idle')
            try {
              if (typeof window !== 'undefined' && window.setBossPose) {
                window.setBossPose('hit');
                setTimeout(() => {
                  try { window.setBossPose('idle'); } catch (e) {}
                }, 300);
              }
            } catch (e) {}

            // 4. Leap back: Tween playerGroup.position back to (-4.5, 0, 0) in 350ms (Quadratic.Out)
            new TWEEN_LIB.Tween(targetGroup.position)
              .to({ x: -4.5, y: 0.0, z: 0 }, 350)
              .easing(TWEEN_LIB.Easing.Quadratic.Out)
              .onComplete(() => {
                targetGroup.position.set(-4.5, 0.0, 0.0);
                setPlayerPose('idle');
                isSlashing = false;
                if (onDone) onDone();
              })
              .start();
          })
          .start();
      })
      .start();
  } else {
    // Fallback if TWEEN is missing
    if (onHit) onHit();
    setTimeout(() => {
      setPlayerPose('idle');
      isSlashing = false;
      if (onDone) onDone();
    }, 500);
  }
}

export function slashAnimation(onHit, onDone) {
  playCombatAnimation(activeElement || 'normal', { onHit, onDone });
}

export function playGuaranteedPlayerSlash(onHit, onDone) {
  playCombatAnimation(activeElement || 'normal', { onHit, onDone });
}

export function playArmSwingSlash(onHit, onDone) {
  playCombatAnimation(activeElement || 'normal', { onHit, onDone });
}

/**
 * Executes the sword slashing motion for player
 */
export function playSwordSlashAnimation(onHit, onComplete) {
  setPlayerPose('slash');
  if (typeof playGuaranteedPlayerSlash === 'function') {
    return playGuaranteedPlayerSlash(onHit, onComplete);
  }

  // Fallback safe implementation
  const arm = combatArmCompound || playerArmPivot || (typeof window !== 'undefined' ? (window.playerArmPivot || window.playerModel) : null);
  if (!arm || typeof TWEEN === 'undefined') {
    if (onHit) onHit();
    if (onComplete) onComplete();
    return;
  }

  // 1. Wind-up
  new TWEEN.Tween(arm.rotation)
    .to({ z: Math.PI / 3, x: -Math.PI / 6 }, 100)
    .easing(TWEEN.Easing.Quadratic.Out)
    .onComplete(() => {
      // 2. Downward Slash Strike
      new TWEEN.Tween(arm.rotation)
        .to({ z: -Math.PI / 3, x: Math.PI / 4 }, 120)
        .easing(TWEEN.Easing.Quadratic.In)
        .onComplete(() => {
          if (onHit) onHit();

          // 3. Return to ready stance
          new TWEEN.Tween(arm.rotation)
            .to({ z: 0, x: 0 }, 100)
            .onComplete(() => {
              setPlayerPose('idle');
              if (onComplete) onComplete();
            })
            .start();
        })
        .start();
    })
    .start();
}

export function playAttack(onDone) {
  playCombatAnimation(activeElement || 'normal', { onDone });
}

export function playDodge(onDone) {
  if (!playerGroup || !THREE) {
    if (onDone) onDone();
    return;
  }

  isDodging = true;
  setPlayerPose('dodge');
  const startTime = performance.now();
  const DURATION = 450; // ms: parabolic arc leap over boss spell
  const startX = HOME_X;
  const targetX = 1.8; // Apex near Boss

  function stepDodge(now) {
    const elapsed = now - startTime;
    const p = Math.min(1.0, elapsed / DURATION);

    // Arc leap forward over boss spell
    const jumpY = Math.sin(p * Math.PI) * 2.2;
    const currentX = THREE.MathUtils.lerp(startX, targetX, p);

    playerGroup.position.set(currentX, HOME_Y + jumpY, HOME_Z);

    if (p < 1.0) {
      requestAnimationFrame(stepDodge);
    } else {
      playerGroup.position.set(targetX, HOME_Y, HOME_Z);
      isDodging = false;
      if (onDone) onDone();
    }
  }

  requestAnimationFrame(stepDodge);
}

export function playLeapBack(onDone) {
  if (!playerGroup || !THREE) {
    if (onDone) onDone();
    return;
  }

  const startTime = performance.now();
  const DURATION = 350; // ms
  const startX = playerGroup.position.x;
  const targetX = HOME_X;

  function stepLeapBack(now) {
    const elapsed = now - startTime;
    const p = Math.min(1.0, elapsed / DURATION);

    // Arc leap back to origin
    const jumpY = Math.sin(p * Math.PI) * 1.8;
    const currentX = THREE.MathUtils.lerp(startX, targetX, p);

    playerGroup.position.set(currentX, HOME_Y + jumpY, HOME_Z);

    if (p < 1.0) {
      requestAnimationFrame(stepLeapBack);
    } else {
      playerGroup.position.set(HOME_X, HOME_Y, HOME_Z);
      setPlayerPose('idle');
      if (onDone) onDone();
    }
  }

  requestAnimationFrame(stepLeapBack);
}

export function playHurt(onDone) {
  if (!playerGroup || !THREE) {
    if (onDone) onDone();
    return;
  }

  isHurt = true;
  setPlayerPose('hit');
  const startTime = performance.now();
  const DURATION = 320;

  // Flash materials
  const originalEmissives = [];
  playerGroup.traverse((child) => {
    if (child.isMesh && child.material) {
      originalEmissives.push({
        mesh: child,
        color: child.material.emissive ? child.material.emissive.getHex() : 0,
        intensity: child.material.emissiveIntensity || 0,
      });
      if (child.material.emissive) {
        child.material.emissive.setHex(0xff2222);
        child.material.emissiveIntensity = 0.8;
      }
    }
  });

  function stepHurt(now) {
    const elapsed = now - startTime;
    const p = Math.min(1.0, elapsed / DURATION);

    // Stagger back slightly
    const recoilX = -Math.sin(p * Math.PI) * 0.7;
    const shakeZ = Math.sin(p * Math.PI * 4) * 0.15;
    playerGroup.position.set(HOME_X + recoilX, HOME_Y, HOME_Z + shakeZ);

    if (p < 1.0) {
      requestAnimationFrame(stepHurt);
    } else {
      originalEmissives.forEach(({ mesh, color, intensity }) => {
        if (mesh.material && mesh.material.emissive) {
          mesh.material.emissive.setHex(color);
          mesh.material.emissiveIntensity = intensity;
        }
      });
      playerGroup.position.set(HOME_X, HOME_Y, HOME_Z);
      setPlayerPose('idle');
      isHurt = false;
      if (onDone) onDone();
    }
  }

  requestAnimationFrame(stepHurt);
}
