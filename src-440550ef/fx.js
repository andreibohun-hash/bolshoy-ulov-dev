/* Эффекты: брызги, капли, пена, слизь, чернила, водяная пыль.
   Пять пулов, у каждого один вызов отрисовки: капли · воронки · пятна (пена, лужи) · пыль · нитки.
   CPU пишет частицу один раз — при рождении; дальше всё считает вершинный шейдер от (uT − рождение).
   Полупрозрачное — в предумноженной альфе: одним режимом получаются и вода, и чёрные чернила, и свечение.

   fx.update(dt, cam)                                  раз в кадр (dt игровой: замедление работает само)
   fx.splash(pos, power, { dir, tint })                pos — точка НА ВОДЕ; power 0.2 креветка … 1 акула … 3 великан; dir — куда летела тварь (Vector3)
   fx.slap(pos, normal, w)                             w 0…2 — вес (SPECIES.w) или сила; normal можно null (палуба)
   fx.slime(a, b, { w, tint, sec })                    a, b — ЖИВЫЕ Vector3 (перчатка и тварь): fx читает их каждый кадр, пока нитка не порвётся
   fx.ink(pos, dir) · fx.puff(pos, dir) · fx.foam(pos, r) · fx.stars(pos, color, n) · fx.drip(pos, rate) — звать каждый кадр, rate капель/с
   fx.spray(pos, dir, n, spread) · fx.wave(side, k)    рваный гребень и стена капель через борт: один вызов в начале волны, длится ~2 с
   fx.netThud(pos, k)  (он же fx.thud, fx.net_thud)    сеть ударилась о палубу; k 1 — большой улов, .4 — подъём внутри рейса
   fx.setLight({ sky, horizon, sun, lamp, sunDir, glow, lamps })   цвета — что угодно для THREE.Color; glow 0…1 — брызги светятся бирюзой; tank — цвет подсвеченной воды бака; lamps — [{ pos, aim, power }] до 4; можно { weather: 'storm' }
   fx.setWeather(name)                                 готовые наборы света: storm | clear | night | ice | sunset
   fx.warm(cam) · fx.reset() · fx.stats                прогрев, всё погасить, живых частиц */
import * as THREE from 'three';
import { BINS, DECK } from './cfg.js';

export const FX = {
  DROPS: 4096, CROWNS: 14, DECALS: 72, MISTS: 96, THREADS: 18,  // размеры пулов
  G: 9.8,                  // тяжесть для капель, м/с²
  SHUTTER: 1 / 55,         // выдержка: насколько капля вытянута по скорости, с
  WALL: .07,               // толщина стенки бака: пена и воронка не вылезают за стекло
  DENSITY: 1,              // множитель числа капель (слабый телефон — .6)
};
export const FX_LIGHT = {
  storm:  { sky: '#4f6672', horizon: '#d8853f', sun: '#ff9a55', lamp: '#ffd9a0', sunDir: [.35, .22, -1], glow: 0 },
  clear:  { sky: '#6fb4d8', horizon: '#dff3f2', sun: '#fff0cc', lamp: '#40382c', sunDir: [.5, .7, -.6], glow: 0 },
  night:  { sky: '#101c30', horizon: '#1d3a4c', sun: '#5f86b8', lamp: '#ffd29a', sunDir: [-.4, .6, -.8], glow: 1 },
  ice:    { sky: '#8aa6b8', horizon: '#d8e4e8', sun: '#ffe9d0', lamp: '#8a7a60', sunDir: [.6, .25, -.8], glow: 0 },
  sunset: { sky: '#5b5570', horizon: '#ff9a55', sun: '#ff8a48', lamp: '#ffcf94', sunDir: [.1, .14, -1], glow: 0 },
};

/* ───────── Общая шумовая карта 128²: R — мягкий шум, G — ячейки, B — другой мягкий, A — кружево (перегородки между ячейками). Бесшовная. */
let NOISE = null;
export function noiseTexture() {
  if (NOISE) return NOISE;
  const N = 128, d = new Uint8Array(N * N * 4);
  let s = 77; const rnd = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const grid = (n) => { const g = new Float32Array(n * n); for (let i = 0; i < g.length; i++) g[i] = rnd(); return (x, y) => { x *= n; y *= n; const a = Math.floor(x), b = Math.floor(y); let u = x - a, v = y - b; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); const q = (i, j) => g[(i % n) + (j % n) * n]; return (q(a, b) * (1 - u) + q(a + 1, b) * u) * (1 - v) + (q(a, b + 1) * (1 - u) + q(a + 1, b + 1) * u) * v; }; };
  const fbm = () => { const o = [grid(4), grid(8), grid(16), grid(32)]; return (x, y) => o[0](x, y) * .46 + o[1](x, y) * .28 + o[2](x, y) * .16 + o[3](x, y) * .10; };
  const cells = (n) => { const px = new Float32Array(n * n), py = new Float32Array(n * n); for (let i = 0; i < n * n; i++) { px[i] = rnd(); py[i] = rnd(); }
    return (x, y, out) => { x *= n; y *= n; const a = Math.floor(x), b = Math.floor(y); let f1 = 9, f2 = 9; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const k = ((a + i + n) % n) + ((b + j + n) % n) * n, dx = a + i + px[k] - x, dy = b + j + py[k] - y, q = Math.sqrt(dx * dx + dy * dy); if (q < f1) { f2 = f1; f1 = q; } else if (q < f2) f2 = q; } out[0] = f1; out[1] = f2 - f1; }; };
  const a = fbm(), b = fbm(), c1 = cells(7), c2 = cells(15), o = [0, 0], p = [0, 0];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, i = (x + y * N) * 4, wx = (a(u, v) - .5) * .10, wy = (b(u, v) - .5) * .10, U = (u + wx + 1) % 1, V = (v + wy + 1) % 1;
    c1(U, V, o); c2(U, V, p);
    d[i] = Math.max(0, Math.min(255, (a(u, v) - .5) * 1.7 * 255 + 128)); d[i + 1] = Math.min(255, (o[0] * .7 + p[0] * .3) * 255);
    d[i + 2] = Math.max(0, Math.min(255, (b(u, v) - .5) * 1.7 * 255 + 128)); d[i + 3] = Math.min(255, Math.min(o[1] * 1.5, p[1] * 2.1 + .1) * 255);
  }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return NOISE = t;
}

/* ───────── Свет: небо, горизонт, солнце, ближайший прожектор — одной функцией, без карт окружения */
const LIGHT = /* glsl */`
uniform float uT, uGlow, uPx; uniform vec3 uSky, uHor, uSun, uLamp, uDeep, uAmb, uUpV, uSunV, uTank, uLampW; uniform sampler2D uNoise; uniform vec4 uLampP[4]; uniform vec3 uLampD[4];
const vec3 GLOW = vec3(.05, .95, .82);
vec3 skyAt(vec3 d) { float y = dot(d, uUpV), s = max(dot(d, uSunV), 0.); vec3 hz = mix(uSky * 1.25, uHor, .2 + .8 * smoothstep(-.1, .9, dot(d, uSunV))), c = mix(uDeep, hz, smoothstep(-.30, .06, y)); c = mix(c, uSky, smoothstep(.04, .45, y)); return c + uSun * (s * s * s * .30 + pow(s, 40.) * 1.6); }
`;
/* Ближайший прожектор для частицы: направление (в системе камеры) и сила — считается в вершине */
const LAMP_V = /* glsl */`
vec4 lampAt(vec3 w) { vec3 dir = vec3(0., 1., 0.); float k = 0.; for (int i = 0; i < 4; i++) { vec3 q = uLampP[i].xyz - w; float l = length(q); q /= l; float cone = smoothstep(.55, .93, dot(-q, uLampD[i])); float a = uLampP[i].w * (.25 + .75 * cone) / (1. + l * l * .035); if (a > k) { k = a; dir = q; } } return vec4((viewMatrix * vec4(dir, 0.)).xyz, k); }
`;
const OUT = `
#include <tonemapping_fragment>
#include <colorspace_fragment>
`;
/* Предумноженный вывод: тон-маппинг применяется к «цвету под альфой», свечение (альфа 0) остаётся добавкой */
const emitOut = `gl_FragColor = vec4(col / max(alpha, .25), 1.); ${OUT}
  gl_FragColor = vec4(gl_FragColor.rgb * max(alpha, .25), alpha);`;

