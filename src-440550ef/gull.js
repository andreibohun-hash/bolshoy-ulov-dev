/* Чайка-нахалка. 20 костей, все движения — код: каждая поза пишется в набор каналов, каналы плавно перетекают друг в друга.
   Крылья из трёх звеньев; сложенные — отдельные скорлупки на боках, подмена происходит за один взмах. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const V = (x, y, z) => new THREE.Vector3(x, y, z), { sin, cos, PI, min, max, abs, exp, atan2, hypot } = Math, cl = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x, ss = (a, b, x) => { x = cl((x - a) / (b - a)); return x * x * (3 - 2 * x); }, mix = (a, b, k) => a + (b - a) * k;
const rnd = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(977);
/* имя, место в позе привязки, родитель */
export const GULL_BONES = [['body', 0.0, 0.195, -0.039, -1], ['neck1', 0.0, 0.4355, 0.0065, 0], ['neck2', 0.0, 0.5005, 0.013, 1], ['head', 0.0, 0.5525, 0.0195, 2], ['jaw', 0.0, 0.5876, 0.0585, 3], ['tail', 0.0, 0.2405, -0.1755, 0], ['wL1', 0.104, 0.4485, -0.0455, 0], ['wL2', 0.3185, 0.455, -0.0455, 6], ['wL3', 0.4914, 0.442, -0.0455, 7], ['wR1', -0.104, 0.4485, -0.0455, 0], ['wR2', -0.3185, 0.455, -0.0455, 9], ['wR3', -0.4914, 0.442, -0.0455, 10], ['legL', 0.065, 0.1625, -0.0455, 0], ['shinL', 0.065, 0.1118, -0.0455, 12], ['footL', 0.065, 0.052, -0.0494, 13], ['legR', -0.065, 0.1625, -0.0455, 0], ['shinR', -0.065, 0.1118, -0.0455, 15], ['footR', -0.065, 0.052, -0.0494, 16], ['foldL', 0.143, 0.442, -0.039, 0], ['foldR', -0.143, 0.442, -0.039, 0]];
const EYE = { at: [.0520, .6275, .0760], r: .0345, out: [.42, .02, 1] };
/* Каналы: y — подъём тела; p, r, w — тангаж, крен, рыск тела; n1 n2 h — шея и голова (+ вниз); hy hr — поворот и наклон головы; j — клюв; t — хвост;
   a1 a2 a3 — взмах плеча, локтя, кисти (+ вверх); s1 s2 s3 — отвод крыла назад; tw — разворот крыла (торможение); f — сложено; l k ft — бедро, колено, стопа; e — глаз: 0 прищур, 1 обычный, 2 шок */
