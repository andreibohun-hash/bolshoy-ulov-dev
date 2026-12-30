/* Стекло маски: капли, дорожки, волна по стеклу, чернила и след ладони. Считается в текстуре 512×236 (half float), сухое стекло не стоит ничего.

   Координаты wipe — доли кадра: x 0…1 слева направо, y 0…1 СВЕРХУ ВНИЗ (как касание на экране), w — ширина полосы в долях высоты кадра (ладонь ≈ .30).
   lens.update(dt)            раз в кадр до финального прохода
   lens.drops(n)              n капель брызнуло: садятся по краям, середина остаётся чистой
   lens.sheet(k)              волна залила стекло: картинка плывёт, за 1,2 с очищается, остаются капли
   lens.ink(k)                клякса, k = 1 закрывает ~85 % кадра. Сама не сохнет: ждёт wipe или clear
   lens.wipe(x0, y0, x1, y1, w)   стереть отрезок пути ладони; звать каждый кадр между прошлой и новой точкой
   lens.clear(sec)            всё сходит за sec секунд
   lens.active                false — финальный проход может не звать lensApply вовсе (юниформа uLensOn)
   lens.texture               RG — смещение кадра (доли ширины/высоты), B — чернила 0…1, A — намокание 0…1
   lens.glsl                  vec3 lensApply(sampler2D scene, sampler2D lens, vec2 uv) — uv как у обычного полноэкранного прохода (y вверх) */
import * as THREE from 'three';
import { noiseTexture } from './fx.js';

export const LENS = {
  W: 512, H: 236, MAX: 72,          // размер текстуры, предел капель
  SHEET: 1.2,                       // за сколько стекает волна, с
  SAFE: .52,                        // полуразмер чистой середины (доли полукадра): туда капли обычной игры не садятся
};