/* ───────── Капли ───────── */
const DROP_V = /* glsl */`
${LIGHT} ${LAMP_V}
attribute vec4 a0, a1, a2, a3;               // место+рождение · скорость+жизнь · размер, вид, тяжесть, вязкость · оттенок+миг касания
varying vec3 vQ, vPosV, vTint, vAx; varying vec4 vLp; varying vec4 vK; varying vec2 vSd;
void main() {
  float t = uT - a0.w, hit = a3.w, life = a1.w; vTint = a3.rgb; vAx = vec3(0., 1., 0.); vSd = vec2(1., 0.);
  float seed = fract(float(gl_InstanceID) * .61803), kind = floor(a2.y), aer = fract(a2.y) * 1.02;
  if (t < 0. || t > min(life, hit + .20)) { gl_Position = vec4(2., 2., 2., 1.); vQ = vec3(0.); vPosV = vec3(0.); vLp = vec4(0.); vK = vec4(0.); return; }
  float tm = min(t, hit), k = a2.w, e = exp(-k * tm), q = (1. - e) / k;
  vec3 g = vec3(0., -a2.z, 0.), w = a0.xyz + a1.xyz * q + g * ((tm - q) / k), v = a1.xyz * e + g * q;
  float r = a2.x; vec4 c;
  if (t > hit) {                              // коснулась: крошечное колечко на воде или палубе
    float s = (t - hit) / .20; float R = w.y < .15 ? r * (1.5 + 2.2 * sqrt(s)) : r * (1.6 + 5.5 * sqrt(s)); w += vec3(position.x * R, .008, position.y * R);
    c = viewMatrix * vec4(w, 1.); vQ = vec3(position.xy, w.y < .15 ? -2. : -1.); vK = vec4(kind, aer, s, seed);
  } else {
    if (kind < 1.5) r *= 1. + .18 * sin(t * (26. + 30. * seed) + seed * 40.);           // капля дрожит
    r *= 1. - smoothstep(.7, 1., t / life) * .6;
    c = viewMatrix * vec4(w, 1.); vec3 vv = (viewMatrix * vec4(v, 0.)).xyz; float z = max(-c.z, .05);
    vec2 s = vv.xy + c.xy / z * vv.z; float sp = length(s), px = z * uPx; float rr = max(r, px * .85);  // не тоньше ~1,7 пикселя, иначе мерцает
    vec2 ax = sp > .05 ? s / sp : vec2(0., 1.); if (kind > 1.5 && kind < 2.5) { ax = vec2(0., 1.); sp = 0.; }
    float L = 1. + min(sp * ${FX.SHUTTER.toFixed(5)} * .5 / rr, 7.);
    vec2 sd = vec2(ax.y, -ax.x); c.xy += (sd * position.x + ax * position.y * L) * rr; vAx = vec3(ax, L); vSd = sd;
    float near = smoothstep(.10, .34, z);     // у самого глаза не закрывать кадр
    vQ = vec3(position.x, position.y * L, L); vK = vec4(kind, aer, near * min(1., r / rr * r / rr + .12), seed);
    if (kind > 1.5 && kind < 2.5) vK.y = t / life;
  }
  vPosV = c.xyz; vLp = lampAt(w); gl_Position = projectionMatrix * c;
  vK.y = kind < .5 ? min(vK.y + .0 , 1.) : vK.y;
  vTint = a3.rgb; vLp.w *= 1.; if (uGlow > 0. && kind < .5) vTint *= 1. ; vAx.z = t;
}`;
const DROP_F = /* glsl */`
${LIGHT}
varying vec3 vQ, vPosV, vTint, vAx; varying vec4 vLp; varying vec4 vK; varying vec2 vSd;
void main() {
  float kind = vK.x, aer = vK.y; vec3 col; float alpha;
  if (vQ.z < -.5) {                                                                    // касание: колечко на воде, клякса на палубе
    float s = vK.z, d = length(vQ.xy); if (d > 1.) discard;
    if (vQ.z < -1.5 && kind < .5) { float an = atan(vQ.y, vQ.x), b = d * (1.15 + .16 * sin(an * 2. + vK.w * 60.) + .09 * sin(an * 3. + vK.w * 23.)); float m = smoothstep(1., .72, b), e = m * smoothstep(.2, .9, b) * (.4 + .6 * smoothstep(-.6, .9, sin(an + vK.w * 9.))); alpha = m * .34 * (1. - s); col = (uAmb * .8 + uLampW * vLp.w * .7) * e * (1. - s) * .30; ${emitOut} return; }
    float ring = smoothstep(.55, .82, d) * smoothstep(1., .86, d); alpha = ring * (1. - s) * .55;
    col = (kind < .5 || kind > 2.5) ? (uAmb * .9 + uLamp * vLp.w * .5) * alpha + GLOW * uGlow * alpha * .8 : vTint * alpha;
    if (kind > .5 && kind < 1.5) { alpha = (1. - smoothstep(.6, 1., d)) * .8 * (1. - s); col = vTint * alpha; }
    ${emitOut} return;
  }
  if (kind > 1.5 && kind < 2.5) {                                                       // золотой отблеск: мягкая точка с двумя тонкими лучами
    vec2 q = vQ.xy; float d = length(q), c = max(0., 1. - d); float ray = max(0., 1. - abs(q.x) * 14.) * c * c + max(0., 1. - abs(q.y) * 14.) * c * c * .7;
    float tw = sin(vK.y * 3.14159); float k = (exp(-d * d * 34.) * 1.4 + ray * .8) * tw * tw; col = vTint * k; alpha = 0.; ${emitOut} return;
  }
  float L = vQ.z, core = L - 1., y = clamp(vQ.y, -core, core), f = core > .01 ? (y + core) / (2. * core) : 1.;
  float rr = mix(1., mix(.30, 1., pow(f, .7)) * (1. + .16 * sin(vQ.y * 2.6 + vK.w * 30.) * .55 * min(core, 1.)), min(core * 1.4, 1.)) * .92;
  vec2 n2 = vec2(vQ.x, vQ.y - y) / rr; float d = length(n2), aa = fwidth(d) + .001, cov = 1. - smoothstep(1. - aa, 1. + aa * .5, d); if (cov < .01) discard;
  d = min(d, .995); float nz = sqrt(1. - d * d); vec3 n = normalize(vec3(vSd * n2.x + vec2(-vSd.y, vSd.x) * n2.y, nz)); vec3 I = normalize(vPosV);
  float F = .03 + .97 * pow(1. - nz, 4.); vec3 R = reflect(I, n), T = normalize(I - vec3(n.xy, 0.) * 1.15);   // капля — линза: небо в ней перевёрнуто
  vec3 H = normalize(vLp.xyz - I), Hs = normalize(uSunV - I);
  float sp = pow(max(dot(n, H), 0.), 90.) * vLp.w * 5., back = pow(max(dot(T, vLp.xyz), 0.), 5.) * vLp.w;     // блик и свет насквозь
  vec3 lit = uLamp * (sp + back * .9) + uSun * (pow(max(dot(n, Hs), 0.), 120.) * 2.5);
  if (kind > .5 && kind < 1.5) { col = vTint * (.4 + uAmb * .6) + skyAt(R) * F * .5 + lit * .35; alpha = cov * vK.z; col *= alpha; ${emitOut} return; }
  vec3 water = skyAt(T) * vTint * (1. - F) + skyAt(R) * F + lit;
  vec3 white = (uAmb * (.75 + .35 * dot(n, uUpV)) + uLampW * vLp.w * (.45 + .55 * max(dot(n, vLp.xyz), 0.)) + uSun * .18) * mix(vec3(1.), vTint, .4);
  col = mix(water, white, aer); alpha = cov * vK.z * mix(mix(.34, .95, F), .88, aer);
  col = col * alpha + lit * cov * vK.z * .55; col += GLOW * uGlow * cov * vK.z * (.25 + nz * .6) * exp(-vAx.z * 2.4);
  ${emitOut}
}`;

