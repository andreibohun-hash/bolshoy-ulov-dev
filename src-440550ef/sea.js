/* Море, небо, погода, волна через борт. Качается мир: sea.root повёрнут обратно motion, судно неподвижно.
   Одна картинка неба кормит всё: купол → куб 256 (отражение в воде, туман у горизонта) → PMREM (sea.env, мокрые твари).
   Волны: 8 волн Герстнера, те же числа на процессоре (sea.height) и в шейдере. Подробности чисел — WEATHER внизу блока. */
import * as THREE from 'three';

const TAU = Math.PI * 2, DEG = Math.PI / 180;
const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
const damp = (a, b, r, dt) => lerp(a, b, 1 - Math.exp(-r * dt));

/* ───────── Числа ───────── */
export const SEA = {
  LEVEL: -2.2,                                   // вода ниже палубы
  SPEED: 2.4,                                    // ход судна к +Z, м/с: вода уходит за корму
  HULL: { hw: 6.2, z0: -8.75, z1: 19.6, bow: 11.6 },  // корпус по ватерлинии: полуширина, корма, нос, длина заострения носа
  RINGS: 110, SEGS: 136, FAR: 1100,
  // длина волны, высота (амплитуда, м), острота 0…1, направление относительно ветра (рад)
  WAVES: [
    [74, 1.75, .95, .10], [46, 1.55, 1., -.30], [29, .92, 1., .36], [20.5, .40, .9, -.12],
    [13.7, .245, .85, .75], [9.1, .150, .8, -.62], [6.3, .092, .7, .30], [4.3, .055, .6, -1.05],
  ],
};
/* az — азимут от кормы (−Z) в сторону левого борта, el — высота; цвета — линейные */
const WEATHER = {
  storm: {
    a: 'overcast', b: 'gold', ua: .468, ub: .555, amp: [1.12, .75], chop: [1, .6], foam: [1, .35], wind: 1, rain: 1, fog: [.0021, .0012],
    sun: { az: 24, el: 3.2, lightEl: 17, col: [1, .40, .13], k: [2.4, 4.0], disc: [7, 12] }, glow: [1.0, .30, .09], glowK: [.8, 1.1], slit: [4.2, 13], scud: [.62, .1],
    A: { dark: [.050, .066, .088], lite: [.34, .39, .44], gam: 1.55, sat: .12, k: .80 }, B: { dark: [.13, .17, .23], lite: [1.0, .74, .50], gam: 1.45, sat: .60, k: .46 },
    deep: [.0045, .021, .029], scat: [.020, .150, .140], hemi: [[.50, .60, .72], [.13, .13, .13], [.95, 1.25]],
  },
  clear: {
    a: 'cumulus', b: null, ua: .605, amp: [.95, .7], chop: [.72, .5], foam: [.55, .3], wind: .5, rain: 0, fog: [.0011, .0008],
    sun: { az: 26, el: 40, lightEl: 40, col: [1, .90, .72], k: [3.4, 4.0], disc: [14, 16] }, glow: [1, .85, .6], glowK: [.25, .3], slit: [0, 0], scud: [0, 0],
    A: { dark: [.10, .30, .38], lite: [1.0, 1.0, .96], mul: [.60, 1.12, .98], gam: 1.18, sat: .88, k: .92, sun: 1 },
    deep: [.0030, .046, .062], scat: [.020, .270, .270], hemi: [[.62, .86, .95], [.24, .22, .18], [1.25, 1.35]], lamp: .1,
  },
  night: {
    a: 'moon', b: null, ua: .600, amp: [1.05, .7], chop: [.8, .55], foam: [.75, .45], wind: .6, rain: 0, fog: [.0015, .0010],
    sun: { az: 17, el: 21, lightEl: 38, col: [.62, .80, 1], k: [1.0, 1.3], disc: [2.6, 3.0] }, glow: [.30, .45, .75], glowK: [.16, .2], slit: [0, 0], scud: [.25, 0],
    A: { dark: [.014, .026, .055], lite: [.42, .58, .85], mul: [.62, .86, 1.25], gam: 1.7, sat: .45, k: .15, sun: .8 }, mist: .42,
    deep: [.0012, .0062, .0125], scat: [.004, .034, .046], hemi: [[.30, .44, .72], [.07, .08, .11], [.62, .75]], bio: [.02, .62, .56], stars: [1.5, 2.2], lamp: .9,
  },
  ice: {
    a: 'north', b: 'wisp', ua: .50, ub: .600, amp: [.92, .65], chop: [.7, .45], foam: [.7, .3], wind: .7, rain: 0, snow: 1, fog: [.0015, .0010], ice: 1,
    sun: { az: 22, el: 6.5, lightEl: 20, col: [1, .74, .48], k: [2.2, 3.2], disc: [7, 11] }, glow: [1, .62, .36], glowK: [.42, .55], slit: [0, 0], scud: [.18, 0],
    A: { dark: [.075, .14, .22], lite: [.62, .74, .84], mul: [.78, .98, 1.22], gam: 2.1, sat: .45, k: .60, sun: .55 }, B: { dark: [.07, .19, .32], lite: [.95, .84, .74], mul: [.88, 1.0, 1.14], gam: 1.5, sat: .7, k: .46, sun: 1 },
    deep: [.0050, .030, .046], scat: [.030, .175, .200], hemi: [[.66, .80, .95], [.26, .29, .33], [.95, 1.15]], aurora: [.55, 1.0], lamp: .25,
  },
  sunset: {
    a: 'overcast', b: 'dusk', ua: .43, ub: .660, amp: [1.18, .75], chop: [1.05, .6], foam: [1.1, .35], wind: 1.1, rain: .55, fog: [.0023, .0012],
    sun: { az: -16, el: 4.2, lightEl: 17, col: [1, .23, .055], k: [2.9, 4.2], disc: [8, 12] }, glow: [1.0, .16, .05], glowK: [1.5, 1.2], slit: [7.5, 17], scud: [.55, .1],
    A: { dark: [.060, .036, .046], lite: [.46, .25, .22], gam: 1.6, sat: .06, k: .86 }, B: { dark: [.16, .09, .13], lite: [1.0, .55, .42], mul: [1.15, .82, .80], gam: 1.4, sat: .7, k: .44 },
    deep: [.0075, .017, .024], scat: [.032, .125, .118], hemi: [[.62, .46, .50], [.15, .10, .10], [1.0, 1.25]],
  },
};

/* ───────── Общий GLSL ───────── */
const GERST = /* glsl */`
  uniform vec4 uW[8]; uniform vec4 uQ[8]; uniform vec4 uHull;                 // (dx, dz, k, A) · (Q, фаза, длина, −)
  float hullDist(vec2 p){                                                     // расстояние до корпуса по воде, м (внутри < 0)
    float t = clamp((p.y - uHull.z + uHull.w) / uHull.w, 0., 1.);             // нос сходится
    float hw = uHull.x * sqrt(max(1. - t * t, .0));
    vec2 q = vec2(abs(p.x) - hw, max(uHull.y - p.y, p.y - uHull.z));
    return length(max(q, 0.)) + min(max(q.x, q.y), 0.);
  }
  uniform vec4 uBulge; float bulge(vec2 p){ float x = (p.x * uBulge.x - 15.) / 6., z = (p.y + 1.) / 13.; return uBulge.y * exp(-x * x - z * z); }
  float calmNear(float d){ return mix(.30, 1., smoothstep(-1., 17., d)); }    // судно идёт вместе с волной: у борта вода ниже
  void gerst(vec2 p, float m, float dist, out vec3 d, out vec3 n, out vec2 fold){
    d = vec3(0.); n = vec3(0., 1., 0.); fold = vec2(0.);
    for (int i = 0; i < 8; i++) {
      vec4 w = uW[i]; float A = w.w * m * (1. - smoothstep(9., 26., dist / uQ[i].z));
      float th = w.z * dot(w.xy, p) + uQ[i].y, s = sin(th), c = cos(th), kA = w.z * A, q = uQ[i].x;
      d += vec3(q * A * w.x * c, A * s, q * A * w.y * c);
      n -= vec3(w.x * kA * c, q * kA * s, w.y * kA * c);
      fold += vec2(s, s * .62 + c * .78) * kA * q;
    }
  }`;
const NOISE = /* glsl */`
  float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  vec2 h22(vec2 p){ float n = h21(p); return vec2(n, h21(p + n + 7.7)); }
  float vnoise(vec2 p, float per){ vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.);
    return mix(mix(h21(mod(i, per)), h21(mod(i + vec2(1, 0), per)), f.x), mix(h21(mod(i + vec2(0, 1), per)), h21(mod(i + 1., per)), f.x), f.y); }
  float fbm(vec2 p, float per){ float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * vnoise(p, per); p *= 2.; per *= 2.; a *= .5; } return s / .97; }`;
const FSQ = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';

/* ───────── Запечь плитки один раз при загрузке ───────── */
function bake(renderer, size, type, frag, wrapLin = true) {
  const rt = new THREE.WebGLRenderTarget(size, size, { type, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, depthBuffer: false, anisotropy: 4 });
  const m = new THREE.ShaderMaterial({ vertexShader: FSQ, fragmentShader: frag, depthTest: false, depthWrite: false, toneMapped: false });
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); q.frustumCulled = false;
  const s = new THREE.Scene(); s.add(q); const c = new THREE.Camera(), old = renderer.getRenderTarget();
  renderer.setRenderTarget(rt); renderer.render(s, c); renderer.setRenderTarget(old); m.dispose(); q.geometry.dispose();
  return rt.texture;
}
/* рябь: 60 волн с целыми номерами, острые гребешки (обратный сдвиг в 3 шага). RG — уклоны, B — высота, A — гребень */
const BAKE_WAVES = /* glsl */`varying vec2 vUv; ${NOISE}
  void field(vec2 p, out vec3 hs, out vec2 d, out float cr){ hs = vec3(0.); d = vec2(0.); cr = 0.;
    for (int i = 0; i < 60; i++) { float f = float(i); float r = 2. + floor(pow(f / 60., 1.35) * 30.);
      float a = (h21(vec2(f, 3.1)) - .5) * 2.7 + (h21(vec2(f, 9.4)) > .86 ? 3.14 : 0.);
      vec2 k = floor(vec2(sin(a), cos(a)) * r + .5); float kl = max(length(k), 1.);
      float A = .115 * pow(kl, -1.62), th = 6.28318 * dot(k, p) + 6.28318 * h21(vec2(f, 17.)); float s = sin(th), c = cos(th);
      hs += vec3(6.28318 * k * A * c, A * s); d += k / kl * A * c; cr += A * kl * 6.28318 * s; } }
  void main(){ vec3 hs; vec2 d, p = vUv; float cr; for (int j = 0; j < 4; j++) { field(p, hs, d, cr); p = vUv - d * .8; } field(p, hs, d, cr);
    gl_FragColor = vec4(hs.xy / max(1. - cr * .62, .30), hs.z * 6., cr); }`;