const VS = `varying vec2 vUv; void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`;
const NZ = `uniform sampler2D uNoise; const float ASP = 2.164;`;
/* Память стекла: R — плёнка воды (дорожки, след ладони), G — чернила, B — сырость чернил (пока сырые — текут), A — толщина валика по краю стёртого */
const FS_STATE = /* glsl */`
varying vec2 vUv; ${NZ} uniform sampler2D uPrev; uniform float uDt, uT, uInk, uInkSeed, uFade, uWipeW; uniform vec4 uWipe; uniform float uFirst;
float seg(vec2 p, vec2 a, vec2 b, out float s) { vec2 d = b - a; s = clamp(dot(p - a, d) / max(dot(d, d), 1e-6), 0., 1.); return length(p - a - d * s); }
void main() {
  vec4 n = texture2D(uNoise, vUv * vec2(3.1, .45) + vec2(.13, 0.)), m = texture2D(uNoise, vUv * vec2(9.3, .7));
  vec4 c0 = texture2D(uPrev, vUv); float col = smoothstep(.55, .86, n.r * .65 + m.b * .42);           // узкие столбцы, по которым ползут подтёки
  float vy = (.015 + .30 * col * col) * uDt;                                                        // медленно вниз; широкие массы почти стоят
  vec4 up = texture2D(uPrev, vUv + vec2(0., vy * c0.b + vy * .25)), c = c0;
  float run = texture2D(uPrev, vUv + vec2(0., vy)).g; c.g = max(c0.g, mix(c0.g, run, col * min(1., c0.b * 2. + run)));
  c.r = mix(c0.r, up.r, .5) ; c.r = max(0., c.r - uDt * (.32 + .5 * c.r)); c.b = max(0., c0.b - uDt * .16); c.a = max(0., c0.a - uDt * .55);
  if (uInk > 0.) {                                                                                  // клякса: крупное пятно с рваным краем, лучи и отлетевшие брызги
    vec2 p = (vUv - vec2(.5 + (uInkSeed - .5) * .12, .53)) * vec2(ASP, 1.); float r = length(p * vec2(.50, 1.)), an = atan(p.y, p.x) / 6.2831853;
    float f1 = textureLod(uNoise, vec2(an * 2., uInkSeed), 1.).r, f2 = textureLod(uNoise, vec2(an * 5., uInkSeed + .4), 1.).b; vec4 q = texture2D(uNoise, vUv * vec2(ASP, 1.) * .9 + uInkSeed), q2 = texture2D(uNoise, vUv * vec2(ASP, 1.) * 3.1 + uInkSeed);
    float R = uInk * (.55 + .10 * (f1 - .5) + .16 * pow(f2, 3.) + (q.r - .5) * .34 + (q2.r - .5) * .12);
    float body = smoothstep(.012, -.012, r - R), dots = smoothstep(.20, .13, q2.g + r * .10) * smoothstep(R + .30 * uInk, R, r) * step(r, R + .3);
    float s = max(body * (.90 + .10 * q.b), dots); if (s > c.g) { c.g = s; c.b = 1.; }
  }
  if (uWipeW > 0.) {                                                                                // ладонь: четыре пальца оставляют полосы, край сдвигает чернила валиком
    vec2 a = uWipe.xy * vec2(ASP, 1.), b = uWipe.zw * vec2(ASP, 1.), p = vUv * vec2(ASP, 1.); float s; float d = seg(p, a, b, s) / uWipeW; vec2 dir = normalize(b - a + 1e-5); float side = dot(p - a, vec2(-dir.y, dir.x)) / uWipeW;
    float along = dot(p, dir), fr = texture2D(uNoise, vec2(side * .55 + .2, along * .16)).r, fine = texture2D(uNoise, vec2(side * 2.3, along * .22 + .5)).b;
    float edge = d + (fr - .5) * .22 + (m.r - .5) * .16, clean = smoothstep(1., .88, edge), streak = smoothstep(.60, .80, fine) * .42 * smoothstep(.15, .7, abs(side));
    float had = c.g; c.g = min(c.g, mix(1., streak, clean)); c.a = max(c.a * (1. - clean), smoothstep(.10, .0, abs(edge - 1.02)) * had * .9); c.b = mix(c.b, .35, clean);
    c.r = max(c.r, clean * (.25 + .55 * fine));
  }
  c *= mix(1., 0., clamp(uFade, 0., 1.)); if (uFade > 0.) { c.g = max(0., c.g - uFade * (.15 + .5 * n.r)); }
  gl_FragColor = uFirst > .5 ? vec4(0.) : clamp(c, 0., 1.);
}`;
/* Капли: высота (R), след (G) — складываются, соседние сливаются как ртуть */
const VS_DROP = /* glsl */`attribute vec4 p0; attribute vec2 p1; varying vec2 vQ; varying vec2 vK; void main() { vQ = position.xy * 1.35; vK = vec2(p0.w, p1.y); vec2 c = vec2(p0.x, 1. - p0.y) * 2. - 1., q = position.xy * 1.35; q.y *= q.y > 0. ? p1.x * 1.15 : 1.; q.x *= mix(1., .86, clamp(p1.x - 1., 0., 1.)); gl_Position = p0.z <= 0. ? vec4(2., 2., 2., 1.) : vec4(c + q * p0.z * 2. / vec2(2.164, 1.), 0., 1.); }`;
const FS_DROP = /* glsl */`varying vec2 vQ; varying vec2 vK; uniform float uTrail; void main() { vec2 q = vQ; float r = length(q) * (1. + .10 * sin(atan(q.y, q.x) * 3. + vK.y * 40.)); if (uTrail > .5) { float a = smoothstep(.62, .30, abs(q.x)) * step(q.y, 1.) * step(0., q.y); gl_FragColor = vec4(a * vK.x * .8, 0., 0., 0.); return; } float h = max(0., 1. - r * r); gl_FragColor = vec4(sqrt(h) * h * vK.x * 1.0, 0., 0., 1.); }`;
/* Сборка: высоты → наклон стекла → смещение кадра */
const FS_OUT = /* glsl */`
varying vec2 vUv; ${NZ} uniform sampler2D uState, uDrops; uniform float uSheet, uSheetT, uT;
float film(vec2 uv) {                                                                               // вода волны: сначала сплошная, потом фронт сползает вниз, оставляя языки
  if (uSheet <= 0.) return 0.; vec2 p = uv * vec2(2.164, 1.); float n = texture2D(uNoise, vec2(p.x * .8, .3)).r, m = texture2D(uNoise, vec2(p.x * 2.6, .7)).b;
  float T = pow(uSheetT, 1.55), front = 1.5 - T * (1.25 + .55 * n + .45 * m), body = smoothstep(front + .05, front - .22, uv.y + (texture2D(uNoise, p * .7 + vec2(0., uT * .5)).r - .5) * .2);
  float w = texture2D(uNoise, vec2(p.x * .55, p.y * .32 + uT * .85)).r * .62 + texture2D(uNoise, vec2(p.x * 1.5 + .3, p.y * .55 + uT * 1.35)).b * .38; body = max(body, smoothstep(.50, .72, m * .6 + n * .45) * (1. - uSheetT) * .55); return body * (.35 + w * 1.1) * uSheet;
}
float H(vec2 uv) { vec4 s = texture2D(uState, uv); float d = texture2D(uDrops, uv).r, br = smoothstep(.30, .62, texture2D(uNoise, uv * vec2(9., 4.)).r + s.r * .5); d = smoothstep(.10, .55, d) * (.35 + .65 * min(d, 1.4)); return d * .85 + s.r * br * .16 + s.a * .30 + film(uv) * .55 + s.g * (texture2D(uNoise, uv * vec2(2.6, 1.0)).b * .9 + texture2D(uNoise, uv * vec2(6., 2.8)).r * .30); }
void main() {
  vec2 e = vec2(1.5 / ${LENS.W}., 1.5 / ${LENS.H}.); vec4 s = texture2D(uState, vUv); float h = H(vUv), hx = H(vUv + vec2(e.x, 0.)) - H(vUv - vec2(e.x, 0.)), hy = H(vUv + vec2(0., e.y)) - H(vUv - vec2(0., e.y));
  vec2 g = clamp(vec2(hx, hy) * .5, -1., 1.); float f = film(vUv);
  if (f > 0.) { vec2 p = vUv * vec2(2.164, 1.); vec4 a = texture2D(uNoise, vec2(p.x * .42, p.y * .20 + uT * .42)), b = texture2D(uNoise, vec2(p.x * 1.1, p.y * .42 + uT * .80)); g += (vec2(a.r + b.b * .5, a.b + b.r * .5) - .75) * f * vec2(.62, .50); }   // картинка плывёт крупными волнами
  float ink = smoothstep(.34, .62, s.g + (texture2D(uNoise, vUv * vec2(5., 2.4)).r - .5) * .22 * step(.02, s.g)) * (.80 + .20 * s.g);
  gl_FragColor = vec4(g * vec2(.20, .34), max(ink * (.90 + .10 * smoothstep(.1, .8, texture2D(uNoise, vUv * vec2(3.1, 1.4) + .2).r)), smoothstep(.2, .9, s.a) * .75), clamp(smoothstep(.12, .5, texture2D(uDrops, vUv).r) + s.r * .4 + f * .8 + s.a, 0., 1.));
}`;