/* ───────── Воронка: тонкая стенка воды, рваный край вытягивается пальцами, потом стенка рвётся в кружево ───────── */
const CROWN_V = /* glsl */`
${LIGHT} ${LAMP_V}
attribute vec4 c0, c1, c2, c3, c4;           // место+рождение · R0 R1 H T · наклон xz, сид, развал · границы бака · оттенок+пенность
varying vec4 vC; varying vec3 vN, vPosV, vTint; varying vec4 vLp; varying float vA, vTk, vBig;
void main() {
  vTk = c3.z < 50. ? 1. : 0.; vBig = 0.; float T = c1.w, t = (uT - c0.w) / T; vTint = c4.rgb; vA = c4.w;
  if (t < 0. || t > 1.) { gl_Position = vec4(2., 2., 2., 1.); vC = vec4(0.); vN = vec3(0.); vPosV = vec3(0.); vLp = vec4(0.); return; }
  float u = position.x, v = position.y, an = u * 6.2831853, fr = max(1., floor(c1.y / .55 + .5)), lod = fr > 1.5 ? 2.6 : 1.; vec2 rd = vec2(cos(an), sin(an));
  float n1 = textureLod(uNoise, vec2(u * fr, c2.z), lod).r, n2 = textureLod(uNoise, vec2(u * (fr + 2.), c2.z + .37), lod).b, n3 = textureLod(uNoise, vec2(u * (fr + 1.), c2.z + .71 + v * .1), lod).r;
  float up = t < .42 ? 1. - pow(1. - t / .42, 2.) : 1. - pow((t - .42) / .58, 2.) * .95;
  float ln = length(c2.xy), lean = dot(rd, c2.xy);
  float spike = pow(smoothstep(.38, .95, n2), 1.4) * (.30 + t * .55);
  float h = c1.z * up * (.45 + .75 * n1 + lean * .45), y = h * (v + spike * v * v * v * .8 - pow(v, 5.) * t * t * .55);   // губа края заваливается наружу
 
  float r = mix(c1.x, c1.y, 1. - pow(1. - t, 2.2)) * (.86 + .28 * n3) + c2.w * c1.z * (pow(v, 1.7) * (.35 + .65 * t) + pow(v, 5.) * t * .5) * (.7 + .6 * n1);
  vec3 w = c0.xyz + vec3(rd.x * r + c2.x * y * .55, y, rd.y * r + c2.y * y * .55);
  float in_ = step(w.y, ${(BINS[0].top + .02).toFixed(2)}); w.xz = mix(w.xz, clamp(w.xz, c3.xy - c3.zw, c3.xy + c3.zw), in_);   // стенка бьётся о стекло
  vec3 n = normalize(vec3(rd.x, -c2.w * v * 1.1 * (.4 + t), rd.y));
  vec4 c = viewMatrix * vec4(w, 1.); vPosV = c.xyz; vN = (viewMatrix * vec4(n, 0.)).xyz; vC = vec4(u * fr, v, t, c2.z); vBig = clamp((fr - 1.) * .3, 0., 1.); vLp = lampAt(w); gl_Position = projectionMatrix * c;
}`;
const CROWN_F = /* glsl */`
${LIGHT}
varying vec4 vC; varying vec3 vN, vPosV, vTint; varying vec4 vLp; varying float vA, vTk, vBig;
void main() {
  float u = vC.x, v = vC.y, t = vC.z; vec4 a = texture2D(uNoise, vec2(u * 4., v * .55 - t * .35 + vC.w)), b = texture2D(uNoise, vec2(u * 9., v * .8 - t * .5 + vC.w * 3.));
  float lace = a.a * .65 + b.a * .35;                                          // перегородки держатся дольше, плёнка между ними лопается
  float hole = max(smoothstep(.18, 1., t) * (.35 + .9 * v), vBig * (.18 + .55 * v + t * .5)), film = 1. - smoothstep(0., .16, hole * 1.15 - (1. - lace)); if (film < .02) discard;
  vec3 I = normalize(vPosV), n = normalize(vN); if (dot(n, I) > 0.) n = -n;
  n = normalize(n + vec3(a.r - .5, a.b - .5, 0.) * 1.5 + vec3(b.r - .5, b.b - .5, 0.) * .9);
  float ndv = max(dot(n, -I), 0.), F = .04 + .96 * pow(1. - ndv, 3.5); vec3 R = reflect(I, n), T = normalize(I - n * .35);
  vec3 H = normalize(vLp.xyz - I), Hs = normalize(uSunV - I);
  float back = pow(max(dot(T, vLp.xyz), 0.), 3.) * vLp.w; vec3 lit = uLamp * (pow(max(dot(n, H), 0.), 60.) * vLp.w * 4. + back * .8) + uSun * pow(max(dot(n, Hs), 0.), 80.) * 2.;
  float rim = smoothstep(.72, 1., v) , edge = smoothstep(.55, .0, film) + rim * .7, foam = clamp(vA * (.35 + .65 * (1. - v)) * (.15 + 1.7 * smoothstep(.38, .78, a.b * .6 + b.r * .4)) + edge * .40, 0., .92);
  vec3 water = skyAt(T) * vTint * .55 * (1. - F) + skyAt(R) * F, white = uAmb * .95 + uLampW * vLp.w * .75 + uSun * .10;
  water += uTank * vTk * (.55 - .3 * v) * (1. - F); white += uTank * vTk * .35 * (1. - v);
  float al = film * (1. - smoothstep(.72, 1., t)) * smoothstep(0., .05, v + .02), alpha = al * mix(.16 + .74 * F, .80, foam);
  vec3 col = mix(water, white, foam) * alpha + lit * al * .55 + GLOW * uGlow * al * (.10 + foam * .55 + .5 * smoothstep(.45, .8, a.r) * foam);
  ${emitOut}
}`;

