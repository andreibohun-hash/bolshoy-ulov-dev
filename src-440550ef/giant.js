/* Осьминог-великан. Тело — кости мантии и головы, восемь щупалец — цепочки по 10 звеньев.
   Каждое щупальце сначала получает ЖЕЛАЕМУЮ форму (углы звеньев: покой, волна, поза), а потом звенья догоняют её пружинами в мировых метрах:
   у основания жёстко, у кончика вяло. Отсюда запаздывание, волочение по палубе и подхлёст — без единого ключа анимации. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const NB = 10, NA = 8, L = 3, V3 = THREE.Vector3, V = (x, y, z) => new V3(x, y, z);
const { sin, cos, PI, min, max, abs, exp, atan2, asin, hypot } = Math;
const cl = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x, ss = (a, b, x) => { x = cl((x - a) / (b - a)); return x * x * (3 - 2 * x); }, mix = (a, b, k) => a + (b - a) * k;
const rnd = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(4231);
/* Узлы цепочки: звенья к кончику короче (те же, что в tools/giant/arms.py) */
const SEG = Array.from({ length: NB }, (_, i) => 1 - .72 * i / (NB - 1)), SUM = SEG.reduce((a, b) => a + b); for (let i = 0; i < NB; i++) SEG[i] *= L / SUM;
const KN = [0]; for (const s of SEG) KN.push(KN[KN.length - 1] + s); const T = KN.map(z => z / L);
const RAD = t => .225 * (1 - t) ** .92 + .012;

/* ── Щупальца в покое: yaw — куда смотрит от +Z (к +X — плюс); len, fat — личные размеры; bend — плавный изгиб; s — «змейка»; curl — спираль кончика (знак — в какую сторону);
      hump — [где по длине, высота, ширина] арки над палубой: они торчат из кучи, как на ключевом кадре */
const ARMS = [
  { at: [-.306, .17, -.63], yaw: -.50, len: 1.12, fat: 1.0, bend: .30, s: .55, ph: .3, curl: -1.0, hump: [.46, .34, .16] },
  { at: [.306, .17, -.63], yaw: .50, len: 1.10, fat: 1.0, bend: -.25, s: -.55, ph: .0, curl: 1.0, hump: [.42, .62, .17] },
  { at: [-.55, .17, -1.00], yaw: -1.15, len: 1.26, fat: 1.22, bend: .55, s: -.55, ph: .4, curl: 1.0, hump: [.44, 1.02, .20] },
  { at: [.55, .17, -1.00], yaw: 1.15, len: 1.10, fat: 1.04, bend: -.70, s: .6, ph: -.2, curl: -1.0, hump: [.50, .30, .16] },
  { at: [-.66, .17, -1.45], yaw: -1.60, len: 1.0, fat: 1.0, bend: .75, s: .65, ph: .2, curl: 1.0, hump: [.46, .32, .16] },
  { at: [.66, .17, -1.45], yaw: 1.60, len: 1.28, fat: 1.24, bend: -.60, s: -.55, ph: .5, curl: -1.0, hump: [.43, 1.10, .20] },
  { at: [-.58, .17, -1.95], yaw: -2.18, len: .95, fat: .97, bend: -.35, s: .7, ph: .1, curl: -1.0, hump: [.48, .66, .18] },
  { at: [.58, .17, -1.95], yaw: 2.18, len: .97, fat: .97, bend: .45, s: -.55, ph: -.3, curl: 1.0, hump: [.5, .28, .16] },
];
const STUB = 4 + NA * NB, LID = STUB + NA, stubAt = (k, o) => o.set(sin(ARMS[k].yaw), 0, cos(ARMS[k].yaw)).multiplyScalar((KN[0] + KN[1]) / 2 * ARMS[k].len).add(a0.set(...ARMS[k].at)), a0 = V();   // «плечи»: кусок тела у основания щупальца ходит за первым звеном
const PIV = V(0, .25, -1.45);
const BONES = [[0, 0, -1.3], [0, .42, -1.65], [0, .40, -2.35], [0, .36, -1.25]];   // основание, мантия, хвост мантии, голова
const EYE = { at: [.243, .520, -.878], out: [.13, .03, 1], r: .170 };

/* палуба, порог кормовых ворот, за бортом — вода */
const ground = (x, z) => z > -7.25 ? 0 : z > -8 ? .92 * ss(-7.25, -7.45, z) * (abs(x) < 9 ? 1 : 0) : mix(.92, -4, ss(-8, -8.5, z));

