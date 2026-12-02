// public/js/game/fireShader.js
// Real(ish) fire drawn with a noise shader instead of an image file (doc
// AG_HIEU_UNG_TRUNG_DON.md section 1). One vertical billboard plane per
// flame; `engulf()` rings several of them around a moving target.

const THREE = (typeof window !== 'undefined' && window.THREE) ? window.THREE : null;

const VERTEX_SHADER = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT_SHADER = `
uniform float uTime, uSeed, uIntensity;
varying vec2 vUv;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float v=0.0, a=0.5; for(int k=0;k<5;k++){ v+=a*noise(p); p*=2.03; a*=0.5; } return v; }
void main(){
  vec2 uv = vUv;
  float t = uTime * 1.6 + uSeed * 10.0;
  // lưỡi lửa: nhiễu cuộn lên trên, uốn ngang theo chiều cao
  vec2 q = vec2(uv.x * 3.0 + fbm(vec2(uv.y * 2.0 - t * 0.6, uSeed)) * 0.8, uv.y * 2.4 - t);
  float n = fbm(q);
  // thân lửa: rộng ở đáy, nhọn dần lên trên; lưỡi lửa vươn tới gần đỉnh mặt phẳng
  float body = 1.0 - smoothstep(0.02, 0.48 - uv.y * 0.40, abs(uv.x - 0.5 + (n - 0.5) * 0.25 * uv.y));
  float flame = body * (n * 1.55 - uv.y * 0.78);
  flame *= smoothstep(0.0, 0.10, uv.y);                 // chân lửa mềm, không có cạnh thẳng
  flame = clamp(flame * 1.7, 0.0, 1.0) * uIntensity;
  // dải màu: đỏ sẫm ở mép, cam, vàng, lõi trắng-vàng chỉ ở chỗ đậm nhất
  vec3 col = mix(vec3(0.45,0.04,0.0), vec3(1.0,0.33,0.02), smoothstep(0.02,0.40,flame));
  col = mix(col, vec3(1.0,0.72,0.22), smoothstep(0.40,0.75,flame));
  col = mix(col, vec3(1.0,0.93,0.72), smoothstep(0.82,1.0,flame));
  float a = smoothstep(0.0, 0.35, flame);
  // premultiplied: sáng như lửa nhưng không cháy trắng khi nhiều ngọn chồng lên nhau
  gl_FragColor = vec4(col * a, a * 0.85);
}
`;

export function createFireMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSeed: { value: Math.random() * 10 },
      uIntensity: { value: 0 },
    },
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    // premultiplied alpha: ONE / ONE_MINUS_SRC_ALPHA (glows, but stacked
    // flames saturate to orange instead of burning out to white)
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    side: THREE.DoubleSide,
  });
}

// One shared, never-disposed plane: every flame reuses it and only differs
// by transform (scale for height/width) + its own material instance.
// PlaneGeometry(1, 1.6) with the origin moved to the bottom edge.
let _flameGeo = null;
function flameGeometry() {
  if (!_flameGeo) {
    _flameGeo = new THREE.PlaneGeometry(1, 1.6);
    _flameGeo.translate(0, 0.8, 0);
  }
  return _flameGeo;
}

const MAX_FLAMES = 40;
const flames = [];      // { mesh, mat, born, rampUp, hold, rampDown, embers:[], light? }
const engulfs = [];     // { target, radius, flames:[...], light, born, duration }
let lowPerf = false;
export function setLowPerf(v) { lowPerf = !!v; }

function budget(requested) {
  return Math.max(0, Math.min(requested, MAX_FLAMES - flames.length));
}

function makeEmbers(scene, pos, count) {
  const embers = [];
  for (let i = 0; i < count; i++) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.08, 0.08),
      new THREE.MeshBasicMaterial({ color: 0xffaa33, transparent: true, opacity: 0.9 })
    );
    mesh.position.set(pos.x + (Math.random() - 0.5) * 0.3, pos.y + Math.random() * 0.2, pos.z + (Math.random() - 0.5) * 0.3);
    scene.add(mesh);
    embers.push({ mesh, vy: 0.8 + Math.random() * 0.8, born: performance.now() });
  }
  return embers;
}

/**
 * One flame plane, origin at its bottom. Fades in over 0.1s, holds, fades
 * out over the last 0.3s of `life` (doc section 1).
 */
export function spawnFlame(scene, pos, height = 1.5, life = 0.5, opts = {}) {
  if (!scene || !THREE || budget(1) < 1) return null;
  const mat = createFireMaterial();
  const mesh = new THREE.Mesh(flameGeometry(), mat);
  const widthFactor = opts.widthFactor || 0.56;
  mesh.scale.set(height * widthFactor, height / 1.6, 1);
  mesh.position.copy(pos);
  scene.add(mesh);
  const rec = {
    mesh, mat, born: performance.now(), life: life * 1000,
    embers: (opts.embers !== false) ? makeEmbers(scene, pos, lowPerf ? 1 : 2) : [],
    scene,
  };
  flames.push(rec);
  return rec;
}

/**
 * 5–7 flames ringed around `target`, following it every frame, for
 * `duration` seconds (doc section 1 — "bùng lên bao trùm người").
 */