/* ───────── Пятна: пена на воде, лужа, кружево пены, вал воды по палубе, чернильная лужа ───────── */
const DECAL_V = /* glsl */`
${LIGHT} ${LAMP_V}
attribute vec4 d0, d1, d2, d3, d4;           // место+рождение · размер, жизнь, вид, сид · нормаль+поворот · границы · оттенок+сила
varying vec4 vP, vClip; varying vec3 vW, vPosV, vTint; varying vec4 vLp; varying vec2 vSd; varying vec3 vNv;
void main() {
  float t = (uT - d0.w) / d1.y; vTint = d4.rgb; vClip = d3; vSd = vec2(d1.w, d4.w);
  if (t < 0. || t > 1.) { gl_Position = vec4(2., 2., 2., 1.); vP = vec4(0.); vW = vec3(0.); vPosV = vec3(0.); vLp = vec4(0.); vNv = vec3(0.); return; }
  vec3 n = d2.xyz, tx = normalize(abs(n.x) > .9 ? cross(n, vec3(0., 0., 1.)) : cross(vec3(0., 0., 1.), n)), tz = cross(n, tx); float c = cos(d2.w), s = sin(d2.w);
  vec2 q = position.xy, r = vec2(q.x * c - q.y * s, q.x * s + q.y * c); vec3 w = d0.xyz + (tx * r.x + tz * r.y) * d1.x + n * .009;
  vP = vec4(q, t, d1.z); vW = w; vec4 e = viewMatrix * vec4(w, 1.); vPosV = e.xyz; vNv = (viewMatrix * vec4(n, 0.)).xyz; vLp = lampAt(w); gl_Position = projectionMatrix * e;
}`;
const DECAL_F = /* glsl */`
${LIGHT}
varying vec4 vP, vClip; varying vec3 vW, vPosV, vTint; varying vec4 vLp; varying vec2 vSd; varying vec3 vNv;
void main() {
  vec2 q = vP.xy; float t = vP.z, kind = vP.w, r = length(q); if (r > 1.) discard;
  vec2 cl = abs(vW.xz - vClip.xy); if (cl.x > vClip.z || cl.y > vClip.w) discard;
  vec2 uv = vW.xz * 1.35 + vSd.x * 7.; vec4 a = texture2D(uNoise, uv), b = texture2D(uNoise, uv * 2.7 + .31);
  float lace = a.a * .6 + b.a * .4, k = vSd.y; vec3 I = normalize(vPosV), white = (uAmb * .9 + uLampW * vLp.w * .75 + uSun * .08) * vTint, col = vec3(0.); float alpha = 0.;
  if (kind < .5 || (kind > 2.5 && kind < 3.5)) {                               // кольцо пены бежит наружу, за ним остаётся тающее кружево и рябь
    float R = kind < .5 ? .16 + .78 * pow(t, .42) : .10 + .86 * pow(t, .62), w = mix(.20, .10, t), n = (a.r - .5) * .16;
    float band = smoothstep(R + .03 + n, R - .02 + n, r) * smoothstep(R - w * 2.2 + n, R - w * .2 + n, r), in_ = smoothstep(R + n, R - .12 + n, r) * (1. - t);
    float thr = kind < .5 ? mix(.86, .12, smoothstep(.0, .9, t)) : mix(.95, .10, smoothstep(.0, .55, t)); float f = band * smoothstep(thr + .22, thr - .06, lace) + in_ * smoothstep(thr * .62 + .05, thr * .62 - .16, lace) * .85;
    float rp = sin((r - R) * 46.) * exp(-abs(r - R) * 7.) * (1. - t); vec3 n3 = normalize(vNv + (viewMatrix * vec4(q.x, 0., q.y, 0.)).xyz * rp * .5 / max(r, .1));
    float F = .03 + .97 * pow(1. - max(dot(n3, -I), 0.), 4.), sp = pow(max(dot(n3, normalize(vLp.xyz - I)), 0.), 80.) * vLp.w * 2.;
    float fade = 1. - smoothstep(.55, 1., t); alpha = clamp(f * .92 * k, 0., 1.) * fade; float ra = abs(rp) * .5 * fade;
    col = white * (.62 + .55 * b.r) * alpha + (skyAt(reflect(I, n3)) * F + uLamp * sp) * ra * (1. - alpha) + GLOW * uGlow * (alpha * 1.1 + ra * .4) * (1. - t); alpha = max(alpha, ra * F * .6);
  } else if (kind < 1.5 || kind > 3.5) {                                       // лужа / чернила: рваное пятно с зеркальцем
    float an = atan(q.y, q.x), fin = textureLod(uNoise, vec2(an / 6.2831853 * 2., vSd.x), 2.6).r; float g = 1. - pow(1. - min(t * 14., 1.), 3.);
    float fin2 = textureLod(uNoise, vec2(an / 6.2831853 * 3., vSd.x + .3), 2.6).b; float s = (.42 + .34 * fin + .28 * fin2 * fin2 * fin2 + (a.r - .5) * .22) * g - r; float m = smoothstep(0., .07, s), fade = (1. - smoothstep(.45, 1., t)); if (m < .01) discard;
    float bead = 1. - smoothstep(.0, .12, s); vec3 n3 = normalize(vNv + (viewMatrix * vec4((a.r - .5) * .22 + q.x * bead * .5, 0., (a.b - .5) * .22 + q.y * bead * .5, 0.)).xyz);
    float F = .05 + .95 * pow(1. - max(dot(n3, -I), 0.), 4.), sp = pow(max(dot(n3, normalize(vLp.xyz - I)), 0.), 90.) * vLp.w * 1.1;
    float dark = kind < 1.5 ? .34 : .94; alpha = m * fade * dark * k; col = (kind < 1.5 ? vec3(0.) : vTint) * alpha + (skyAt(reflect(I, n3)) * F * (kind < 1.5 ? .8 : .22) + uLamp * sp) * m * fade * k; col += kind < 1.5 ? GLOW * uGlow * m * bead * exp(-t * 9.) * .7 : vec3(0.);
  } else {                                                                     // пятно пены: кружево, которое тает от середины
    float s = 1. - r + (a.r - .5) * .7, thr = mix(.62, .05, smoothstep(.0, 1., t)); alpha = smoothstep(.05, .75, s) * smoothstep(thr + .20, thr - .14, lace) * .80 * k * smoothstep(0., .14, t) * (1. - smoothstep(.8, 1., t));
    alpha = clamp(alpha, 0., 1.); col = white * alpha + GLOW * uGlow * alpha * exp(-t * 4.);
  }
  if (alpha < .004 && dot(col, vec3(1.)) < .004) discard;
  ${emitOut}
}`;

/* ───────── Водяная пыль и чернильный дым: мало крупных мягких клубов, край съедает шум ───────── */
const MIST_V = /* glsl */`
${LIGHT} ${LAMP_V}
attribute vec4 m0, m1, m2, m3;               // место+рождение · скорость+жизнь · размер от/до, сид, тяжесть · оттенок+плотность
varying vec4 vM; varying vec3 vCol; varying float vY; varying vec2 vR;
void main() {
  float t = uT - m0.w, l = t / m1.w; if (t < 0. || l > 1.) { gl_Position = vec4(2., 2., 2., 1.); vM = vec4(0.); vCol = vec3(0.); vY = 0.; vR = vec2(0.); return; }
  float k = 2.6, q = (1. - exp(-k * t)) / k; vec3 w = m0.xyz + m1.xyz * q - vec3(0., m2.w, 0.) * t * t * .5; float R = mix(m2.x, m2.y, 1. - pow(1. - l, 2.4));
  float an = m2.z * 6.28 + (m2.z - .5) * t * 1.4, s = sin(an), c = cos(an); vec4 e = viewMatrix * vec4(w, 1.); vec2 p = position.xy; e.xy += vec2(p.x * c - p.y * s, p.x * s + p.y * c) * R;
  vec4 lp = lampAt(w); float fwd = .5 + .5 * pow(max(dot(normalize(e.xyz), lp.xyz), 0.), 2.) * 3.;
  vCol = m3.rgb * (uAmb * .8 + uSun * .06 + uLampW * lp.w * fwd * .9) + m3.rgb * GLOW * uGlow * .5 * (1. - l);
  float a = m3.a * smoothstep(0., .10, l) * pow(1. - l, 1.5) * smoothstep(.25, 1.1, -e.z);
  vM = vec4(p, m2.z, a); vY = w.y + (dot(vec4(e.xyz - (viewMatrix * vec4(w, 1.)).xyz, 0.), vec4(uUpV, 0.))); vR = vec2(R, l); gl_Position = projectionMatrix * e;
}`;
const MIST_F = /* glsl */`
${LIGHT}
varying vec4 vM; varying vec3 vCol; varying float vY; varying vec2 vR;
void main() {
  float d = dot(vM.xy, vM.xy); if (d > 1.) discard; vec4 n = texture2D(uNoise, vM.xy * .34 + vM.z * 5. + vR.y * .06), m = texture2D(uNoise, vM.xy * .9 - vM.z * 3. - vR.y * .1);
  float a = (1. - d); a = a * a * smoothstep(.12 + vR.y * .3, .85, n.r * .7 + m.b * .45) * vM.w * smoothstep(-.02, vR.x * .45, vY); if (a < .004) discard;
  vec3 col = vCol * a; float alpha = a; ${emitOut}
}`;