export async function loadGiant({ base = 'assets/giant/', renderer } = {}) {
  const gltf = await new GLTFLoader().loadAsync(base + 'giant.glb'), src = {}; gltf.scene.traverse(o => { if (o.isMesh) src[o.name] = o; });
  const root = new THREE.Group(); root.name = 'giant';
  const mat = src.body.material; mat.roughness = 1; mat.metalness = 0; mat.normalScale.set(1.15, -1.15); mat.envMapIntensity = 1; if (mat.map && renderer) mat.map.anisotropy = min(8, renderer.capabilities.getMaxAnisotropy());
  const uSkin = { uWet: { value: 1 }, uFlush: { value: 0 } };
  mat.onBeforeCompile = sh => {   // мокрая кожа: гладкость из рисунка, широкий мягкий ореол по краю, под светом чуть просвечивает
    Object.assign(sh.uniforms, uSkin);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uWet, uFlush;')
      .replace('#include <roughnessmap_fragment>', 'float lumS = dot(diffuseColor.rgb, vec3(.3,.6,.1)); float roughnessFactor = mix(.62, mix(.47, .33, smoothstep(.02,.30,lumS)), uWet); diffuseColor.rgb *= mix(vec3(1.), vec3(1.35,1.04,1.06), uFlush);')
      .replace('#include <opaque_fragment>', `float fr = pow(1. - saturate(dot(normal, normalize(vViewPosition))), 3.); outgoingLight += diffuseColor.rgb * fr * .30 + vec3(.10,.12,.15) * fr * .22 * uWet;
        #if NUM_DIR_LIGHTS > 0   // контровой свет проходит сквозь край живой плоти
        { vec3 Vv = normalize(vViewPosition), Ld; float tr;
        #pragma unroll_loop_start
        for (int i = 0; i < NUM_DIR_LIGHTS; i++) { Ld = directionalLights[i].direction; tr = pow(saturate(dot(Vv, -normalize(Ld + normal * .35))), 3.); outgoingLight += directionalLights[i].color * mix(diffuseColor.rgb, vec3(.55,.12,.10), .45) * tr * (.10 + .55 * fr); }
        #pragma unroll_loop_end
        }
        #endif
        #include <opaque_fragment>`);
  };

  /* ── одна сетка: тело + 8 щупалец ── */
  const bones = [], nB = 4 + NA * NB + NA + 4; for (let i = 0; i < nB; i++) { const b = new THREE.Bone(); b.matrixAutoUpdate = false; b.matrixWorldAutoUpdate = false; bones.push(b); }
  const inv = bones.map((_, i) => { const m = new THREE.Matrix4(); if (i < 4) return m.makeTranslation(-BONES[i][0], -BONES[i][1], -BONES[i][2]); if (i >= LID) { const s = (i - LID >> 1) * 2 - 1; return m.makeTranslation(-EYE.at[0] * s, -EYE.at[1], -EYE.at[2]); } if (i >= STUB) { const y = ARMS[i - STUB].yaw; return m.makeRotationY(y).setPosition(stubAt(i - STUB, V())).invert(); } const k = (i - 4) / NB | 0, j = (i - 4) % NB; return m.makeTranslation(0, 0, -(KN[j] + KN[j + 1]) / 2 * ARMS[k].len); });
  const geo = merge(src.body.geometry, src.arm.geometry), mesh = new THREE.SkinnedMesh(geo, mat); mesh.name = 'giantSkin'; mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.bindMode = 'detached';
  const skel = new THREE.Skeleton(bones, inv); mesh.bind(skel, new THREE.Matrix4()); root.add(mesh);

  /* ── голова как объект: глаза и веки ── */
  const head = new THREE.Object3D(); head.matrixAutoUpdate = false; root.add(head); const eyes = [-1, 1].map(s => makeEye(s, mat, head, (src.arm.userData.lid || src.body.userData.lid))); const eye = eyes[1].holder;

  /* ── состояние щупалец ── */
  const arms = ARMS.map((d, k) => ({ d, k, p: Array.from({ length: NB + 1 }, () => V(0, 0, 0)), v: Array.from({ length: NB + 1 }, () => V(0, 0, 0)), tg: Array.from({ length: NB + 1 }, () => V(0, 0, 0)), N: Array.from({ length: NB }, () => V(0, 1, 0)), yaw: new Float32Array(NB), pit: new Float32Array(NB), rol: new Float32Array(NB), lat: new Float32Array(NB),
    r0: V(0, 0, 0), up: 0, itch: rnd() * 9, itchA: 0, tip: new THREE.Object3D() }));
  arms.forEach(a => { a.tip.matrixAutoUpdate = false; root.add(a.tip); });

  /* ── капсулы для кучи: 3 на тело, 3 на щупальце ── */
  const capsules = Array.from({ length: 3 + NA * 3 }, () => ({ a: V(0, -50, 0), b: V(0, -50, 0), r: .1 }));

  const S = { t: 0, st: 'sleep', act: null, at: 0, buried: 1, B: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 }, open: 0, openT: 0, low: 0, blink: 0, nextBlink: 3, stand: 0, live: 0, breath: 0, gone: false, nap: 6, look: V(0, 1.66, 5), headYaw: 0, headPitch: 0, squash: 0, drag: 1, dil: .4 };
  const dummyLook = V(0, 1.66, 5), M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), a1 = V(), a2 = V(), a3 = V(), ONE = V(1, 1, 1), bodyM = new THREE.Matrix4(), rot = new THREE.Matrix4();

  /* ───────── действия ───────── */
  const DUR = { stir: 3.6, peek: 5.2, wake: 3.2, wave: 3.9, leave: 4.9 };
  function play(name, o = {}) {
    if (S.act) { S.act.res(name); S.act = null; }
    if (name === 'sleep') { S.st = 'sleep'; S.gone = false; root.visible = true; if (o.snap) settle(); return Promise.resolve('sleep'); }
    if (!DUR[name]) return Promise.resolve(null);
    if (name === 'wave' || name === 'leave') S.st = 'awake'; if (S.gone) { S.gone = false; root.visible = true; }
    return new Promise(res => { S.act = { name, t: 0, dur: o.dur || DUR[name], arm: o.arm ?? (name === 'stir' ? pickArm() : name === 'wave' ? 3 : 0), res, hold: !!o.hold, from: { ...S.B } }; });
  }
  let last = -1; const pickArm = () => { const c = [1, 2, 5, 0, 3]; let k; do k = c[rnd() * c.length | 0]; while (k === last); return last = k; };

  /* ───────── позы щупалец (углы звеньев) ───────── */
  const STIR = [.42, .82, 1.16, 1.28, 1.22, 1.02, .66, .15, -.5, -1.2], WAVE = [.30, .55, .95, 1.36, 1.60, 1.72, 1.80, 1.88, 1.98, 2.10];
  function shape(a, dt) {
    const { d, k } = a, t = S.t, B = S.B, act = S.act, lv = S.live;
    // корень — в системе тела
    const y0 = d.yaw; a.r0.set(...d.at).applyMatrix4(bodyM);
    // личный «зуд»: время от времени щупальце само перекладывается
    a.itch -= dt * (.5 + lv); if (a.itch < 0) { a.itch = 4 + rnd() * 8; a.itchA = .5 + rnd() * .5; } a.itchA *= exp(-dt * .55); const it = a.itchA * (.35 + .65 * lv);
    const slow = .55 + .55 * lv, w0 = t * slow + k * 1.7, amp = .05 + .13 * lv + .16 * it, stand = S.stand;
    let yw = y0 + B.yaw, y = a.r0.y, z = 0; const hump = d.hump[1] * (.80 + .20 * sin(t * .23 + k * 2.1)) * (1 + .25 * lv), kick = act && act.name === 'wake' ? ss(.5, .8, act.t) * ss(2.3, 1.5, act.t) : 0;
    for (let i = 0; i < NB; i++) {
      const s = T[i], s1 = T[i + 1], seg = SEG[i] * d.len, R1 = RAD(s1) * .74 * d.fat;
      // поворот звена: изгиб + змейка + бегущая волна + спираль кончика
      const curl = d.curl * (1 + .16 * sin(t * .31 * slow * 2 + k)) * (1 + .20 * sin(w0 * .7)) * ss(.55, 1, s1) * 1.30;
      yw += d.bend * .19 + d.s * .52 * cos(s * PI * 2.1 + d.ph * PI) * .62 + amp * sin(w0 * 1.6 - i * .72) * (.25 + s) + kick * .28 * sin(t * 15 - i * .9 + k) * (.3 + s) + curl;
      // высота звена: от корня вниз на палубу, арка, стоя — арка у «колена»
      const hs = (q) => { const c = (q + .02 - d.hump[0]) / d.hump[2]; return hump * (1 - stand * .45) * exp(-c * c) + stand * .30 * exp(-(((q - .20) / .13) ** 2)); };
      const ht = R1 + mix(a.r0.y - RAD(0) * .74, 0, ss(0, .30, s1)) + hs(s1) + .035 * (lv + it) * max(0, sin(w0 * 1.3 - i * .8)) + kick * .10 * abs(sin(t * 13 - i * .7 + k)) + RAD(s1) * ss(.78, 1, s1) * .4;
      const dy = cl((ht - y) / seg, -.93, .93); let p = asin(dy), Y = yw, ro = -d.curl * 1.15 * ss(.58, .82, s1);
      a.yaw[i] = Y; a.pit[i] = p; a.rol[i] = ro; a.lat[i] = 0; y += sin(p) * seg;
    }
    if (!act) return;
    const q = act.t, D = act.dur;
    if (act.name === 'stir' && act.arm === k) {
      const base = d.yaw + B.yaw + d.bend * .5;
      for (let i = 0; i < NB; i++) { const dl = (NB - i) * .035, e = ss(.0 + dl, .95 + dl, q) * ss(D - .1 - dl, D - 1.15 - dl, q), f = q * 3.1 - i * .5, sgn = k % 2 ? 1 : -1; const g = (i + 1) / NB;
        a.yaw[i] = mix(a.yaw[i], base + .25 * sin(f) * g, e); a.pit[i] = mix(a.pit[i], STIR[i] + .20 * sin(q * 2.1 - i * .45) * g + (i > 5 ? .45 * sin(q * 3.7 - i * .8) : 0), e);
        a.lat[i] = e * (sgn * (-.30 + 1.15 * g * g) + .50 * sin(q * 2.6 - i * .55) * g + (i > 5 ? sgn * (i - 5) * .42 * (.75 + .45 * sin(q * 3.3)) : 0)); a.rol[i] = mix(a.rol[i], 0, e); }
    }
    if (act.name === 'wave') {
      if (k === act.arm) { const sg = k % 2 ? 1 : -1; for (let i = 0; i < NB; i++) { const dl = (NB - i) * .03, e = ss(dl, .85 + dl, q) * ss(D - dl * .6, D - .95 - dl * .6, q), g = (i + 1) / NB, sh = ss(.55, 1.2, q) * ss(D - .5, D - 1.1, q), w = sin(q * 6.3 - i * .40) * sh; a.yaw[i] = mix(a.yaw[i], sg * 1.40, e); a.pit[i] = mix(a.pit[i], WAVE[i] + w * (.10 + 1.45 * g * g) - (1 - sh) * .9 * g * g, e); a.lat[i] = -sg * e * (.35 * g + .12 * w); a.rol[i] = mix(a.rol[i], 0, e); }}
      if (k === (act.arm ^ 1)) for (let i = 0; i < NB; i++) { const g = (i + 1) / NB, e = ss(.5, 1.3, q) * ss(D, D - 1, q) * .8; a.yaw[i] += e * (k % 2 ? -1 : 1) * .5 * g; a.pit[i] = mix(a.pit[i], [.2, .5, .6, .3, -.1, -.4, -.5, -.6, -.9, -1.2][i], e * .55); }   // второе щупальце стеснительно поджато
    }
    if (act.name === 'leave') {
      const back = k > 5, sg = k % 2 ? 1 : -1, r1 = ss(.0, .5, q) * ss(1.65, 1.35, q), r2 = ss(1.45, 1.95, q) * ss(3.4, 2.9, q), r = max(r1, r2);
      if (back) for (let i = 0; i < NB; i++) { const g = (i + .5) / NB, up = r2 > r1 ? .16 : 0; a.yaw[i] = mix(a.yaw[i], PI * sg - sg * (.98 - 1.25 * g), r); a.pit[i] = mix(a.pit[i], (.22 + up * 1.6) * cos(g * PI * .92) - (i > 7 ? .5 : 0), r); a.rol[i] = mix(a.rol[i], 0, r); }
      else { const e = ss(.3, 1.5, q); for (let i = 0; i < NB; i++) { const g = (i + 1) / NB; a.yaw[i] = mix(a.yaw[i], d.yaw * .55 + .5 * sin(q * 5 - i * .8 + k) * g, e); a.pit[i] = mix(a.pit[i], a.pit[i] * .6, e); } }
      if (k === 1) { const e = ss(3.05, 3.5, q); for (let i = 0; i < NB; i++) { const g = (i + 1) / NB; a.yaw[i] = mix(a.yaw[i], .2, e); a.pit[i] = mix(a.pit[i], 1.30 - .15 * g, e); a.lat[i] = e * sin(q * 8.5 - i * .5) * g * 1.15; a.rol[i] *= 1 - e; } }   // последним за борт уходит машущий кончик
    }
  }
  const dirOf = (o, y, p) => o.set(sin(y) * cos(p), sin(p), cos(y) * cos(p));
  function chase(a, dt, snap) {
    const { d } = a, act = S.act, lv = act && act.name === 'leave' && a.k < 6 ? .45 : 1; let q = a.tg[0].copy(a.r0);
    for (let i = 0; i < NB; i++) { dirOf(a1, a.yaw[i], a.pit[i]); if (a.lat[i]) { const y = a.yaw[i]; a1.multiplyScalar(cos(a.lat[i])); a1.x += cos(y) * sin(a.lat[i]); a1.z -= sin(y) * sin(a.lat[i]); } q = a.tg[i + 1].copy(q).addScaledVector(a1, SEG[i] * d.len); const gy = ground(q.x, q.z) + RAD(T[i + 1]) * .70 * d.fat; if (q.y < gy) q.y = gy; }
    if (snap) for (let i = 0; i <= NB; i++) { a.p[i].copy(a.tg[i]); a.v[i].set(0, 0, 0); }
    else {
      a2.copy(a.p[0]); a.p[0].copy(a.r0);
      for (let i = 1; i <= NB; i++) {
        const s = T[i], w = mix(15, 5.2, s ** .8) * lv, z = mix(.95, .62, s), p = a.p[i], v = a.v[i], tg = a.tg[i]; a1.copy(p);
        v.x += ((tg.x - p.x) * w * w - 2 * z * w * v.x) * dt; v.y += ((tg.y - p.y) * w * w - 2 * z * w * v.y) * dt; v.z += ((tg.z - p.z) * w * w - 2 * z * w * v.z) * dt; p.addScaledVector(v, dt);
        const g = ground(p.x, p.z) + RAD(s) * .70 * d.fat; if (p.y < g) p.y = g;
        const b = a.p[i - 1], l = SEG[i - 1] * d.len; a3.subVectors(p, b); const n = a3.length() || 1; p.copy(b).addScaledVector(a3, l / n); if (p.y < g) p.y = mix(p.y, g, .6);
        v.subVectors(p, a1).divideScalar(dt); const vv = v.length(); if (vv > 14) v.multiplyScalar(14 / vv);
      }
    }
    // кости: середина звена, ось Z вдоль, Y — спина
    for (let i = 0; i < NB; i++) {
      const Zx = a1.subVectors(a.p[i + 1], a.p[i]), ln = Zx.length(); Zx.divideScalar(ln || 1);
      const y = a.yaw[i], p = a.pit[i], r = a.rol[i], N = a2.set(-sin(y) * sin(p), cos(p), -cos(y) * sin(p)); if (r) { const X = a3.set(cos(y), 0, -sin(y)); N.multiplyScalar(cos(r)).addScaledVector(X, sin(r)); }
      const pn = a.N[i]; if (!snap) N.lerp(pn, exp(-dt * 12)); N.addScaledVector(Zx, -N.dot(Zx)).normalize(); pn.copy(N); const X = a3.crossVectors(N, Zx), m = bones[4 + a.k * NB + i].matrixWorld.elements, P = a.p[i], P1 = a.p[i + 1], k = ln / (SEG[i] * d.len);
      m[0] = X.x; m[1] = X.y; m[2] = X.z; m[4] = N.x; m[5] = N.y; m[6] = N.z; m[8] = Zx.x * k; m[9] = Zx.y * k; m[10] = Zx.z * k; m[12] = (P.x + P1.x) / 2; m[13] = (P.y + P1.y) / 2; m[14] = (P.z + P1.z) / 2; m[3] = m[7] = m[11] = 0; m[15] = 1;
    }
    bones[STUB + a.k].matrixWorld.copy(bones[4 + a.k * NB].matrixWorld);
    const tm = a.tip.matrix.copy(bones[4 + a.k * NB + NB - 1].matrixWorld); tm.elements[12] = a.p[NB].x; tm.elements[13] = a.p[NB].y; tm.elements[14] = a.p[NB].z;
  }

  /* ───────── тело ───────── */
  function body(dt) {
    const act = S.act, B = S.B, tg = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 }, awake = S.st === 'awake'; let stand = awake ? .75 : 0, open = awake ? .92 : 0, low = 0, k = 4.5, hy = 0, hp = 0;
    if (awake) { tg.y = .30 + .02 * sin(S.t * 1.1); tg.pitch = -.05; }
    if (!awake && S.buried < .55) { S.nap -= dt; if (S.nap < 0) S.nap = 7 + rnd() * 7; open = max(open, .30 * ss(.55, .2, S.buried) * ss(2.2, 1.8, S.nap) * ss(0, .3, S.nap)); }   // спит вполглаза, когда кучи мало
    if (act) {
      const q = act.t = act.t + dt, D = act.dur, n = act.name;
      if (n === 'peek') { const e = ss(.25, 1.35, q) * (act.hold ? 1 : ss(D, D - .9, q)); open = max(open, e * .86); if (!awake) tg.y = .045 * e; }
      if (n === 'stir') { tg.roll = .03 * sin(q * 2.2) * ss(0, .6, q) * ss(D, D - 1, q); tg.y += .03 * ss(0, .5, q) * ss(1.3, .6, q); }
      if (n === 'wake') { S.st = q > .35 ? 'awake' : S.st; const sh = ss(.75, .95, q) * ss(2.35, 1.7, q); tg.y = -.05 * ss(0, .25, q) + .58 * ss(.25, .9, q) - .26 * ss(2.0, 2.7, q); tg.roll = sh * .30 * sin(q * 15); tg.yaw = sh * .22 * sin(q * 15 + 1.1); tg.pitch = -.12 * ss(.3, .9, q) * ss(2.6, 2, q); open = q < .5 ? .3 : q < 2.2 ? .55 - .3 * sh : 1; stand = ss(.25, .9, q); k = 14; }
      if (n === 'wave') { const e = ss(.2, .9, q) * ss(D, D - .8, q); tg.roll = -.10 * e * (act.arm % 2 ? 1 : -1); tg.yaw = -.10 * e; low = .50 * e; open = .80 - .16 * e; hp = .16 * ss(.7, 1.3, q) * ss(2.6, 2, q); S.shy = ss(1.0, 1.25, q) * ss(1.95, 1.65, q); k = 5; }
      if (n === 'leave') {
        const p1 = ss(.45, 1.45, q), p2 = ss(1.85, 3.0, q), over = ss(2.75, 4.5, q); k = 13; open = q < 3.4 ? 1 : .8; stand = .75 * (1 - over);
        tg.z = -2.7 * p1 - 2.6 * p2 - 4.6 * over * over * .5 - 2.6 * over; tg.y = .22 + .10 * sin(p1 * PI) + 1.05 * ss(2.1, 3.05, q) + .25 * sin(cl(over * 1.6) * PI) - 5.2 * ss(3.25, 4.75, q) ** 1.5; tg.pitch = -.10 * sin(p1 * PI) - .32 * ss(2.0, 2.7, q) + .15 * over + .75 * ss(3.2, 4.3, q); tg.roll = .10 * sin(q * 4) * (1 - over) + .3 * over; tg.yaw = .08 * sin(q * 3.1);
      }
      if (q >= D && !(act.hold && n === 'peek')) { S.act = null; S.shy = 0; if (n === 'wake') S.st = 'awake'; if (n === 'leave') { S.gone = true; root.visible = false; } act.res(n); }
    }
    const e = 1 - exp(-dt * k); for (const c in tg) B[c] += (tg[c] - B[c]) * e; S.stand += (stand - S.stand) * (1 - exp(-dt * 6));
    const live = awake ? 1 : (1 - S.buried) * .75 + (act ? .25 : 0); S.live += (min(1, live) - S.live) * (1 - exp(-dt * 1.5));
    // качка: туша чуть переваливается вслед за креном
    const mo = S.motion, mr = mo ? mo.roll || 0 : 0, mp = mo ? mo.pitch || 0 : 0; S.mr = (S.mr || 0) + (mr - (S.mr || 0)) * (1 - exp(-dt * 2.2)); S.mp = (S.mp || 0) + (mp - (S.mp || 0)) * (1 - exp(-dt * 2.2));
    // дыхание: вдох медленный, выдох быстрее, пауза
    S.breath = (S.breath + dt * mix(.17, .30, S.live)) % 1; const b = S.breath, br = ss(0, .5, b) * ss(.92, .56, b), heave = br * mix(.060, .078, S.live);
    E.set(B.pitch + S.mp * .25, B.yaw, B.roll - S.mr * .22); Q.setFromEuler(E); bodyM.makeRotationFromQuaternion(Q); a1.copy(PIV).applyMatrix4(bodyM); bodyM.setPosition(PIV.x - a1.x + B.x + S.mr * .06, PIV.y - a1.y + B.y, PIV.z - a1.z + B.z);
    const put = (i, sx, sy, sz, rx, ry, rz) => { E.set(rx, ry, rz); Q.setFromEuler(E); a2.set(BONES[i][0], BONES[i][1], BONES[i][2]); a3.set(sx, sy, sz); M.compose(a2, Q, a3); bones[i].matrixWorld.multiplyMatrices(bodyM, M); };
    const sag = -.02 + .03 * sin(S.t * .4) - S.B.pitch * .5; put(0, 1, 1, 1, 0, 0, 0); put(1, 1 + heave * .8, 1 + heave * 1.05, 1 + heave * .4, sag * .3, 0, -S.mr * .30); put(2, 1 + heave * 1.0, 1 + heave * 1.2, 1 + heave * .5, sag, .03 * sin(S.t * .33), -S.mr * .45);
    // голова тянется к игроку
    const see = open > .25 ? 1 : 0; a1.copy(S.look).sub(a2.set(0, .52, -.9).applyMatrix4(bodyM)); const ty = cl(atan2(a1.x, a1.z) - B.yaw, -.34, .34) * see * (awake ? .8 : .22) + (S.shy || 0) * -.28, tp = -cl(atan2(a1.y, hypot(a1.x, a1.z)), -.2, .3) * see * (awake ? .5 : .15) + hp + (S.shy || 0) * .16; S.headYaw += (ty - S.headYaw) * (1 - exp(-dt * 4)); S.headPitch += (tp - S.headPitch) * (1 - exp(-dt * 4));
    put(3, 1 + heave * .25, 1 + heave * .3, 1, S.headPitch, S.headYaw, (S.shy || 0) * .1);
    head.matrix.multiplyMatrices(bones[3].matrixWorld, M.makeTranslation(-BONES[3][0], -BONES[3][1], -BONES[3][2])); head.matrixWorldNeedsUpdate = true;
    // веки: тяжёлые — вверх медленно, вниз быстро
    S.nextBlink -= dt * (S.open > .3 ? 1 : 0); if (S.nextBlink < 0) { S.blink = 1; S.nextBlink = rnd() < .22 ? .34 : 2.4 + rnd() * 3.6; } S.blink = max(0, S.blink - dt / .30); const bl = S.blink > 0 ? sin(PI * cl(S.blink)) ** .7 : 0;
    S.open += (open - S.open) * (1 - exp(-dt * (open > S.open ? 3.4 : 5))); S.low += (low - S.low) * (1 - exp(-dt * 5)); S.dil += ((S.open > .3 ? .62 : .25) - S.dil) * (1 - exp(-dt * 1.4));
    eyes.forEach((e, i) => { e.update(dt, S, S.open * (1 - bl) * (i === 0 && !awake ? .96 : 1), S.low + bl * .25);
      for (let q = 0; q < 2; q++) { E.set(q ? (e.aLo - .42) * .8 : -(e.aUp - .40), 0, 0); M.makeRotationFromEuler(E).setPosition(EYE.at[0] * (i * 2 - 1), EYE.at[1], EYE.at[2]); bones[LID + i * 2 + q].matrixWorld.multiplyMatrices(head.matrix, M); } });
  }
  function caps() {
    const W = root.matrixWorld, off = S.gone || !root.visible, set = (c, a, b, r) => { if (off) { c.a.set(0, -50, 0); c.b.set(0, -50, 0); return; } c.a.copy(a).applyMatrix4(W); c.b.copy(b).applyMatrix4(W); c.r = r; };
    const br = 1 + (bones[1].matrixWorld.elements[5] - 1) * 1, P = (i, x, y, z, o) => o.set(x - BONES[i][0], y - BONES[i][1], z - BONES[i][2]).applyMatrix4(bones[i].matrixWorld);
    set(capsules[0], P(1, -.16, .52, -1.75, a1), P(2, -.10, .46, -2.20, a2), .52 * br); set(capsules[1], P(1, .16, .52, -1.75, a1), P(2, .10, .46, -2.20, a2), .52 * br); set(capsules[2], P(3, -.26, .52, -1.18, a1), P(3, .26, .52, -1.18, a2), .43);
    let n = 3; for (const a of arms) { const j = [1, 3, 5, 8]; for (let c = 0; c < 3; c++) set(capsules[n++], a.p[j[c]], a.p[j[c + 1]], RAD((T[j[c]] + T[j[c + 1]]) / 2) * a.d.fat); }
  }
  function settle() { body(1e-4); for (const a of arms) { shape(a, 0); chase(a, 1 / 60, true); } caps(); }
  const look2 = V();
  function step(dt) { S.t += dt; body(dt); for (const a of arms) { shape(a, dt); chase(a, dt); } }
  function update(dt, o = {}) {
    if (!(dt > 0)) return;   // кадр нулевой длины: скорости щупалец делились бы на ноль, и NaN через капсулы уходил в героя и кучу
    if (o.buried !== undefined) S.buried += (cl(o.buried) - S.buried) * (1 - exp(-dt * 2)); S.motion = o.motion; look2.copy(o.look || dummyLook); root.worldToLocal(look2); S.look.copy(look2);
    if (S.gone) { caps(); return; } dt = min(dt, .1); const n = max(1, Math.ceil(dt / .0175)); for (let i = 0; i < n && !S.gone; i++) step(dt / n); caps();
  }
  /* мгновенно в сон на своё место: новый рейс после `leave`, пропуск заставки. Капсулы верны сразу */
  function reset() {
    if (S.act) { const r = S.act.res; S.act = null; r('reset'); }
    S.st = 'sleep'; S.gone = false; root.visible = true; root.position.set(0, 0, 0); root.rotation.set(0, 0, 0); root.scale.setScalar(1); root.updateWorldMatrix(true, false);
    for (const c in S.B) S.B[c] = 0; S.stand = S.live = S.open = S.low = S.blink = S.shy = S.mr = S.mp = S.headYaw = S.headPitch = 0; S.motion = null; S.buried = 1; S.nap = 6; S.nextBlink = 3; S.dil = .25; S.t = S.breath = 0; arms.forEach((a, k) => { a.itch = 2 + k * 1.3; a.itchA = 0; });   // поза одна и та же каждый раз: на ней стоят капсулы сима
    settle(); for (let i = 0; i < 60; i++) step(1 / 60); caps();
  }
  reset();
  return { root, update, play, reset, capsules, eye, eyes: eyes.map(e => e.holder), arm: k => arms[k].tip, get state() { return S.gone ? 'gone' : S.act ? S.act.name : S.st; }, get t() { return S.act ? S.act.t : 0; }, DUR, head, S, mesh, material: mat, wet: k => { uSkin.uWet.value = k; } };

  function merge(b, a) {
    const nb = b.attributes.position.count, na = a.attributes.position.count, N = nb + na * NA, g = new THREE.BufferGeometry(), P = new Float32Array(N * 3), Nn = new Float32Array(N * 3), U = new Float32Array(N * 2), J = new Uint8Array(N * 4), W = new Float32Array(N * 4), ib = b.index.array, ia = a.index.array, I = new Uint16Array(ib.length + ia.length * NA);
    P.set(b.attributes.position.array); Nn.set(b.attributes.normal.array); U.set(b.attributes.uv.array); W.set(b.attributes.skinWeight.array); const bj = b.attributes.skinIndex.array; for (let i = 0; i < bj.length; i++) J[i] = bj[i] < 4 ? bj[i] : STUB + bj[i] - 4; /* 12…15 в файле — веки: сразу за плечами */ I.set(ib);
    const ap = a.attributes.position.array, an = a.attributes.normal.array, au = a.attributes.uv.array, aj = a.attributes.skinIndex.array, aw = a.attributes.skinWeight.array;
    for (let k = 0; k < NA; k++) { const o = nb + na * k, d = ARMS[k], v2 = k % 2 ? .25 : 0; for (let i = 0; i < na; i++) { const q = o + i; P[q * 3] = ap[i * 3] * d.fat; P[q * 3 + 1] = ap[i * 3 + 1] * d.fat; P[q * 3 + 2] = ap[i * 3 + 2] * d.len; Nn.set(an.subarray(i * 3, i * 3 + 3), q * 3); const cup = au[i * 2] > .9689; U[q * 2] = au[i * 2]; U[q * 2 + 1] = au[i * 2 + 1] + (cup ? 0 : v2); for (let c = 0; c < 4; c++) { J[q * 4 + c] = 4 + k * NB + aj[i * 4 + c]; W[q * 4 + c] = aw[i * 4 + c]; } } for (let i = 0; i < ia.length; i++) I[ib.length + k * ia.length + i] = ia[i] + o; }
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(Nn, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); g.setAttribute('skinIndex', new THREE.BufferAttribute(J, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(W, 4)); g.setIndex(new THREE.BufferAttribute(I, 1)); g.boundingSphere = new THREE.Sphere(V(0, .5, -.5), 12); return g;
  }
}

