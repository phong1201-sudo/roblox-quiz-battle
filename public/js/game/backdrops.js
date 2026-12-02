// public/js/game/backdrops.js
// Animated 2D arena backdrops, drawn behind the 3D fighters.
//
// Each arena is one picture (public/assets/arenas/*.webp) plus moving layers
// drawn by code:
//   frost   – falling snow
//   thunder – the picture's own lightning strikes (left / right), flash, rain
//   fire    – glowing lava, volcano eruptions, rising embers
//   mutant  – frozen colosseum: flickering torches, pulsing DNA under the ice,
//             and a crowd that cheers (correct), boos (wrong) and stands up (PERFECT)
//
// The picture covers the whole screen (cropped, never stretched) and is placed
// so that its floor line sits where the fighters' feet are.

const THREE = window.THREE;
const PW = 1600, PH = 893;                       // picture size in its own pixels
const BASE = '/assets/arenas/';

// Picture row (0..1 from the top) where the fighters should stand
const STAND_LINE = { frost: 0.80, thunder: 0.80, fire: 0.76, mutant: 0.74 };
export const BACKDROP_ARENAS = Object.keys(STAND_LINE);

let bgScene = null, bgCam = null, group = null;
let active = null;                 // current arena name or null
let step = null;                   // per-frame animation of the current arena
let reactFn = null;                // crowd reaction (mutant only)
let viewW = 1, viewH = 1, scale = 1;
let t = 0;
let loadToken = 0;
const texCache = new Map();

function loadTex(name) {
  if (texCache.has(name)) return texCache.get(name);
  const p = new THREE.TextureLoader().loadAsync(BASE + name).then(tx => {
    tx.encoding = THREE.sRGBEncoding;
    tx.minFilter = THREE.LinearFilter;
    tx.generateMipmaps = false;
    return tx;
  });
  texCache.set(name, p);
  return p;
}

function ensureScene() {
  if (bgScene) return;
  bgScene = new THREE.Scene();
  bgCam = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, -10, 10);
  group = new THREE.Group();
  bgScene.add(group);
}

// picture pixel -> group-local coordinates (origin at picture centre, y up)
const px = (x, y) => [x - PW / 2, PH / 2 - y];

function clearGroup() {
  while (group.children.length) {
    const c = group.children.pop();
    c.traverse?.(o => { o.geometry?.dispose?.(); if (o.material && !o.material.userData.shared) o.material.dispose?.(); });
  }
}

function quad(tex, opts = {}) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(PW, PH),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, ...opts }));
  m.renderOrder = opts.order || 0;
  group.add(m);
  return m;
}

let _dot = null;
function dotTex() {
  if (_dot) return _dot;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,0.8)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return (_dot = new THREE.CanvasTexture(c));
}