/* ───────── Слизь: лента, тонкая посередине, рвётся и втягивается ───────── */
const THREAD_V = /* glsl */`
${LIGHT} ${LAMP_V}
attribute vec4 s0, s1, s2, s3;               // начало+рождение · конец+миг разрыва (−1 — цела) · толщина, провис, сид, точка разрыва · оттенок+жизнь после разрыва
varying vec4 vS; varying vec3 vPosV, vTint; varying vec4 vLp; varying vec2 vAx;
vec3 at(float s, float sag, float cut) { vec3 p = mix(s0.xyz, s1.xyz, s); p.y -= min(sag, distance(s0.xyz, s1.xyz) * .3) * 4. * s * (1. - s); float wob = sin(uT * 23. + s * 9. + s2.z * 40.) * .006 * (1. - abs(s * 2. - 1.)) * min(1., distance(s0.xyz, s1.xyz) * 2.5); p.x += wob; p.z -= wob;
  if (cut > 0.) { float side = s < s2.w ? 0. : 1.; vec3 e = side < .5 ? s0.xyz : s1.xyz; float l = side < .5 ? s / s2.w : (1. - s) / (1. - s2.w); float pull = exp(-cut * 7.); vec3 d = p - e; p = e + d * mix(.22, 1., pull) ; p.y -= l * l * min(cut * cut * 5., .10 + length(d) * .4); } return p; }
void main() {
  float cut = s1.w < 0. ? 0. : uT - s1.w, s = position.x; vTint = s3.rgb;
  if (s0.w < 0. || cut > s3.w) { gl_Position = vec4(2., 2., 2., 1.); vS = vec4(0.); vPosV = vec3(0.); vLp = vec4(0.); vAx = vec2(0.); return; }
  float ss = cut > 0. ? (s < .5 ? s * 2. * s2.w * .999 : mix(s2.w * 1.001, 1., s * 2. - 1.)) : s;
  vec3 w = at(ss, s2.y, cut), w2 = at(ss + (ss > .5 ? -.02 : .02), s2.y, cut); vec4 c = viewMatrix * vec4(w, 1.); vec2 d = (viewMatrix * vec4(w2 - w, 0.)).xy * (ss > .5 ? -1. : 1.);
  vec2 ax = normalize(d + vec2(1e-5, 0.)), sd = vec2(ax.y, -ax.x); float m = abs(ss * 2. - 1.), len = distance(s0.xyz, s1.xyz);
  float th = s2.x * (.20 + .55 * pow(m, 9.) + .30 / (1. + len * 5.)) ; float bead = pow(max(0., sin(ss * 21. + s2.z * 9. + uT * 2.)), 10.) * .5; th *= 1. + bead * 1.6;
  if (cut > 0.) th = th * .7 + s2.x * .9 * exp(-pow((ss - s2.w) * 14., 2.)) * min(cut * 8., 1.) ;
  th = min(th, .004 + len * .10); float br = cut > 0. && s > .46 && s < .54 ? 0. : 1.; th = max(th, -c.z * uPx * .8); c.xy += sd * position.y * th;
  vPosV = c.xyz; vS = vec4(position.y, ss, cut / s3.w, br); vAx = sd; vLp = lampAt(w); gl_Position = projectionMatrix * c;
}`;
const THREAD_F = /* glsl */`
${LIGHT}
varying vec4 vS; varying vec3 vPosV, vTint; varying vec4 vLp; varying vec2 vAx;
void main() {
  if (vS.w < .5) discard; float x = vS.x, nz = sqrt(max(0., 1. - x * x)); vec3 n = normalize(vec3(vAx * x, nz + .05)), I = normalize(vPosV); float F = .05 + .95 * pow(1. - nz, 3.);
  vec3 lit = uLamp * pow(max(dot(n, normalize(vLp.xyz - I)), 0.), 50.) * vLp.w * 4.; vec3 body = vTint * (uAmb * .9 + uLamp * vLp.w * .5) ;
  float cov = smoothstep(1., .8, abs(x)) * (1. - smoothstep(.6, 1., vS.z)), alpha = cov * (.35 + .5 * F); vec3 col = (body * (1. - F) + skyAt(reflect(I, n)) * F) * alpha + lit * cov * .8; ${emitOut}
}`;

/* ───────── Кольцевой пул: одна запись на частицу, в видеопамять уходит только новое ───────── */
class Pool {
  constructor(geo, n, names, mat, order) {
    this.n = n; this.stride = names.length * 4; this.data = new Float32Array(n * this.stride); this.head = 0; this.from = -1; this.count = 0; this.until = -1; this.tOff = 3;
    const g = this.geo = new THREE.InstancedBufferGeometry(); g.index = geo.index; g.setAttribute('position', geo.attributes.position);
    this.buf = new THREE.InstancedInterleavedBuffer(this.data, this.stride, 1); this.buf.setUsage(THREE.DynamicDrawUsage);
    this.buf.onUpload(() => { this.count = 0; });                       // что не долетело до видеопамяти (кадр не рисовали) — уйдёт в следующий раз
    names.forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)));
    g.instanceCount = n; this.r = [{ start: 0, count: 0 }, { start: 0, count: 0 }];
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = order; this.mesh.visible = false; this.mesh.matrixAutoUpdate = false; this.kill();
  }
  kill() { for (let i = 0; i < this.n; i++) this.data[i * this.stride + 3] = -1e4; this.head = 0; this.from = 0; this.count = this.n; this.until = -1; }
  next(until) { const i = this.head; this.head = (i + 1) % this.n; if (this.count === 0) this.from = i; if (this.count < this.n) this.count++; if (until > this.until) this.until = until; return i * this.stride; }
  flush(now) {
    this.mesh.visible = now <= this.until; if (!this.count) return;
    const b = this.buf, S = this.stride, u = b.updateRanges; u.length = 0;
    const a = Math.min(this.count, this.n - this.from); this.r[0].start = this.from * S; this.r[0].count = a * S; u.push(this.r[0]);
    if (this.count > a) { this.r[1].start = 0; this.r[1].count = (this.count - a) * S; u.push(this.r[1]); }
    b.needsUpdate = true;
  }
}

const quad = () => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); return g; };
const grid = (nx, ny, y0 = 0) => { const p = [], ix = []; for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) p.push(i / nx, y0 + (1 - y0) * j / ny, 0); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = i + j * (nx + 1); ix.push(a, a + 1, a + nx + 2, a, a + nx + 2, a + nx + 1); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3)); g.setIndex(ix); return g; };