/* пена: R — кружево (плёнка с дырами), G — пузыри, B — крупный шум, A — мелкий шум */
const BAKE_FOAM = /* glsl */`varying vec2 vUv; ${NOISE}
  vec2 vor(vec2 p, float per){ vec2 i = floor(p), f = fract(p); float a = 9., b = 9.;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y), o = h22(mod(i + g, per)); float d = length(g + o - f); if (d < a) { b = a; a = d; } else if (d < b) b = d; } return vec2(a, b); }
  void main(){ vec2 u = vUv; vec2 w = vec2(fbm(u * 6., 6.), fbm(u * 6. + 31.7, 6.)) - .5, w2 = vec2(fbm(u * 24. + 3., 24.), fbm(u * 24. + 11., 24.)) - .5; 
    vec2 p = u + w * .16 + w2 * .022;
    float web = 0., amp = .62; float per = 7.; for (int i = 0; i < 3; i++) { vec2 v = vor(p * per, per); web = max(web, amp * (1. - smoothstep(.0, .34, v.y - v.x)) + .0); amp *= .86; per = floor(per * 2.15); }
    float big = fbm(u * 5. + 17., 5.); vec2 b1 = vor(u * 46. + w * 1.2, 46.), b2 = vor(u * 90. + 5., 90.);
    float bub = max(1. - smoothstep(.0, .5, b1.x), .8 * (1. - smoothstep(0., .5, b2.x)));
    web = clamp(web * .95 + (big - .5) * .9 + (fbm(u * 40., 40.) - .5) * .35 + .12, 0., 1.);
    gl_FragColor = vec4(web, bub, big, fbm(u * 18. + 5., 18.)); }`;

/* ───────── Небо ───────── */
const SKY = /* glsl */`
  uniform sampler2D tA, tB, tFoam; uniform vec4 uSkyU; uniform vec3 uDarkA, uLiteA, uDarkB, uLiteB, uGlow, uSunCol, uSunDir, uFlashDir; uniform vec4 uGrA, uGrB; uniform vec3 uMulA, uMulB;
  uniform float uT, uCalm, uGlowK, uSlit, uScud, uDisc, uFlash, uStars, uAurora, uMist;
  vec2 eq(vec3 d, float u0){ float az = atan(d.x, -d.z) / 6.28318, az0 = atan(uSunDir.x, -uSunDir.z) / 6.28318; return vec2(az - az0 + u0, asin(clamp(d.y, 0., 1.)) / 1.570796); }
  vec3 dec(vec4 s){ vec3 c = s.rgb * s.rgb; return c / (1.004 - c); }
  vec3 adv(vec3 d, float ph){ vec2 p = d.xz / (d.y + .16) + vec2(.35, 1.) * ph; float h = d.y; vec2 q = p * (h + .16); return normalize(vec3(q.x, h, q.y)); }
  vec3 cloud(sampler2D t, vec3 d, float u0){                                  // две фазы сдвига по ветру: облака текут, а не вращаются
    float f = uT * .013, a = fract(f), b = fract(f + .5), w = abs(a * 2. - 1.);
    return mix(dec(textureLod(t, eq(adv(d, (a - .5) * .5), u0), 0.)), dec(textureLod(t, eq(adv(d, (b - .5) * .5), u0 ), 0.)), w); }
  vec3 grade(vec3 c, vec3 dk, vec3 lt, vec4 g){ float L = dot(c, vec3(.3, .55, .15)) / .35; float x = pow(L, g.x); x = 1.12 * x / (1. + .26 * x); vec3 t = mix(dk, lt, smoothstep(.05, 2.2, x)); return mix(t * (.35 + .65 * x), c * x / max(L, .02), g.y) * g.z; }
  vec3 skyAt(vec3 d){
    vec3 up = normalize(vec3(d.x, max(d.y, .0), d.z)); float el = d.y; vec2 hz = normalize(d.xz), sz = normalize(uSunDir.xz);
    float az = dot(hz, sz), sd = max(dot(d, uSunDir), 0.);
    vec2 pl = up.xz / (up.y + .10);
    vec4 n1 = texture2D(tFoam, pl * .055 + vec2(.0020, .0072) * uT), n2 = texture2D(tFoam, pl * .15 + vec2(.004, .0125) * uT + n1.b * .12);
    float n = n1.b * .6 + n2.a * .4;
    vec3 raw = cloud(tA, up, uSkyU.x), a = grade(raw * uMulA, uDarkA, uLiteA, uGrA), c = a; float open = 0.;
    if (uCalm > .003) { vec3 b = grade(cloud(tB, up, uSkyU.y) * uMulB, uDarkB, uLiteB, uGrB);
      float La = dot(a, vec3(.333)); open = smoothstep(-.15, .15, uCalm * 1.12 - .06 - n + .05 * az); c = mix(a, b, open); }
    float sunOpen = mix(uGrA.w, uGrB.w, open);
    if (uStars > .01) { float clr = smoothstep(.10, .30, (raw.b - raw.r) / max(raw.b, .01)); vec3 sp = up * 46.; vec2 g = vec2(atan(up.x, up.z) * 30. * max(.25, sqrt(1. - el * el)), asin(clamp(el, 0., 1.)) * 30.), id = floor(g); vec2 r = h22(id); float dd = length(fract(g) - .15 - r * .7);
      float st = smoothstep(.085, .0, dd) * step(.55, h21(id + 4.7)) * (.35 + 1.6 * pow(h21(id + 1.3), 5.)) * (.75 + .25 * sin(uT * 2.3 + r.x * 40.)); c += vec3(.8, .92, 1.) * st * uStars * clr * smoothstep(.03, .25, el); 
      float mw = smoothstep(.55, .0, abs(dot(up, normalize(vec3(.55, .35, .62))))) * n * n; c += vec3(.045, .06, .10) * mw * clr * uStars; }
    if (uAurora > .01) { float aa = atan(up.x, -up.z); for (int i = 0; i < 2; i++) { float fi = float(i); vec4 q = texture2D(tFoam, vec2(aa * .16 + fi * .37 + uT * .0012, uT * .0021 + fi * .3)); float base = .20 + .16 * q.b + fi * .10, h = el - base; float ray = texture2D(tFoam, vec2(aa * 1.3 + q.b * .8 + uT * .004, .13 + fi * .4)).a;
      float cur = smoothstep(-.012, .03, h) * exp(-max(h, 0.) * (7. - 3. * ray)) * smoothstep(.36, .62, q.b + ray * .15) * (.45 + .9 * ray); c += mix(vec3(.10, .85, .50), vec3(.35, .30, .85), smoothstep(0., .28, h)) * cur * uAurora * .42; } }
    // подсветка туч от солнца: тёплая у щели, рваная по шуму
    float under = pow(sd, 7.) * .9 + pow(sd, 40.) * 1.2, low = exp(-max(el, 0.) * 5.5);
    float Lc = dot(c, vec3(.333));
    c += uGlow * uGlowK * under * low * (.18 + 1.9 * Lc) * (.55 + .9 * n2.b);
    // низкие рваные клочья: быстро идут над головой
    float sc = smoothstep(.50, .78, n) * uScud * smoothstep(.02, .22, el) * (1. - open * .8);
    c = mix(c, uDarkA * (1.0 + 1.5 * under), sc * .72);
    // щель под тучами
    float win = smoothstep(-.10, .98, az); win *= win; float h = uSlit * win * (.35 + 1.25 * n1.b), e = el + (n2.a - .5) * uSlit * .55;
    float gap = (1. - smoothstep(h * .72, h * 1.06 + .004, e)) * smoothstep(.0, .02, h);
    float bars = smoothstep(.46, .66, texture2D(tFoam, vec2(atan(d.x, -d.z) * .55 + uT * .0006, el * 5.5)).a * .7 + n2.a * .35) * smoothstep(.008, .03, el);
    float core = pow(max(az, 0.), 34.) * exp(-abs(el - uSunDir.y) * 11.);
    vec3 fire = uSunCol * mix(vec3(.62, .40, .60), vec3(1.25, 1.75, 1.9), core) * (.45 + .75 * smoothstep(.2, 1., az) + 1.1 * core);
    fire *= clamp(.35 + 1.9 * dot(raw, vec3(.333)) + (n2.a - .5) * .5, .35, 1.7);
    fire = mix(fire, uDarkA * 2.2 + uSunCol * .30 * smoothstep(.5, 1., az), bars * .82);
    c = mix(c, fire, gap * .94);
    float rim = exp(-pow((e - h) / (.012 + h * .22), 2.)) * smoothstep(.55, 1., az) * (1. - gap); c += uSunCol * rim * .85 * uGlowK;
    float disc = smoothstep(.99965, .99985, sd);
    if (uStars > .01) { vec3 mr = normalize(cross(uSunDir, vec3(0., 1., 0.))), mu = cross(mr, uSunDir); vec2 m = vec2(dot(d, mr), dot(d, mu)) / .030; float r2 = dot(m, m); disc = smoothstep(1.03, .95, r2) * (.55 + .55 * smoothstep(.30, .62, texture2D(tFoam, m * .13 + .4).b)) * (.75 + .25 * sqrt(max(1. - r2, 0.))); c *= 1. - smoothstep(1.03, .95, r2) * .9; } c += uSunCol * vec3(1.05, 1.25, 1.6) * (disc * uDisc * max(sunOpen, .06 + .94 * gap) + pow(sd, 900.) * 2.2 * max(sunOpen * .7, .12 + gap) + pow(sd, 90.) * .30 * uGlowK);
    c *= mix(uMist, 1., smoothstep(.0, .16, el));
    if (uFlash > .001) { float f = pow(max(dot(up, uFlashDir), 0.), 9.); c += vec3(.62, .78, 1.) * uFlash * (f * (1.2 + 5. * Lc) + .10) * (.4 + n);
      vec2 fr = normalize(vec2(-uFlashDir.z, uFlashDir.x)); float bx = dot(up.xz, fr) / max(dot(up.xz, normalize(uFlashDir.xz)), .05); if (abs(bx) < .5 && dot(up.xz, uFlashDir.xz) > 0.) { // ветка молнии: ломаная и отросток
        float j = (texture2D(tFoam, vec2(.13, el * 1.1 + uFlashDir.x)).a - .5) * .22 + (texture2D(tFoam, vec2(.57, el * 3.6 + uFlashDir.x)).a - .5) * .042, dx = abs(bx - j), d2 = abs(bx - j - (.30 - el) * .55 * step(el, .30) - (texture2D(tFoam, vec2(.81, el * 4.)).a - .5) * .07);
        c += vec3(.75, .86, 1.) * uFlash * smoothstep(.62, .38, el) * (smoothstep(.0045, .0008, dx) * 9. + .0035 / (dx + .006) + smoothstep(.0028, .0005, d2) * 3.5 * smoothstep(.10, .16, el)); } }
    return c;
  }`;
