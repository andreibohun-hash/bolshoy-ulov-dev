/* Сеть-авоська: ромбы из толстого каната вокруг шара core.net. Узлы стоят на карте направлений (докуда в эту сторону достаёт тварь), догоняют её пружиной,
   поэтому сеть дышит вместе с уловом; ячейки пустые — живность торчит наружу. После snap() узлы становятся тканью: три шва расходятся, лоскуты падают и уползают за корму.

   net.bind(core)                      подключить ядро (после каждой загрузки рейса)
   net.update(dt, { hook, pos })       раз в кадр; hook — точка гака, pos — центр шара (если рисуем с дробным шагом), нет сети — ничего не рисует
   net.strain = 0…1                    канаты тоньше и дрожат; net.fray = 0…5 — сколько прядей стропы лопнуло; net.water 0…1 — сколько льёт
   net.snap({ ground })                стропа лопнула; ground(x, z) — высота, на которую ложатся лоскуты
   net.neck, net.hang                  узел-горловина (мир) и расстояние от гака до центра шара
   net.look({ color, frost, glow })    вид под погоду */
import * as THREE from 'three';

const N = 26, M = 15, KN = (M + 1) * N, EM = M * N * 2, ST = 5, SS = 9, FB = 44, WH = 12, EN = EM + ST * SS + FB + WH;
const PI = Math.PI, TAU = PI * 2, V3 = THREE.Vector3, clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x, mix = (a, b, k) => a + (b - a) * k, ss = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
const BT = 24, BP = 12;                                                        // карта направлений: по кругу × снизу вверх
const h1 = n => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