/* Кусок для финального прохода. Работает и в линейном, и в экранном цвете. */
const GLSL = /* glsl */`
vec3 lensApply(sampler2D scene, sampler2D lens, vec2 uv) {
  vec4 L = texture2D(lens, uv); vec2 o = L.rg; float wet = L.a;
  vec2 p = clamp(uv - o, .002, .998); vec3 c = texture2D(scene, p).rgb;
  if (wet > .02) c = c * .6 + .2 * (texture2D(scene, clamp(p + vec2(.004, .003) * wet, .002, .998)).rgb + texture2D(scene, clamp(p - vec2(.004, .003) * wet, .002, .998)).rgb);
  float sl = length(o), hi = pow(max(0., dot(normalize(vec3(-o * 22., 1.)), normalize(vec3(-.45, .75, .55)))), 22.);
  c *= 1. - min(.42, sl * 5.) * (1. - L.b); c += vec3(.85, .95, 1.) * hi * wet * .30 * (1. - L.b * .4);
  float k = L.b * (1. - .10 * smoothstep(.02, .06, sl)); vec3 stain = c * mix(vec3(1.), vec3(.34, .22, .42), smoothstep(0., .5, k)), ink = vec3(.006, .005, .012) + vec3(.55, .62, .75) * hi * smoothstep(.6, 1., k) * min(1., sl * 60.) * .8 + vec3(.020, .011, .034) * smoothstep(1., .82, k);
  return mix(stain, ink, smoothstep(.30, .92, k));
}
`;