export function engulf(target, scene, height = 3.2, duration = 1.0, opts = {}) {
  if (!target || !scene || !THREE) return null;
  const baseCount = lowPerf ? 3 : (opts.count || 6);
  const count = budget(baseCount);
  if (count < 1) return null;

  const radius = height * 0.35;
  const flameHeight = height * 1.1;
  const ring = [];
  const worldPos = new THREE.Vector3();
  target.getWorldPosition(worldPos);
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + Math.random() * 0.3;
    const mat = createFireMaterial();
    const mesh = new THREE.Mesh(flameGeometry(), mat);
    mesh.scale.set(flameHeight * 0.56, flameHeight / 1.6, 1);
    mesh.position.set(worldPos.x + Math.cos(angle) * radius, worldPos.y, worldPos.z + Math.sin(angle) * radius);
    scene.add(mesh);
    flames.push({ mesh, mat, born: performance.now(), life: duration * 1000, embers: [], scene });
    ring.push({ mesh, angle });
  }

  // Big flames IN FRONT of the target (towards the camera) so the whole body
  // disappears inside the fire; the target itself is hidden while the fire is
  // at full strength and shows again as the fire dies down.
  const cover = [];
  const coverCount = budget(lowPerf ? 2 : 3);
  for (let i = 0; i < coverCount; i++) {
    const mat = createFireMaterial();
    const mesh = new THREE.Mesh(flameGeometry(), mat);
    const h = height * (1.55 + Math.random() * 0.25);
    mesh.scale.set(h * 0.85, h / 1.6, 1);
    scene.add(mesh);
    flames.push({ mesh, mat, born: performance.now(), life: duration * 1000, embers: [], scene });
    cover.push({ mesh, side: (i - (coverCount - 1) / 2) * height * 0.22, front: height * (0.12 + 0.06 * i) });
  }
  const hideAt = 180, showAt = Math.max(hideAt + 100, duration * 1000 - 380);

  const light = new THREE.PointLight(0xff6600, 2.2, 8);
  light.position.set(worldPos.x, worldPos.y + height * 0.5, worldPos.z);
  scene.add(light);

  const rec = { target, ring, cover, hideAt, showAt, hidden: false, radius, light, chestY: height * 0.5, born: performance.now(), duration: duration * 1000, scene };
  engulfs.push(rec);
  return rec;
}

function intensityFor(elapsedMs, lifeMs) {
  const rampUp = Math.min(100, lifeMs * 0.2);
  const rampDown = Math.min(300, lifeMs * 0.3);
  if (elapsedMs < rampUp) return elapsedMs / rampUp;
  if (elapsedMs > lifeMs - rampDown) return Math.max(0, (lifeMs - elapsedMs) / rampDown);
  return 1;
}

/** Called from effects.js's update(dt) loop. */
export function updateFlames(dt, camera) {
  const now = performance.now();

  // Engulf rings: follow the target, flicker the light, drop when expired.
  for (let i = engulfs.length - 1; i >= 0; i--) {
    const e = engulfs[i];
    const elapsed = now - e.born;
    if (elapsed >= e.duration || !e.target.parent) {
      if (e.hidden) { e.target.visible = true; e.hidden = false; }
      if (e.scene) e.scene.remove(e.light);
      engulfs.splice(i, 1);
      continue;
    }
    const worldPos = new THREE.Vector3();
    e.target.getWorldPosition(worldPos);
    for (const r of e.ring) {
      r.mesh.position.set(worldPos.x + Math.cos(r.angle) * e.radius, worldPos.y, worldPos.z + Math.sin(r.angle) * e.radius);
    }
    if (camera && e.cover.length) {
      const toCam = new THREE.Vector3(camera.position.x - worldPos.x, 0, camera.position.z - worldPos.z).normalize();
      const side = new THREE.Vector3(toCam.z, 0, -toCam.x);
      for (const c of e.cover) {
        c.mesh.position.set(worldPos.x + toCam.x * c.front + side.x * c.side, worldPos.y, worldPos.z + toCam.z * c.front + side.z * c.side);
      }
    }
    const shouldHide = elapsed >= e.hideAt && elapsed < e.showAt;
    if (shouldHide !== e.hidden) { e.target.visible = !shouldHide; e.hidden = shouldHide; }
    e.light.position.set(worldPos.x, worldPos.y + e.chestY, worldPos.z);
    e.light.intensity = 1.6 + Math.sin(now * 0.02) * 0.8;
  }

  // Individual flame planes: advance uTime/uIntensity, billboard, dispose when done.
  for (let i = flames.length - 1; i >= 0; i--) {
    const f = flames[i];
    const elapsed = now - f.born;
    if (elapsed >= f.life) {
      if (f.scene) {
        f.scene.remove(f.mesh);
        for (const em of f.embers) f.scene.remove(em.mesh);
      }
      f.mat.dispose();
      for (const em of f.embers) { em.mesh.geometry.dispose(); em.mesh.material.dispose(); }
      flames.splice(i, 1);
      continue;
    }
    f.mat.uniforms.uTime.value += dt;
    f.mat.uniforms.uIntensity.value = intensityFor(elapsed, f.life);
    if (camera) {
      f.mesh.lookAt(camera.position.x, f.mesh.position.y, camera.position.z);
    }
    for (const em of f.embers) {
      const t = (now - em.born) / 1000;
      em.mesh.position.y += em.vy * dt;
      em.mesh.material.opacity = Math.max(0, 0.9 - t * 1.2);
    }
  }
}

export function activeFlameCount() {
  return flames.length;
}
