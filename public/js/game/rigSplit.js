// public/js/game/rigSplit.js
// Turn one solid character model (Hunyuan3D, drawn by the child) into a
// Roblox-style puppet: rigid parts that rotate around joints.
//
// The cut is described by a small JSON file per character
// (public/assets/characters3d/<name>.rig.json):
//   parts: [{ name, parent, pivot:[x,y,z],
//             boxes:    [[[minX,minY,minZ],[maxX,maxY,maxZ]], ...],
//             capsules: [[[x0,y0],[x1,y1],radius,[zMin,zMax]?], ...] }]   // thin diagonal things (hammer handle,
//                                                            // sword blade), measured on the front view (x,y)
// Coordinates are in the model's own space after its node transform (Y up,
// facing +Z, metres). Each triangle goes to the FIRST part whose box contains
// its centre; whatever is left goes to "torso". Parents: hips > torso > head/arms,
// hips > legs, armR/armL > weapon. "hips" is created automatically at the
// torso pivot.
//
// No bones, no skinning: every part is its own mesh sharing the model's vertex
// buffers, so a 40k-triangle model stays one draw call per part.

const THREE = window.THREE;

/**
 * @param {THREE.Object3D} modelScene  gltf.scene of the character model
 * @param {object} rig                 parsed <name>.rig.json
 * @param {number} targetHeight        height in world units (game players: 3.2)
 * @returns {{ root, joints, parts, rest, height, hasWeapon }}
 */
export function buildRig(modelScene, rig, targetHeight = 3.2) {
  modelScene.updateMatrixWorld(true);
  let src = null;
  modelScene.traverse(o => { if (o.isMesh && !src) src = o; });
  if (!src) throw new Error('rigSplit: no mesh in model');

  // geometry in model space (node rotation baked in)
  const geo = src.geometry.clone();
  geo.applyMatrix4(src.matrixWorld);
  if (!geo.index) {
    const n = geo.attributes.position.count;
    geo.setIndex(Array.from({ length: n }, (_, i) => i));
  }
  const pos = geo.attributes.position.array;
  const idx = geo.index.array;
  const triCount = idx.length / 3;

  const parts = rig.parts;
  const torsoK = parts.findIndex(p => p.name === 'torso');
  const label = new Int16Array(triCount).fill(-1);
  const c = [0, 0, 0];
  for (let t = 0; t < triCount; t++) {
    const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, d = idx[t * 3 + 2] * 3;
    c[0] = (pos[a] + pos[b] + pos[d]) / 3;
    c[1] = (pos[a + 1] + pos[b + 1] + pos[d + 1]) / 3;
    c[2] = (pos[a + 2] + pos[b + 2] + pos[d + 2]) / 3;
    for (let k = 0; k < parts.length && label[t] < 0; k++) {
      for (const [lo, hi] of parts[k].boxes || []) {
        if (c[0] >= lo[0] && c[0] <= hi[0] && c[1] >= lo[1] && c[1] <= hi[1] && c[2] >= lo[2] && c[2] <= hi[2]) { label[t] = k; break; }
      }
      if (label[t] >= 0) break;
      for (const [p0, p1, rad, zr] of parts[k].capsules || []) {
        if (zr && (c[2] < zr[0] || c[2] > zr[1])) continue;   // optional depth range (e.g. handle behind the hair)
        if (distToSegment2D(c[0], c[1], p0, p1) <= rad) { label[t] = k; break; }
      }
    }
    if (label[t] < 0) label[t] = torsoK;
  }

  // joints
  const joints = {};
  const pivotOf = {};
  const torso = parts[torsoK];
  pivotOf.hips = new THREE.Vector3().fromArray(torso.pivot);
  for (const p of parts) pivotOf[p.name] = new THREE.Vector3().fromArray(p.pivot);

  const root = new THREE.Group();
  root.name = 'RigRoot';
  const box = new THREE.Box3().setFromBufferAttribute(geo.attributes.position);
  const height = box.max.y - box.min.y;
  const scale = targetHeight / height;
  root.scale.setScalar(scale);
  const body = new THREE.Group();                    // feet on y = 0, centred on x/z
  body.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
  root.add(body);

  joints.hips = new THREE.Group(); joints.hips.name = 'hips';
  joints.hips.position.copy(pivotOf.hips);
  body.add(joints.hips);
  const parentOf = (p) => p.parent || (p.name === 'torso' ? 'hips' : 'torso');
  // create joints in dependency order
  const pending = parts.map(p => p.name);
  let guard = 0;
  while (pending.length && guard++ < 50) {
    for (let i = pending.length - 1; i >= 0; i--) {
      const p = parts.find(q => q.name === pending[i]);
      const parentName = parentOf(p);
      if (!joints[parentName]) continue;
      const j = new THREE.Group(); j.name = p.name;
      j.position.copy(pivotOf[p.name]).sub(pivotOf[parentName]);
      joints[parentName].add(j);
      joints[p.name] = j;
      pending.splice(i, 1);
    }
  }

  // meshes: one per part, sharing the vertex buffers
  const meshes = {};
  parts.forEach((p, k) => {
    const sel = [];
    for (let t = 0; t < triCount; t++) if (label[t] === k) sel.push(idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]);
    if (!sel.length) return;
    const g = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(geo.attributes)) g.setAttribute(name, attr);
    g.setIndex(sel);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, src.material);
    m.name = 'part_' + p.name;
    m.castShadow = true;
    m.position.copy(pivotOf[p.name]).negate();      // geometry is in model space
    joints[p.name].add(m);
    meshes[p.name] = m;
  });

  // "solid": a paper-thin piece from the 3D pipeline (fire's hammer head came out
  // as a flat sign) is swapped for a real block: its own triangles are hidden and
  // a box with the drawing baked onto it (image) takes their place, with darker
  // iron bands on the ends so it reads as a hammer.
  for (const p of parts) {
    const sd = p.solid;
    if (!sd || !joints[p.name]) continue;
    if (meshes[p.name]) meshes[p.name].visible = false;
    const [sx, sy, sz] = sd.size;          // model axes; the long axis carries the drawing
    const tex = new THREE.TextureLoader().load(sd.image);
    if (src.material?.map) tex.encoding = src.material.map.encoding;
    tex.anisotropy = 4;
    const face = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.05 });
    const iron = new THREE.MeshStandardMaterial({ color: new THREE.Color(sd.endColor || '#3b2f2f'), roughness: 0.45, metalness: 0.6 });
    const cap = new THREE.MeshStandardMaterial({ color: new THREE.Color(sd.capColor || '#b91c1c'), roughness: 0.6 });
    const alongZ = sz >= sx;               // striking faces at the ends of the long axis
    const g = new THREE.Group();
    g.name = 'solid_' + p.name;
    // BoxGeometry face order: +x, -x, +y, -y, +z, -z
    const mats = alongZ ? [face, face, cap, cap, iron, iron] : [iron, iron, cap, cap, face, face];
    const block = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mats);
    block.castShadow = true;
    g.add(block);
    const band = sd.band ?? 0.03;
    if (band > 0) {
      for (const side of [-1, 1]) {
        const b = alongZ
          ? new THREE.Mesh(new THREE.BoxGeometry(sx * 1.08, sy * 1.08, band), iron)
          : new THREE.Mesh(new THREE.BoxGeometry(band, sy * 1.08, sz * 1.08), iron);
        if (alongZ) b.position.z = side * (sz / 2 - band / 2); else b.position.x = side * (sx / 2 - band / 2);
        g.add(b);
      }
    }
    g.position.fromArray(sd.center).sub(pivotOf[p.name]);
    joints[p.name].add(g);
  }

  const rest = {};
  for (const [n, j] of Object.entries(joints)) rest[n] = { q: j.quaternion.clone(), p: j.position.clone() };
  return { root, joints, parts: meshes, rest, height: targetHeight, hasWeapon: !!meshes.weapon };
}