const ZERO = { y: 0, z: 0, p: 0, r: 0, w: 0, n1: 0, n2: 0, h: 0, hy: 0, hr: 0, j: 0, t: 0, a1: 0, a2: 0, a3: 0, s1: 0, s2: 0, s3: 0, tw: 0, f: 0, l: 0, k: 0, ft: 0, ld: 0, e: .45, sx: 0, af: 0 }, CH = Object.keys(ZERO);
export async function loadGull({ base = 'assets/gull/', renderer } = {}) {
  const gltf = await new GLTFLoader().loadAsync(base + 'gull.glb'); let src; gltf.scene.traverse(o => { if (o.isMesh && !src) src = o; });
  const root = new THREE.Group(), rig = new THREE.Group(); root.name = 'gull'; root.add(rig); const mat = src.material; mat.metalness = 0; if (mat.map && renderer) mat.map.anisotropy = 4;
  const bones = GULL_BONES.map(b => { const o = new THREE.Bone(); o.name = b[0]; return o; }), B = Object.fromEntries(bones.map(b => [b.name, b])); GULL_BONES.forEach(([n, x, y, z, p], i) => { const q = p < 0 ? [0, 0, 0] : GULL_BONES[p].slice(1, 4); bones[i].position.set(x - q[0], y - q[1], z - q[2]); (p < 0 ? rig : bones[p]).add(bones[i]); });
  const mesh = new THREE.SkinnedMesh(src.geometry, mat); mesh.castShadow = true; mesh.frustumCulled = false; rig.add(mesh); rig.updateMatrixWorld(true); mesh.bind(new THREE.Skeleton(bones), new THREE.Matrix4());
  const beak = new THREE.Object3D(); beak.position.set(0, .560 - 0.5525, .205 - 0.0195); B.head.add(beak);
  /* глаза: жёлтый глаз, красное веко, чёрный зрачок отдельным шариком; прищур — створка */
  const em = new THREE.MeshPhysicalMaterial({ color: '#e8871c', roughness: .2, clearcoat: 1, clearcoatRoughness: .05 }), wm = new THREE.MeshPhysicalMaterial({ color: '#f6f3ee', roughness: .2, clearcoat: 1, clearcoatRoughness: .05 }), pm = new THREE.MeshPhysicalMaterial({ color: '#0a0807', roughness: .12, clearcoat: 1, clearcoatRoughness: .04 }), gm = new THREE.MeshBasicMaterial({ color: '#ffffff' }), rm = new THREE.MeshStandardMaterial({ color: '#d9472a', roughness: .5 }), lm = new THREE.MeshStandardMaterial({ color: '#e9e6e3', roughness: .75 });
  const eyes = [1, -1].map(s => { const h = new THREE.Object3D(), out = V(EYE.out[0] * s, EYE.out[1], EYE.out[2]).normalize(); h.position.set(EYE.at[0] * s - 0, EYE.at[1] - 0.5525, EYE.at[2] - 0.0195); h.quaternion.setFromUnitVectors(V(0, 0, 1), out); B.head.add(h);
const r = EYE.r, ball = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), wm), pup = new THREE.Group(), ir = new THREE.Mesh(new THREE.SphereGeometry(r * 1.012, 20, 6, 0, PI * 2, 0, .60).rotateX(PI / 2), em), pp = new THREE.Mesh(new THREE.SphereGeometry(r * 1.022, 16, 5, 0, PI * 2, 0, .34).rotateX(PI / 2), pm), gl = new THREE.Mesh(new THREE.SphereGeometry(r * .13, 6, 5), gm), lid = new THREE.Group(), lg = new THREE.SphereGeometry(r * 1.07, 18, 7, 0, PI * 2, 0, PI / 2), rim = new THREE.Mesh(new THREE.TorusGeometry(r * 1.065, r * .055, 5, 20).rotateX(PI / 2), pm); pup.add(ir, pp); gl.position.set(-r * .30, r * .36, r * .93); lid.add(new THREE.Mesh(lg, lm), rim); h.add(ball, pup, gl, lid); const ring = null;
    return { h, ball, pup, gl, lid, s, ring }; });

  const C = { ...ZERO }, G = { ...ZERO }, S = { st: 'idle', t: 0, T: 0, act: null, fly: null, ph: 0, bank: 0, nod: 1.5, hy: 0, ht: 0, gz: 0, nxt: 1, flap: 1, vy: 0, anchor: null, stretch: 0 };
  const LOOP = { fly: 1, glide: 1, idle: 1, shock: 1 }, DUR = { land: .75, hop: .46, peck: 1.15, squawk: 1.35, takeoff: .7 };
  const v0 = V(), v1 = V(), v2 = V();
  function play(name, o = {}) { if (S.act) { S.act.res(name); S.act = null; } S.t = 0; if (LOOP[name]) { S.st = name; return Promise.resolve(name); } if (!DUR[name]) return Promise.resolve(null); return new Promise(res => { S.act = { n: name, d: o.dur || DUR[name], res, dir: o.dir ?? (rnd() - .5) * 1.2, len: o.len ?? .22, y0: root.position.y, p0: root.position.clone(), yaw0: root.rotation.y }; if (name === 'takeoff') S.st = 'fly'; if (name === 'land') S.st = 'idle'; }); }
  const wings = (A, ph, k = 1, tw = 0) => { const d = sin(ph), up = max(0, cos(ph)); G.f = 0; G.a1 = (.12 + A * .80 * d) * k; G.a2 = A * .50 * sin(ph - .85) - .12 - up * A * .38; G.a3 = A * .72 * sin(ph - 1.55) + .02 + up * A * .20; G.s1 = .02 - up * .16 * A; G.s2 = up * .42 * A; G.s3 = .06 + up * .70 * A; G.tw = tw - .22 * cos(ph) * A; G.y += -.030 * A * sin(ph - .4); };
  const air = () => { G.l = .30; G.k = .10; G.ft = 1.0; G.n1 = -.26; G.n2 = -.26; G.h = -.42; G.p = 1.12; G.y = .03; G.t = .25; G.af = 1; };   // лапы под хвост, шея вытянута вперёд
  function pose(dt) {
    Object.assign(G, ZERO); const t = S.t += dt, T = S.T += dt; let sp = 9; S.nxt -= dt; if (S.nxt < 0) { S.nxt = .5 + rnd() * 1.6; S.hy = (rnd() - .5) * 1.7; if (rnd() < .3) S.hy *= .2; S.ht = (rnd() - .5) * .55; }
    if (S.st === 'fly') { S.ph += dt * PI * 2 * 3.5 * S.flap; air(); wings(.95, S.ph); }
    if (S.st === 'glide') { air(); G.a1 = .16 + .03 * sin(T * 1.9); G.a2 = -.10 + .02 * sin(T * 2.7); G.a3 = -.08 + .04 * sin(T * 2.3); G.s2 = .06; G.s3 = .16; G.hy = S.hy * .35; G.t = .05 * sin(T * 1.4); S.ph = 0; sp = 6; }
    if (S.st === 'idle') { G.f = 1; G.y = -.006 + .004 * sin(T * 2.2); G.hy = S.hy; G.hr = S.ht; G.p = -.05; G.t = .05 * sin(T * .7) + (sin(T * 1.13) > .97 ? .2 * sin(T * 40) : 0); G.h = .06; G.r = .02 * sin(T * .9); sp = 14; }
    if (S.st === 'shock') { const q = ss(0, .10, t); G.f = 1 - ss(0, .12, t) * .999 > .5 ? 1 : 0; G.s1 = -.62 * q; G.s2 = .30; G.s3 = -.45; G.a1 = .25; G.a2 = .2; G.a3 = .2; G.y = .010; G.n1 = -.10; G.n2 = -.06; G.h = .14; G.j = .55; G.p = -.12; G.e = 2; G.ld = .22; G.sx = .0035 * sin(T * 62); G.t = -.25; sp = 26; }
    const a = S.act; if (a) {
      const q = S.t / a.d, d = a.d;
      if (a.n === 'squawk') { const e = ss(0, .18, q) * ss(1, .82, q), c = abs(sin(q * PI * 3.5)); G.n1 = -.20 * e; G.n2 = -.18 * e; G.h = -.34 * e + .16 * c * e; G.j = (.25 + .65 * c) * e; G.hy = .25 * sin(q * 9) * e; G.e = .15; G.p = -.10 * e; G.y = .012 * c * e; sp = 22; }
      if (a.n === 'peck') { const e = ss(.10, .30, q) * ss(.86, .62, q), pull = ss(.40, .44, q) * ss(.66, .6, q) * sin(q * 60); G.p = 1.48 * e; G.n1 = .10 * e; G.n2 = .10 * e + .10 * pull; G.h = -.10 * e; G.j = .55 * (ss(.18, .28, q) - ss(.33, .37, q)); G.hy = .22 * pull; G.hr = .3 * pull; G.y = -.022 * e; G.t = -.2 * e; G.e = .5; sp = 20; }
      if (a.n === 'hop') { const u = cl((q - .22) / .56), cr = ss(0, .18, q) * ss(.30, .2, q) + ss(.78, .84, q) * ss(1, .86, q), e = u * u * (3 - 2 * u); G.f = 0; const op = sin(u * PI); G.f = op > .15 ? 0 : 1; G.s1 = -.55 * op; G.s2 = .35; G.s3 = .4; G.a1 = .25; G.a2 = .2; G.y = -.032 * cr; G.p = .16 * op; G.ft = .5 * op; G.k = -.35 * op; G.l = .3 * op; G.n1 = .2 * op; root.position.set(a.p0.x + sin(a.yaw0 + a.dir) * a.len * u, a.p0.y + sin(u * PI) * .13 + (a.dy || 0) * u, a.p0.z + cos(a.yaw0 + a.dir) * a.len * u); root.rotation.y = a.yaw0 + a.dir * e; if (S.anchor) S.anchor.copy(root.position); sp = 26; }
      if (a.n === 'takeoff') { const c = ss(0, .22, q) * ss(.42, .26, q); if (q < .26) { G.f = q < .12 ? 1 : 0; G.s1 = -1.05 * ss(.1, .26, q); G.s2 = -.2; G.a2 = .1; G.y = -.055 * c; G.p = .1; G.k = 0; G.l = 0; G.ft = 0; G.n1 = 0; G.h = 0; S.ph = PI * .5; } else { S.flap = 1.45; { const e = ss(.3, 1, q); G.p = 1.1 * e; G.n1 = G.n2 = -.26 * e; G.h = -.42 * e; G.l = .3 * e; G.k = .1 * e; G.ft = e; G.af = e; } } if (!S.fly) root.position.y = a.y0 + .55 * ss(.24, 1.05, q); sp = 24; }
      if (a.n === 'land') { const e = ss(.62, .2, q), c = ss(.15, .38, q) * ss(.75, .45, q); if (q < .42) { S.ph += dt * PI * 2 * 5; wings(.55, S.ph, 1, .55 * e); } else G.f = 1; G.p = -.10 * e; G.y = -.032 * c; G.l = -.35 * e; G.k = .1 * e; G.t = .45 * e; G.h = .12 * e; G.hy = 0; G.hr = 0; sp = 18; }
      if (S.t >= d) { const n = a.n; S.act = null; S.flap = 1; S.t = 0; if (n !== 'takeoff' && S.st !== 'shock') S.st = 'idle'; a.res(n); }
    }
    const f = S.fly; if (f) flight(f, dt), sp = 20;
    const e = 1 - exp(-dt * sp); for (const c of CH) C[c] += (G[c] - C[c]) * (c === 'f' ? 1 - exp(-dt * 30) : c === 'hy' || c === 'hr' ? 1 - exp(-dt * 24) : e);
  }
  /* Перелёт: кривая Эрмита, нос по скорости, крен от разворота, последняя четверть — торможение: тело встаёт, крылья чашей, лапы вперёд */
  function flyTo(to, sec = 2.2, o = {}) {
    if (S.fly) S.fly.res('cut'); if (S.act) { S.act.res('cut'); S.act = null; } const from = root.position.clone(), d = v0.subVectors(to, from), dist = d.length(), seated = S.st === 'idle' || S.st === 'shock', yaw = root.rotation.y; S.anchor = null; S.t = 0;
    const m0 = seated ? V(d.x * .5, 1.1 + dist * .35, d.z * .5) : V(sin(yaw) * dist * .95, .1, cos(yaw) * dist * .95), hd = o.yaw ?? null, hz = max(.4, hypot(d.x, d.z)), m1 = hd === null ? V(d.x * .55, -dist * .20 - .35, d.z * .55) : V(sin(hd) * hz * .7, -dist * .2 - .35, cos(hd) * hz * .7);
    if (o.arc) { m0.y += o.arc; m1.y -= o.arc; } S.st = 'fly'; return new Promise(res => { S.fly = { from, to: to.clone(), live: o.live ? to : null, m0, m1, t: 0, d: sec, res, seated, pv: m0.clone(), land: o.land !== false, dist }; });
  }
  const herm = (o, f, u) => { const a = u * u, b = a * u; return o.copy(f.from).multiplyScalar(2 * b - 3 * a + 1).addScaledVector(f.m0, b - 2 * a + u).addScaledVector(f.to, 3 * a - 2 * b).addScaledVector(f.m1, b - a); };
  function flight(f, dt) {
    f.t += dt; if (f.live) f.to.copy(f.live); const q = min(1, f.t / f.d), ease = f.land ? (x => x < .7 ? x * 1.12 : .784 + (1 - .784) * (1 - (1 - (x - .7) / .3) ** 1.75)) : (x => x), u = min(1, ease(q)); herm(v1, f, u); herm(v2, f, min(1, u + .02)); const vel = v0.subVectors(v2, v1); if (u < .985) f.pv.copy(vel);
    root.position.copy(v1); const h = hypot(f.pv.x, f.pv.z), yaw = atan2(f.pv.x, f.pv.z); let dy = yaw - root.rotation.y; dy = atan2(sin(dy), cos(dy)); const br = f.land ? ss(.66, .86, q) : 0, k = 1 - exp(-dt * (f.seated && q < .2 ? 5 : 9)); if (h > 1e-5) root.rotation.y += dy * k * (1 - br * .6); S.bank += (cl(-dy * k / max(dt, 1e-3) * .30, -.95, .95) * (1 - br) - S.bank) * (1 - exp(-dt * 5));
    const climb = f.pv.y / max(1e-5, h), start = f.seated ? ss(.22, .0, q) : 0, gl = f.dist > 3 && !start ? ss(.30, .42, q) * ss(.70, .62, q) : 0; air(); G.e = .45; S.ph += dt * PI * 2 * mix(3.7, 5.2, max(br, start)); const g0 = { ...G }; wings(mix(1, .8, br), S.ph, 1, .75 * br); if (gl > 0) { G.a1 = mix(G.a1, .20, gl); G.a2 = mix(G.a2, -.12, gl); G.a3 = mix(G.a3, -.06, gl); G.s1 = mix(G.s1, .04, gl); G.s2 = mix(G.s2, .08, gl); G.s3 = mix(G.s3, .2, gl); G.tw *= 1 - gl; G.y = mix(G.y, 0, gl); }
    G.p = mix(1.12 + cl(-climb * .45, -.55, .4), .05, br) - .75 * start; G.r = S.bank; G.af = 1 - max(br, start); G.l = mix(.30, -.62, br); G.k = mix(.10, .25, br); G.ft = mix(1.0, -.1, br); G.t = br * .55; { const lv = G.p - .05; G.n1 = -.24 * lv; G.n2 = -.24 * lv; G.h = -.40 * lv + .10 * br; } G.hr = -S.bank * .7; if (start) { G.l = mix(G.l, .1, start); G.k = mix(G.k, 0, start); }
    if (q >= 1) { const l = f.land; root.position.copy(f.to); S.fly = null; S.bank = 0; if (l) { S.anchor = f.live; const res = f.res; play('land'); res('landed'); } else { S.st = 'glide'; f.res('done'); } }
  }
  function perch(v) { if (S.fly) { S.fly.res('cut'); S.fly = null; } root.position.copy(v); S.anchor = v; if (S.st === 'fly' || S.st === 'glide') S.st = 'idle'; }
  function apply() {
    S.gz += (S.hy * .10 - S.gz) * .2;
    const c = C, fold = c.f; rig.position.set(c.sx, c.y, c.z); B.body.rotation.set(c.p, c.w, c.r, 'YXZ'); B.neck1.rotation.set(c.n1 - (fold > .5 ? c.p : 0) * .0, c.hy * .22, 0); B.neck2.rotation.set(c.n2, c.hy * .30, 0); B.head.rotation.set(c.h, c.hy * .55, c.hr, 'YXZ'); B.jaw.rotation.x = c.j; B.tail.rotation.set(-c.t, 0, 0);
    const wsc = cl((.62 - fold) / .5), fs = cl((fold - .35) / .5);
    for (const [s, a] of [[1, 'wL'], [-1, 'wR']]) { B[a + 1].rotation.set(c.tw * -.35, s * c.a1, -s * c.s1, 'YZX'); B[a + 2].rotation.set(0, s * c.a2, -s * c.s2, 'YZX'); B[a + 3].rotation.set(0, s * c.a3, -s * c.s3, 'YZX'); const k = max(.001, wsc * (.55 + .45 * wsc)); B[a + 1].scale.set(k, mix(.4, 1, wsc) * (wsc > 0 ? 1 : .001), mix(.6, 1, wsc) * (wsc > 0 ? 1 : .001)); }
    B.foldL.scale.setScalar(max(.001, fs)); B.foldR.scale.setScalar(max(.001, fs));
    const cr = -c.y; for (const [s, a] of [[1, 'L'], [-1, 'R']]) { const bend = cl(cr * 16, 0, .9) * (1 - c.af); B['leg' + a].rotation.set(c.l - c.p * (1 - c.af) - bend, 0, s * c.ld); B['shin' + a].rotation.set(c.k + bend * 1.9, 0, 0); B['foot' + a].rotation.set(c.ft - bend * .9 - (c.ft < .5 ? c.k + c.l : 0), 0, -s * c.ld); }
    const sh = cl(c.e - 1), open = cl(c.e); eyes.forEach(e => { e.h.scale.setScalar(1 + .32 * sh); e.pup.children[0].scale.setScalar(1); const p = mix(1, .45, sh); e.pup.scale.set(p, p, 1 + .012 * sh); e.pup.rotation.set(.05, mix(-e.s * .20, -e.s * .36, sh) + S.gz, 0); e.lid.visible = c.e < 1.75; e.lid.rotation.set(mix(.35, -.62, open) - 1.2 * sh, 0, -e.s * .50 * (1 - open * .45)); });
  }
  let blink = 2;
  function update(dt) { dt = min(dt, .1); const n = max(1, Math.ceil(dt / .02)); for (let i = 0; i < n; i++) pose(dt / n); blink -= dt; if (blink < 0) blink = 1.6 + rnd() * 3; if (S.anchor && !S.fly && !(S.act && S.act.n === 'hop')) root.position.copy(S.anchor); apply(); if (blink < .12 && C.e < 1.3) eyes.forEach(e => { e.lid.rotation.x = 1.15; }); }
  Object.assign(C, ZERO, { f: 1 }); update(.016);
  return { root, update, play, flyTo, perch, beak, bones: B, mesh, get state() { return S.fly ? 'flyTo' : S.act ? S.act.n : S.st; }, S, C, DUR };
}