// Points whose size is given in picture pixels (rescaled with the screen)
function points(n, size, color, opts = {}) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
  const m = new THREE.PointsMaterial({
    size, color, map: dotTex(), transparent: true, depthWrite: false, depthTest: false,
    opacity: opts.opacity ?? 1, blending: opts.add ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  m.userData.baseSize = size;
  const p = new THREE.Points(g, m);
  p.renderOrder = opts.order || 5;
  group.add(p);
  return p;
}
function rescalePoints() {
  group?.traverse(o => { if (o.isPoints) o.material.size = o.material.userData.baseSize * scale; });
}

const rnd = Math.random;
const inPic = () => [(rnd() - 0.5) * PW, (rnd() - 0.5) * PH];

// ─────────────────────────────────────────────────────────────────────────────
// Arenas
// ─────────────────────────────────────────────────────────────────────────────
const ARENAS = {
  async frost() {
    quad(await loadTex('frost.webp'));
    const layers = [[260, 4, 0.55, 40], [160, 7, 0.8, 75], [60, 12, 0.95, 130]].map(([n, s, o, v]) => {
      const p = points(n, s, 0xffffff, { opacity: o });
      const a = p.geometry.attributes.position.array; const ph = [];
      for (let i = 0; i < n; i++) { const [x, y] = inPic(); a[i * 3] = x; a[i * 3 + 1] = y; ph.push(rnd() * 6.28); }
      return { p, a, ph, v, n };
    });
    return (dt) => {
      for (const L of layers) {
        for (let i = 0; i < L.n; i++) {
          L.a[i * 3 + 1] -= L.v * dt;
          L.a[i * 3] += (Math.sin(t * 1.3 + L.ph[i]) * 22 + L.v * 0.35) * dt;
          if (L.a[i * 3 + 1] < -PH / 2) { L.a[i * 3 + 1] = PH / 2; L.a[i * 3] = (rnd() - 0.5) * PW; }
          if (L.a[i * 3] > PW / 2) L.a[i * 3] -= PW;
        }
        L.p.geometry.attributes.position.needsUpdate = true;
      }
    };
  },

  async thunder() {
    quad(await loadTex('thunder.webp'));
    const bolts = await loadTex('thunder_bolts.webp');
    const mk = (side) => {
      const m = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
        uniforms: { map: { value: bolts }, k: { value: 0 }, side: { value: side } },
        vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: 'uniform sampler2D map;uniform float k,side;varying vec2 vUv;void main(){vec4 c=texture2D(map,vUv);float s=side<0.5?step(vUv.x,0.5):step(0.5,vUv.x);gl_FragColor=vec4(c.rgb*1.6*k*s,c.a*k*s);}',
      });
      const q = new THREE.Mesh(new THREE.PlaneGeometry(PW, PH), m); q.renderOrder = 2; group.add(q); return m;
    };
    const L = mk(0), R = mk(1);
    const flash = quad(null, { color: 0xbfd4ff, opacity: 0, blending: THREE.AdditiveBlending, order: 3 });
    const n = 360, a = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) { const [x, y] = inPic(); a.set([x, y, 0, x - 8, y - 36, 0], i * 6); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(a, 3));
    const rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xaabbe0, transparent: true, opacity: 0.35, depthTest: false }));
    rain.renderOrder = 4; group.add(rain);
    // random strikes: each a quick double flicker on one side
    const strikes = [];
    let next = 0.8;
    const env = (d) => (d < 0 || d > 0.45) ? 0 : d < 0.06 ? 1 : d < 0.1 ? 0.25 : d < 0.16 ? 0.9 : Math.max(0, 1 - (d - 0.16) / 0.29);
    return (dt) => {
      if (t >= next) { strikes.push([t, rnd() < 0.5 ? 0 : 1]); if (rnd() < 0.3) strikes.push([t + 0.15, rnd() < 0.5 ? 0 : 1]); next = t + 1.2 + rnd() * 2.8; }
      while (strikes.length && t - strikes[0][0] > 0.6) strikes.shift();
      let l = 0, r = 0;
      for (const [t0, s] of strikes) { const e = env(t - t0); if (s === 0) l = Math.max(l, e); else r = Math.max(r, e); }
      L.uniforms.k.value = l; R.uniforms.k.value = r; flash.material.opacity = Math.max(l, r) * 0.18;
      for (let i = 0; i < n; i++) {
        a[i * 6 + 1] -= 1240 * dt; a[i * 6 + 4] -= 1240 * dt; a[i * 6] -= 240 * dt; a[i * 6 + 3] -= 240 * dt;
        if (a[i * 6 + 4] < -PH / 2) { const x = (rnd() - 0.5) * PW + 120; a.set([x, PH / 2, 0, x - 8, PH / 2 - 36, 0], i * 6); }
      }
      g.attributes.position.needsUpdate = true;
    };
  },

  async fire() {
    quad(await loadTex('fire.webp'));
    const glow = quad(await loadTex('fire_glow.webp'), { blending: THREE.AdditiveBlending, opacity: 0.5, order: 1 });
    const [cx, cy] = px(786, 206);
    const flare = points(1, 180, 0xffb040, { add: true, opacity: 0 });
    flare.geometry.attributes.position.array.set([cx, cy + 12, 0]);
    const n = 140, bombs = points(n, 14, 0xffa030, { add: true });
    const ba = bombs.geometry.attributes.position.array, bv = [];
    for (let i = 0; i < n; i++) { ba[i * 3 + 1] = -99999; bv.push([0, 0, 0]); }
    const m = 120, emb = points(m, 8, 0xff7a20, { add: true, opacity: 0.9 });
    const ea = emb.geometry.attributes.position.array;
    for (let i = 0; i < m; i++) { const [x, y] = inPic(); ea[i * 3] = x; ea[i * 3 + 1] = y; }
    let nextEruption = 1.0, eruptAt = -10;
    return (dt) => {
      glow.material.opacity = 0.45 + 0.25 * Math.sin(t * 3.1) + 0.12 * Math.sin(t * 11.7);
      if (t >= nextEruption) {
        eruptAt = t; nextEruption = t + 4 + rnd() * 4;
        for (let i = 0; i < n; i++) { ba[i * 3] = cx + (rnd() - 0.5) * 28; ba[i * 3 + 1] = cy; bv[i] = [(rnd() - 0.5) * 380, 280 + rnd() * 460, 1]; }
      }
      const d = t - eruptAt;
      const f = d >= 0 && d < 1.2 ? (d < 0.15 ? d / 0.15 : 1 - (d - 0.15) / 1.05) : 0;
      flare.material.opacity = f; flare.material.size = (180 + f * 240) * scale; glow.material.opacity += f * 0.5;
      for (let i = 0; i < n; i++) {
        if (!bv[i][2]) continue;
        bv[i][1] -= 660 * dt; ba[i * 3] += bv[i][0] * dt; ba[i * 3 + 1] += bv[i][1] * dt;
        if (ba[i * 3 + 1] < cy - 400) { bv[i][2] = 0; ba[i * 3 + 1] = -99999; }
      }
      bombs.geometry.attributes.position.needsUpdate = true;
      for (let i = 0; i < m; i++) {
        ea[i * 3 + 1] += (80 + (i % 7) * 18) * dt; ea[i * 3] += Math.sin(t * 2 + i) * 30 * dt;
        if (ea[i * 3 + 1] > PH / 2) { ea[i * 3 + 1] = -PH / 2; ea[i * 3] = (rnd() - 0.5) * PW; }
      }
      emb.geometry.attributes.position.needsUpdate = true;
    };
  },

  async mutant() {
    quad(await loadTex('mutant.webp'));
    const torch = quad(await loadTex('mutant_torch.webp'), { blending: THREE.AdditiveBlending, opacity: 0.5, order: 1 });
    const dna = quad(await loadTex('mutant_dna.webp'), { blending: THREE.AdditiveBlending, opacity: 0.4, order: 1 });

    // crowd on the empty stands
    const SHIRTS = ['#7a2e2e', '#2e5e7a', '#6b5a2a', '#4b2e7a', '#2e7a52', '#7a4a2e', '#556070'];
    const sprite = (arms, shirt) => {
      const c = document.createElement('canvas'); c.width = 64; c.height = 96;
      const x = c.getContext('2d'); const skin = '#c9a383', rim = 'rgba(190,220,255,0.7)';
      if (arms) {
        x.lineWidth = 8; x.strokeStyle = shirt; x.lineCap = 'round';
        x.beginPath(); x.moveTo(18, 54); x.lineTo(8, 12); x.moveTo(46, 54); x.lineTo(56, 12); x.stroke();
        x.fillStyle = skin; x.beginPath(); x.arc(8, 10, 4.5, 0, 7); x.arc(56, 10, 4.5, 0, 7); x.fill();
      }
      x.fillStyle = shirt; x.strokeStyle = rim; x.lineWidth = 2;
      x.beginPath(); x.moveTo(12, 96); x.quadraticCurveTo(12, 46, 32, 44); x.quadraticCurveTo(52, 46, 52, 96); x.closePath(); x.fill(); x.stroke();
      x.fillStyle = skin; x.beginPath(); x.arc(32, 28, 12, 0, 7); x.fill(); x.stroke();
      x.fillStyle = '#2a1d14'; x.beginPath(); x.arc(32, 24, 12, Math.PI * 1.05, Math.PI * 1.95); x.fill();
      const tx = new THREE.CanvasTexture(c); tx.encoding = THREE.sRGBEncoding; return tx;
    };
    const SIT = SHIRTS.map(c => sprite(false, c)), UP = SHIRTS.map(c => sprite(true, c));
    // stands of the picture (coordinates of the 2000-px original, scaled below)
    const top = xd => { const u = (xd - 1000) / 1000; return 318 - 140 * u * u; };
    const bot = xd => { const u = (xd - 1000) / 1000; return 468 - 48 * u * u; };
    const aisles = [[960, 1045], [560, 650], [1355, 1445]];
    const people = [];
    const rows = 7;
    for (let r = 0; r < rows; r++) {
      const f = r / (rows - 1);
      for (let xd = 250; xd < 1800; xd += 30 + rnd() * 12) {
        if (aisles.some(([a, b]) => xd > a && xd < b) || rnd() < 0.18) continue;
        const yd = top(xd) + (bot(xd) - top(xd)) * (0.16 + 0.8 * f);
        const size = 30 + 14 * f;
        const shirt = Math.floor(rnd() * SHIRTS.length);
        const mat = new THREE.MeshBasicMaterial({ map: SIT[shirt], transparent: true, depthWrite: false, depthTest: false, color: 0xb8c4dd });
        const m = new THREE.Mesh(new THREE.PlaneGeometry(size * 0.66, size), mat);
        const [x, y] = px(xd * 0.8, yd * 0.794);
        m.position.set(x, y + size * 0.3, 0); m.renderOrder = 2 + r; group.add(m);
        people.push({ m, y: y + size * 0.3, xd, shirt, ph: rnd() * 6.28, size });
      }
    }
    const n = 180, snow = points(n, 6, 0xffffff, { opacity: 0.7 });
    const sa = snow.geometry.attributes.position.array;
    for (let i = 0; i < n; i++) { const [x, y] = inPic(); sa[i * 3] = x; sa[i * 3 + 1] = y; }

    // reactions: { kind, until, side }
    let reaction = null;
    reactFn = (kind) => {
      const dur = kind === 'perfect' ? 4.5 : kind === 'correct' ? 1.6 : 1.2;
      reaction = { kind, until: t + dur, side: rnd() < 0.5 ? 0 : 1 };
    };
    return (dt) => {
      torch.material.opacity = 0.45 + 0.18 * Math.sin(t * 9.1) + 0.1 * Math.sin(t * 23.3);
      dna.material.opacity = 0.35 + 0.3 * (0.5 + 0.5 * Math.sin(t * 2.2));
      if (reaction && t > reaction.until) reaction = null;
      const k = reaction?.kind;
      for (const q of people) {
        let up = false, dy = Math.sin(t * 1.5 + q.ph) * 0.8, rot = 0;
        const mySide = q.xd < 1000 ? 0 : 1;
        if (k === 'correct' && mySide === reaction.side) { up = true; dy = 8 + Math.abs(Math.sin(t * 9 + q.ph)) * q.size * 0.25; }
        if (k === 'wrong') { rot = Math.sin(t * 14 + q.ph) * 0.18; dy -= 2; }
        if (k === 'perfect') { up = true; dy = 8 + Math.max(0, Math.sin(t * 8 - q.xd * 0.01)) * q.size * 0.35; }
        q.m.material.map = up ? UP[q.shirt] : SIT[q.shirt];
        q.m.position.y = q.y + dy; q.m.rotation.z = rot;
      }
      for (let i = 0; i < n; i++) {
        sa[i * 3 + 1] -= 60 * dt; sa[i * 3] += Math.sin(t + i) * 16 * dt;
        if (sa[i * 3 + 1] < -PH / 2) { sa[i * 3 + 1] = PH / 2; sa[i * 3] = (rnd() - 0.5) * PW; }
      }
      snow.geometry.attributes.position.needsUpdate = true;
    };
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// Public API
// ─────────────────────────────────────────────────────────────────────────────
export function hasBackdrop(element) { return BACKDROP_ARENAS.includes(String(element || '').toLowerCase()); }
export function isActive() { return !!active && !!step; }

/** Show the backdrop of an arena (or none). Resolves once its pictures are loaded. */
let chain = Promise.resolve();
export function setBackdrop(element) {
  ensureScene();
  const name = String(element || '').toLowerCase();
  const token = ++loadToken;
  active = null; step = null; reactFn = null;
  // Builds run one after another: an arena still loading must not add its layers
  // to the next one (the thunder rain used to show up in the fire arena).
  chain = chain.then(async () => {
    if (token !== loadToken) return false;            // a newer arena was chosen meanwhile
    clearGroup();
    if (!hasBackdrop(name)) return false;
    try {
      const s = await ARENAS[name]();
      if (token !== loadToken) { clearGroup(); reactFn = null; return false; }
      active = name; step = s; t = 0;
      layout();
      return true;
    } catch (e) {
      console.warn('[backdrops] could not load arena', name, e);
      clearGroup();
      return false;
    }
  });
  return chain;
}

/** Crowd reaction on the colosseum: 'correct' | 'wrong' | 'perfect'. */
export function react(kind) { if (reactFn) reactFn(kind); }

let feetY = 0.64;                   // screen row (0..1 from top) of the fighters' feet
let standRow = null;                // screen row where the picture's floor line actually is
/** Screen row (0..1 from top) of the picture's floor line after layout, or null. */
export function getStandRow() { return isActive() ? standRow : null; }
function layout() {
  if (!group) return;
  // cover the screen
  scale = Math.max(viewW / PW, viewH / PH);
  const w = PW * scale, h = PH * scale;
  // put the picture's stand line on the feet row, without showing an edge
  const stand = STAND_LINE[active] ?? 0.78;
  let top = feetY * viewH - stand * h;                  // picture top, in screen px from the top
  top = Math.min(0, Math.max(viewH - h, top));
  // When the picture cannot move far enough (tall portrait screens, where it
  // already fills the height), scene.js shifts the 3D view down to this row.
  standRow = (top + stand * h) / viewH;
  group.scale.set(scale, scale, 1);
  group.position.set(0, viewH / 2 - (top + h / 2), 0);
  rescalePoints();
}

export function resize(W, H) {
  ensureScene();
  viewW = W; viewH = H;
  bgCam.left = -W / 2; bgCam.right = W / 2; bgCam.top = H / 2; bgCam.bottom = -H / 2;
  bgCam.updateProjectionMatrix();
  layout();
}

/** Called every frame before the 3D scene. `feetNdcY` = projected y (-1..1) of the fighters' feet. */
export function render(renderer, dt, feetNdcY) {
  if (!isActive()) return false;
  t += dt;
  if (typeof feetNdcY === 'number' && isFinite(feetNdcY)) {
    const fy = Math.min(0.92, Math.max(0.4, (1 - feetNdcY) / 2));
    if (Math.abs(fy - feetY) > 0.002) { feetY = fy; layout(); }
  }
  try { step(dt); } catch (e) { console.warn('[backdrops] update error', e); }
  renderer.render(bgScene, bgCam);
  return true;
}

if (typeof window !== 'undefined') window.__arenaReact = react;