export function createLens({ renderer }) {
  const rt = (n = 1) => new THREE.WebGLRenderTarget(LENS.W, LENS.H, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, stencilBuffer: false, generateMipmaps: false });
  let A = rt(), B = rt(); const D = rt(), O = rt(), noise = { value: noiseTexture() }, cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const raw = (o) => new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, ...o });
  const mState = raw({ name: 'lens-state', vertexShader: VS, fragmentShader: FS_STATE, uniforms: { uNoise: noise, uPrev: { value: null }, uDt: { value: 0 }, uT: { value: 0 }, uInk: { value: 0 }, uInkSeed: { value: 0 }, uFade: { value: 0 }, uWipe: { value: new THREE.Vector4() }, uWipeW: { value: 0 }, uFirst: { value: 1 } } });
  const mOut = raw({ name: 'lens-out', vertexShader: VS, fragmentShader: FS_OUT, uniforms: { uNoise: noise, uState: { value: null }, uDrops: { value: D.texture }, uSheet: { value: 0 }, uSheetT: { value: 0 }, uT: { value: 0 } } });
  const add = { transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor };
  const mDrop = raw({ name: 'lens-drop', vertexShader: VS_DROP, fragmentShader: FS_DROP, uniforms: { uTrail: { value: 0 } }, ...add });
  const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const full = new THREE.Mesh(tri, mState); full.frustumCulled = false; const sFull = new THREE.Scene(); sFull.add(full);
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const N = LENS.MAX, p0 = new Float32Array(N * 4), p1 = new Float32Array(N * 2), vy = new Float32Array(N), age = new Float32Array(N), life = new Float32Array(N), full0 = new Float32Array(N);
  const a0 = new THREE.InstancedBufferAttribute(p0, 4).setUsage(THREE.DynamicDrawUsage), a1 = new THREE.InstancedBufferAttribute(p1, 2).setUsage(THREE.DynamicDrawUsage); g.setAttribute('p0', a0); g.setAttribute('p1', a1); g.instanceCount = N;
  const dm = new THREE.Mesh(g, mDrop); dm.frustumCulled = false; const sDrop = new THREE.Scene(); sDrop.add(dm);

  const R = Math.random; let t = 0, live = 0, at = 0, sheetK = 0, sheetT = 9, inkK = 0, inkT = 9, inkSeed = 0, hasInk = false, fade = 0, filmT = 0, first = true, tail = 0;
  const wipes = Array.from({ length: 24 }, () => new Float32Array(5)); let nWipe = 0;
  const lens = { texture: O.texture, glsl: GLSL, active: false, update, drops, sheet, ink, wipe, clear, warm, get count() { return live; } };

  function put(x, y, r, sec) { const i = at; at = (at + 1) % N; p0[i * 4] = x; p0[i * 4 + 1] = y; p0[i * 4 + 2] = r; p0[i * 4 + 3] = 1; p1[i * 2] = 1; p1[i * 2 + 1] = R(); vy[i] = 0; age[i] = -R() * .10; life[i] = sec; full0[i] = r; lens.active = true; }
  /* Капли обычной игры — по краям; спокойная середина не занята никогда */
  function drops(n = 3, free = false) { n = Math.min(N, Math.round(n)); for (let k = 0; k < n; k++) { let x, y, g = 0; do { x = R(); y = R(); } while (!free && Math.hypot((x * 2 - 1) / 1.05, y * 2 - 1) < LENS.SAFE + .22 && ++g < 24); const s = R(); put(x, y, .009 + .030 * s * s, 1.4 + 2.2 * R()); } }
  function sheet(k = 1) { sheetK = Math.max(.15, Math.min(1.2, k)); sheetT = 0; if (!hasInk) fade = 0; lens.active = true; }
  function ink(k = 1) { inkK = Math.max(.1, Math.min(1.15, k)); inkT = 0; inkSeed = R(); hasInk = true; fade = 0; lens.active = true; }
  function wipe(x0, y0, x1, y1, w = .3) { if (nWipe >= wipes.length) return; const q = wipes[nWipe++]; q[0] = x0; q[1] = 1 - y0; q[2] = x1; q[3] = 1 - y1; q[4] = w / 2; filmT = Math.max(filmT, 2.2); lens.active = true;
    const l = Math.hypot((x1 - x0) * 2.164, y1 - y0) || 1e-4; for (let i = 0; i < N; i++) { if (p0[i * 4 + 2] <= 0) continue; const px = (p0[i * 4] - x0) * 2.164, py = p0[i * 4 + 1] - y0, dx = (x1 - x0) * 2.164 / l, dy = (y1 - y0) / l, s = Math.max(0, Math.min(l, px * dx + py * dy)); if (Math.hypot(px - dx * s, py - dy * s) < w / 2) { p0[i * 4 + 2] = 0; } } }
  function clear(sec = .6) { if (!lens.active) return; fade = sec > 0 ? 1 / sec : 1e4; tail = Math.max(.01, sec) + .1; if (sheetT < LENS.SHEET) sheetT = Math.max(sheetT, LENS.SHEET - sec); }

  function step(dt) {                                                       // десятки капель, без выделений памяти
    live = 0; for (let i = 0; i < N; i++) { const o = i * 4; if (p0[o + 2] <= 0) continue; age[i] += dt; if (age[i] < 0) { p0[o + 3] = 0; live++; continue; } p0[o + 3] = Math.min(1, age[i] * 14);
      const r = full0[i], big = r > .021; if (fade > 0) { full0[i] = Math.max(0, full0[i] - dt * fade * .04); }
      if (big) { const stick = Math.sin(age[i] * 5 + p1[i * 2 + 1] * 40) * .5 + .5; vy[i] += ((.05 + r * 9) * stick * stick - vy[i]) * Math.min(1, dt * 7); p0[o + 1] += vy[i] * dt; p0[o] += Math.sin(p0[o + 1] * 34 + p1[i * 2 + 1] * 20) * vy[i] * dt * .10; full0[i] -= vy[i] * dt * .010; filmT = Math.max(filmT, 1.6);
        for (let j = 0; j < N; j++) { const q = j * 4; if (j === i || p0[q + 2] <= 0 || full0[j] >= r) continue; const dx = (p0[q] - p0[o]) * 2.164, dy = p0[q + 1] - p0[o + 1], s = r * .9 + full0[j] * .6; if (dx * dx + dy * dy < s * s) { full0[i] = Math.min(.05, Math.cbrt(r * r * r + full0[j] ** 3)); p0[q + 2] = 0; } } }
      else if (age[i] > life[i]) full0[i] -= dt * .02;
      p1[i * 2] = 1 + Math.min(1.1, vy[i] * 3.2); const tr = age[i] < .35 ? 1 + .22 * Math.sin(age[i] * 48) * Math.exp(-age[i] * 11) : 1; p0[o + 2] = full0[i] < .0035 || p0[o + 1] > 1.08 ? 0 : full0[i] * tr; live++; }
  }
  const save = { rt: null, ac: true, alpha: 0, tone: 0 }, col = new THREE.Color();
  const pass = (scene, target, clr) => { renderer.setRenderTarget(target); if (clr) renderer.clear(true, false, false); renderer.render(scene, cam); };
  function update(dt) {
    if (!lens.active) return; t += dt; if (t > 500) t -= 500; step(dt); const u = mState.uniforms, had = sheetT < LENS.SHEET; sheetT += dt; if (had && sheetT >= LENS.SHEET) drops(9 * sheetK); filmT -= dt; inkT += dt;
    save.rt = renderer.getRenderTarget(); save.ac = renderer.autoClear; renderer.getClearColor(col); save.alpha = renderer.getClearAlpha(); const xr = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false; renderer.autoClear = false; renderer.setClearColor(0, 0);
    a0.needsUpdate = a1.needsUpdate = true; full.material = mState; let k = 0;
    do { u.uPrev.value = A.texture; u.uDt.value = k ? 0 : dt; u.uT.value = t; u.uFirst.value = first ? 1 : 0; first = false; u.uFade.value = k ? 0 : fade * dt; const g0 = Math.min(1, inkT / .22); u.uInk.value = !k && inkT < .30 && hasInk ? inkK * (1 - (1 - g0) ** 3) : 0; u.uInkSeed.value = inkSeed;
      if (k < nWipe) { const q = wipes[k]; u.uWipe.value.set(q[0], q[1], q[2], q[3]); u.uWipeW.value = q[4]; } else u.uWipeW.value = 0; pass(sFull, B, false); const s = A; A = B; B = s; k++; } while (k < nWipe); nWipe = 0;
    if (live) { mDrop.uniforms.uTrail.value = 1; pass(sDrop, A, false); mDrop.uniforms.uTrail.value = 0; } pass(sDrop, D, true);
    full.material = mOut; const m = mOut.uniforms; m.uState.value = A.texture; m.uSheet.value = sheetT < LENS.SHEET ? sheetK * (1 - Math.pow(sheetT / LENS.SHEET, 3)) : 0; m.uSheetT.value = sheetT / LENS.SHEET; m.uT.value = t; pass(sFull, O, false);
    renderer.setRenderTarget(save.rt); renderer.autoClear = save.ac; renderer.setClearColor(col, save.alpha); renderer.shadowMap.autoUpdate = xr;
    if (fade > 0) { tail -= dt; if (tail <= 0) { fade = 0; hasInk = false; first = true; filmT = 0; for (let i = 0; i < N; i++) p0[i * 4 + 2] = 0; live = 0; } }
    if (!live && !hasInk && sheetT >= LENS.SHEET && filmT <= 0) { lens.active = false; first = true; }
  }
  function warm() { const a = lens.active; lens.active = true; update(1e-4); lens.active = a; first = !a; }
  return lens;
}