export function createFx({ scene, renderer }) {
  const C = (v) => new THREE.Color(v), V = (x, y, z) => new THREE.Vector3(x, y, z);
  const U = { uT: { value: 0 }, uGlow: { value: 0 }, uPx: { value: .001 }, uSky: { value: C(0) }, uHor: { value: C(0) }, uSun: { value: C(0) }, uLamp: { value: C(0) }, uDeep: { value: C(0) }, uTank: { value: C('#17a893') }, uLampW: { value: C(0) }, uAmb: { value: C(0) },
    uUpV: { value: V(0, 1, 0) }, uSunV: { value: V(0, 1, 0) }, uNoise: { value: noiseTexture() }, uLampP: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 6, 0, 0)) }, uLampD: { value: [0, 1, 2, 3].map(() => V(0, -1, 0)) } };
  const mat = (name, vertexShader, fragmentShader, side = THREE.DoubleSide) => new THREE.ShaderMaterial({ name, uniforms: U, vertexShader, fragmentShader, side, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
  const q = quad();
  const decals = new Pool(q, FX.DECALS, ['d0', 'd1', 'd2', 'd3', 'd4'], mat('fx-decal', DECAL_V, DECAL_F), 20);
  const crowns = new Pool(grid(96, 8), FX.CROWNS, ['c0', 'c1', 'c2', 'c3', 'c4'], mat('fx-crown', CROWN_V, CROWN_F), 21);
  const mists = new Pool(q, FX.MISTS, ['m0', 'm1', 'm2', 'm3'], mat('fx-mist', MIST_V, MIST_F), 22);
  const threads = new Pool(grid(28, 1, -1), FX.THREADS, ['s0', 's1', 's2', 's3'], mat('fx-thread', THREAD_V, THREAD_F), 23);
  const drops = new Pool(q, FX.DROPS, ['a0', 'a1', 'a2', 'a3'], mat('fx-drop', DROP_V, DROP_F), 24);
  const pools = [decals, crowns, mists, threads, drops];
  const root = new THREE.Group(); root.name = 'fx'; root.matrixAutoUpdate = false; for (const p of pools) root.add(p.mesh); scene.add(root);

  const R = Math.random, TAU = Math.PI * 2, sunDir = V(.3, .4, -1).normalize(), size = new THREE.Vector2();
  const WATER = [.84, .97, 1], INK = [.020, .013, .040], SLIME = [.78, .92, .82], tint = [1, 1, 1]; let now = 0, lastDt = 1 / 60;
  const setTint = (t, d) => { if (!t) { tint[0] = d[0]; tint[1] = d[1]; tint[2] = d[2]; } else if (t.isColor) { tint[0] = t.r; tint[1] = t.g; tint[2] = t.b; } else { tmpC.set(t); tint[0] = tmpC.r; tint[1] = tmpC.g; tint[2] = tmpC.b; } }; const tmpC = C(0);

  /* Границы: внутри бака пена и стенка упираются в стекло, капли за бортом падают на палубу */
  const clip = { x: 0, z: 0, hx: 99, hz: 99, top: 0, on: false };
  function findClip(x, y, z) {
    clip.on = false; clip.x = clip.z = 0; clip.hx = clip.hz = 99; clip.top = 0; if (y < .15) return;
    for (const b of BINS) { if (b.kind !== 'tank') continue; const ax = Math.abs(b.dir[0]) > .5, hx = (ax ? b.d : b.w) / 2, hz = (ax ? b.w : b.d) / 2; if (Math.abs(x - b.at[0]) < hx && Math.abs(z - b.at[1]) < hz) { clip.on = true; clip.x = b.at[0]; clip.z = b.at[1]; clip.hx = hx - FX.WALL; clip.hz = hz - FX.WALL; clip.top = b.top; return; } }
  }
  /* Капля. floor — уровень, на который она падает (−99 — никуда). Миг касания считаем здесь один раз, дальше шейдер. */
  const fall = (y, vy, g, k, t) => { const e = 1 - Math.exp(-k * t); return y + vy * e / k - g * (t - e / k) / k; };
  function hitTime(y, vy, g, k, floor, max) { if (floor < -50 || fall(y, vy, g, k, max) > floor) return 99; let a = Math.max(0, vy > 0 ? vy / (g + k * vy) : 0), b = max; if (y < floor && vy <= 0) return 0; for (let i = 0; i < 9; i++) { const m = (a + b) / 2; if (fall(y, vy, g, k, m) > floor) a = m; else b = m; } return b; }
  function drop(x, y, z, vx, vy, vz, r, life, delay, kind, aer, g, k, floor) {
    let hit = hitTime(y, vy, g, k, floor, life);
    if (clip.on) { const hx = x + vx * (1 - Math.exp(-k * Math.min(hit, life))) / k, hz = z + vz * (1 - Math.exp(-k * Math.min(hit, life))) / k;
      if (Math.abs(hx - clip.x) > clip.hx || Math.abs(hz - clip.z) > clip.hz) {      // улетает за стенку: либо перелетела верх, либо осталась на стекле
        const dx = vx > 0 ? clip.x + clip.hx - x : clip.x - clip.hx - x, dz = vz > 0 ? clip.z + clip.hz - z : clip.z - clip.hz - z, s = Math.min(Math.abs(vx) > .01 ? dx / vx : 9, Math.abs(vz) > .01 ? dz / vz : 9);
        if (fall(y, vy, g, k, s) < clip.top + .03) { life = Math.max(.02, s); hit = 99; } else hit = hitTime(y, vy, g, k, 0, life = Math.max(life, 1.6)); } }
    const o = drops.next(now + delay + life + .2), d = drops.data;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = now + delay; d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz; d[o + 7] = life; d[o + 8] = r; if (kind === 0) aer *= Math.min(1, .0085 / r);   // белая — только мелочь, крупная капля прозрачна
    d[o + 9] = kind + Math.min(.97, aer); d[o + 10] = g; d[o + 11] = k; d[o + 12] = tint[0]; d[o + 13] = tint[1]; d[o + 14] = tint[2]; d[o + 15] = hit;
  }
  function crown(x, y, z, r0, r1, h, T, dx, dz, flare, aer, delay) {
    const o = crowns.next(now + delay + T), d = crowns.data; d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = now + delay; d[o + 4] = r0; d[o + 5] = r1; d[o + 6] = h; d[o + 7] = T; d[o + 8] = dx; d[o + 9] = dz; d[o + 10] = R(); d[o + 11] = flare;
    d[o + 12] = clip.x; d[o + 13] = clip.z; d[o + 14] = clip.hx; d[o + 15] = clip.hz; d[o + 16] = tint[0]; d[o + 17] = tint[1]; d[o + 18] = tint[2]; d[o + 19] = aer;
  }
  function decal(x, y, z, r, life, kind, k, delay, nx, ny, nz) {
    const o = decals.next(now + delay + life), d = decals.data; d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = now + delay; d[o + 4] = r; d[o + 5] = life; d[o + 6] = kind; d[o + 7] = R(); d[o + 8] = nx; d[o + 9] = ny; d[o + 10] = nz; d[o + 11] = R() * TAU;
    d[o + 12] = clip.x; d[o + 13] = clip.z; d[o + 14] = clip.hx; d[o + 15] = clip.hz; d[o + 16] = tint[0]; d[o + 17] = tint[1]; d[o + 18] = tint[2]; d[o + 19] = k;
  }
  function mist(x, y, z, vx, vy, vz, r0, r1, life, a, g, delay) {
    const o = mists.next(now + delay + life), d = mists.data; d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = now + delay; d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz; d[o + 7] = life; d[o + 8] = r0; d[o + 9] = r1; d[o + 10] = R(); d[o + 11] = g; d[o + 12] = tint[0]; d[o + 13] = tint[1]; d[o + 14] = tint[2]; d[o + 15] = a;
  }
  const many = (n) => Math.max(1, Math.round(n * FX.DENSITY)), small = () => { const a = R(); return a * a * a; };   // размеры: много мелких, мало крупных
  const NONE = {};

  function splash(pos, power = .5, opt = NONE) {
    const p = Math.max(.12, Math.min(3.5, power)), x = pos.x, y = pos.y, z = pos.z; setTint(opt.tint, WATER); findClip(x, y, z);
    let dx = 0, dz = 0; if (opt.dir) { const l = Math.hypot(opt.dir.x, opt.dir.y || 0, opt.dir.z) || 1; dx = opt.dir.x / l * .6; dz = opt.dir.z / l * .6; }
    const rad = .47 * Math.pow(p, .55), h = .66 * Math.pow(p, .55), T = .35 + .12 * p, up = 2.1 + 2.4 * Math.pow(p, .62), out = .65 + .80 * p, aer = Math.min(.68, .30 + p * .16);
    crown(x, y - .02, z, rad * .45, rad, h, T, dx, dz, .85, aer, 0);
    if (p > .45) crown(x, y - .02, z, rad * .25, rad * .58, h * 1.12, T * 1.10, dx * .6, dz * .6, .42, aer * .7, .035);
    // капли с рваного края: выходят лучами-пальцами, а не равномерным веером
    const n = many(38 + 92 * Math.pow(p, .8)), rays = 7 + Math.round(p * 5), ph = R() * TAU;
    for (let i = 0; i < n; i++) { const ray = (i % rays) / rays * TAU + ph, a = ray + (R() - .5) * (i % 3 ? .22 : 1.1), c = Math.cos(a), s = Math.sin(a), lean = 1 + (c * dx + s * dz) * 1.1, k = .55 + .6 * R(), r0 = rad * (.45 + .4 * R()), sz = (.0050 + .024 * small()) * (.75 + .45 * Math.sqrt(p));
      drop(x + c * r0, y + .03 + R() * h * .35, z + s * r0, c * out * (.5 + R()) * lean + dx * 1.2, up * k * lean, s * out * (.5 + R()) * lean + dz * 1.2, sz, 1.1 + R() * .5, R() * .07, 0, R() < .35 ? .75 : aer * .5 * R(), FX.G, .35 + .9 * (1 - Math.min(1, sz / .014)), y); }
    // обратная струйка из середины, когда воронка схлопнулась
    const j = many(5 + 9 * p); for (let i = 0; i < j; i++) { const f = i / j; drop(x + (R() - .5) * .05 * p + dx * .1, y, z + (R() - .5) * .05 * p + dz * .1, (R() - .5) * .25 + dx * .4, up * (.45 + .62 * f), (R() - .5) * .25 + dz * .4, (.030 - .017 * f) * (.6 + .45 * Math.sqrt(p)), 1.4, T * .55, 0, .15, FX.G, .25, y); }
    // мельчайшая пыль: быстро тормозится, висит
    const f = many(12 + 26 * p); for (let i = 0; i < f; i++) { const a = R() * TAU, s = R(); drop(x + Math.cos(a) * rad * s, y + .05 + R() * h * .6, z + Math.sin(a) * rad * s, Math.cos(a) * out * 1.7 * R() + dx, up * (.5 + .7 * R()), Math.sin(a) * out * 1.7 * R() + dz, .0022 + .002 * R(), .35 + .5 * R(), R() * .05, 0, .8, 3.5, 3.5, -99); }
    decal(x, y + .004, z, rad * 2.5, 1.25 + .5 * p, 0, .95, .02, 0, 1, 0);
    const m = p < .35 ? 1 : Math.round(1 + p * 2.2); for (let i = 0; i < m; i++) { const a = R() * TAU; mist(x + Math.cos(a) * rad * .4, y + h * (.3 + .3 * R()), z + Math.sin(a) * rad * .4, Math.cos(a) * out * .8 + dx, up * (.4 + .25 * R()), Math.sin(a) * out * .8 + dz, rad * .5, rad * (1.5 + .5 * R()), .55 + .25 * p, .20, 1.2, .02); }
  }
  function slap(pos, normal, w = 1) {
    const k = .55 + .45 * w, x = pos.x, y = pos.y, z = pos.z, nx = normal ? normal.x : 0, ny = normal ? normal.y : 1, nz = normal ? normal.z : 0; clip.on = false; findClip(0, 0, 0); setTint(null, WATER);
    const n = many(44 + 44 * k), ph = R() * TAU, fl = ny > .7 ? y : -99;
    for (let i = 0; i < n; i++) { const a = ph + (i % 7) / 7 * TAU + (R() - .5) * .5, c = Math.cos(a), s = Math.sin(a), v = (.9 + 2.9 * R()) * Math.sqrt(k), u = .45 + 1.7 * R() * R(); drop(x + c * .10 * k + nx * .02, y + .015, z + s * .10 * k + nz * .02, c * v + nx * u, u * ny + .25, s * v + nz * u, (.0060 + .021 * small()) * Math.sqrt(k), .8, R() * .02, 0, R() < .4 ? .8 : .1, FX.G, .8, fl); }
    crown(x, y, z, .10 * k, .24 * k, .15 * k, .17, 0, 0, 1.1, .10, 0);
    decal(x, y + .002, z, .50 * k * (.8 + .4 * R()), 5 + 2 * R(), 1, .9, .02, nx, ny, nz);
    mist(x, y + .05, z, 0, .5, 0, .10 * k, .42 * k, .32, .26, .6, 0);
  }
  let dripAcc = 0;
  function drip(pos, rate = 4) { dripAcc += rate * lastDt; if (dripAcc > 6) dripAcc = 6; clip.on = false; setTint(null, WATER);
    while (dripAcc >= 1 || (dripAcc > 0 && R() < dripAcc * .02)) { dripAcc -= 1; findClip(pos.x, .5, pos.z); const fl = clip.on ? 1.1 : 0; clip.on = false; const r = .005 + .006 * R(); drop(pos.x + (R() - .5) * .10, pos.y, pos.z + (R() - .5) * .10, (R() - .5) * .12, -.1, (R() - .5) * .12, r, 1.2, 0, 0, .05, FX.G, .2, fl); } }
  function ink(pos, dir) {
    const x = pos.x, y = pos.y, z = pos.z; let ax = 0, ay = .25, az = 1; if (dir) { const l = Math.hypot(dir.x, dir.y, dir.z) || 1; ax = dir.x / l; ay = dir.y / l; az = dir.z / l; } clip.on = false; setTint(null, INK);
    // струя: плотная в начале, рвётся на сгустки
    const n = many(210); for (let i = 0; i < n; i++) { const f = i / n, v = 5.4 - 1.6 * f + R() * .8, sp = .05 + .30 * R() * R(); drop(x, y, z, ax * v + (R() - .5) * v * sp, ay * v + 1.1 + (R() - .5) * v * sp, az * v + (R() - .5) * v * sp, .006 + .022 * small() + .006 * (1 - f), 1.2, f * .26, 1, 0, 8, .5, 0); }
    for (let i = 0; i < 18; i++) { const v = 1 + 4.2 * R(); mist(x + ax * .1, y + ay * .1, z + az * .1, ax * v + (R() - .5) * 1.3, ay * v + (R() - .1) * .8, az * v + (R() - .5) * 1.3, .10, .42 + .42 * R(), 1.1 + .8 * R(), .97, .25, i * .013); }
    decal(x + ax * .4, .004, z + az * .4, .55, 7, 4, .95, .30, 0, 1, 0);
  }
  function puff(pos, dir) { const x = pos.x, y = pos.y, z = pos.z, ax = dir ? dir.x : 0, ay = dir ? dir.y : .3, az = dir ? dir.z : 0; clip.on = false; setTint(null, WATER);
    for (let i = 0; i < 3; i++) mist(x, y, z, ax * (1.6 + i * .5) + (R() - .5) * .4, ay * 1.4 + R() * .3, az * (1.6 + i * .5) + (R() - .5) * .4, .05, .26 + .12 * i, .50 + .1 * i, .42, -.2, i * .03);
    const n = many(20); for (let i = 0; i < n; i++) { const v = 1 + 2.2 * R(); drop(x, y, z, ax * v + (R() - .5) * 1.1, ay * v + (R() - .3) * 1.0, az * v + (R() - .5) * 1.1, .0025 + .006 * small(), .6, R() * .10, 0, .55, 7, 1.6, 0); } }
  function foam(pos, r = .6) { clip.on = false; findClip(pos.x, pos.y, pos.z); setTint(null, WATER); decal(pos.x, pos.y + .003, pos.z, r, 2.6 + R(), 2, .95, 0, 0, 1, 0); }
  function stars(pos, color, n = 9) { setTint(color, [1, .72, .26]); findClip(pos.x, pos.y, pos.z); const rx = clip.on ? clip.hx : .7, rz = clip.on ? clip.hz * .9 : .7; clip.on = false; for (let i = 0; i < n; i++) { const a = R() * TAU, d = Math.sqrt(R()); drop(pos.x + Math.cos(a) * d * rx, pos.y + .02 + R() * .15, pos.z + Math.sin(a) * d * rz, 0, .28 + .35 * R(), 0, .09 + .15 * R() * R(), .55 + .45 * R(), R() * .5, 2, 0, -.02, 1.2, -99); } }
  function spray(pos, dir, n = 40, spread = .6) { clip.on = false; findClip(0, 0, 0); setTint(null, WATER); n = many(n); const v = Math.hypot(dir.x, dir.y, dir.z) || 1;
    for (let i = 0; i < n; i++) { const k = .55 + .7 * R(), s = v * .28; drop(pos.x + (R() - .5) * spread, pos.y + (R() - .5) * spread * .5, pos.z + (R() - .5) * spread, dir.x * k + (R() - .5) * s, dir.y * k + (R() - .5) * s, dir.z * k + (R() - .5) * s, .004 + .020 * small(), 1.6, R() * .10, 0, R() < .5 ? .8 : .15, FX.G, .5 + .6 * R(), 0); }
    const m = Math.min(5, Math.ceil(n / 30)); for (let i = 0; i < m; i++) mist(pos.x + (R() - .5) * spread, pos.y, pos.z + (R() - .5) * spread, dir.x * .7, dir.y * .7, dir.z * .7, .2, .55 + .4 * R(), .8, .22, 1.5, R() * .08); }

  /* Волна через борт: гребень рвётся вдоль всего фальшборта, капли летят поперёк палубы мимо камеры. Море даёт саму стену воды. */
  function wave(side = 1, k = 1) {
    clip.on = false; findClip(0, 0, 0); setTint(null, WATER); const x0 = side * (DECK.X + 1.7), sx = -side;
    const n = many(1300 * k); for (let i = 0; i < n; i++) { const z = (R() * 2 - 1) * 8, d = .06 + Math.abs(z) * .03 + R() * .42, v = (3.2 + 4.8 * R()) * (.7 + .3 * k), y = 1.5 + 1.5 * R() * k; drop(x0 + R() * .3 * side, y, z, sx * v, 1.2 + 2.9 * R(), (R() - .5) * 1.6, .006 + .030 * R() * R(), 2.0, d, 0, R() < .6 ? .85 : .2, FX.G, .25 + .5 * R(), 0); }
    for (let i = 0; i < 40; i++) { const z = (R() * 2 - 1) * 7; mist(x0, 1.5 + R() * k, z, sx * (4 + 4 * R()), 1.6 + R(), (R() - .5), .45, 1.0 + .7 * R(), 1.1 + .5 * R(), .42 * k, 2.2, .1 + Math.abs(z) * .035 + R() * .4); }
    for (let i = 0; i < 7; i++) decal(x0 + sx * (2.0 + 6 * R()), .004, (R() * 2 - 1) * 6, .9 + 1.0 * R(), 3.0 + 1.5 * R(), 2, .7, .55 + R() * .5, 0, 1, 0);
  }
  /* Сеть рухнула: вал воды от удара, сотни капель, дрожащая пыль в лучах прожекторов */
  function netThud(pos, k = 1) {
    k = Math.max(.35, Math.min(1.4, k));
    const x = pos.x, y = Math.max(0, pos.y), z = pos.z, s = Math.sqrt(k); clip.on = false; findClip(0, 0, 0); setTint(null, WATER);
    crown(x, y, z, .6 * s, 2.5 * s, .95 * s, .46, 0, 0, .55, .55, 0); crown(x, y, z, .5 * s, 1.7 * s, 1.35 * s, .50, 0, 0, .35, .45, .02); crown(x, y, z, .9 * s, 3.3 * s, .42 * s, .52, 0, 0, .8, .6, .06);
    decal(x, y + .004, z, 4.4 * s, 1.1, 3, .58, 0, 0, 1, 0); decal(x, y + .002, z, 3.4 * s, 6, 1, .8, .10, 0, 1, 0);
    const n = many(760 * k); for (let i = 0; i < n; i++) { const a = R() * TAU, c = Math.cos(a), q = Math.sin(a), low = R() < .55, v = (low ? 3.2 + 4.2 * R() : 1.0 + 2.4 * R()) * s, u = (low ? .5 + 2.0 * R() : 2.4 + 3.4 * R()) * s, r0 = .5 + .7 * R(); drop(x + c * r0, y + .05 + .3 * R(), z + q * r0, c * v, u, q * v, (.0080 + .034 * (R() * R())) * s, 1.7, R() * .10, 0, R() < .5 ? .8 : .12, FX.G, .45 + .7 * R(), 0); }
    const f = many(300 * k); for (let i = 0; i < f; i++) { const a = R() * TAU, d = Math.sqrt(R()) * 2.6 * s; drop(x + Math.cos(a) * d, y + .1 + 1.2 * R(), z + Math.sin(a) * d, Math.cos(a) * (.6 + R()), 2.2 + 3.6 * R(), Math.sin(a) * (.6 + R()), .0024 + .0026 * R(), .9 + 1.1 * R(), R() * .12, 0, .85, 1.1, 3.0, -99); }
    for (let i = 0; i < 34; i++) { const a = (i + R()) / 34 * TAU, v = (i % 2 ? 4.6 : 1.6) * s; mist(x + Math.cos(a) * .7, y + .25 + .5 * R(), z + Math.sin(a) * .7, Math.cos(a) * v, 1.2 + 2.2 * R(), Math.sin(a) * v, .35, (.9 + .6 * R()) * s, .9 + .7 * R(), .46, .9, R() * .06); }
  }

  /* Нитки слизи: пока цела — концы держатся за живые векторы; порвалась — концы остаются где были и втягиваются */
  const slimes = Array.from({ length: FX.THREADS / 3 }, () => ({ a: null, b: null, base: 0, born: 0, sec: 0, cut: true, len0: 0 })); let slimeAt = 0; threads.data.fill(-1);
  const wT = (s, i) => { const o = (s.base + i) * threads.stride, d = threads.data, j = (i - 1) * .022; d[o] = s.a.x + j; d[o + 1] = s.a.y + j * .4; d[o + 2] = s.a.z - j * .5; d[o + 4] = s.b.x + j * 1.7; d[o + 5] = s.b.y; d[o + 6] = s.b.z + j; };
  function slime(a, b, opt = NONE) {
    const s = slimes[slimeAt]; s.base = slimeAt * 3; slimeAt = (slimeAt + 1) % slimes.length; s.a = a; s.b = b; s.born = now; s.sec = opt.sec || .55; s.cut = false; s.len0 = a.distanceTo(b); setTint(opt.tint, SLIME); const w = opt.w || .021, d = threads.data;
    for (let i = 0; i < 3; i++) { const o = (s.base + i) * threads.stride; wT(s, i); d[o + 3] = now; d[o + 7] = -1; d[o + 8] = w * (i === 1 ? 1 : .55); d[o + 9] = .02 + .03 * R(); d[o + 10] = R(); d[o + 11] = .35 + .3 * R(); d[o + 12] = tint[0]; d[o + 13] = tint[1]; d[o + 14] = tint[2]; d[o + 15] = .38; }
    return s;
  }
  function slimeStep() {
    let live = false; for (const s of slimes) { if (s.cut) continue; live = true; const l = s.a.distanceTo(s.b), old = now - s.born;
      for (let i = 0; i < 3; i++) { const o = (s.base + i) * threads.stride, d = threads.data; if (d[o + 7] >= 0) continue; wT(s, i); const tear = old > s.sec * (.62 + i * .19) || l > s.len0 + .55 + i * .12;
        if (tear) { d[o + 7] = now; const p = d[o + 11]; setTint(null, SLIME); clip.on = false; for (let q = 0; q < 3; q++) drop(s.a.x + (s.b.x - s.a.x) * p, s.a.y + (s.b.y - s.a.y) * p - .03, s.a.z + (s.b.z - s.a.z) * p, (R() - .5) * .5, .2 * R(), (R() - .5) * .5, .004 + .004 * R(), .9, 0, 0, .3, FX.G, .4, 0); if (i === 2) s.cut = true; } else s.cut = false; } }
    if (live) { threads.from = 0; threads.count = threads.n; threads.until = now + .6; }
  }

  /* Свет */
  const set = (u, v) => { if (v != null) u.value.set(v); };
  function setLight(o = NONE) {
    if (o.weather) { setLight(FX_LIGHT[o.weather] || FX_LIGHT.storm); }
    set(U.uSky, o.sky); set(U.uHor, o.horizon); if (o.sun != null) { const c = U.uSun.value.set(o.sun), m = Math.max(c.r, c.g, c.b); c.r += (m - c.r) * .4; c.g += (m - c.g) * .4; c.b += (m - c.b) * .4; } set(U.uLamp, o.lamp); set(U.uTank, o.tank); if (o.sky != null && o.horizon == null) U.uHor.value.copy(U.uSky.value).lerp(U.uSun.value, .35); if (o.glow != null) U.uGlow.value = o.glow;
    if (o.sunDir) Array.isArray(o.sunDir) ? sunDir.fromArray(o.sunDir).normalize() : sunDir.copy(o.sunDir).normalize();
    U.uDeep.value.copy(U.uSky.value).multiplyScalar(.10); U.uAmb.value.copy(U.uSky.value).lerp(U.uHor.value, .12).multiplyScalar(1.25);
    const lw = U.uLampW.value.copy(U.uLamp.value), m = Math.max(lw.r, lw.g, lw.b); lw.r += (m - lw.r) * .62; lw.g += (m - lw.g) * .62; lw.b += (m - lw.b) * .62;   // пена под тёплой лампой остаётся белой, а не бежевой
    if (o.lamps) for (let i = 0; i < 4; i++) { const l = o.lamps[i], p = U.uLampP.value[i]; if (!l) { p.w = 0; continue; } p.set(l.pos.x, l.pos.y, l.pos.z, l.power ?? 1); U.uLampD.value[i].copy(l.aim).sub(l.pos).normalize(); }
  }
  const setWeather = (name) => setLight(FX_LIGHT[name] || FX_LIGHT.storm);
  setLight({ lamps: [[-3, 5.2, 7.4], [3, 5.2, 7.4], [-2.6, 5.4, -7.2], [2.6, 5.4, -7.2]].map((p) => ({ pos: V(...p), aim: V(p[0] * .4, 0, p[2] * .1), power: 1 })) }); setWeather('storm');

  function update(dt, cam) {
    now += dt; lastDt = dt; U.uT.value = now; slimeStep(); let live = false; for (const p of pools) { p.flush(now); if (p.mesh.visible) live = true; }
    if (now > 900 && !live) reset();                                              // точность времени в шейдере: в тишине часы обнуляются
    if (cam) { U.uUpV.value.set(0, 1, 0).transformDirection(cam.matrixWorldInverse); U.uSunV.value.copy(sunDir).transformDirection(cam.matrixWorldInverse); renderer.getDrawingBufferSize(size); U.uPx.value = 2 * Math.tan((cam.fov || 56) * Math.PI / 360) / Math.max(200, Math.min(size.x, size.y) || size.y); }
  }
  function reset() { now = 0; U.uT.value = 0; for (const p of pools) if (p !== threads) p.kill(); threads.data.fill(-1); threads.count = threads.n; threads.from = 0; threads.until = -1; for (const s of slimes) s.cut = true; }
  function warm(cam) { const vis = pools.map((p) => p.mesh.visible); for (const p of pools) p.mesh.visible = true; renderer.compile(root, cam || new THREE.PerspectiveCamera(), scene); pools.forEach((p, i) => { p.mesh.visible = vis[i]; }); }
  const stats = { get drops() { let c = 0; for (let i = 0; i < FX.DROPS; i++) { const o = i * 16, t = now - drops.data[o + 3]; if (t >= 0 && t < Math.min(drops.data[o + 7], drops.data[o + 15] + .2)) c++; } return c; }, get calls() { return pools.reduce((a, p) => a + (p.mesh.visible ? 1 : 0), 0); }, get now() { return now; } };
  return { root, update, splash, slap, slime, ink, puff, foam, stars, drip, spray, wave, netThud, net_thud: netThud, thud: netThud, setLight, setWeather, warm, reset, stats, uniforms: U };
}