/* ───────── Глаз ───────── Шар с янтарной радужкой: рисунок считается в шейдере с глубиной (зрачок лежит под роговицей), горизонтальный зрачок-щель, живой блик.
   Веки — две «створки» шара с толстым краем, вращаются на оси через уголки глаза. */
const EYE_GLSL = `
float eh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float en(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(eh(i), eh(i+vec2(1,0)), f.x), mix(eh(i+vec2(0,1)), eh(i+vec2(1,1)), f.x), f.y); }
vec3 eyeColor(vec3 d, vec3 v, float dil, out float gl, out float emi){
  float r0 = length(d.xy); vec2 p = d.xy; if (d.z > 0.) { vec3 rv = refract(-v, d, 1./1.33); p = d.xy + rv.xy / max(.25, -rv.z) * .16 * smoothstep(.80, .3, r0); }
  float R = .84, r = length(p) / R, a = atan(p.y, p.x); 
  vec3 scl = mix(vec3(.80,.66,.46), vec3(.52,.27,.18), smoothstep(.72, 1.0, r0)); float vn = en(vec2(a*9. + en(vec2(a*4., r0*7.))*2.5, r0*5.)); scl = mix(scl, vec3(.50,.12,.08), smoothstep(.60,.80,vn) * smoothstep(.70,.95,r0) * .65);
  float fib = en(vec2(a*19., r*2.2)) * .55 + en(vec2(a*43. + r*3., r*5.)) * .45; float ring = en(vec2(a*6., r*6.));
  vec3 am = mix(vec3(.92,.42,.035), vec3(1.0,.70,.16), smoothstep(.25,.75,fib)); am = mix(am, vec3(.60,.17,.02), smoothstep(.55,1.0,r + (fib-.5)*.35)); am = mix(am, vec3(1.,.83,.34), smoothstep(.62,.30,r + (fib-.5)*.4) * .75); am *= .80 + .35*ring; am = mix(am, vec3(.10,.03,.02), smoothstep(.86,1.0,r));
  // зрачок: горизонтальная щель с мягкими концами, посередине чуть провисает, как у осьминога
  vec2 q = p / R; q.y += .075 * cos(q.x * 3.6) - .03; float hx = .60, hy = mix(.075, .215, dil); vec2 e = abs(q) - vec2(hx - hy, 0.); float pd = length(vec2(max(e.x, 0.), e.y)) - hy * (1. - .22 * smoothstep(.5, 0., abs(q.x))); float pu = smoothstep(.022, -.012, pd);
  am = mix(am, vec3(.30,.07,.01), smoothstep(.10, 0., pd) * .8); am = mix(am, vec3(.006,.004,.008), pu);
  float ir = smoothstep(1.03, .985, r) * step(0., d.z); gl = ir; emi = ir * (1. - pu) * smoothstep(1., .3, r); return mix(scl, am, ir); }`;