const HAZE = /* glsl */`uniform vec3 uHaze; vec3 hazeAt(vec3 d){ return uHaze; }`;

export async function createSea({ base = 'assets/sea/', renderer, scene }) {
  const root = new THREE.Group(); root.name = 'sea'; root.rotation.order = 'XYZ';
  const sea = { root, calmK: 0, weather: '', SEA };
  const loader = new THREE.TextureLoader(), cache = {};
  const sky = n => cache[n] ||= loader.loadAsync(base + n + '.webp').then(t => { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.generateMipmaps = false; t.minFilter = t.magFilter = THREE.LinearFilter; t.colorSpace = THREE.NoColorSpace; t.flipY = true; return t; }).catch(e => { delete cache[n]; throw e; });

  const tWave = bake(renderer, 512, THREE.HalfFloatType, BAKE_WAVES), tFoam = bake(renderer, 512, THREE.UnsignedByteType, BAKE_FOAM);
  const cubeRT = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const V3 = (a = 0, b = 0, c = 0) => ({ value: new THREE.Vector3(a, b, c) }), F = (v = 0) => ({ value: v });
  /* одни и те же uniform-объекты у всех материалов */
  const U = {
    tA: F(null), tB: F(null), tFoam: F(tFoam), tWave: F(tWave), uCube: F(cubeRT.texture),
    uSkyU: { value: new THREE.Vector4() }, uDarkA: V3(), uLiteA: V3(), uDarkB: V3(), uLiteB: V3(), uMulA: V3(1, 1, 1), uMulB: V3(1, 1, 1), uGrA: { value: new THREE.Vector4() }, uGrB: { value: new THREE.Vector4() },
    uGlow: V3(), uSunCol: V3(), uSunDir: V3(0, 0, -1), uFlashDir: V3(0, .3, -1), uT: F(), uCalm: F(), uGlowK: F(), uSlit: F(), uScud: F(), uDisc: F(), uFlash: F(), uStars: F(), uAurora: F(), uMist: F(),
    uW: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) }, uQ: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
    uBulge: { value: new THREE.Vector4(1, 0, 0, 0) }, uHull: { value: new THREE.Vector4(SEA.HULL.hw, SEA.HULL.z0, SEA.HULL.z1, SEA.HULL.bow) },
    uDrift: F(), uDeep: V3(), uScat: V3(), uFog: F(), uFoam: F(1), uChop: F(1), uAmp: F(1), uSunK: F(1), uBio: V3(), uLamp: F(0), uAmb: V3(1, 1, 1), uWind: { value: new THREE.Vector2(0, 1) }, uCam: V3(), uRoot: { value: new THREE.Matrix3() }, uRain: F(0),
  };
  const mat = (o) => new THREE.ShaderMaterial({ ...o, uniforms: { ...U, ...(o.uniforms || {}) } });
  const OUT = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';

  /* ── купол ── */
  const skyVert = 'uniform mat3 uRoot; varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * (ROOT * position), 1.); gl_Position = p.xyww; }';
  const skyFrag = (o) => `varying vec3 vD; ${NOISE} ${SKY} void main(){ vec3 d = normalize(vD); vec3 c = skyAt(d); ${o} }`;
  const box = new THREE.BoxGeometry(20, 20, 20);
  const skyMat = mat({ vertexShader: skyVert.replace('ROOT', 'uRoot'), fragmentShader: skyFrag(`c += (h21(gl_FragCoord.xy) - .5) * .006 * (c + .05); gl_FragColor = vec4(c, 1.); ${OUT}`), side: THREE.BackSide, depthWrite: false });
  sea.sky = new THREE.Mesh(box, skyMat); sea.sky.frustumCulled = false; sea.sky.renderOrder = 5; root.add(sea.sky);
  const cubeScene = new THREE.Scene(), cubeCam = new THREE.CubeCamera(.1, 100, cubeRT);
  const cubeMat = mat({ vertexShader: skyVert.replace('ROOT * position', 'position'), side: THREE.BackSide, depthWrite: false, toneMapped: false,
    fragmentShader: `uniform vec3 uDeep, uScat; ${skyFrag('c = min(c, vec3(7.)); if (d.y < 0.) c = mix(c * .5, uDeep * 2.2 + uScat * .25, smoothstep(0., -.10, d.y)); gl_FragColor = vec4(c, 1.);')}` });
  const cubeMesh = new THREE.Mesh(box, cubeMat); cubeMesh.frustumCulled = false; cubeScene.add(cubeMesh);
  const pmrem = new THREE.PMREMGenerator(renderer); let envRT = null, envAt = -9, cubeAt = -9;
  function bakeCube(env) {
    const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping; const xr = renderer.xr.enabled; renderer.xr.enabled = false; const sh = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false;
    cubeCam.update(renderer, cubeScene);
    if (env) { envRT = pmrem.fromCubemap(cubeRT.texture, envRT); sea.env = envRT.texture; }
    renderer.toneMapping = tm; renderer.xr.enabled = xr; renderer.shadowMap.autoUpdate = sh;
  }

  /* ── океан: кольца гуще у судна ── */
  const { RINGS, SEGS } = SEA, pos = new Float32Array((RINGS + 1) * SEGS * 3), idx = [];
  const a0 = 1.6, gr = Math.log(SEA.FAR / a0 + 1) / RINGS;
  for (let i = 0; i <= RINGS; i++) for (let j = 0; j < SEGS; j++) { const r = a0 * (Math.exp(gr * i) - 1), a = (j + (i & 1) * .5) / SEGS * TAU, o = (i * SEGS + j) * 3; pos[o] = Math.sin(a) * r; pos[o + 2] = -Math.cos(a) * r; }
  for (let i = 0; i < RINGS; i++) for (let j = 0; j < SEGS; j++) { const a = i * SEGS + j, b = i * SEGS + (j + 1) % SEGS, c = a + SEGS, d = b + SEGS; i & 1 ? idx.push(a, d, c, a, b, d) : idx.push(a, b, c, b, d, c); }
  const og = new THREE.BufferGeometry(); og.setAttribute('position', new THREE.BufferAttribute(pos, 3)); og.setIndex(idx);
  const oceanMat = mat({
    vertexShader: /* glsl */`${GERST} varying vec3 vP, vN; varying vec2 vQ; varying vec4 vF;
      void main(){ vec2 q = position.xz; float hd = hullDist(q), m = calmNear(hd); vec3 d, n; vec2 fold; gerst(q, m, length(q), d, n, fold);
        d.y += bulge(q); vec3 p = vec3(q.x, 0., q.y) + d;
        p.y -= 4.5 * (1. - smoothstep(-2.4, -.25, hd));                       // под корпусом вода опущена
        vP = p; vN = n; vQ = q; vF = vec4(fold, hd, d.y);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
    fragmentShader: /* glsl */`precision highp float; varying vec3 vP, vN; varying vec2 vQ; varying vec4 vF;
      uniform samplerCube uCube; uniform sampler2D tWave, tFoam; uniform vec3 uDeep, uScat, uSunCol, uSunDir, uCam, uBio, uAmb; uniform vec2 uWind; uniform vec4 uHull;
      uniform float uT, uDrift, uFog, uFoam, uChop, uAmp, uSunK, uFlash, uLamp, uRain;
      void main(){
        vec3 toC = uCam - vP; float dist = length(toC); vec3 V = toC / dist; vec2 q = vec2(vQ.x, vQ.y + uDrift);
        vec2 w = uWind, w2 = vec2(-w.y, w.x); vec2 qw = vec2(dot(q, w2), dot(q, w));                        // оси по ветру
        vec4 a = texture2D(tWave, qw / 9.5 - vec2(.01, .115) * uT), b = texture2D(tWave, qw.yx * vec2(1., -1.) / 31. + vec2(-.045, .012) * uT), c = texture2D(tWave, (qw * .94 + qw.yx * vec2(.34, -.34)) / 118. - vec2(-.006, .022) * uT);
        float nf = exp(-dist * .022), mf = exp(-dist * .006);
        vec2 s1 = a.xy * .50 * nf, s2 = vec2(-b.y, b.x) * .55 * mf, s3 = c.xy * .60;
        vec2 sl = (s1 + s2 + s3) * uChop; sl = w2 * sl.x + w * sl.y;
        vec3 nB = normalize(vN); vec3 N = normalize(vec3(nB.x / max(nB.y, .25) - sl.x, 1., nB.z / max(nB.y, .25) - sl.y));
        // пена
        float hd = vF.z, crest = vF.x, back = vF.y;
        vec4 f1 = texture2D(tFoam, qw / vec2(7.2, 9.) + sl * .02), f2 = texture2D(tFoam, qw / vec2(23., 31.) + .37), fs = texture2D(tFoam, qw / vec2(9., 78.) + vec2(b.z * .03, 0.));
        float web = f1.r, big = f2.b, micro = f1.a; vec2 lit = vec2(dot(uSunDir.xz, w2), dot(uSunDir.xz, w)); float web2 = texture2D(tFoam, (qw + lit * .16) / vec2(7.2, 9.) + sl * .02).r; vec4 f3 = texture2D(tFoam, qw / 2.3 + .21);
        float cap = smoothstep(.50, 1.02, crest + (big - .5) * .85 + a.w * .08);                             // срыв гребня
        float trail = smoothstep(.30, 1.15, back + (big - .5) * 1.1) * .72;                                 // след пены на задней стороне
        float streak = smoothstep(.52, .86, fs.b * .62 + fs.r * .45) * .42 * smoothstep(.25, .75, f2.a + .15);   // полосы по ветру
        float cov = (cap * 1.15 + trail + streak) * uFoam;
        // кильватер, бурун, пена вдоль борта
        float aft = uHull.y - vQ.y, wx = abs(vQ.x) / (5.4 + max(aft, 0.) * .10);
        float wake = smoothstep(-1.5, 1.5, aft) * exp(-max(aft, 0.) / 46.) * (1. - smoothstep(.55, 1.08, wx + (big - .5) * .5)); 
        float side = exp(-max(hd, 0.) / 1.5) * .95, along = smoothstep(uHull.z + 3., uHull.z - 12., vQ.y);
        float kel = abs(vQ.x) - (6.6 + max(uHull.z - 4. - vQ.y, 0.) * .27); float bow = exp(-kel * kel / (.8 + 6. * along)) * exp(-max(hd, 0.) / 13.) * .8;
        cov += wake * 1.18 + side + bow;
        float foam = smoothstep(1. - cov * .92, 1.28 - cov * .62, web + (.20 * f3.g + .22 * (f3.a - .5)) * nf);
        foam *= .62 + .38 * smoothstep(.0, .55, cov + micro * .4);
        float churn = clamp(wake * .9 + side * .55 + cap * .5 + trail * .35, 0., 1.);                        // взбитая вода: светлая бирюза под пеной
        // тело воды
        float sunH = pow(max(dot(normalize(vec2(V.x, V.z)), -normalize(uSunDir.xz)), 0.), 2.);
        float hN = clamp(vF.w / (2.6 * max(uAmp, .25)) * .5 + .5, 0., 1.);
        float thin = smoothstep(.42, 1., hN + (1. - N.y) * .7);                                              // тонкий гребень просвечивает
        float back2 = .5 + .5 * dot(normalize(vec2(N.x, N.z) + 1e-4), normalize(V.xz));
        vec3 body = uDeep * (.6 + .8 * uAmb) + uScat * uAmb * (.10 + .34 * thin * hN + .06 * a.z * nf);
        body += uScat * vec3(.50, .78, .62) * uSunK * sunH * thin * thin * back2 * .75;
        body = mix(body, uScat * (uAmb * 1.25 + uSunCol * uSunK * .22), churn * .62);
        // отражение неба
        float nv = max(dot(N, V), 0.); float fr = .02 + .98 * pow(1. - nv, 5.) ; fr *= mix(1., .62, smoothstep(20., 300., dist) * uChop);
        vec3 R = reflect(-V, N); R.y = abs(R.y) + .03 + .10 * smoothstep(30., 400., dist) * uChop; R = normalize(R);
        vec3 refl = textureLod(uCube, vec3(R.x, R.y, R.z), 2.1 + 1.6 * smoothstep(5., 160., dist)).rgb;
        vec3 col = mix(body, refl, fr);
        // солнечная дорожка
        vec3 H = normalize(V + uSunDir); float nh = max(dot(N, H), 0.); float ro = mix(.12, .20, smoothstep(6., 160., dist)); float a2 = ro * ro, dn = nh * nh * (a2 - 1.) + 1.;
        col += uSunCol * uSunK * min(a2 / (dn * dn * 3.1416), 8.) * (.05 + fr) * .22 ;
        // пена: матовая, с тенью и тёплым краем от солнца
        float fl = .58 + .42 * dot(N, normalize(vec3(uSunDir.x, .35, uSunDir.z)));
        float rel = clamp(1. + (web - web2) * 1.9, .45, 1.6);
        vec3 fcol = (uAmb * (.95 + .25 * micro) + uSunCol * uSunK * .17 * max(fl, 0.) * (.25 + .75 * hN) * rel) * mix(1., rel, .55) * (.80 + .20 * f3.g);
        col = mix(col, fcol, clamp(foam, 0., 1.) * .93);
        col += uBio * smoothstep(.10, .60, crest + (big - .5) * .8) * web * web * 1.5 * (.4 + .6 * micro);
        col += uBio * (cap * 3.2 * web * web + trail * .5 * web * web + foam * .30 + wake * web * web * 1.1 + side * web * .5 + pow(f1.g * micro, 4.) * .35);
        col += vec3(1., .72, .42) * uLamp * exp(-max(hd, 0.) / 7.) * (.02 + .10 * foam + .03 * churn);
        col += vec3(.6, .75, 1.) * uFlash * (.05 + .30 * fr + .25 * foam);
        // туман к горизонту — цвет самого неба в эту сторону
        vec3 hz = textureLod(uCube, normalize(vec3(-V.x, .035, -V.z)), 3.6).rgb; float fg = 1. - exp(-pow(dist * uFog, 1.25)); fg = max(fg, smoothstep(420., 820., dist));
        col = mix(col, hz, fg);
        gl_FragColor = vec4(col, 1.); ${OUT} }`,
  });
  const ocean = new THREE.Mesh(og, oceanMat); ocean.frustumCulled = false; ocean.position.y = 0; ocean.renderOrder = 2; root.add(ocean); sea.ocean = ocean;

  /* ── дождь ── */
  const quad = new THREE.BufferGeometry(); quad.setAttribute('position', new THREE.Float32BufferAttribute([-.5, 0, 0, .5, 0, 0, -.5, 1, 0, .5, 1, 0], 3)); quad.setIndex([0, 1, 2, 2, 1, 3]);
  const inst = (n) => { const g = new THREE.InstancedBufferGeometry(); g.index = quad.index; g.attributes.position = quad.attributes.position; const s = new Float32Array(n * 4); for (let i = 0; i < n * 4; i++) s[i] = Math.random(); g.setAttribute('seed', new THREE.InstancedBufferAttribute(s, 4)); g.instanceCount = n; return g; };
  const RAIN = 900, rainG = inst(RAIN);
  const rain = new THREE.Mesh(rainG, mat({
    vertexShader: /* glsl */`attribute vec4 seed; uniform float uT, uRain; uniform vec3 uCamW, uFall; varying float vA; varying vec2 vU;
      void main(){ float L = seed.w < .45 ? 7. : 17.; vec3 bx = vec3(L, 9., L); vec3 p = seed.xyz * bx + uFall * uT * (.85 + .3 * seed.w); p = mod(p - uCamW, bx) - bx * .5; vec3 w = p + uCamW;
        vec3 ax = normalize(uFall), vd = normalize(p), sd = normalize(cross(ax, vd)); float dist = length(p); float len = mix(.34, .62, seed.y), wd = .0032 + dist * .00055;
        w += sd * position.x * wd * 2. - ax * position.y * len; vU = position.xy; vA = smoothstep(.8, 2.2, dist) * (1. - smoothstep(L * .34, L * .5, dist)) * step(seed.w * .999, uRain);
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }`,
    fragmentShader: /* glsl */`varying float vA; varying vec2 vU; uniform vec3 uAmb; uniform float uFlash; void main(){ float a = vA * (1. - abs(vU.x) * 2.) * sin(vU.y * 3.1416) * .42; gl_FragColor = vec4(uAmb * 1.15 + uFlash * 1.5, a); ${OUT} }`,
    uniforms: { uCamW: V3(), uFall: V3(1, -11, 3) }, transparent: true, depthWrite: false }));
  rain.frustumCulled = false; rain.renderOrder = 9; sea.rainMesh = rain; scene?.add(rain);

  /* ── водяная пыль с гребней ── */
  const mist = new THREE.Mesh(inst(420), mat({
    vertexShader: /* glsl */`${GERST} attribute vec4 seed; uniform float uT, uFoam, uDrift; uniform vec2 uWind; uniform vec3 uCam; varying float vA; varying vec2 vU; varying float vS;
      void main(){ float r = 9. + 120. * pow(seed.x, 1.5), an = seed.y * 6.28318; float per = 1.5 + seed.z, tt = uT / per + seed.w * 7., life = fract(tt), cyc = floor(tt);
        an += cyc * 2.399; vec2 q = vec2(sin(an), -cos(an)) * r; vec3 d, n; vec2 fold; float hd = hullDist(q); gerst(q, calmNear(hd), r, d, n, fold);
        vec3 c = vec3(q.x, 0., q.y) + d; float on = smoothstep(.42, .95, fold.x) * uFoam; c.xz += uWind * life * (5. + 5. * seed.w); c.y += .15 + life * .9 - life * life * .8;
        float sz = (.7 + 2.6 * life) * (1. + r * .016); vec4 mv = modelViewMatrix * vec4(c, 1.); vU = vec2(position.x, position.y - .5) * 2.; vS = seed.z;
        vec2 wv = normalize((modelViewMatrix * vec4(uWind.x, 0., uWind.y, 0.)).xy + 1e-4); vec2 o = vec2(position.x, (position.y - .5) * .55) * sz; mv.xy += wv * o.x * 1.7 + vec2(-wv.y, wv.x) * o.y;
        vA = on * sin(life * 3.1416) * smoothstep(3., 9., -mv.z) * smoothstep(1., 3., hd); gl_Position = projectionMatrix * mv; if (vA < .01) gl_Position = vec4(2., 2., 2., 1.); }`,
    fragmentShader: /* glsl */`varying float vA, vS; varying vec2 vU; uniform sampler2D tFoam; uniform vec3 uAmb, uSunCol; uniform float uSunK, uT; void main(){ float r = 1. - dot(vU, vU); if (r < 0.) discard; vec4 n = texture2D(tFoam, vU * vec2(.16, .10) + vS * 5. - vec2(uT * .05, 0.)), g = texture2D(tFoam, vU * vec2(.5, .3) + vS * 3.); float a = r * smoothstep(.25, .95, r * .75 + (n.a - .5) * 1.4 + (g.a - .5) * .8) * vA * .8; gl_FragColor = vec4(uAmb * .95 + uSunCol * uSunK * .25, a); ${OUT} }`,
    transparent: true, depthWrite: false }));
  mist.frustumCulled = false; mist.renderOrder = 8; root.add(mist);

  /* ── льдины и айсберги (погода ice) ── */
  const ICE_FRAG = `varying vec3 vP2, vN2; varying float vTop, vD2; uniform sampler2D tFoam; uniform samplerCube uCube; uniform vec3 uAmb, uSunCol, uSunDir, uCam, uScat; uniform float uSunK, uFog, uFlash;
    void main(){ vec3 n = normalize(cross(dFdx(vP2), dFdy(vP2))); vec3 V = uCam - vP2; float dist = length(V); V /= dist; if (dot(n, V) < 0.) n = -n; n = normalize(mix(n, vN2, .35));
      vec4 f = texture2D(tFoam, vP2.xz * .21 + vP2.y * .13); float up = clamp(n.y, 0., 1.); vec3 alb = mix(vec3(.30, .62, .72), vec3(.86, .92, .96), smoothstep(.35, .85, up + (f.a - .5) * .5));
      float nl = max(dot(n, normalize(uSunDir + vec3(0., .22, 0.))), 0.); vec3 c = alb * (uAmb * (.55 + .55 * up) * 1.25 + uSunCol * uSunK * nl * .34); c += vec3(.02, .22, .27) * uAmb * (1. - up) * smoothstep(1.4, .0, vP2.y - vTop) * 1.3;
      c += uSunCol * uSunK * pow(max(dot(-V, uSunDir), 0.), 5.) * (1. - up) * vec3(.05, .12, .13); c += vec3(.6, .75, 1.) * uFlash * .3;
      vec3 hz = textureLod(uCube, normalize(vec3(-V.x, .035, -V.z)), 3.6).rgb; float fg = max(1. - exp(-pow(dist * uFog, 1.25)), smoothstep(420., 820., dist)); gl_FragColor = vec4(mix(c, hz, fg), 1.); ${OUT} }`;
  let ice = null;
  { // льдина: неровный многоугольник с фаской; айсберг: мятая гора
    const v = [], ix = [], N = 9, rr = Array.from({ length: N }, (_, i) => .72 + .28 * Math.sin(i * 4.1 + 1) * Math.cos(i * 2.3)); v.push(0, .30, 0);
    for (const [k, y] of [[.80, .27], [1, .10], [.92, -.45]]) for (let i = 0; i < N; i++) { const a = i / N * TAU; v.push(Math.sin(a) * rr[i] * k, y, Math.cos(a) * rr[i] * k); }
    for (let i = 0; i < N; i++) { const j = (i + 1) % N; ix.push(0, 1 + i, 1 + j); for (let r = 0; r < 2; r++) { const a = 1 + r * N; ix.push(a + i, a + N + i, a + j, a + j, a + N + i, a + N + j); } }
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex(ix); const n = 72, sd = new Float32Array(n * 4); let h = 7; for (let i = 0; i < n * 4; i++) sd[i] = (h = (h * 16807) % 2147483647) / 2147483647; g.setAttribute('seed', new THREE.InstancedBufferAttribute(sd, 4)); g.instanceCount = n;
    const floes = new THREE.Mesh(g, mat({ vertexShader: `${GERST} attribute vec4 seed; uniform float uDrift; varying vec3 vP2, vN2; varying float vTop, vD2;
      void main(){ float sg = seed.w < .5 ? -1. : 1.; float big = seed.z * seed.z; vec2 c = vec2(sg * (9.5 + 95. * pow(seed.x, 1.45)), mod(seed.y * 230. - uDrift + 150., 230.) - 150.); float R = mix(.9, 5.6, big); c.x += sg * R; float a = seed.w * 40. + uDrift * .01 * sg, ca = cos(a), sa = sin(a);
        vec3 p = position * vec3(R * (1. + .35 * seed.x), .55 + R * .16, R); p.xz = mat2(ca, sa, -sa, ca) * p.xz; vec3 d, nn; vec2 fo; gerst(c, calmNear(hullDist(c)), length(c), d, nn, fo); nn = normalize(mix(nn, vec3(0., 1., 0.), .35));
        vec3 w = vec3(c.x + d.x, d.y + .02, c.y + d.z) + p; w.y -= dot(p.xz, nn.xz / nn.y); vTop = d.y; vP2 = w; vN2 = vec3(0., 1., 0.); gl_Position = projectionMatrix * modelViewMatrix * vec4(w, 1.); }`, fragmentShader: ICE_FRAG, side: THREE.DoubleSide })); floes.frustumCulled = false;
    const bv = [], bi = []; const bergs = [[-205, -330, 62, 40], [150, -420, 90, 52], [-390, -120, 80, 38], [330, -180, 58, 46], [40, -520, 70, 30], [-120, 420, 80, 40]]; let s0 = 3;
    for (const [bx, bz, br, bh] of bergs) { const base = bv.length / 3, A = 16, H = 7; s0 += 5.7; const nz = (a, y) => .62 + .22 * Math.sin(a * 2 + s0) + .16 * Math.sin(a * 5 + s0 * 2 + y * 3) + .10 * Math.sin(a * 9 - s0 + y * 7);
      for (let y = 0; y <= H; y++) for (let i = 0; i < A; i++) { const a = i / A * TAU, t = y / H, top = .55 + .45 * Math.sin(a + s0) * Math.cos(a * 2 - s0), rad = nz(a, t) * (1 - Math.pow(t, 2.2) * .96); bv.push(bx + Math.sin(a) * rad * br, -4 + bh * t * (.45 + .55 * lerp(top, .9, t)) + (y > 2 && y < H ? Math.sin(a * 7 + y * 2.1 + s0) * bh * .035 : 0), bz + Math.cos(a) * rad * br * .7); }
      for (let y = 0; y < H; y++) for (let i = 0; i < A; i++) { const a = base + y * A + i, b = base + y * A + (i + 1) % A; bi.push(a, b, a + A, b, b + A, a + A); } }
    const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute(bv, 3)); bg.setIndex(bi); bg.computeVertexNormals();
    const berg = new THREE.Mesh(bg, mat({ vertexShader: 'varying vec3 vP2, vN2; varying float vTop, vD2; void main(){ vP2 = position; vN2 = normal; vTop = 0.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: ICE_FRAG, side: THREE.DoubleSide })); berg.frustumCulled = false;
    ice = new THREE.Group(); ice.add(floes, berg); ice.visible = false; root.add(ice);
  }

  /* ── свет ── */
  sea.sun = new THREE.DirectionalLight(0xffffff, 1); sea.sun.castShadow = true; root.add(sea.sun, sea.sun.target);
  sea.hemi = new THREE.HemisphereLight(0xffffff, 0x222222, 1); root.add(sea.hemi);

  /* ───────── Погода ───────── */
  let W = null, calm = 0, flash = 0, flashT = 9, rainK = null, tNow = 0; const phase = new Float64Array(8);
  const col = (u, c, k = 1) => u.value.set(c[0] * k, c[1] * k, c[2] * k);
  const waveNow = SEA.WAVES.map(w => ({ dx: 0, dz: 0, k: TAU / w[0], w: Math.sqrt(9.81 * TAU / w[0]), A: 0, Q: 0, L: w[0], ph0: w[0] * 7.13 % TAU }));
  function apply() {
    const k = calm, L = (p) => Array.isArray(p) ? lerp(p[0], p[1], k) : p;
    const az = W.sun.az * DEG, el = W.sun.el * DEG, le = W.sun.lightEl * DEG;
    U.uSunDir.value.set(-Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    sea.sun.position.set(-Math.sin(az) * Math.cos(le), Math.sin(le), -Math.cos(az) * Math.cos(le)).multiplyScalar(40);
    sea.sun.color.setRGB(...W.sun.col); sea.sunK = L(W.sun.k); U.uSunK.value = L(W.sun.k) ; col(U.uSunCol, W.sun.col);
    U.uDisc.value = L(W.sun.disc); U.uGlowK.value = L(W.glowK); col(U.uGlow, W.glow); U.uSlit.value = Math.sin(L(W.slit) * DEG); U.uScud.value = L(W.scud);
    col(U.uDarkA, W.A.dark); col(U.uLiteA, W.A.lite); U.uGrA.value.set(W.A.gam, W.A.sat, W.A.k, W.A.sun || 0); col(U.uMulA, W.A.mul || [1, 1, 1]); const B = W.B || W.A; col(U.uDarkB, B.dark); col(U.uLiteB, B.lite); U.uGrB.value.set(B.gam, B.sat, B.k, B.sun || 0); col(U.uMulB, B.mul || [1, 1, 1]);
    U.uSkyU.value.set(W.ua, W.ub ?? W.ua, 0, 0); U.uCalm.value = W.b ? k : 0; U.uMist.value = W.mist ?? 1; U.uStars.value = L(W.stars || 0); U.uAurora.value = L(W.aurora || 0); if (ice) ice.visible = !!W.ice;
    col(U.uDeep, W.deep); col(U.uScat, W.scat); U.uFog.value = L(W.fog); U.uFoam.value = L(W.foam); U.uChop.value = L(W.chop); if (W.bio) col(U.uBio, W.bio); else U.uBio.value.set(0, 0, 0);
    sea.hemi.color.setRGB(...W.hemi[0]); sea.hemi.groundColor.setRGB(...W.hemi[1]); sea.hemiK = L(W.hemi[2]); const h = W.hemi[0], hk = sea.hemiK * .62; U.uAmb.value.set(h[0] * hk, h[1] * hk, h[2] * hk);
    U.uLamp.value = W.lamp ?? .5; sea.amp = L(W.amp);
  }
  sea.setWeather = async (name) => {
    const w = WEATHER[name] || WEATHER.storm; const [ta, tb] = await Promise.all([sky(w.a), w.b ? sky(w.b) : null]);
    W = w; sea.weather = name; U.tA.value = ta; U.tB.value = tb || ta; for (const n in cache) if (n !== w.a && n !== w.b) cache[n].then(x => { if (x !== U.tA.value && x !== U.tB.value) x.dispose(); }); // в видеопамяти только небо этого рейса
    calm = clamp(sea.calmK); apply(); setWaves(tNow, 1); bakeCube(true); envAt = calm; cubeAt = tNow; return sea;
  };
  sea.calm = (k) => { sea.calmK = clamp(k); };
  sea.lightning = (k = 1) => { flash = k; flashT = 0; const a = (Math.random() - .5) * 1.5; U.uFlashDir.value.set(Math.sin(a), .22 + Math.random() * .3, -Math.cos(a)).normalize(); };
  sea.rain = (k) => { rainK = k; };

  /* ───────── Высота волны ───────── */
  const wind = Math.atan2(.28, 1);                                            // попутная волна: догоняет с кормы слева
  U.uWind.value.set(Math.sin(wind), Math.cos(wind));
  let storm = 1;
  function setWaves(t, st) {
    storm = st; const A = sea.amp * (.35 + .65 * st); U.uAmp.value = A; let sum = 0; for (const w of SEA.WAVES) sum += TAU / w[0] * w[1] * A;
    for (let i = 0; i < 8; i++) { const w = SEA.WAVES[i], o = waveNow[i], a = wind + w[3]; o.dx = Math.sin(a); o.dz = Math.cos(a); o.A = w[1] * A; o.Q = w[2] * Math.min(1.25, .98 / Math.max(sum, .01));
      o.ph = (o.ph0 - o.w * t + o.k * o.dz * SEA.SPEED * t) % TAU; U.uW.value[i].set(o.dx, o.dz, o.k, o.A); U.uQ.value[i].set(o.Q, o.ph, o.L, 0); }
  }
  const hullDist = (x, z) => { const h = SEA.HULL, t = clamp((z - h.z1 + h.bow) / h.bow), hw = h.hw * Math.sqrt(Math.max(1 - t * t, 0)), qx = Math.abs(x) - hw, qy = Math.max(h.z0 - z, z - h.z1); return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0); };
  const _d = [0, 0, 0];
  function disp(x, z) { const m = lerp(.30, 1, smooth(-1, 17, hullDist(x, z))), r = Math.hypot(x, z); let a = 0, b = 0, c = 0;
    for (let i = 0; i < 8; i++) { const w = waveNow[i], A = w.A * m * (1 - smooth(9, 26, r / w.L)), th = w.k * (w.dx * x + w.dz * z) + w.ph, s = Math.sin(th), q = w.Q * A * Math.cos(th); a += q * w.dx; b += A * s; c += q * w.dz; } { const g = U.uBulge.value; if (g.y > .001) { const X = (x * g.x - 15) / 6, Z = (z + 1) / 13; b += g.y * Math.exp(-X * X - Z * Z); } } _d[0] = a; _d[1] = b; _d[2] = c; return _d; }
  const local = (x, z) => { let u = x, v = z; for (let j = 0; j < 4; j++) { disp(u, v); u = x - _d[0]; v = z - _d[2]; } return disp(u, v)[1]; };
  sea.localHeight = local;
  const inv = new THREE.Matrix4(), v = new THREE.Vector3();
  sea.height = (x, z, t) => { let y = SEA.LEVEL; for (let j = 0; j < 3; j++) { v.set(x, y, z).applyMatrix4(inv); v.y = local(v.x, v.z); v.applyMatrix4(root.matrix); y += v.y - y; } return y; };

  /* ───────── Кадр ───────── */
  const eul = new THREE.Euler(), mq = new THREE.Matrix4(), cp = new THREE.Vector3();
  sea.update = (dt, t, motion, cam) => {
    if (!W) return; tNow = t; const m = motion || {}; const st = m.storm ?? 1;
    const dc = sea.calmK - calm; if (Math.abs(dc) > 1e-4) { calm += clamp(dc, -dt * .12, dt * .12); apply(); }
    setWaves(t, st); U.uT.value = t; U.uDrift.value = (t * SEA.SPEED) % 7e4;
    // мир — обратно крену: крен судна Rz(−roll)·Rx(pitch)
    root.rotation.set(-(m.pitch || 0), 0, m.roll || 0, 'XYZ'); root.position.set(0, SEA.LEVEL - (m.heave || 0), 0); root.updateMatrix(); root.updateMatrixWorld(true);
    inv.copy(root.matrix).invert(); U.uRoot.value.setFromMatrix4(root.matrix);
    if (cam) { cam.getWorldPosition(cp); rain.material.uniforms.uCamW.value.copy(cp); U.uCam.value.copy(cp).applyMatrix4(inv); sea.sky.position.set(0, 0, 0); }
    // молния: 2–3 вспышки
    flashT += dt; const f = flashT < .9 ? flash * (Math.exp(-flashT * 16) + .8 * Math.exp(-Math.abs(flashT - .16) * 22) + .5 * Math.exp(-Math.abs(flashT - .37) * 13)) * (1 - smooth(.6, .9, flashT)) : 0; U.uFlash.value = f;
    sea.sun.intensity = sea.sunK; sea.hemi.intensity = sea.hemiK * (1 + f * 3.2);
    const rk = (rainK ?? W.rain) * (1 - smooth(.15, .6, calm)); U.uRain.value = sea.rainLevel = rk; rain.visible = rk > .01;
    const wsp = 6.5 * W.wind * (.4 + .6 * st); rain.material.uniforms.uFall.value.set(U.uWind.value.x * wsp, -12, U.uWind.value.y * wsp).applyAxisAngle(v.set(0, 0, 1), m.roll || 0);
    if (Math.abs(calm - envAt) > .06) { bakeCube(true); envAt = calm; cubeAt = t; } else if (t - cubeAt > 5 || Math.abs(calm - cubeCalm) > .012) { bakeCube(false); cubeAt = t; cubeCalm = calm; }
    sea.updateWave?.(dt, t, m, cam);
  };

  /* ───────── Волна через борт ─────────
     Живёт в судовой системе (планширь, баки и палуба — её берега). Профиль — 9 точек от моря через гребень и губу к палубе,
     ключи по времени; каждая полоса вдоль борта чуть запаздывает. k = 0…1 — тот же отсчёт, что в core.js (удар на .33). */
  const KEYS = [ // k, [наружу, вверх] × 9: спина · спина · гребень · перед губы · кончик · свод · стена · подошва · ложбина
    [.00, 24, -5, 17, -4.4, 13, -3.6, 11, -3.4, 9.5, -3.5, 9.2, -3.6, 9, -3.8, 8, -4.2, 7, -4.8],
    [.13, 24, -5, 16, -2.4, 12, .9, 10.6, 1.25, 9.8, .9, 9.9, .4, 9.7, -.6, 8.8, -1.9, 6.9, -3.2],
    [.22, 23, -5, 14.5, -.8, 10.8, 3.5, 9.0, 4.2, 7.9, 3.5, 8.9, 3.2, 9.3, 1.5, 8.5, -.6, 6.7, -2.4],
    [.285, 22, -5, 13, -.6, 9.0, 4.0, 6.9, 4.5, 5.35, 3.4, 6.5, 3.5, 7.7, 2.1, 7.4, .1, 6.5, -1.7],
    [.335, 21, -5, 12, -1.0, 7.7, 2.9, 5.9, 3.0, 4.45, 1.9, 4.9, 1.8, 5.9, 1.7, 5.7, 1.0, 4.6, .3],
    [.355, 20, -5, 11.5, -1.5, 7.3, 1.75, 5.9, 2.0, 4.42, 1.75, 4.14, 1.15, 4.08, .6, 3.95, .16, 3.3, .02],
    [.50, 20, -5, 11.5, -2.2, 7.2, .7, 6.0, 1.42, 4.38, 1.58, 4.22, 1.0, 4.18, .5, 4.10, .10, 3.6, .0],
    [.72, 20, -5, 11.5, -3.2, 7.2, -.6, 6.1, 1.15, 4.36, 1.50, 4.25, 1.0, 4.22, .5, 4.16, .04, 3.8, -.02],
    [1.0, 20, -5, 11.5, -4.2, 7.2, -2., 6.1, .9, 4.36, 1.4, 4.25, .9, 4.22, .4, 4.16, 0, 3.8, -.05]];
  const prof = (arr, k) => { k = clamp(k); let i = 0; while (i < KEYS.length - 2 && KEYS[i + 1][0] < k) i++; const a = KEYS[i], b = KEYS[i + 1], f = clamp((k - a[0]) / (b[0] - a[0])), p0 = KEYS[Math.max(i - 1, 0)], p1 = KEYS[Math.min(i + 2, KEYS.length - 1)], h = b[0] - a[0];
    for (let j = 0; j < 9; j++) { const g = q => { const m0 = i ? (b[q] - p0[q]) / (b[0] - p0[0]) * h : (b[q] - a[q]), m1 = p1 !== b ? (p1[q] - a[q]) / (p1[0] - a[0]) * h : (b[q] - a[q]), f2 = f * f, f3 = f2 * f; return a[q] * (2 * f3 - 3 * f2 + 1) + m0 * (f3 - 2 * f2 + f) * .8 + b[q] * (3 * f2 - 2 * f3) + m1 * (f3 - f2) * .8; }; arr[j].set(g(1 + j * 2), g(2 + j * 2)); } };
  const wU = { uP: { value: Array.from({ length: 9 }, () => new THREE.Vector2()) }, uP2: { value: Array.from({ length: 9 }, () => new THREE.Vector2()) }, uK: F(), uSide: F(1), uPow: F(1), uSeed: F(), uCamW: V3(), uSunW: V3(), uFront: F(), uWarm: V3(1, .72, .42) };
  const WX = 42, WY = 70, wv = [], wi = []; for (let y = 0; y <= WX; y++) for (let x = 0; x <= WY; x++) wv.push(x / WY, y / WX, 0); for (let y = 0; y < WX; y++) for (let x = 0; x < WY; x++) { const a = y * (WY + 1) + x; wi.push(a, a + 1, a + WY + 1, a + 1, a + WY + 2, a + WY + 1); }
  const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wv, 3)); wg.setIndex(wi);
  const LIT = /* glsl */`vec3 foamLit(vec3 n, float ao){ float nl = .5 + .5 * dot(n, uSunW); return uAmb * (.80 + .35 * n.y) * ao * 1.25 + uSunCol * uSunK * nl * nl * .26 + uWarm * uLamp * .16 * ao + vec3(.6, .75, 1.) * uFlash * .35; }`;
  const WU = 'uniform float uK, uSide, uPow, uSeed, uT, uSunK, uLamp, uFlash, uFront; uniform vec3 uCamW, uSunW, uAmb, uSunCol, uScat, uDeep, uWarm, uBio; uniform sampler2D tFoam, tWave; uniform samplerCube uCube;';
  const wall = new THREE.Mesh(wg, mat({ uniforms: wU, side: THREE.DoubleSide, transparent: true, depthWrite: true,
    vertexShader: /* glsl */`uniform vec2 uP[9], uP2[9]; ${WU} varying vec3 vP, vN; varying vec2 vQ; varying float vE;
      float n1(float x){ return sin(x) * .5 + sin(x * 2.3 + 1.7) * .3 + sin(x * 4.9 + .6) * .2; }
      vec3 surf(float v, float z01){ float z = (z01 - .5) * 44. - 1.; float x = v * 8.; int i = int(min(floor(x), 7.)); float f = x - float(i); int a = max(i - 1, 0), d = min(i + 2, 8);
        float lag = clamp(.5 + .5 * n1(z * .33 + uSeed) + .25 * sin(z * .12 + uSeed), 0., 1.);
        vec2 A = mix(uP[a], uP2[a], lag), B = mix(uP[i], uP2[i], lag), C = mix(uP[i + 1], uP2[i + 1], lag), D = mix(uP[d], uP2[d], lag);
        vec2 p = .5 * (2. * B + (C - A) * f + (2. * A - 5. * B + 4. * C - D) * f * f + (3. * B - A - 3. * C + D) * f * f * f);
        float env = exp(-pow(abs(z) / 13.5, 2.6)); float low = -4.6; float air = 1. - smoothstep(.33, .40, uK);
        p.y = mix(low + (p.y - low) * .35, p.y, env * mix(1., uPow, .7 * air)); p.y += air * smoothstep(-1., 3., p.y) * (n1(z * .55 + uSeed * 3.) * .38 + n1(z * 1.7 + v * 3.) * .10); p.y += (1. - air) * smoothstep(.55, .30, v) * smoothstep(.1, .22, v) * (n1(z * .8 + uT * 1.4) * .45 + n1(z * 2.6 - uT * 2.) * .16 - .25);
        float lip = exp(-pow((v - .5) / .10, 2.)) * air * smoothstep(.12, .28, uK); p.x -= lip * (.35 * n1(z * 1.9 + uSeed) + .20 * n1(z * 5.3)); p.y -= lip * .30 * (n1(z * 3.1 + 2.) + .4);
        p.x -= (1. - air) * smoothstep(.45, .6, v) * (.10 * max(n1(z * 2.2 + uSeed), 0.) + .05 * n1(z * 6. + uT * 3.)); p.x += (1. - env) * 3.;
        return vec3(uSide * p.x, p.y, z); }
      void main(){ float v = position.x, z = position.y; vec3 p = surf(v, z), a = surf(min(v + .006, 1.), z) - surf(max(v - .006, 0.), z), b = surf(v, z + .004) - surf(v, z - .004);
        vec3 n = normalize(cross(a, b) * uSide + 1e-5); vec3 d = p - uCamW; float dl = length(d); // губа не режет глаз: воду раздвигает от камеры
        p += (d / max(dl, .001)) * max(0., 1.15 - dl) * step(.02, dl); vP = p; vN = n; vQ = vec2(v, p.z); vE = exp(-pow(abs(p.z + 1.) / 14., 4.)); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`,
    fragmentShader: /* glsl */`${WU} varying vec3 vP, vN; varying vec2 vQ; varying float vE; ${LIT}
      void main(){ float v = vQ.x, z = vQ.y; vec3 V = uCamW - vP; float dist = length(V); V /= dist; float fall = smoothstep(.33, .39, uK);
        float flow = uT * mix(.42, .95, fall); vec2 uv = vec2(z * .16, v * 2.2 - flow); vec4 f = texture2D(tFoam, uv), g = texture2D(tFoam, vec2(z * .62, v * 1.7 - flow * 1.5) + .3), w = texture2D(tWave, vec2(z * .13, v * 1.3 - flow * .8)); vec4 st = texture2D(tFoam, vec2(z * .55, v * .28 - flow * .30));
        vec3 n = normalize(vN); if (dot(n, V) < 0.) n = -n; n = normalize(n + vec3(0., w.y * .30 + (st.a - .5) * .5, w.x * .36 + (st.b - .5) * .4));
        float lipZ = exp(-pow((v - .47) / .085, 2.)), crest = exp(-pow((v - .30) / .07, 2.)), face = smoothstep(.52, .62, v);
        vec4 str0 = texture2D(tFoam, vec2(z * .30, v * .30 - uT * .5) + .6); float cov = lipZ * 1.25 * smoothstep(.10, .24, uK) + crest * .55 * smoothstep(.16, .27, uK) + face * (.16 + .55 * smoothstep(.24, .34, uK)) * (.5 + st.b) + (1. - smoothstep(.0, .30, v)) * .35 + fall * (.10 + .75 * str0.a);
        float foam = smoothstep(1. - cov * .92, 1.22 - cov * .55, f.r * .75 + st.a * .22 + g.g * .16);
        // истончение: сначала рвётся губа, потом стекает всё
        float thin = fall * (.34 * smoothstep(.36, .43, uK) * smoothstep(.36, .5, v) + smoothstep(.42, .80, uK) * 1.0) + lipZ * .34 * smoothstep(.2, .3, uK) + (1. - smoothstep(.55, 1.25, dist)) * 1.1 + (1. - vE) * 1.2 * step(.12, v); vec4 str = texture2D(tFoam, vec2(z * .42 + .015 * f.a, v * .13 - uT * .30)); float hole = mix(f.r * .45 + g.a * .30 + st.b * .30 + .12, str.a * .80 + str.r * .22 + g.a * .14 + .02, fall); float al = smoothstep(thin - .05, thin + .05, hole); if (al < .06) discard;
        float edge = 1. - smoothstep(.0, .16, hole - thin); foam = max(foam, edge * step(.02, thin));
        float back = pow(max(dot(-V, uSunW), 0.), 2.); float h = smoothstep(-1.5, 4.2, vP.y);
        float ribs = .72 + .56 * st.a; vec3 body = uDeep * 1.4 + uScat * ribs * (uAmb * (.12 + 1.15 * h * h) + uSunCol * vec3(.5, .8, .6) * uSunK * (.06 + .62 * back) * h * h + uWarm * uLamp * .18);
        float fr = .02 + .98 * pow(1. - max(dot(n, V), 0.), 5.); vec3 R = reflect(-V, n); R.y = abs(R.y) + .04; vec3 c = mix(body, textureLod(uCube, R, 2.).rgb, fr * .8);
        vec3 H = normalize(V + uSunW); c += uSunCol * uSunK * pow(max(dot(n, H), 0.), 90.) * .5 + uWarm * uLamp * pow(max(dot(n, normalize(V + vec3(0., .8, 0.))), 0.), 60.) * .35;
        float rel = clamp(1. + (f.r - texture2D(tFoam, uv + vec2(.006, .03)).r) * 1.6, .55, 1.5); c = mix(c, foamLit(n, .72 + .28 * g.g) * rel, foam * .95); c += uBio * (foam * .55 + lipZ * .25);
        gl_FragColor = vec4(c, al); ${OUT} }` }));
  /* пенный язык по палубе */
  const FX = 44, FZ = 34, fv = [], fi = []; for (let z = 0; z <= FZ; z++) for (let x = 0; x <= FX; x++) fv.push(x / FX, z / FZ, 0); for (let z = 0; z < FZ; z++) for (let x = 0; x < FX; x++) { const a = z * (FX + 1) + x; fi.push(a, a + 1, a + FX + 1, a + 1, a + FX + 2, a + FX + 1); }
  const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(fv, 3)); fg.setIndex(fi);
  const flood = new THREE.Mesh(fg, mat({ uniforms: wU, side: THREE.DoubleSide, transparent: true, depthWrite: false,
    vertexShader: /* glsl */`${WU} varying vec3 vP; varying vec4 vS; varying vec3 vN;
      float n1(float x){ return sin(x) * .5 + sin(x * 2.3 + 1.7) * .3 + sin(x * 4.9 + .6) * .2; }
      float H(vec2 q){ float s = q.x, fr = uFront + n1(q.y * .9 + uSeed) * .75 + n1(q.y * 3.1) * .16 - .012 * q.y * q.y, d = fr - s; float run = smoothstep(.33, .36, uK), out1 = smoothstep(.52, .97, uK);
        float bore = .30 * exp(-pow((d - .42) / .42, 2.)) * (1. - smoothstep(.42, .52, uK)); float bodyH = mix(.13, .02, out1) * smoothstep(.0, .5, d) * (1. + .5 * (s / 8.7 - .5) * smoothstep(.45, .6, uK));
        float wash = .035 * sin(s * 2.1 - uK * 46. + n1(q.y) * 2.) * (1. - out1) * smoothstep(.3, 1.5, d); return (bore + bodyH + wash) * run * smoothstep(0., .12, d) * uPow; }
      void main(){ vec2 q = vec2(position.x * 8.9, (position.y - .5) * 16.4 - .2); float h = H(q), e = .12; vN = normalize(vec3(-(H(q + vec2(e, 0.)) - H(q - vec2(e, 0.))) / (2. * e) * -uSide, 1., -(H(q + vec2(0., e)) - H(q - vec2(0., e))) / (2. * e)));
        float fr = uFront + n1(q.y * .9 + uSeed) * .75 + n1(q.y * 3.1) * .16 - .012 * q.y * q.y; vP = vec3(uSide * (4.45 - q.x), .018 + h, q.y); vS = vec4(fr - q.x, h, q); gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }`,
    fragmentShader: /* glsl */`${WU} varying vec3 vP; varying vec4 vS; varying vec3 vN; ${LIT}
      void main(){ float d = vS.x; if (d < 0.) discard; vec3 V = normalize(uCamW - vP); float adv = uFront * .55 - smoothstep(.5, 1., uK) * .8; vec2 q = vec2(vS.z - adv, vS.w); vec4 f = texture2D(tFoam, q / vec2(3.4, 4.3) + uSeed), g = texture2D(tFoam, q / 1.15 + .4), w = texture2D(tWave, q / 3.1 + uT * vec2(.05, .11)), b = texture2D(tFoam, q / 9. + .7);
        float out1 = smoothstep(.45, .97, uK); float cov = 1.25 * exp(-d * 1.1) * (1. - out1) + mix(.78, .10, out1) * (.55 + .9 * b.b) + .30 * exp(-vS.z * .9) * (1. - out1);
        float foam = smoothstep(1. - cov * .92, 1.24 - cov * .55, f.r + (g.g * .26 + (g.a - .5) * .3));
        vec3 n = normalize(vN + vec3(w.x, 0., w.y) * .28); float fr = .02 + .98 * pow(1. - max(dot(n, V), 0.), 5.); vec3 R = reflect(-V, n); R.y = abs(R.y) + .02; vec3 c = mix(uScat * (uAmb * .8 + uWarm * uLamp * .15) + uDeep, textureLod(uCube, R, 2.).rgb, fr);
        c += (uWarm * uLamp * pow(max(dot(n, normalize(V + vec3(0., .9, -.6))), 0.), 70.) * .9 + uSunCol * uSunK * pow(max(dot(n, normalize(V + uSunW)), 0.), 90.) * .5);
        float rel = clamp(1. + (f.r - texture2D(tFoam, (q + vec2(.07, .10)) / vec2(3.4, 4.3) + uSeed).r) * 1.8, .5, 1.5); c = mix(c, foamLit(n, .75 + .25 * g.g) * rel, foam); c += uBio * foam * .4;
        float a = mix(clamp(vS.y * 5.5, 0., .72) * (1. - out1 * .6), 1., foam * .94) * smoothstep(0., .10, d + (g.a - .5) * .16) * (1. - smoothstep(.90, 1., uK)); gl_FragColor = vec4(c, a); ${OUT} }` }));
  /* брызги удара: клочья и капли по баллистике */
  const burst = new THREE.Mesh(inst(620), mat({ uniforms: wU, transparent: true, depthWrite: false,
    vertexShader: /* glsl */`attribute vec4 seed; ${WU} varying vec2 vU; varying float vA, vS2, vL; varying vec3 vC;
      void main(){ float r1 = fract(seed.x * 13.7), r2 = fract(seed.y * 9.1), r3 = fract(seed.z * 23.3), r4 = fract(seed.w * 31.9), big = step(.74, r3); float early = step(seed.w, .3);
        float k0 = early > .5 ? mix(.19, .31, seed.x) : mix(.312, .40, seed.x * seed.x); float tt = (uK - k0) * 5.2, life = mix(.55, 1.35, seed.y) * mix(1., .8, big), u = tt / life; float z = (fract(seed.z * 7.31 + uSeed) - .5) * 21. - 1.; float gust = .55 + .75 * (.5 + .5 * sin(z * 1.3 + uSeed * 5.)) * (.5 + .5 * sin(z * .47 + uSeed));
        vec3 p0, v; if (early > .5) { p0 = vec3(mix(8.6, 5.6, seed.x), 4.0 + .3 * r4, z); v = vec3(-1.5 - 3.5 * r1, .4 + 2.6 * r2 * gust, (r4 - .5) * 1.6); } else { p0 = vec3(4.5 + 1.6 * r1, 1.45 + .5 * r2, z); v = vec3(-.8 - 5.5 * r1 * r4, (1.6 + 5.6 * r2) * gust, (r4 - .5) * 3.2); }
        float dr = mix(.10, .30, big); vec3 p = p0 + v * tt * (1. - dr * tt); p.y -= mix(4.7, 3.2, big) * tt * tt; vec3 vel = v * (1. - 2. * dr * tt) - vec3(0., mix(9.4, 6.4, big) * tt, 0.); p.x *= uSide; vel.x *= uSide;
        vec4 mv = viewMatrix * vec4(p, 1.); vec2 sv = (viewMatrix * vec4(vel, 0.)).xy; float sp = length(sv); sv = sp > .01 ? sv / sp : vec2(0., 1.);
        float w = mix(mix(.010, .030, r2 * r2), mix(.30, .85, r2) * (.55 + 1.1 * u), big), l = mix(w * (1.4 + sp * .55), w * (1.25 + sp * .11), big); vec2 o = vec2(sv.y, -sv.x) * position.x * w + sv * (position.y - .5) * l; mv.xy += o * 1.6;
        vU = vec2(position.x, position.y - .5) * 2.; vS2 = big; vL = l / w; vC = vec3(seed.x, seed.y, u); vA = (u > 0. && u < 1. && p.y > -.1) ? smoothstep(0., .10, u) * (1. - u * u) * smoothstep(.30, 1.2, -mv.z) : 0.; gl_Position = vA > .004 ? projectionMatrix * mv : vec4(2., 2., 2., 1.); }`,
    fragmentShader: /* glsl */`${WU} varying vec2 vU; varying float vA, vS2, vL; varying vec3 vC; ${LIT} void main(){ float r = 1. - dot(vU, vU); if (r < 0.) discard; float a; float sh = 1.;
        if (vS2 > .5) { vec4 n = texture2D(tFoam, vU * vec2(.10, .055 * vL) + vC.xy * 7.), g = texture2D(tFoam, vU * vec2(.42, .20 * vL) + vC.yx * 5.); float body = r * 1.05 + (n.a - .5) * 1.5 + (g.a - .5) * 1.1 + (g.g - .45) * .7 - .22 - vC.z * .38; a = smoothstep(.18, .85, body) * .74 + smoothstep(.30, .42, body + (g.g - .5) * .9) * .15; sh = .78 + .4 * n.a; } else a = smoothstep(0., .5, r) * .9;
        a *= vA; if (a < .01) discard; gl_FragColor = vec4(foamLit(vec3(vU.x * .3, .8, 0.), 1.05) * sh + uBio * .25, a); ${OUT} }` }));
  const waveG = new THREE.Group(); wall.renderOrder = 3; flood.renderOrder = 6; burst.renderOrder = 10; for (const o of [wall, flood, burst]) { o.frustumCulled = false; waveG.add(o); } waveG.visible = false; scene?.add(waveG); sea.waveRoot = waveG;
  const wave = { k: -1, side: 1, power: 1, last: 0 };
  sea.board = (side = 1, power = 1) => { wave.power = power; if (wave.k >= 0 && wave.k < .9) return; wave.k = 0; wave.side = side || 1; wU.uSeed.value = Math.random() * 6; };
  sea.updateWave = (dt, t, m) => {
    const w = m.wave || 0; if (wave.k < 0 && w > .002 && wave.last <= .002) sea.board(m.side || 1, 1); wave.last = w;
    if (wave.k >= 0) { wave.k += dt / 5.2; if (wave.k >= 1) wave.k = -1; }
    const k = wave.k; waveG.visible = k >= 0; U.uBulge.value.set(wave.side, k < 0 ? 0 : 1.5 * smooth(0, .2, k) * (1 - smooth(.3, .55, k)), 0, 0); if (k < 0) return;
    prof(wU.uP.value, k); prof(wU.uP2.value, k - .035 * (1 - smooth(.27, .34, k) * .6) * (1 - smooth(.40, .5, k))); wU.uK.value = k; wU.uSide.value = wave.side; wU.uPow.value = lerp(.72, 1.06, clamp(wave.power)); wU.uCamW.value.copy(cp); wU.uSunW.value.copy(sea.sun.position).normalize().transformDirection(root.matrix);
    wU.uFront.value = 10.2 * (1 - Math.pow(1 - clamp((k - .335) / .17), 2.2)); flood.visible = k > .33; burst.visible = k > .19 && k < .75; wall.visible = k < .9;
  };
  let cubeCalm = 0;
  scene?.add(root);
  await sea.setWeather('storm');
  /* прогрев: один раз нарисовать всё в крошечную цель, чтобы первая волна и льды не дёрнули кадр */
  sea.warm = () => {
    const rt = new THREE.WebGLRenderTarget(16, 8, { type: THREE.HalfFloatType }), c = new THREE.PerspectiveCamera(70, 2, .1, 900), old = renderer.getRenderTarget(), iv = ice.visible, wv = waveG.visible, rv = rain.visible, sh = renderer.shadowMap.enabled;
    c.position.set(0, 1.7, 5); c.updateMatrixWorld(); ice.visible = waveG.visible = rain.visible = wall.visible = flood.visible = burst.visible = true; prof(wU.uP.value, .36); prof(wU.uP2.value, .35); wU.uK.value = .36;
    renderer.shadowMap.enabled = false; renderer.setRenderTarget(rt); for (const o of [root, waveG, rain]) renderer.render(o, c); renderer.setRenderTarget(old); renderer.shadowMap.enabled = sh; ice.visible = iv; waveG.visible = wv; rain.visible = rv; rt.dispose();
  };
  sea.warm();
  return sea;
}