export function createNet({ fx = null } = {}) {
  const root = new THREE.Group(); root.name = 'net'; root.visible = false;
  /* один канат — цилиндр 6 × 2; концы, радиус и сдвиг свивки у каждого свои */
  const cyl = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).rotateX(PI / 2).translate(0, 0, .5), g = new THREE.InstancedBufferGeometry(); g.index = cyl.index; g.setAttribute('position', cyl.attributes.position); g.setAttribute('normal', cyl.attributes.normal); g.setAttribute('uv', cyl.attributes.uv);
  const dyn = (n, s) => new THREE.InstancedBufferAttribute(new Float32Array(n * s), s).setUsage(THREE.DynamicDrawUsage), aA = dyn(EN, 3), aB = dyn(EN, 3), aR = dyn(EN, 2); g.setAttribute('iA', aA); g.setAttribute('iB', aB); g.setAttribute('iR', aR); g.instanceCount = EN;
  const U = { uFrost: { value: 0 }, uGlow: { value: new THREE.Color(0, 0, 0) }, uTw: { value: 1 } };
  const mat = new THREE.MeshStandardMaterial({ color: '#b39a6c', roughness: .62, metalness: 0 });
  const patch = m => { m.onBeforeCompile = s => { Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 iA, iB; attribute vec2 iR; varying vec2 vTw; varying float vUp;')
      .replace('#include <beginnormal_vertex>', `vec3 D = iB - iA; float Ln = max(length(D), 1e-4); D /= Ln; vec3 S1 = normalize(cross(D, abs(D.y) > .9 ? vec3(1., 0., 0.) : vec3(0., 1., 0.))), S2 = cross(D, S1); vec3 objectNormal = S1 * normal.x + S2 * normal.y; vUp = objectNormal.y;`)
      .replace('#include <begin_vertex>', `vec3 transformed = mix(iA, iB, position.z) + (S1 * position.x + S2 * position.y) * iR.x; vTw = vec2(atan(position.y, position.x), position.z * Ln / max(iR.x, 1e-4) + iR.y);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vTw; varying float vUp; uniform float uFrost; uniform vec3 uGlow;')
      .replace('#include <color_fragment>', `float tw = sin(vTw.x * 3. + vTw.y * .85), fz = sin(vTw.x * 17. + vTw.y * 5.1) * .5 + .5; diffuseColor.rgb *= mix(.38, 1.12, smoothstep(-.9, .6, tw)) * mix(.86, 1.06, fz); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.86, .93, 1.), uFrost * smoothstep(-.2, .7, vUp + tw * .25));`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += uGlow * (.4 + .6 * smoothstep(-.6, .8, tw));'); }; m.customProgramCacheKey = () => 'net-rope'; return m; };
  patch(mat); const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.receiveShadow = true; root.add(mesh);
  /* узлы ромбов */
  const kg = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ color: '#94794c', roughness: .7 }), KN); kg.frustumCulled = false; kg.receiveShadow = true; root.add(kg); const KM = kg.instanceMatrix.array; for (let i = 0; i < KN; i++) KM[i * 16 + 15] = 1;
  const knot = (i, x, y, z, r) => { const o = i * 16; KM[o] = KM[o + 5] = KM[o + 10] = r; KM[o + 12] = x; KM[o + 13] = y; KM[o + 14] = z; };

  const mass = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), new THREE.MeshStandardMaterial({ color: '#2a1512', roughness: .55 })); root.add(mass);

  /* рёбра ромбов */
  const EA = new Uint16Array(EM), EB = new Uint16Array(EM), cut = new Uint8Array(EM), rest = new Float32Array(EM); { let e = 0; for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) { const a = j * N + i, o = j & 1; EA[e] = a; EB[e++] = (j + 1) * N + i; EA[e] = a; EB[e++] = (j + 1) * N + (i + (o ? 1 : N - 1)) % N; } }
  const P = new Float32Array(KN * 3), W = new Float32Array(KN * 3), Q = new Float32Array(KN * 3), rad = new Float32Array(BT * BP), rNow = new Float32Array(BT * BP), wx = new Float32Array(WH * 3 + 3), wq = new Float32Array(WH * 3 + 3);
  let C = null, t = 0, mode = 'off', torn = 0, ground = null, first = true; const c0 = new V3(), c1 = new V3(), cv = new V3(), ca = new V3(), hk = new V3(), tmp = new V3(), dn = new V3(), sx = new V3(), sz = new V3(), pop = new Float32Array(ST).fill(-9);
  const net = { root, mesh, hole: { k: 0, r: .5, p: new V3(), d: new V3(0, 0, 1) }, neck: new V3(), strain: 0, fray: 0, water: 1, hang: 3, open: 0, get mode() { return mode; }, bind(core) { C = core; mode = 'off'; root.visible = false; first = true; net.fray = 0; net.strain = 0; pop.fill(-9); }, update, snap, look, off() { mode = 'off'; root.visible = false; first = true; } };
  const seg = (e, ax, ay, az, bx, by, bz, r, ph) => { const o = e * 3; aA.array[o] = ax; aA.array[o + 1] = ay; aA.array[o + 2] = az; aB.array[o] = bx; aB.array[o + 1] = by; aB.array[o + 2] = bz; aR.array[e * 2] = r; aR.array[e * 2 + 1] = ph; };
  const hide = e => { aR.array[e * 2] = 0; };

  /* куда достаёт живность в каждую сторону */
  function reach(cx, cy, cz, R) {
    for (let j = 0; j < BP; j++) rad.fill(R * mix(.86, .50, ss(.42, .80, (j + .5) / BP)), j * BT, (j + 1) * BT); const p = C.p, st = C.st; for (let i = 0; i < C.n; i++) if (st[i] === 6) for (let o = i * 9, e = o + 9; o < e; o += 3) {
      const x = p[o] - cx, y = p[o + 1] - cy, z = p[o + 2] - cz, d = Math.sqrt(x * x + y * y + z * z) + .085; if (d < R * .8 || d > R * 1.5) continue; const a = (Math.atan2(z, x) / TAU + 1) % 1 * BT, b = Math.acos(clamp(-y / (d + 1e-5), -1, 1)) / PI * BP, i0 = a | 0, j0 = Math.min(BP - 1, b | 0);
      for (let q = -1; q < 2; q++) for (let w = -1; w < 2; w++) { const j = j0 + q; if (j < 0 || j >= BP) continue; const k = j * BT + (i0 + w + BT) % BT, v = d - (q || w ? .10 : 0); if (v > rad[k]) rad[k] = v; } }
  }
  const at = (th, ph) => { const a = (th / TAU + 1) % 1 * BT - .5, b = clamp(ph / PI * BP - .5, 0, BP - 1.001), i = Math.floor(a), j = b | 0, u = a - i, v = b - j, r = (q, w) => rNow[Math.min(BP - 1, j + q) * BT + (i + w + BT) % BT]; return mix(mix(r(0, 0), r(0, 1), u), mix(r(1, 0), r(1, 1), u), v); };

  function bag(dt, o) {
    const S = C.net, R = S.R, K = S.R; if (o.pos) c1.copy(o.pos); else c1.set(S.x, S.y, S.z); if (first) { c0.copy(c1); cv.set(0, 0, 0); ca.set(0, 0, 0); }
    tmp.subVectors(c1, c0).divideScalar(Math.max(dt, 1e-3)); ca.subVectors(tmp, cv).clampLength(0, 3).multiplyScalar(-6); cv.copy(tmp); c0.copy(c1); reach(c1.x, c1.y, c1.z, R); const kr = first ? 1 : 1 - Math.exp(-dt * 11); for (let i = 0; i < rad.length; i++) rNow[i] += (rad[i] - rNow[i]) * kr;
    const HN = net.hn = K * 1.10 + .16, sl = net.sling = .52; net.hang = HN + sl; if (o.hook) hk.copy(o.hook); else hk.set(c1.x, c1.y + net.hang, c1.z);
    dn.subVectors(hk, c1); const L = dn.length() || 1; dn.divideScalar(L); net.neck.copy(hk).addScaledVector(dn, -sl); const nx = net.neck.x - c1.x, ny = net.neck.y - c1.y, nz = net.neck.z - c1.z;
    const stf = 260, dmp = 17, tr = net.strain * .008, n = Math.max(1, Math.ceil(dt / .017)), h = dt / n;
    for (let j = 0; j <= M; j++) { const f = j / M, f1 = clamp(f / .80), ph = f1 * PI * .70, cone = clamp((f - .80) / .20), sp = Math.sin(ph), cp = -Math.cos(ph), sag = 1 + .05 * (1 - f1);
      for (let i = 0; i < N; i++) { const th = (i + (j & 1) * .5) / N * TAU, k = (j * N + i) * 3, r = at(th, ph) * sag; let x = Math.cos(th) * sp * r, y = cp * r, z = Math.sin(th) * sp * r; if (cone > 0) { const q = 1 - Math.pow(1 - cone, 1.35), w = .05; x = mix(x, nx + Math.cos(th) * w, q); y = mix(y, ny, cone * (.75 + .25 * cone)); z = mix(z, nz + Math.sin(th) * w, q); }
        if (tr) { const s = Math.sin(t * 83 + i * 2.1 + j * 5) * tr * (.4 + cone); x += s; z -= s; }
        if (first) { P[k] = x; P[k + 1] = y; P[k + 2] = z; W[k] = W[k + 1] = W[k + 2] = 0; } else for (let u = 0; u < n; u++) { const fr = 1 - cone; W[k] += ((x - P[k]) * stf - W[k] * dmp + ca.x * fr) * h; W[k + 1] += ((y - P[k + 1]) * stf - W[k + 1] * dmp + ca.y * fr) * h; W[k + 2] += ((z - P[k + 2]) * stf - W[k + 2] * dmp + ca.z * fr) * h; P[k] += W[k] * h; P[k + 1] += W[k + 1] * h; P[k + 2] += W[k + 2] * h; if (cone > 0) { P[k] += (x - P[k]) * cone; P[k + 1] += (y - P[k + 1]) * cone; P[k + 2] += (z - P[k + 2]) * cone; } } } }
    { const H = net.hole; if (H.k > .01) for (let i = 0; i < KN; i++) { const k = i * 3, x = c1.x + P[k] - H.p.x, y = c1.y + P[k + 1] - H.p.y, z = c1.z + P[k + 2] - H.p.z, a = x * H.d.x + y * H.d.y + z * H.d.z; if (a < -.6) continue; const ux = x - H.d.x * a, uy = y - H.d.y * a, uz = z - H.d.z * a, d = Math.hypot(ux, uy, uz) || .01; if (d < H.r * 1.9) { const q = (H.r + d * .47 - d) / d * H.k; P[k] += ux * q; P[k + 1] += uy * q; P[k + 2] += uz * q; W[k] = W[k + 1] = W[k + 2] = 0; } }
      mass.visible = H.k < .01 && !(S.haul > 0); mass.position.set(c1.x, c1.y - R * .24, c1.z); mass.scale.set(R * .62, R * .54, R * .62);; }
    first = false; const r0 = .0235 * (1 - .22 * net.strain) * Math.sqrt(K / 2 + .35);
    for (let e = 0; e < EM; e++) { const a = EA[e] * 3, b = EB[e] * 3; seg(e, c1.x + P[a], c1.y + P[a + 1], c1.z + P[a + 2], c1.x + P[b], c1.y + P[b + 1], c1.z + P[b + 2], r0, e * 1.7); }
    for (let i = 0; i < KN; i++) { const k = i * 3, j = i / N | 0; knot(i, c1.x + P[k], c1.y + P[k + 1], c1.z + P[k + 2], j === 0 ? .06 : j >= M - 1 ? .045 : r0 * 1.5); }
    sling(net.neck, hk); if (fx && net.water > .01 && dt > 0) wet(dt, R);
  }
  /* стропа: пять прядей свивкой; лопнувшая расходится посередине и завивается наружу, у места разрыва — ворс */
  const ax = new V3(), a0 = new V3(), a1 = new V3();
  function sling(a, b) {
    ax.subVectors(b, a); const L = ax.length() || 1; ax.divideScalar(L); sx.crossVectors(ax, Math.abs(ax.y) > .9 ? tmp.set(1, 0, 0) : tmp.set(0, 1, 0)).normalize(); sz.crossVectors(ax, sx); const fr = net.fray, tr = net.strain * .006, th = .027 * (1 - .15 * net.strain); let e = EM;
    for (let s = 0; s < ST; s++) { if (s < fr && pop[s] < 0) pop[s] = t; if (s >= fr) pop[s] = -9; const br = pop[s] >= 0, q = br ? 1 - Math.exp(-(t - pop[s]) * 9) : 0, wob = br ? Math.sin((t - pop[s]) * 26) * Math.exp(-(t - pop[s]) * 3.5) : 0;
      const pt = (f, o, side) => { let an = s / ST * TAU + f * 5.2, r = .036 * (1 - .2 * net.strain), y = f; if (br) { const u = side < 0 ? clamp((f) / .5) : clamp((1 - f) / .5), c = u * u * q; r += c * (.20 + .07 * h1(s) + wob * .06); y = side < 0 ? f - c * (.26 + .2 * u) * .9 : f + c * (.18 + .2 * u) * .8; an += c * 1.6; } const j = Math.sin(t * 91 + s * 3 + f * 9) * tr; return o.copy(a).addScaledVector(ax, y * L).addScaledVector(sx, Math.cos(an) * r + j).addScaledVector(sz, Math.sin(an) * r); };
      for (let i = 0; i < SS; i++) { if (br && i === (SS >> 1)) { hide(e++); continue; } const side = i < SS / 2 ? -1 : 1; pt(i / SS, a0, side); pt((i + 1) / SS, a1, side); seg(e++, a0.x, a0.y, a0.z, a1.x, a1.y, a1.z, th * (br ? .9 : 1), s * 4); } }
    for (let i = 0; i < FB; i++) { const on = fr + net.strain * 1.5 > h1(i + 5) * 5.2; if (!on) { hide(e++); continue; } const f = .28 + .44 * h1(i), an = h1(i + 9) * TAU + t * .3, l = .05 + .10 * h1(i + 3), w = Math.sin(t * 17 + i) * .012; a0.copy(a).addScaledVector(ax, f * L).addScaledVector(sx, Math.cos(an) * .035).addScaledVector(sz, Math.sin(an) * .035); a1.copy(a0).addScaledVector(sx, Math.cos(an) * l + w).addScaledVector(sz, Math.sin(an) * l).addScaledVector(ax, (h1(i + 7) - .5) * .10); seg(e++, a0.x, a0.y, a0.z, a1.x, a1.y, a1.z, .0032, 0); }
    for (let i = 0; i < WH; i++) hide(e++);
  }
  let wa = 0; const wp = new V3(), wd = new V3(0, -1, 0);
  function wet(dt, R) { wa += dt * 60 * net.water; while (wa > 1) { wa--; const i = (Math.random() * (M * .55) | 0) * N + (Math.random() * N | 0), k = i * 3; wp.set(c1.x + P[k], c1.y + P[k + 1] - .03, c1.z + P[k + 2]); if (wp.y > .1 && wp.y < 9) fx.spray(wp, wd, net.water > .6 && Math.random() < .3 ? 3 : 1, .18); } }

  function snap(o = {}) {
    if (mode !== 'bag') return; mode = 'torn'; torn = o.soft ? .55 : 0; mass.visible = false; ground = o.ground || (() => 0); const S = C.net;
    for (let i = 0; i < KN; i++) { const k = i * 3, j = i / N | 0; P[k] += c1.x; P[k + 1] += c1.y; P[k + 2] += c1.z; let dx = P[k] - c1.x, dz = P[k + 2] - c1.z, d = Math.hypot(dx, dz) || 1; const f = j / M, v = 1.5 + 5 * f; const q = o.soft ? .45 : 1, vf = o.soft ? .12 : .6; W[k] = cv.x * vf + dx / d * v * q; W[k + 1] = (o.soft ? -1.5 : cv.y * .5 - .5) + 1.2 * f * q; W[k + 2] = cv.z * vf + dz / d * v * q; }
    const seams = [2, 2 + (N / 3 | 0), 2 + (2 * N / 3 | 0)]; for (let e = 0; e < EM; e++) { const a = EA[e], b = EB[e], ja = a / N | 0, ia = a % N, ib = b % N; rest[e] = Math.max(.03, Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2])); cut[e] = ja > 1 && ia !== ib && seams.some(s => (ia === s && ib === (s + 1) % N) || (ib === s && ia === (s + 1) % N)) || (ja > 1 && ia === ib && seams.includes(ia)) ? 1 : 0; }
    for (let i = 0; i <= WH; i++) { const f = i / WH; wx[i * 3] = wq[i * 3] = hk.x + f * .05; wx[i * 3 + 1] = wq[i * 3 + 1] = hk.y - f * .5; wx[i * 3 + 2] = wq[i * 3 + 2] = hk.z; wq[i * 3 + 1] -= f * .22; wq[i * 3] -= f * .10; wq[i * 3 + 2] += f * .08; }
  }
  function cloth(dt, o) {
    torn += dt; const n = Math.max(1, Math.min(4, Math.ceil(dt / .0167))), h = dt / n, pull = ss(.9, 1.7, torn) * 17; if (o.hook) hk.copy(o.hook);
    for (let u = 0; u < n; u++) {
      Q.set(P); for (let k = 0; k < KN * 3; k += 3) { W[k + 1] -= 12.5 * h; const d = Math.exp(-h * 1.1); W[k] *= d; W[k + 1] *= d; W[k + 2] *= d; if (pull) { W[k + 2] -= pull * h; W[k] -= P[k] * pull * .12 * h; } P[k] += W[k] * h; P[k + 1] += W[k + 1] * h; P[k + 2] += W[k + 2] * h; }
      for (let q = 0; q < 3; q++) for (let e = 0; e < EM; e++) { if (cut[e]) continue; const a = EA[e] * 3, b = EB[e] * 3, dx = P[b] - P[a], dy = P[b + 1] - P[a + 1], dz = P[b + 2] - P[a + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-4; if (d <= rest[e]) continue; const s = (d - rest[e]) / d * .5; P[a] += dx * s; P[a + 1] += dy * s; P[a + 2] += dz * s; P[b] -= dx * s; P[b + 1] -= dy * s; P[b + 2] -= dz * s; }
      for (let k = 0; k < KN * 3; k += 3) { const z = P[k + 2]; if (z > -8.3) { const y = Math.max(z < -7.9 ? 1.0 : 0, ground(P[k], z)) + .03; if (P[k + 1] < y) { P[k + 1] = mix(P[k + 1], y, .6); const m = pull ? .02 : .35; P[k] = mix(P[k], Q[k], m); P[k + 2] = mix(P[k + 2], Q[k + 2], m); } } W[k] = (P[k] - Q[k]) / h; W[k + 1] = (P[k + 1] - Q[k + 1]) / h; W[k + 2] = (P[k + 2] - Q[k + 2]) / h; }
      /* хлыст: обрывок стропы на гаке */
      for (let i = 1; i <= WH; i++) for (let c = 0; c < 3; c++) { const k = i * 3 + c, v = (wx[k] - wq[k]) * .986; wq[k] = wx[k]; wx[k] += v - (c === 1 ? 12.5 * h * h : 0); } wx[0] = hk.x; wx[1] = hk.y; wx[2] = hk.z; for (let q = 0; q < 6; q++) for (let i = 0; i < WH; i++) { const a = i * 3, b = a + 3, dx = wx[b] - wx[a], dy = wx[b + 1] - wx[a + 1], dz = wx[b + 2] - wx[a + 2], d = Math.hypot(dx, dy, dz) || 1e-4, s = (d - .075) / d, w = i ? .5 : 0; wx[a] += dx * s * w; wx[a + 1] += dy * s * w; wx[a + 2] += dz * s * w; wx[b] -= dx * s * (1 - w); wx[b + 1] -= dy * s * (1 - w); wx[b + 2] -= dz * s * (1 - w); }
    }
    const r0 = .022, gone = z => z < -9.2; let any = 0; for (let e = 0; e < EM; e++) { const a = EA[e] * 3, b = EB[e] * 3; if (cut[e] || gone(P[a + 2])) { hide(e); continue; } any++; seg(e, P[a], P[a + 1], P[a + 2], P[b], P[b + 1], P[b + 2], r0, e * 1.7); } for (let i = 0; i < KN; i++) { const k = i * 3; knot(i, P[k], P[k + 1], P[k + 2], gone(P[k + 2]) ? 0 : r0 * 1.7); }
    let e = EM; for (let i = 0; i < ST * SS + FB; i++) hide(e++); for (let i = 0; i < WH; i++) { const a = i * 3; seg(e++, wx[a], wx[a + 1], wx[a + 2], wx[a + 3], wx[a + 4], wx[a + 5], .036 * (1 - .45 * i / WH), i * 3); }
    if (torn > 5 || !any) { mode = 'off'; root.visible = false; first = true; }
  }
  function look({ color, frost = 0, glow = null } = {}) { mat.color.set(color || '#b39a6c'); U.uFrost.value = frost; if (glow) U.uGlow.value.set(glow); else U.uGlow.value.setRGB(0, 0, 0); }
  function update(dt, o = {}) {
    if (!C) return; t += dt; if (C.net.on && mode !== 'bag') { mode = 'bag'; first = true; net.fray = 0; pop.fill(-9); } if (!C.net.on && mode === 'bag') snap(o); if (mode === 'off') { root.visible = false; return; }
    root.visible = true; if (mode === 'bag') bag(dt, o); else cloth(dt, o); aA.needsUpdate = aB.needsUpdate = aR.needsUpdate = kg.instanceMatrix.needsUpdate = true;
  }
  return net;
}