function makeEye(side, skin, head, luv) {
  const holder = new THREE.Object3D(), out = V(EYE.out[0] * side, EYE.out[1], EYE.out[2]).normalize(); holder.position.set(EYE.at[0] * side, EYE.at[1], EYE.at[2]);
  const X = V().crossVectors(V(0, 1, 0), out).normalize(), Y = V().crossVectors(out, X); holder.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, out)); head.add(holder);
  const u = { uDil: { value: .4 }, uGlow: { value: .10 }, uUp: { value: V(0, 1, 0) }, uLo: { value: V(0, -1, 0) } }, mat = new THREE.MeshPhysicalMaterial({ roughness: .16, metalness: 0, clearcoat: 1, clearcoatRoughness: .035, envMapIntensity: .8 });
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u); sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vDir, vEyeV; uniform vec3 uCam;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvDir = normalize(position); vEyeV = (inverse(modelMatrix) * vec4(cameraPosition, 1.)).xyz - position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vDir, vEyeV; uniform float uDil, uGlow; uniform vec3 uUp, uLo; float eGl, eEm;' + EYE_GLSL)
      .replace('#include <map_fragment>', 'diffuseColor.rgb = eyeColor(normalize(vDir), normalize(vEyeV), uDil, eGl, eEm);')
      .replace('#include <opaque_fragment>', `vec3 nn = normalize(vNormal); vec2 g1 = (nn.xy - vec2(-.30, .36)) * mat2(.94,-.34,.34,.94); float gl1 = smoothstep(1.15, .85, length(g1 / vec2(.17,.115))); float gl2 = smoothstep(1.2, .6, length((nn.xy - vec2(.30, -.30)) / vec2(.10,.07)));
        vec3 ed = normalize(vDir); float su = -dot(ed, uUp), sl = -dot(ed, uLo);   // до края века: тень под тяжёлым верхним, влажная кромка у нижнего
        outgoingLight *= mix(.16, 1., smoothstep(-.02, .42, su)) * mix(.35, 1., smoothstep(-.02, .16, sl)); outgoingLight += vec3(.95,.90,.85) * smoothstep(.030, .012, abs(sl - .040)) * .30 * smoothstep(.0, .6, 1. - abs(ed.x)); outgoingLight += diffuseColor.rgb * eEm * uGlow + vec3(1.,.95,.86) * (gl1 * 1.15 + gl2 * .22);\n#include <opaque_fragment>`);
  };
  const ball = new THREE.Mesh(new THREE.SphereGeometry(EYE.r, 28, 20), mat); ball.receiveShadow = true; holder.add(ball);
  const lidG = (sgn, len) => {   // внутренняя створка под веком модели: толстый влажный край; α от края назад, β — от уголка к уголку
    const NBb = 12, P = [], U = [], I = [], rows = [[.0, -.012], [-.03, .020], [.05, .046], [.18, .040], [.45, .028], [len, .022]];
    for (const [al, h] of rows) for (let j = 0; j <= NBb; j++) { const be = -PI / 2 + PI * j / NBb, w = cos(be), r = EYE.r * (1 + h * (.35 + .65 * w) + .006), aa = al * mix(.35, 1, w); P.push(sin(be) * r, w * sin(aa) * r * sgn, w * cos(aa) * r); U.push(luv[0] + .012 * (j / NBb - .5), luv[1] + .008 * (min(1, al) - .5)); }
    for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < NBb; j++) { const a = i * (NBb + 1) + j, b = a + NBb + 1; sgn > 0 ? I.push(a, a + 1, b, a + 1, b + 1, b) : I.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals(); return g; };
  const up = new THREE.Mesh(lidG(1, 2.4), skin), lo = new THREE.Mesh(lidG(-1, 2.0), skin); up.castShadow = up.receiveShadow = lo.receiveShadow = true; holder.add(up, lo);
  const g = V(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'); let yaw = 0, pit = 0, jt = 0, jy = 0, jp = 0;
  const E0 = { holder, ball, up, lo, update, u, aUp: 0, aLo: 0 };
  function update(dt, S, open, low) {
    E0.aUp = mix(-.24, .86, open); E0.aLo = mix(.22, .62, cl(open * 1.15 - low)); up.rotation.x = -E0.aUp; lo.rotation.x = E0.aLo;
    holder.updateWorldMatrix(true, false); g.copy(S.look); head.parent && head.parent.localToWorld(g); holder.worldToLocal(g); let ty = cl(atan2(g.x, g.z), -.46, .46), tp = cl(atan2(g.y, hypot(g.x, g.z)), -.28, .30); if (S.shy) { ty = mix(ty, side < 0 ? -.1 : -.5, S.shy); tp = mix(tp, -.32, S.shy); }
    jt -= dt; if (jt < 0) { jt = .5 + rnd() * 1.6; jy = (rnd() - .5) * .07; jp = (rnd() - .5) * .05; }   // живой взгляд: мелкие скачки
    const k = 1 - exp(-dt * 13); yaw += (ty + jy - yaw) * k; pit += (tp + jp - pit) * k; e.set(-pit, yaw, 0); ball.quaternion.setFromEuler(e); u.uDil.value = S.dil; q.copy(ball.quaternion).invert(); const au = -up.rotation.x, al = lo.rotation.x; u.uUp.value.set(0, cos(au), -sin(au)).applyQuaternion(q); u.uLo.value.set(0, -cos(al), -sin(al)).applyQuaternion(q);
  }
  return E0;
}