function distToSegment2D(x, y, p0, p1) {
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
  const L = dx * dx + dy * dy || 1e-12;
  const u = Math.max(0, Math.min(1, ((x - p0[0]) * dx + (y - p0[1]) * dy) / L));
  const ex = p0[0] + u * dx - x, ey = p0[1] + u * dy - y;
  return Math.sqrt(ex * ex + ey * ey);
}

/** Rotation that turns direction `from` into `to` (both in the same space). */
export function aim(from, to) {
  return new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(...from).normalize(), new THREE.Vector3(...to).normalize());
}

/** Put every joint back to its rest pose. */
export function resetPose(r) {
  for (const [n, j] of Object.entries(r.joints)) { j.quaternion.copy(r.rest[n].q); j.position.copy(r.rest[n].p); }
}

/**
 * Blend between two poses. A pose is { joint: Quaternion } plus optional
 * { $offset: Vector3 } (hips displacement, model units).
 */
export function applyPose(r, a, b, t) {
  resetPose(r);
  const names = new Set([...Object.keys(a), ...Object.keys(b)]);
  const q = new THREE.Quaternion();
  for (const n of names) {
    if (n === '$offset') continue;
    const j = r.joints[n]; if (!j) continue;
    const qa = a[n] || IDENT, qb = b[n] || IDENT;
    q.copy(qa).slerp(qb, t);
    j.quaternion.copy(r.rest[n].q).premultiply(q);
  }
  const oa = a.$offset || ZERO, ob = b.$offset || ZERO;
  r.joints.hips.position.copy(r.rest.hips.p).add(new THREE.Vector3().lerpVectors(oa, ob, t));
}
const IDENT = new THREE.Quaternion();
const ZERO = new THREE.Vector3();
