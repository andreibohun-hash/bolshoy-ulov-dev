/* Живая куча: показ всех тварей. Физику считает core.js (три точки на тварь), здесь — только картинка.
   Инстансинг: вид × уровень детализации = один вызов. Тело гнётся в вершинном шейдере: направление касательной по длине — гладкая функция дуги, точка получается
   интегралом касательной (квадратура Гаусса), поэтому тело не растягивается ни при изгибе, ни при трепыхании. Модель: длина вдоль X, голова +X, спина +Y, длина 1.
   Решения: щупальца гнутся каждое отдельно (aSoft.y — личная фаза, веер считается при загрузке) и ложатся на соседей по карте высот; та же карта (crit.heightTex) затемняет щели между
   телами и рисует тень кучи на досках. Жёсткие виды сгибаются не сильнее своего stiff. Тон видов разведён в GRADE: соседи по куче должны различаться. Выбор — пять сплюснутых шаров по
   меркам самой модели, веса PICK подобраны по буферу номеров (LAB.truth). Тап — crit.pickAt: буфер номеров под пальцем, раз в касание. Стенд lab/critters.html: LAB.strip — лента, LAB.motion — карта движения, LAB.truth — точность выбора. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { SPECIES, SP, BINS, DECK } from './cfg.js';
import { stubGeometry, stubTexture } from './critters-stub.js';

/* ───────── Настройки показа ───────── */
const COARSE = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
export const LOOK = {
  PHONE: COARSE, TEX: [512, 1024, .8],   // на телефоне: карта мелочи, карта крупных, граница по длине тела, м
  LOD_PX: [165, 34], HYST: .13,          // длина тела на экране (точек CSS), выше которой lod0 / lod1; гистерезис
  TRIS: 300000,                          // предел треугольников кучи: выше — уровни сами грубеют
  TANK_MAX: 36, TANK_SUM: 12.5, TANK_LEN: 1.0, // видимых в баке; предел суммы длин (крупных меньше, не слипаются); предел длины крупной твари, м
  PICK: { pen: .45, over: 1.2, up: .04, grow: 1, mid: .12 }, // выбор: штраф за промах мимо тела, за расстояние промаха, надбавка верхним, раздутость тела
  H: { NX: 72, NZ: 116, MAX: 2.5 },      // карта высот кучи: ячейки, потолок в метрах
};
const ST_DECK = 1, ST_FLY = 3, ST_BIN = 4, ST_NET = 6, STRIDE = 20;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, mix = (a, b, k) => a + (b - a) * k, sst = (a, b, v) => { const k = clamp((v - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); }, fr = v => v - Math.floor(v), TAU = Math.PI * 2;

/* ───────── Повадки: как шевелится каждый вид ─────────
   flop: [угол у хвоста, рад; частота, рад/с; длина волны; 0 — вбок, 1 — вверх-вниз]
   swim: [угол, частота]; rip: [волна по краю плавника, доли длины; частота]
   soft: [размах щупалец/плавников; частота; провисание; закрутка кончика]; idle — редкие подёргивания без трепыхания
   limb: [веер щупалец, рад; закрутка кончика, рад; размах волны, рад; частота] — у каждого щупальца свой честный изгиб, длина не меняется
   br: [где дышит (x), ширина, размах, частота]; puff — насколько раздувается; glow — светится само */
const BASE = { flop: [.60, 10.5, 2.6, 0], swim: [.42, 5.5], rip: [.0, 4], soft: [.022, 3.2, .03, 0], idle: .16, br: [.24, .09, .035, 2.6], limb: [0, 0, 0, 1], puff: 0, glow: 0, rough: .56, trans: .35, rel: .45 };
const FEEL = {
  fish: { flop: [.78, 10.5, 2.6, 0] }, big: { flop: [.42, 5.5, 2.2, 0], swim: [.34, 2.8], idle: .10, br: [.2, .1, .02, 1.5], rough: .52, rel: .30 },
  puffer: { flop: [.20, 11, 2, 0], swim: [.22, 6], soft: [.022, 5, 0, 0], br: [.05, .3, .035, 2.4], puff: .13, rough: .56, rel: .7 },
  flat: { flop: [.50, 6.5, 2.4, 1], swim: [.16, 3.2], rip: [.085, 3.4], soft: [.012, 2.4, .02, 0], br: [.2, .14, .05, 1.9], idle: .18, rough: .52, rel: .7 },
  octo: { flop: [.35, 5, 1.6, 1], swim: [.12, 2.2], soft: [.085, 1.15, .30, .30], limb: [.95, 2.6, .75, 1.25], br: [.30, .16, .085, 1.7], idle: .22, rough: .57, trans: .25, rel: 1 },
  squid: { flop: [.34, 5.5, 1.8, 1], swim: [.10, 3], rip: [.045, 3.8], soft: [.060, 1.5, .24, .20], limb: [.42, 1.1, .55, 1.7], br: [.12, .2, .06, 2.2], idle: .2, rough: .50, trans: .45 },
  shell: { flop: [.06, 6.5, 1.5, 1], swim: [.05, 3], soft: [.034, 3.8, .0, 0], br: [0, .2, .01, 2], idle: .12, rough: .54, trans: .1, rel: .8 },
  shrimp: { flop: [.70, 11, 1.2, 1], swim: [.22, 5], soft: [.034, 4.2, .02, 0], br: [0, .3, .02, 3], idle: .2, rough: .50, trans: .6 },
  star: { flop: [.30, 2.4, 1.5, 1], swim: [.1, 1.2], soft: [.05, .9, .05, .06], br: [0, .2, .02, 1], idle: .16, rough: .66, trans: .1, rel: 1.3 },
  jelly: { flop: [.18, 3, 1.4, 1], swim: [.08, 1.6], rip: [.03, 2.1], soft: [.085, 1.3, .26, .12], limb: [.40, .8, .60, 1.35], br: [.26, .22, .16, 2.1], idle: .2, rough: .30, trans: 1, glow: .55, rel: .2 },
  eel: { flop: [1.05, 8, 5.2, 0], swim: [.62, 3.4], soft: [.012, 3, .02, 0], idle: .24, br: [.36, .07, .07, 2.1], rough: .50 },
  turtle: { flop: [.05, 6, 1, 1], swim: [.03, 2], soft: [.16, 3.1, .03, 0], br: [.3, .1, .015, 1.2], idle: .10, rough: .55, trans: .05, rel: 1.2 },
  junk: { flop: [0, 1, 1, 0], swim: [0, 1], soft: [0, 1, 0, 0], idle: 0, br: [0, 1, 0, 1], rough: .55, trans: 0 },
  glass: { flop: [0, 1, 1, 0], swim: [0, 1], soft: [0, 1, 0, 0], idle: 0, br: [0, 1, 0, 1], rough: .16, trans: .9, rel: .05 },
};
const ONE = { angler: { glow: .9, rough: .5 }, tuna: { flop: [.55, 8, 2.2, 0], rel: .28 }, lobster: { flop: [.34, 9, 1.2, 1] } };
/* доводка цвета по видам: [множитель rgb, добавка от яркости rgb] — только насыщенным местам, глаза и брюхо не трогает. Соседи по куче обязаны различаться тоном */
const GRADE = { flounder: [.60, .80, .85, .02, .04, .01], octopus: [.50, .78, .92, 0, 0, .04], crab: [1.0, 1.15, .75, .02, .20, .0], seabass: [.88, .78, .82, 0, 0, .01] };
const HAB = SPECIES.map(s => ({ ...BASE, ...FEEL[s.feel], ...ONE[s.id] }));
export const habits = id => HAB[SP[id]];

/* ───────── Шейдер ───────── */
const VERT_PARS = /* glsl */`
#define HMAX ${LOOK.H.MAX.toFixed(1)}
attribute vec4 iA; attribute vec4 iB; attribute vec4 iC; attribute vec4 iD; attribute vec4 iE; attribute vec4 aSoft; attribute vec4 aLimb; // aLimb: центр щупальца у корня (y, z), место в веере −1…1, x корня (−9 — не щупальце)
/* iA хвост + трепыхание · iB середина + надутость · iC голова + сид · iD верх спины + масштаб · iE номер твари (для точного тапа), плавание, мокрость, режим (0 палуба, 1 сама по себе, 2 бак) */
uniform float uT; uniform vec4 uAt, uFlop, uSwim, uSoft, uBr, uPuff, uLimb; uniform sampler2D uH; uniform vec4 uHb;
varying vec4 vW; varying vec4 vM; varying vec3 vO;
vec3 cPos, cNor;
/* Волна, которая в возне ускоряется. Частоту на лету менять нельзя: фаза = время × частота, и через пять минут рейса любая прибавка проматывает её на сотни радиан — клешни дребезжат. Поэтому две волны с постоянными частотами и плавный переход */
float two(float w, float p, float f) { return mix(sin(w + p), sin(w * 1.7 + p), clamp(f, 0., 1.)); }
void cBend(vec3 pos, vec3 nor) {
  float L = uAt.w * iD.w, seed = iC.w, S = seed * 43.0, sw = iE.y, mode = iE.w;
  /* слои возни: каждый оживает в своё время; больше пятой части кучи разом не шевелится */
  float gate = sin(uT * (.37 + seed * .3) + S) * sin(uT * .23 + S * 1.7), life = smoothstep(.45, .85, gate);
  float f = max(iA.w, life * uPuff.w), r = aSoft.x, ph = aSoft.y * 6.2832 + S;
  vec3 q = pos; bool limb = uLimb.x > 0. && aLimb.w > -1.;
  /* дыхание: жабры, мантия, колокол */
  float bx = (pos.x - uBr.x) / uBr.y, bt = sin(uT * uBr.w * (.85 + seed * .3) + S); bt = mix(bt, bt * abs(bt), .5);
  q.yz *= 1. + exp(-bx * bx) * uBr.z * bt * (1. + iA.w);
  /* надулся ёж */
  q += normalize(pos * vec3(.7, 1., 1.) + vec3(1e-4)) * aSoft.z * iB.w * uPuff.x;
  /* волна по краю плавников и крыльев */
  float e = pos.z * pos.z * 6.; q.y += uSwim.z * min(e, 1.4) * (sw + f * .9 + .10) * two(uT * uSwim.w, pos.x * 8. + S, f);
  /* мягкое: щупальца, ноги, усы, кончики плавников */
  float act = .42 + .58 * life + f * .9 + sw * .5, w1 = uT * uSoft.y;
  if (limb) {
    float lm = max(0., aLimb.w - q.x), k1 = lm / (aLimb.w + .5), sd = sin(ph * 5.3), way = sd < 0. ? -1. : 1., wl = uT * uLimb.w * (.8 + .4 * fract(ph)) + ph;
    float open = mode < .5 ? 1. : mode < 1.5 ? .55 : .20 + .26 * sin(uT * uBr.w * .5 + S), roll = uLimb.y * way * (.45 + .55 * abs(sd)) * (mode > 1.5 ? .35 : 1.), am = uLimb.z * (.40 + .45 * life + .8 * f);
    vec3 C = vec3(min(q.x, aLimb.w), aLimb.xy), D = vec3(-1., 0., 0.), Uy = vec3(0., 1., 0.), Lz = vec3(0., 0., 1.); if (lm > 0.) { C.x = aLimb.w;
      for (int k = 0; k < 4; k++) { float g = k == 0 ? .1127 : k == 1 ? .5 : k == 2 ? .8873 : 1., wg = k == 1 ? .4444 : k == 3 ? 0. : .2778, m = k1 * g;
        float yaw = aLimb.z * uLimb.x * open * smoothstep(-.1, .55, m) + roll * m * m * m * (.8 + .2 * sin(wl * .37)) + am * m * sin(wl - m * 4.6), pit = am * .55 * m * sin(wl * .81 + ph - m * 3.7) + (mode < .5 ? .25 * m : 0.);
        float cy = cos(yaw), sy = sin(yaw), cp = cos(pit), sp = sin(pit); D = vec3(-cy * cp, sp, sy * cp); C += D * (lm * wg); if (k == 3) { Lz = vec3(sy, 0., cy); Uy = vec3(cy * sp, cp, -sy * sp); } }
      q = C + Uy * (q.y - aLimb.x) + Lz * (q.z - aLimb.y); nor = normalize(D * -nor.x + Uy * nor.y + Lz * nor.z); }
  } else {
  q.z += uSoft.x * act * r * two(w1, ph - r * 3.4, f);
  q.y += uSoft.x * act * r * .75 * two(w1 * .83, ph * 1.7 - r * 2.8, f);
  float curl = uSoft.w * r * r * (.55 + .45 * sin(uT * .45 + ph)); q.x += curl * .45; q.y += curl * .32 * (1. - .6 * step(mode, .5)); q.z += curl * .35 * sin(ph * 3.); }
  /* базис в середине тела */
  vec3 A = iB.xyz - iA.xyz, B = iC.xyz - iB.xyz; float la = length(A) + 1e-5, lb = length(B) + 1e-5; A /= la; B /= lb;
  vec3 t = A + B; float tl = length(t); t = tl > .05 ? t / tl : normalize(iC.xyz - iA.xyz + vec3(1e-4));
  float cs = clamp(dot(A, B), -1., 1.), th = acos(cs); th = uPuff.z * (1. - exp(-th / uPuff.z)); // жёсткие тела не складываются бананом
  vec3 n = B - A; n -= t * dot(n, t); float nl = length(n); vec3 up = normalize(iD.xyz - t * dot(iD.xyz, t)); n = nl > 1e-3 ? n / nl : up; vec3 a = cross(t, n);
  vec3 lat = cross(t, up); float un = dot(up, n), ua = dot(up, a), ln = dot(lat, n), la2 = dot(lat, a);
  float Am = th * .785, h0 = (uAt.y - uAt.x) * L, h2 = (uAt.z - uAt.y) * L, s = (q.x - uAt.y) * L;
  /* волны изгиба */
  float t1 = uT * uFlop.y * (.85 + seed * .3) + S, t2 = uT * uSwim.y * (.85 + seed * .3) + S;
  float lift = mix(lat.y, up.y, uFlop.w), U = f * uFlop.x * (.30 + .70 * sin(t1)) * 1.5 * lift, V = f * uFlop.x * .55, SW = sw * uSwim.x;
  vec3 P = iB.xyz, T, UU, LL;
  for (int k = 0; k < 4; k++) {
    float g = k == 0 ? .1127 : k == 1 ? .5 : k == 2 ? .8873 : 1., wg = k == 1 ? .4444 : k == 3 ? 0. : .2778, x = s * g, u = x / L;
    float phi = Am * sin(1.5708 * clamp(x / (x < 0. ? h0 : h2), -1., 1.));
    float env = .22 + .78 * smoothstep(.25, -.55, u);
    float psi = U * u + V * env * sin(t1 * 1.31 + uFlop.z * 2.4 * u) + SW * env * sin(t2 + uFlop.z * 2.2 * u);
    float c = cos(phi), sn = sin(phi); vec3 T0 = t * c + n * sn, N0 = n * c - t * sn, u0 = N0 * un + a * ua, l0 = N0 * ln + a * la2, W = mix(l0, u0, uFlop.w); W = normalize(W);
    float cp = cos(psi), sp = sin(psi); T = T0 * cp + W * sp; P += T * (s * wg);
    if (k == 3) { vec3 W1 = W * cp - T0 * sp; UU = mix(u0, W1, uFlop.w); LL = mix(W1, l0, uFlop.w); }
  }
  P += (UU * q.y + LL * q.z) * L;
  cNor = normalize(T * nor.x + UU * nor.y + LL * nor.z);
  /* тяжесть: мягкое и края плоских свисают на соседей, но не сквозь палубу */
  float sag = uSoft.z * L * (r * r + min(e, 1.2) * uSwim.z * 5.);
  if (mode < .5) { float fl = .006 + seed * .010 + r * .008; float top = texture2D(uH, (P.xz - uHb.xy) * uHb.zw).r * HMAX - .02 + seed * .02 + (q.y - (limb ? aLimb.x : 0.)) * L * .5; P.y -= clamp(P.y - max(top, fl), 0., sag); if (limb) { float up2 = top + .015 - P.y; P.y += max(0., up2) * (1. - smoothstep(.13, .30, up2)) * smoothstep(.05, .5, r); } P.y = max(P.y, fl + max(0., q.y) * .05 * L); }
  else if (mode < 1.5) P += (vec4(0., -1., 0., 0.) * modelMatrix).xyz * sag;
  cPos = P; vO = pos; vM = vec4(mode, aSoft.w, iE.z, seed); vW = vec4((modelMatrix * vec4(P, 1.)).xyz, iE.x);
}
`;
const FRAG_PARS = /* glsl */`
uniform float uT; uniform sampler2D uH; uniform vec4 uHb; uniform vec4 uSkin; uniform float uRel; uniform vec3 uWater, uMul, uAdd;
varying vec4 vW; varying vec4 vM; varying vec3 vO;
float cHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float cNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(cHash(i), cHash(i + vec2(1., 0.)), f.x), mix(cHash(i + vec2(0., 1.)), cHash(i + 1.), f.x), f.y); }
`;
const U = { uT: { value: 0 }, uH: { value: null }, uHb: { value: new THREE.Vector4(0, 0, 1, 1) }, uWater: { value: new THREE.Color(.10, .52, .50) } };

function uniformsOf(sp) {
  const s = SPECIES[sp], h = HAB[sp], g = GRADE[s.id] || [1, 1, 1, 0, 0, 0], v = a => ({ value: new THREE.Vector4(...a) });
  return {
    uAt: v([...s.at, s.len]), uFlop: v(h.flop), uSwim: v([...h.swim, ...h.rip]), uSoft: v(h.soft), uBr: v(h.br), uLimb: v(h.limb), uPuff: v([h.puff, h.glow, mix(4.5, .45, Math.pow(s.stiff, .7)), h.idle]), uRel: { value: h.rel }, uMul: { value: new THREE.Vector3(...g.slice(0, 3)) }, uAdd: { value: new THREE.Vector3(...g.slice(3)) }, uSkin: v([h.rough, h.trans, h.glow, s.len]),
  };
}
const own = SPECIES.map((s, i) => uniformsOf(i));
function inject(sh, sp, lit) {
  Object.assign(sh.uniforms, U, own[sp]);
  sh.vertexShader = VERT_PARS + sh.vertexShader;
  if (lit) sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', 'cBend(position, normal); vec3 objectNormal = cNor;').replace('#include <begin_vertex>', 'vec3 transformed = cPos;');
  else { sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', 'cBend(position, normal); vec3 transformed = cPos;'); return; }
  sh.fragmentShader = FRAG_PARS + sh.fragmentShader
    .replace('#include <map_fragment>', `#include <map_fragment>
      { vec3 c = diffuseColor.rgb; float hi = max(c.r, max(c.g, c.b)), sa = smoothstep(.35, .8, (hi - min(c.r, min(c.g, c.b))) / (hi + 1e-3)); diffuseColor.rgb = mix(c, c * uMul + dot(c, vec3(.4, .45, .15)) * uAdd, sa); }
      /* личный оттенок и яркость: соседи одного вида не сливаются в пятно */
      { float a = (fract(vM.w * 17.3) - .5) * .13, b = 1. + (fract(vM.w * 5.7) - .5) * .16; vec3 k = vec3(.57735), c = diffuseColor.rgb; diffuseColor.rgb = max(vec3(0.), c * cos(a) + cross(k, c) * sin(a) + k * dot(k, c) * (1. - cos(a))) * b; }
      float cMode = vM.x, cTank = step(1.5, cMode), cWet = vM.z;`)
    .replace('#include <roughnessmap_fragment>', `
      /* мокрая плёнка: пятнами, широкий мягкий блик; капли видны только вблизи */
      vec2 cu = vec2(vO.x, atan(vO.z, vO.y) * .16) * uSkin.w;
      float film = cNoise(cu * 21. + vM.w * 37.) * .6 + cNoise(cu * 55. + vM.w * 11.) * .4;
      float roughnessFactor = mix(uSkin.x + .22, uSkin.x + .08 - .17 * smoothstep(.42, .72, film), cWet);
      vec2 cg = cu * 46.; cg.x -= uT * .22 * (vM.w - .4); vec2 ci = floor(cg), cf = fract(cg) - .5; float ch = cHash(ci + vM.w * 91.);
      vec2 cd = cf - (vec2(ch, cHash(ci + 7.3)) - .5) * .55; float cr = .10 + .16 * fract(ch * 17.), near = 1. - smoothstep(.10, .45, fwidth(cg.y) + fwidth(cg.x));
      float drop = step(.74, ch) * smoothstep(cr, cr * .55, length(cd)) * near * cWet * (1. - cTank);
      roughnessFactor = mix(roughnessFactor, .16, drop);`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition); /* рельеф кожи: из рисунка и мелкой зернистости — он ломает блик, иначе мокрое читается как пластик */
        float fine = 1. - smoothstep(.25, .9, fwidth(cu.x * 150.) + fwidth(cu.y * 150.)); float lum = dot(diffuseColor.rgb, vec3(.35, .5, .15));
        float hh = drop * dot(cd, cd) * -.012 + (film * .0036 + lum * .0045 + cNoise(cu * 150. + vM.w * 5.) * .0005 * fine) * uRel * (1. - cTank * .5); vec3 r1 = cross(py, normal), r2 = cross(normal, px); float dt = dot(px, r1);
        normal = normalize(abs(dt) * normal - sign(dt) * (dFdx(hh) * r1 + dFdy(hh) * r2)); }`)
    .replace('#include <aomap_fragment>', `
      vec3 cN = inverseTransformDirection(normal, viewMatrix); float NV = saturate(dot(normal, normalize(vViewPosition)));
      float ao = 1.;
      if (cMode < .5) { float top = texture2D(uH, (vW.xz - uHb.xy) * uHb.zw).r * ${LOOK.H.MAX.toFixed(1)}, d = top - vW.y; ao = 1. - .80 * smoothstep(-.015, .19, d); }
      ao *= mix(.50, 1., smoothstep(-.95, .30, cN.y));
      vec3 aoc = pow(vec3(ao), vec3(1.12, 1., .92));
      float fres = pow(1. - NV, 3.);
      reflectedLight.directDiffuse *= mix(aoc, vec3(1.), .30); reflectedLight.indirectDiffuse *= aoc * 1.28;
      reflectedLight.directSpecular *= mix(ao, 1., .25) * (1. - .75 * cTank); reflectedLight.indirectSpecular *= ao * ao * (1. + 2.4 * fres * cWet) * (1. - .8 * cTank);
      /* просвечивает: плавники, медуза, кальмар */
      float tr = vM.y * uSkin.y; reflectedLight.indirectDiffuse += diffuseColor.rgb * tr * ao * (.10 + .30 * fres);
      totalEmissiveRadiance += diffuseColor.rgb * uSkin.z * vM.y * (.55 + .30 * sin(uT * 1.7 + vM.w * 40. - vO.x * 5.) + fres * .6);`)
    .replace('#include <opaque_fragment>', `
      if (cTank > .5) { /* вода бака: теплота уходит, по спинам ходят блики */
        float ca = sin(vW.z * 9. + uT * 1.3 + sin(vW.x * 7. - uT)) * sin(vW.x * 11. - uT * 1.1 + sin(vW.z * 6. + uT * .7)); ca = pow(max(0., ca), 2.);
        outgoingLight = outgoingLight * mix(vec3(1.), vec3(.72, 1.02, 1.0), .55) * 1.15 + diffuseColor.rgb * (.36 + ca * .55 * max(0., cN.y)) * vec3(.85, 1.05, 1.) + uWater * .035; }
      #include <opaque_fragment>`);
}
const makeSkin = (sp, map) => { const m = new THREE.MeshStandardMaterial({ map, roughness: 1, metalness: 0, side: THREE.DoubleSide }); m.onBeforeCompile = sh => inject(sh, sp, true); m.customProgramCacheKey = () => 'critter-skin'; m.envMapIntensity = 1; m.shadowSide = THREE.DoubleSide; return m; };
const makeDepth = sp => { const m = new THREE.MeshDepthMaterial(); m.onBeforeCompile = sh => inject(sh, sp, false); m.customProgramCacheKey = () => 'critter-depth'; return m; };
const makeMask = (sp, color = 0xffffff) => { const m = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, fog: false, toneMapped: false }); m.onBeforeCompile = sh => inject(sh, sp, false); m.customProgramCacheKey = () => 'critter-mask'; return m; };

/* номера вместо цвета: RG — номер твари, B — удаление (0 — пусто). Только лежащие на палубе */
const makeId = sp => { const m = makeMask(sp); m.blending = THREE.NoBlending; m.onBeforeCompile = sh => { inject(sh, sp, false); sh.fragmentShader = 'varying vec4 vW; varying vec4 vM;\nvoid main() { if (vM.x > .5) discard; float i = floor(vW.w + .5); gl_FragColor = vec4(mod(i, 256.) / 255., floor(i / 256.) / 255., (1. + floor(clamp(1. / gl_FragCoord.w / 20., 0., 1.) * 254.)) / 255., 1.); }'; }; m.customProgramCacheKey = () => 'critter-id'; return m; };

/* ───────── Загрузка моделей ───────── */
function plain(attr, size, fill) { // сжатые атрибуты → обычные float, недостающее — заполнить
  const n = attr.count, out = new Float32Array(n * size); for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) out[i * size + k] = k < attr.itemSize ? attr.getComponent(i, k) : fill; return new THREE.BufferAttribute(out, size);
}
function fromMesh(m) {
  const g = new THREE.BufferGeometry(), a = m.geometry.attributes, n = a.position.count; m.updateWorldMatrix(true, false);
  g.setAttribute('position', plain(a.position, 3, 0).applyMatrix4(m.matrixWorld)); if (a.normal) g.setAttribute('normal', plain(a.normal, 3, 0).applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(m.matrixWorld)));
  g.setAttribute('uv', a.uv ? plain(a.uv, 2, 0) : new THREE.BufferAttribute(new Float32Array(n * 2), 2)); g.setAttribute('aSoft', a.color ? plain(a.color, 4, 0) : new THREE.BufferAttribute(new Float32Array(n * 4), 4));
  g.setIndex(m.geometry.index ? new THREE.BufferAttribute(new Uint16Array(m.geometry.index.array), 1) : null); if (!a.normal) g.computeVertexNormals(); return g;
}
const SHARED = ['position', 'normal', 'uv', 'aSoft', 'aLimb'];
/* Щупальца модели узнаём по личной фазе (aSoft.y): для каждого — центр у корня и место в веере; уровни детализации берут веер у самого подробного */
function limbs(geos, on) {
  const fan = new Map(); geos.forEach((g, l) => {
    if (g.attributes.aLimb) return; const n = g.attributes.position.count, P = g.attributes.position.array, A = g.attributes.aSoft.array, out = new Float32Array(n * 4); for (let i = 0; i < n; i++) out[i * 4 + 3] = -9; g.setAttribute('aLimb', new THREE.BufferAttribute(out, 4)); if (!on) return;
    const by = new Map(); for (let i = 0; i < n; i++) if (A[i * 4] > .015) { const k = Math.round(A[i * 4 + 1] * 64); let w = by.get(k); if (!w) by.set(k, w = []); w.push(i); }
    const list = []; for (const [k, v] of by) { let x1 = -9, x0 = 9; for (const i of v) { x1 = Math.max(x1, P[i * 3]); x0 = Math.min(x0, P[i * 3]); } if (x1 - x0 < .12 || x0 > -.25) continue; // короткое или у мантии — это плавник, не щупальце
      let y = 0, z = 0, c = 0; for (const i of v) if (P[i * 3] > mix(x0, x1, .55)) { y += P[i * 3 + 1]; z += P[i * 3 + 2]; c++; } list.push({ k, v, x1, y: y / c, z: z / c }); }
    if (!l) { if (list.length < 3) return; list.sort((a, b) => a.z - b.z || a.y - b.y).forEach((w, q) => fan.set(w.k, { ...w, f: q / (list.length - 1) * 2 - 1 })); }
    for (const w of list) { let r = fan.get(w.k); if (!r) for (const q of fan.values()) if (!r || Math.abs(q.k - w.k) < Math.abs(r.k - w.k)) r = q; if (r) for (const i of w.v) { out[i * 4] = r.y; out[i * 4 + 1] = r.z; out[i * 4 + 2] = r.f; out[i * 4 + 3] = r.x1; } }
  }); return fan.size;
}
/* уменьшить карту до загрузки в видеопамять */
async function shrink(t, size) {
  const im = t.image; if (!im || Math.max(im.width, im.height) <= size) return; const k = size / Math.max(im.width, im.height), w = Math.round(im.width * k), h = Math.round(im.height * k); let r;
  try { r = await createImageBitmap(im, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); if (r.width !== w) throw 0; } catch { r = document.createElement('canvas'); r.width = w; r.height = h; r.getContext('2d').drawImage(im, 0, 0, w, h); }
  t.image = r; t.needsUpdate = true; im.close && im.close();
}
const texMB = t => { const i = t && t.image; return i ? i.width * i.height * 4 * 4 / 3 / 1048576 : 0; };
const triCount = g => (g.index ? g.index.count : g.attributes.position.count) / 3;

/* полуширина и полувысота тела на пяти станциях цепочки — для выбора пальцем */
function profile(g, s, arms) {
  const P = g.attributes.position.array, A = g.attributes.aSoft.array, at = [s.at[0], (s.at[0] + s.at[1]) / 2, s.at[1], (s.at[1] + s.at[2]) / 2, s.at[2]], out = []; at.forEach((x, k) => { let w = 0, h = 0; for (let i = 0; i < P.length / 3; i++) if (Math.abs(P[i * 3] - x) < .085 && A[i * 4] < .3) { w = Math.max(w, Math.abs(P[i * 3 + 2])); h = Math.max(h, Math.abs(P[i * 3 + 1])); } const r = s.r[k >> 1], m = .93; if (arms && k < 2) return out.push(r * .55, s.v * .6); out.push(Math.max(.02, w ? w * s.len * m : r), Math.max(.02, h ? h * s.len * m : s.v)); }); return out;
}
/* наибольший вылет модели от оси (с плавниками, ногами, щупальцами) на семи станциях от хвоста до носа — чтобы отбирать тварей под пальцем и не терять мечи и хвосты */
const stations = s => [-.5, s.at[0], (s.at[0] + s.at[1]) / 2, s.at[1], (s.at[1] + s.at[2]) / 2, s.at[2], .5];
function reach(g, s, h, arms) {
  const P = g.attributes.position.array, X = stations(s); return X.map((x, k) => { const a = k ? (X[k - 1] + x) / 2 : -9, b = k < 6 ? (x + X[k + 1]) / 2 : 9; let r = 0; for (let i = 0; i < P.length; i += 3) if (P[i] >= a - .03 && P[i] <= b + .03) r = Math.max(r, Math.hypot(P[i + 1], P[i + 2])); return (r + .045 + h.puff + (arms && k < 4 ? [.34, .28, .16, .08][k] : 0)) * s.len; });
}
function inst(geo, cap) { // общая форма + свой буфер экземпляров
  const g = new THREE.InstancedBufferGeometry(); g.index = geo.index; for (const k of SHARED) g.setAttribute(k, geo.attributes[k]);
  const b = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * STRIDE), STRIDE, 1); b.setUsage(THREE.DynamicDrawUsage);
  ['iA', 'iB', 'iC', 'iD', 'iE'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(b, 4, i * 4))); g.instanceCount = 0; g.userData = { buf: b, arr: b.array, cap, tris: triCount(geo) }; return g;
}
const meshOf = (g, m, d) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.matrixAutoUpdate = false; if (d) o.customDepthMaterial = d; return o; };
const flush = (g, n) => { const b = g.userData.buf; g.instanceCount = n; if (n) { b.clearUpdateRanges(); b.addUpdateRange(0, n * STRIDE); b.needsUpdate = true; } };

/* Верх спины: мировой верх, спроецированный поперёк тела; когда тело встаёт свечкой — прежний верх, чтобы спина не прыгала. keep — Float32Array[3] памяти */
function upOf(p, o, side, keep, k, out) {
  let tx = p[o + 6] - p[o], ty = p[o + 7] - p[o + 1], tz = p[o + 8] - p[o + 2], l = Math.hypot(tx, ty, tz) || 1e-4; tx /= l; ty /= l; tz /= l;
  let kx = keep[k], ky = keep[k + 1], kz = keep[k + 2], d = kx * tx + ky * ty + kz * tz; kx -= tx * d; ky -= ty * d; kz -= tz * d; l = Math.hypot(kx, ky, kz); if (l < .05) { kx = -tz; ky = 0; kz = tx; l = Math.hypot(kx, kz) || 1; } kx /= l; ky /= l; kz /= l;
  const w = 1 - ty * ty, a = sst(.03, .30, w), s = 1 / Math.sqrt(w + 1e-6); kx = mix(kx, -ty * tx * s, a); ky = mix(ky, w * s, a); kz = mix(kz, -ty * tz * s, a); l = Math.hypot(kx, ky, kz); if (l < .02) { kx = 0; ky = 1; kz = 0; l = 1; } kx /= l; ky /= l; kz /= l;
  keep[k] = kx; keep[k + 1] = ky; keep[k + 2] = kz; const c = Math.cos(side), sn = Math.sin(side), lx = ty * kz - tz * ky, ly = tz * kx - tx * kz, lz = tx * ky - ty * kx;
  out[0] = kx * c + lx * sn; out[1] = ky * c + ly * sn; out[2] = kz * c + lz * sn;
}

export async function loadCritters({ base = 'assets/critters/', renderer = null, onProgress = null } = {}) {
  /* ───────── формы и кожа ───────── */
  const kinds = SPECIES.map((s, i) => ({ id: s.id, sp: i, id3: () => makeId(i), geo: null, map: null, skin: null, depth: null, stub: true }));
  let index = {}; try { const r = await fetch(base + 'index.json', { cache: 'no-cache' }); if (r.ok) index = await r.json(); } catch {}
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder); let done = 0;
  await Promise.all(kinds.map(async K => {
    const rec = index[K.id]; if (rec) try {
      const g = await loader.loadAsync(base + (rec.file || K.id + '.glb')), by = {}; let map = null; g.scene.updateMatrixWorld(true);
      g.scene.traverse(o => { if (!o.isMesh) return; let q = o, m = null; while (q && !(m = /lod(\d)/i.exec(q.name))) q = q.parent; by[m ? +m[1] : 0] = fromMesh(o); map = map || o.material.map; });
      const g0 = by[0] || by[1] || by[2]; if (g0) { K.geo = [g0, by[1] || g0, by[2] || by[1] || g0]; K.map = map; K.stub = false; }
    } catch (e) { console.warn('критер', K.id, e.message); }
    if (K.map && LOOK.PHONE) await shrink(K.map, SPECIES[K.sp].len < LOOK.TEX[2] ? LOOK.TEX[0] : LOOK.TEX[1]);
    if (!K.geo) { K.geo = [0, 1, 2].map(l => stubGeometry(K.id, l)); }
    K.limbs = limbs(K.geo, HAB[K.sp].limb[0] > 0); if (HAB[K.sp].limb[0] > 0 && !K.limbs) own[K.sp].uLimb.value.x = 0;
    K.reach = reach(K.geo[0], SPECIES[K.sp], HAB[K.sp], K.limbs > 0); K.prof = profile(K.geo[0], SPECIES[K.sp], K.limbs > 0);
    if (!K.map) K.map = stubTexture(K.id); K.map.anisotropy = Math.min(8, renderer ? renderer.capabilities.getMaxAnisotropy() : 4);
    K.skin = makeSkin(K.sp, K.map); K.skinOne = makeSkin(K.sp, K.map); K.depth = makeDepth(K.sp); onProgress && onProgress(++done / kinds.length);
  }));

  const root = new THREE.Group(); root.name = 'critters'; root.matrixAutoUpdate = false;
  const crit = { root, kinds, LOOK, quality: 1, upAt: (i, out = [0, 1, 0]) => { out[0] = ups[i * 3]; out[1] = ups[i * 3 + 1]; out[2] = ups[i * 3 + 2]; return out; }, stats: { tris: 0, calls: 0, shown: 0, ms: 0, lod: [0, 0, 0], shadowTris: 0, bias: 1 } };

  /* ───────── карта высот кучи: пятна-тени на палубе и затемнение щелей между телами ───────── */
  const { NX, NZ, MAX } = LOOK.H, HX = DECK.X + .35, HZ0 = DECK.Z0 - .35, HZ1 = DECK.Z1 + .35, hc = new Float32Array(NX * NZ), hb = new Float32Array(NX * NZ), hd = new Uint8Array(NX * NZ), kx = NX / (HX * 2), kz = NZ / (HZ1 - HZ0);
  const htex = new THREE.DataTexture(hd, NX, NZ, THREE.RedFormat, THREE.UnsignedByteType); htex.minFilter = htex.magFilter = THREE.LinearFilter; htex.unpackAlignment = 1; htex.needsUpdate = true; U.uH.value = htex; U.uHb.value.set(-HX, HZ0, 1 / (HX * 2), 1 / (HZ1 - HZ0));
  crit.heightTex = htex; crit.heightAt = (x, z) => { const a = clamp((x + HX) * kx | 0, 0, NX - 1), b = clamp((z - HZ0) * kz | 0, 0, NZ - 1); return hb[a + b * NX]; };
  const spot = (x, y, z, r) => { const cx = (x + HX) * kx - .5, cz = (z - HZ0) * kz - .5, rx = r * kx, rz = r * kz, x0 = Math.max(0, Math.ceil(cx - rx)), x1 = Math.min(NX - 1, Math.floor(cx + rx)), z0 = Math.max(0, Math.ceil(cz - rz)), z1 = Math.min(NZ - 1, Math.floor(cz + rz)), i2 = 1 / (rx * rz);
    for (let b = z0; b <= z1; b++) for (let a = x0, o = b * NX + x0; a <= x1; a++, o++) if (hc[o] < y && (a - cx) * (a - cx) + (b - cz) * (b - cz) < rx * rz) hc[o] = y; };
  function heights() {
    hc.fill(0); const { n, st, sp, p } = core; for (let i = 0; i < n; i++) if (st[i] === ST_DECK) { const s = SPECIES[sp[i]], o = i * 9, r = s.r, v = s.v * .55, thin = Math.max(.075, r[1] * .92);
      const x1 = p[o + 3], y1 = p[o + 4], z1 = p[o + 5]; spot(x1, y1 + v, z1, thin); spot(p[o + 6], p[o + 7] + v, p[o + 8], Math.max(.07, r[2] * .85)); if (s.len > .6) { spot(p[o], p[o + 1] + v * .6, p[o + 2], Math.max(.07, r[0] * .8)); spot((x1 + p[o + 6]) / 2, (y1 + p[o + 7]) / 2 + v, (z1 + p[o + 8]) / 2, thin * .9); spot((x1 + p[o]) / 2, (y1 + p[o + 1]) / 2 + v, (z1 + p[o + 2]) / 2, thin * .8); } }
    /* размытие 1-2-1 в две стороны */
    for (let b = 0; b < NZ; b++) for (let a = 0, o = b * NX; a < NX; a++, o++) hb[o] = (hc[a ? o - 1 : o] + 2 * hc[o] + hc[a < NX - 1 ? o + 1 : o]) * .25;
    for (let b = 0; b < NZ; b++) { const u = b ? -NX : 0, d = b < NZ - 1 ? NX : 0; for (let a = 0, o = b * NX; a < NX; a++, o++) hd[o] = Math.min(255, (hb[o + u] + 2 * hb[o] + hb[o + d]) * .25 * 255 / MAX + .5); }
    htex.needsUpdate = true;
  }
  /* мягкая тень кучи на досках */
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(HX * 2, HZ1 - HZ0).rotateX(-Math.PI / 2).translate(0, .012, (HZ0 + HZ1) / 2), new THREE.ShaderMaterial({
    uniforms: { uH: U.uH, uHb: U.uHb, uK: { value: .80 } }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: 'varying vec2 v; uniform vec4 uHb; void main() { v = (position.xz - uHb.xy) * uHb.zw; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec2 v; uniform sampler2D uH; uniform float uK; void main() { vec2 e = vec2(1. / ${NX}., 1. / ${NZ}.); float h = 0.; for (int i = 0; i < 4; i++) { vec2 o = vec2(i == 0 || i == 3 ? -1. : 1., i < 2 ? -1. : 1.) * e * .9; h += texture2D(uH, v + o).r; } h *= .25 * ${MAX.toFixed(1)}; vec2 b = smoothstep(vec2(0.), vec2(.03), v) * smoothstep(vec2(0.), vec2(.03), 1. - v); gl_FragColor = vec4(.010, .016, .022, uK * smoothstep(.0, .16, h) * b.x * b.y); }`,
  })); shade.renderOrder = -1; shade.matrixAutoUpdate = false; shade.visible = false; root.add(shade); crit.deckShade = shade;

  /* ───────── привязка к уровню ───────── */
  let inLevel = null, core = null, cam3 = null, moved = null, last = null, keep = null, ups = null, sph = null, lod = null, scl = null, deep = null, lists = [], shadows = [], tick = 0, hDirty = true, shDirty = true;
  crit.bind = c => {
    core = c; const n = c.n, need = new Uint16Array(SPECIES.length); for (let i = 0; i < n; i++) need[c.sp[i]]++;
    last = new Float32Array(n * 11).fill(1e9); keep = new Float32Array(n * 3); ups = new Float32Array(n * 3); sph = new Float32Array(n * 4); lod = new Uint8Array(n).fill(2); scl = new Float32Array(n); moved = new Uint8Array(n); deep = new Float32Array(n).fill(1);
    for (let i = 0; i < n; i++) { keep[i * 3 + 1] = 1; scl[i] = .95 + fr(c.seed[i] * 7.31) * .11; }
    for (const K of kinds) { const k = K.sp, m = need[k];
      if (m > ((lists[k] && lists[k][0].geometry.userData.cap) || 0)) { if (lists[k]) for (const o of [...lists[k], shadows[k]]) { root.remove(o); drop(o.geometry); }
        lists[k] = K.geo.map((g, l) => { const o = meshOf(inst(g, m), K.skin); o.receiveShadow = true; o.name = K.id + l; root.add(o); return o; });
        const w = shadows[k] = meshOf(inst(K.geo[2], m), ghost, K.depth); w.castShadow = true; w.name = K.id + '-тень'; w.userData.n = 0; w.onBeforeShadow = () => { w.geometry.instanceCount = w.userData.n; }; w.onAfterShadow = () => { w.geometry.instanceCount = 0; }; root.add(w); }
      if (lists[k]) { for (const o of lists[k]) o.visible = m > 0, o.geometry.instanceCount = 0; shadows[k].visible = m > 0; shadows[k].userData.n = 0; } }
    /* в видеопамяти — карты только этого рейса; снятая вернётся сама, если тварь понадобится в кино или в руке */
    let mb = 0; for (const K of kinds) if (need[K.sp]) { mb += texMB(K.map); if (renderer) renderer.initTexture(K.map); } else K.map.dispose(); crit.stats.texMB = mb; inLevel = need;
    tanks = []; tankOf = new Int16Array(n).fill(-1); known = new Uint8Array(n); fresh = true; hDirty = shDirty = true; out = -1; shade.visible = true; tick = 0; buildTanks();
  };
  const ghost = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
  const drop = g => { for (const k of SHARED) g.deleteAttribute(k); g.index = null; g.dispose(); };

  /* ───────── плавание в баках ─────────
     Путь — чистая функция времени: три точки тела берутся с одного пути с отставанием, поэтому тело само ложится по дуге. a — вдоль борта, b — вглубь, h — высота */
  let tanks = [], tankOf = null, known = null, fresh = true, boxes = null;
  crit.setBins = b => { boxes = b; if (core) { tanks = []; tankOf.fill(-1); known.fill(0); fresh = true; buildTanks(); } };
  function buildTanks() {
    const src = boxes || BINS.filter(b => b.kind === 'tank').map(b => ({ box: new THREE.Box3(new THREE.Vector3(b.at[0] - .55, .12, b.at[1] - 1.9), new THREE.Vector3(b.at[0] + .55, 1.35, b.at[1] + 1.9)), level: 1 }));
    tanks = src.map((s, k) => s && s.box ? { k, s, list: [], next: 0, front: s.box.min.x + s.box.max.x < 0 ? 1 : -1 } : null);
  }
  const S0 = [0, 0, 0]; let swimUp = null;
  function path(w, t, out) { // точка пути твари w в момент t; swimUp — подсказка верха (на стекле — от стекла)
    const { q1, q2, q3, dir } = w, B = w.B; let a, b, h; const sm = v => { const i = Math.floor(v), f = v - i; return i + 1 - Math.pow(1 - f, 2.6); }; // толчок и накат
    switch (w.how) {
      case 'school': { const th = t * .62 * dir + (w.k % 12) * .13 + (w.k % 24 < 12 ? 0 : Math.PI) + w.tank * 1.7; a = Math.cos(th) * B.a * .84 + (q1 - .5) * .5; b = Math.sin(th) * B.b * .72 + (q2 - .5) * B.b * .7; h = .5 + .14 * Math.sin(t * .31 + w.tank) + (q3 - .5) * .72 + .02 * Math.sin(t * 1.3 + q1 * 9); break; }
      case 'jet': { const v = sm(t * (.46 + q1 * .03) + q2 * 9), th = v * .62 * dir + w.ang * TAU; a = Math.cos(th) * B.a * (.55 + .4 * q1); b = Math.sin(th) * B.b * (.5 + .4 * q2); h = clamp(.06 + .88 * w.lane + .16 * Math.sin(v * .9 + q1 * TAU), 0, 1); break; }
      case 'jelly': { const v = sm(t * .34 + q2 * 9); a = (q1 - .5) * 2 * B.a * .92 + .10 * Math.sin(t * .23 + q3 * 9); b = (q3 - .5) * 2 * B.b * .8 + .06 * Math.sin(t * .31 + q1 * 9); h = .5 + .34 * Math.sin(v * .62 + q3 * TAU); break; }
      case 'floor': { const v = t * .10 * (.7 + q3 * .6), s = v + .16 * Math.sin(v * 9 + q1 * 9); a = B.a * .93 * Math.sin(s * 1.1 + q1 * TAU); b = B.b * .85 * Math.sin(s * .83 + q2 * TAU); h = 0; break; }
      case 'glass': { a = B.a * .9 * Math.sin(t * .021 * dir + q1 * TAU); h = .5 + .36 * Math.sin(t * .017 + q2 * TAU); b = 0; break; }
      case 'hover': { a = (q1 - .5) * 2 * B.a * .85 + .28 * Math.sin(t * .17 * dir + q2 * 9); b = (q2 - .5) * 2 * B.b * .8 + .1 * Math.sin(t * .23 + q3 * 9); h = .14 + .72 * q3 + .035 * Math.sin(t * .9 + q1 * 9); break; }
      default: { const th = t * w.om * dir + w.ang * TAU; a = Math.cos(th) * B.a * (.62 + .34 * q2); b = Math.sin(th) * B.b * (.45 + .45 * q3); h = .10 + .80 * w.lane + .05 * Math.sin(t * .5 + q2 * 9); }
    }
    if (w.how !== 'floor' && w.how !== 'glass') h = clamp(h * .9 + .05 - .30 * b * w.T.front / B.b, 0, 1); // у стекла ниже, в глубине выше: сверху видно всех
    out[0] = a; out[1] = h; out[2] = b;
  }
  const HOW = { fish: 'loop', big: 'loop', flat: 'loop', puffer: 'hover', octo: 'jet', squid: 'jet', shell: 'floor', shrimp: 'loop', star: 'glass', jelly: 'jelly', eel: 'loop', turtle: 'loop' };
  function admit(i, now) {
    const T = tanks[core.bin[i]]; if (!T) { tankOf[i] = -2; return; } const live = T.list.filter(w => w.out < 0); if (live.length >= LOOK.TANK_MAX || live.reduce((a, w) => a + SPECIES[w.sp].len * w.sc, 0) > LOOK.TANK_SUM) { if (fresh) { tankOf[i] = -2; return; } live[0].out = now; } // полный бак: новичок сменяет старожила
    const s = SPECIES[core.sp[i]], sd = core.seed[i], bx = T.s.box, k = T.next++, o = i * 9, sc = Math.min((s.len < .6 ? .74 : .68) - .08 * fr(sd * 5.7), LOOK.TANK_LEN / s.len), half = s.r[1] * sc;
    const w = { i, sp: core.sp[i], k, tank: T.k, T, at: fresh ? -1e3 : now, out: -1, sc, q1: fr(k * .8567 + .13), q2: fr(k * .7339 + .41), q3: fr(k * .6287 + .29), ang: fr(k * .7549 + .2), lane: fr(k * .5698 + .07), dir: 1, p: new Float32Array(9), from: core.p.slice(o, o + 9), keep: new Float32Array([0, 1, 0]), up: new Float32Array(3), how: HOW[s.feel] || 'loop',
      B: { a: (bx.max.z - bx.min.z) / 2 - .12 - s.len * sc * .22, b: Math.max(.08, (bx.max.x - bx.min.x) / 2 - .05 - half * .9) }, side0: core.side[i], swim: 1 };
    if (s.id === 'mackerel') w.how = 'school'; else if (s.id === 'star') w.how = k % 5 < 2 ? 'floor' : 'glass'; else if (s.id === 'octopus' && k % 4 === 3) w.how = 'floor'; else if (s.id === 'flounder' && k % 3 === 0) w.how = 'floor'; else if (s.id === 'shrimp' && k % 3) w.how = 'hover'; else if (s.id === 'angler') w.how = 'hover';
    w.dir = w.how === 'floor' || w.how === 'glass' || w.how === 'hover' ? (k % 2 ? 1 : -1) : (T.k + core.sp[i]) % 2 ? 1 : -1; w.om = .36 + .03 * w.q3; // вид ходит в одну сторону, поэтому не сбивается в кучу if (s.w === 2) w.om *= .72; if (s.feel === 'flat') w.om *= .72;
    w.lag = w.how === 'floor' ? 0 : w.how === 'school' ? s.len * sc * .34 / 1.0 : s.len * sc * .34 / (w.om * w.B.a * .85); T.list.push(w); tankOf[i] = T.k;
  }
  const smo = [new Float32Array(3), new Float32Array(3), new Float32Array(3)];
  function swimmer(w, now) {
    const s = SPECIES[w.sp], bx = w.T.s.box, cz = (bx.min.z + bx.max.z) / 2, f = w.T.front, cx = (bx.min.x + bx.max.x) / 2 + (w.how === 'glass' ? 0 : f * .13), lv = w.T.s.level, H = (bx.max.y - bx.min.y) * (lv === undefined ? 1 : .6 + .4 * clamp(lv, 0, 1)), m = s.v * w.sc, p = w.p, L = s.len * w.sc;
    const y = h => bx.min.y + m + .03 + h * Math.max(.05, H - m * 2 - .10); swimUp = null;
    if (w.how === 'floor' || w.how === 'glass' || w.how === 'hover' || w.how === 'jelly') {
      path(w, now, S0); let a = S0[0], h = S0[1], b = S0[2], dx, dy = 0, dz;
      if (w.how === 'glass') { b = f * ((bx.max.x - bx.min.x) / 2 - .02 - s.v * w.sc * .5) * (w.k % 2 ? 1 : -1); const g = now * .05 * w.dir + w.q3 * 9; dx = 0; dy = Math.sin(g); dz = Math.cos(g); swimUp = [b > 0 ? -1 : 1, 0, 0]; }
      else if (w.how === 'jelly') { const g = .35 * Math.sin(now * .3 + w.q1 * 9), e = .35 * Math.cos(now * .23 + w.q2 * 9); dx = g; dy = 1; dz = e; swimUp = [f, 0, 0]; }
      else if (w.how === 'hover') { const g = w.q1 * TAU + 1.1 * Math.sin(now * .19 + w.q3 * 9) + now * .06 * w.dir; dx = Math.cos(g) * .8; dz = Math.sin(g); dy = .14 * Math.sin(now * .7 + w.q2 * 9); }
      else { path(w, now + .5, smo[0]); const vx = smo[0][2] - b, vz = smo[0][0] - a, g = Math.atan2(vz, vx); if (w.g === undefined) w.g = g; const goal = s.id === 'crab' ? g + Math.PI / 2 * (w.k % 2 ? 1 : -1) : g; let d = goal - w.g; d = Math.atan2(Math.sin(d), Math.cos(d)); w.g += d * .02; dx = Math.cos(w.g); dz = Math.sin(w.g); }
      const l = Math.hypot(dx, dy, dz) || 1, X = cx + b, Y = w.how === 'floor' ? bx.min.y + s.v * w.sc + .01 : y(h), Z = cz + a;
      for (let k = 0; k < 3; k++) { const t = (s.at[k] - s.at[1]) * L / l; p[k * 3] = X + dx * t; p[k * 3 + 1] = Y + dy * t; p[k * 3 + 2] = Z + dz * t; }
    } else for (let k = 0; k < 3; k++) { path(w, now - (2 - k) * w.lag, S0); p[k * 3] = cx + S0[2]; p[k * 3 + 1] = y(S0[1]); p[k * 3 + 2] = cz + S0[0]; }
    /* вход после броска: тварь тонет там, где упала, и плавно втягивается в свой путь */
    const t = now - w.at; w.scale = w.sc; w.side = 0; w.swim = w.how === 'floor' || w.how === 'glass' ? .25 : 1; w.flop = 0;
    if (t < 2.4) { const e = sst(.15, 2.4, t), sink = .42 * (1 - Math.exp(-2.6 * t)); for (let k = 0; k < 9; k++) { let v = w.from[k]; if (k % 3 === 1) v = Math.max(v - sink, bx.min.y + .12); p[k] = mix(v, p[k], e); } w.scale = mix(1, w.sc, sst(0, .9, t)); w.side = Math.atan2(Math.sin(w.side0), Math.cos(w.side0)) * (1 - sst(0, 1.1, t)); w.flop = .7 * (1 - sst(.2, 1.4, t)); }
    if (w.out >= 0) w.scale *= 1 - sst(0, .7, now - w.out);
    if (swimUp) { w.keep[0] = swimUp[0]; w.keep[1] = swimUp[1]; w.keep[2] = swimUp[2]; } upOf(p, 0, w.side, w.keep, 0, w.up);
    if (swimUp) { let tx = p[6] - p[0], ty = p[7] - p[1], tz = p[8] - p[2], l = Math.hypot(tx, ty, tz) || 1; tx /= l; ty /= l; tz /= l; const d = swimUp[0] * tx, x = swimUp[0] - tx * d, Y = -ty * d, z = -tz * d, m2 = Math.hypot(x, Y, z) || 1; w.up[0] = x / m2; w.up[1] = Y / m2; w.up[2] = z / m2; }
  }

  /* ───────── кадр ───────── */
  const pl = new Float32Array(24), fru = new THREE.Frustum(), pv = new THREE.Matrix4(), cnt = SPECIES.map(() => [0, 0, 0]), scnt = new Uint16Array(SPECIES.length), tmp = [0, 0, 0], camP = new THREE.Vector3();
  function put(g, j, p, o, flop, puff, seed, up, u, scale, ao, swim, wet, mode) {
    const a = g.userData.arr; let k = j * STRIDE; a[k++] = p[o]; a[k++] = p[o + 1]; a[k++] = p[o + 2]; a[k++] = flop; a[k++] = p[o + 3]; a[k++] = p[o + 4]; a[k++] = p[o + 5]; a[k++] = puff; a[k++] = p[o + 6]; a[k++] = p[o + 7]; a[k++] = p[o + 8]; a[k++] = seed;
    a[k++] = up[u]; a[k++] = up[u + 1]; a[k++] = up[u + 2]; a[k++] = scale; a[k++] = ao; a[k++] = swim; a[k++] = wet; a[k] = mode;
  }
  const inside = (x, y, z, r) => { for (let k = 0; k < 24; k += 4) if (pl[k] * x + pl[k + 1] * y + pl[k + 2] * z + pl[k + 3] < -r) return false; return true; };
  let view = 390, bias = 1;
  const level = (px, was) => { const [a, b] = LOOK.LOD_PX, h = LOOK.HYST; return px > a * (was === 0 ? 1 - h : 1 + h) ? 0 : px > b * (was <= 1 ? 1 - h : 1 + h) ? 1 : 2; };
  crit.time = 0; crit.own = own;
  crit.update = (dt, cam, motion) => {
    U.uT.value = (crit.time += dt); if (!core) return; const t0 = performance.now(), { n, sp, st, p, side, flop, puff, seed } = core, S = crit.stats; tick++; cam3 = cam;
    cam.updateMatrixWorld(); pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); fru.setFromProjectionMatrix(pv, cam.coordinateSystem); fru.planes.forEach((q, k) => { pl[k * 4] = q.normal.x; pl[k * 4 + 1] = q.normal.y; pl[k * 4 + 2] = q.normal.z; pl[k * 4 + 3] = q.constant; }); camP.setFromMatrixPosition(cam.matrixWorld);
    if (renderer) view = renderer.domElement.clientHeight || view; const ppm = cam.projectionMatrix.elements[5] * view * .5 * bias * crit.quality; for (const c of cnt) c[0] = c[1] = c[2] = 0; scnt.fill(0);
    /* кто сдвинулся; спящие берут прошлый верх и сферу */
    let any = false; for (let i = 0; i < n; i++) {
      const s = st[i]; if (s === ST_BIN) { if (!known[i]) { known[i] = 1; admit(i, crit.time); hDirty = true; } continue; }
      if (known[i]) { known[i] = 0; const T = tanks[tankOf[i]]; if (T) T.list = T.list.filter(w => w.i !== i); tankOf[i] = -1; }
      const o = i * 9, l = i * 11; if (s !== ST_DECK && s !== ST_FLY && s !== ST_NET) { if (last[l + 10] !== s) { last[l + 10] = s; hDirty = shDirty = true; } continue; }
      let m = last[l + 9] !== side[i] || last[l + 10] !== s; for (let k = 0; k < 9 && !m; k++) if (last[l + k] !== p[o + k]) m = true; moved[i] = m ? 1 : 0;
      if (m) { any = true; for (let k = 0; k < 9; k++) last[l + k] = p[o + k]; last[l + 9] = side[i]; last[l + 10] = s; upOf(p, o, side[i], keep, i * 3, tmp); const u = i * 3, q = SPECIES[sp[i]], j = i * 4; ups[u] = tmp[0]; ups[u + 1] = tmp[1]; ups[u + 2] = tmp[2];
        sph[j] = (p[o] + p[o + 6] + p[o + 3]) / 3; sph[j + 1] = (p[o + 1] + p[o + 7] + p[o + 4]) / 3; sph[j + 2] = (p[o + 2] + p[o + 8] + p[o + 5]) / 3; sph[j + 3] = q.len * .56 + .03; }
    }
    fresh = false; if (any) hDirty = shDirty = true;
    if (hDirty && (tick % 3 === 0 || tick < 3)) { heights(); hDirty = any; }
    let tris = 0, shown = 0; S.lod[0] = S.lod[1] = S.lod[2] = 0;
    for (let i = 0; i < n; i++) {
      const s = st[i]; if (s !== ST_DECK && s !== ST_FLY && s !== ST_NET) continue; const j = i * 4, k = sp[i], x = sph[j], y = sph[j + 1], z = sph[j + 2], o = i * 9, mode = s === ST_DECK ? 0 : 1, wet = y < .3 ? 1 : .86;
      if (shDirty) put(shadows[k].geometry, scnt[k]++, p, o, flop[i], puff[i], seed[i], ups, i * 3, scl[i], 1, 0, 1, mode);
      if (!inside(x, y, z, sph[j + 3])) continue; const d = Math.max(.25, Math.hypot(x - camP.x, y - camP.y, z - camP.z) - sph[j + 3] * .5), v = lod[i] = level(SPECIES[k].len * ppm / d, lod[i]), g = lists[k][v].geometry;
      put(g, cnt[k][v]++, p, o, flop[i], puff[i], seed[i], ups, i * 3, scl[i], i, 0, wet, mode); tris += g.userData.tris; shown++; S.lod[v]++;
    }
    for (const T of tanks) if (T && T.list.length) {
      const b = T.s.box; if (T.list.some(w => w.out >= 0 && crit.time - w.out > .7)) T.list = T.list.filter(w => { if (w.out >= 0 && crit.time - w.out > .7) { tankOf[w.i] = -2; return false; } return true; });
      if (!inside((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2, 2.1)) continue;
      for (const w of T.list) { swimmer(w, crit.time); const q = w.p, L = SPECIES[w.sp].len * w.scale, x = q[3], y = q[4], z = q[5]; if (!inside(x, y, z, L * .56)) continue; const d = Math.max(.3, Math.hypot(x - camP.x, y - camP.y, z - camP.z)), v = w.lod = level(L * ppm / d, w.lod === undefined ? 2 : w.lod), g = lists[w.sp][v].geometry;
        put(g, cnt[w.sp][v]++, q, 0, w.flop, puff[w.i] || (SPECIES[w.sp].feel === 'puffer' ? sst(.6, .95, Math.sin(crit.time * .23 + w.q1 * 9)) : 0), seed[w.i], w.up, 0, w.scale, 1, w.swim, .2, 2); tris += g.userData.tris; shown++; S.lod[v]++; }
    }
    let calls = 1, sh = 0; for (let k = 0; k < SPECIES.length; k++) { const l = lists[k]; if (!l) continue; for (let v = 0; v < 3; v++) { flush(l[v].geometry, cnt[k][v]); if (cnt[k][v]) calls++; } if (shDirty) { const w = shadows[k]; flush(w.geometry, scnt[k]); w.geometry.instanceCount = 0; w.userData.n = scnt[k]; } sh += shadows[k].userData.n * shadows[k].geometry.userData.tris; }
    shDirty = false; bias = clamp(bias * (tris > LOOK.TRIS ? .97 : tris < LOOK.TRIS * .85 ? 1.01 : 1), .45, 1);
    contour(cam); S.tris = tris; S.calls = calls; S.shown = shown; S.shadowTris = sh; S.bias = bias; S.ms += (performance.now() - t0 - S.ms) * .1;
  };

  /* ───────── контур: силуэт одной твари в маленькую маску, обводка — прямоугольником вокруг неё ───────── */
  function offscreen(target, sc, cm) { // нарисовать мимо кадра и вернуть всё, как было
    const R = renderer, rt = R.getRenderTarget(), ac = R.autoClear, al = R.getClearAlpha(), sm = R.shadowMap.autoUpdate, su = R.shadowMap.needsUpdate, ar = R.info.autoReset; R.getClearColor(clr); R.info.autoReset = false; R.shadowMap.autoUpdate = false; R.shadowMap.needsUpdate = false; R.autoClear = true; R.setClearColor(0, 0);
    R.setRenderTarget(target); R.render(sc, cm); R.setRenderTarget(rt); R.setClearColor(clr, al); R.autoClear = ac; R.shadowMap.autoUpdate = sm; R.shadowMap.needsUpdate = su; R.info.autoReset = ar;
  }
  /* твари j на экране: семь станций в долях полукадра (sX, sY), удаление sW и радиус sR (мир). Продолжения за крайние точки — по касательной */
  const sX = new Float32Array(7), sY = new Float32Array(7), sW = new Float32Array(7), sR = new Float32Array(7);
  function project(j, e) {
    const K = kinds[core.sp[j]], s = SPECIES[K.sp], p = core.p, o = j * 9, ka = (s.at[0] + .5) / (s.at[1] - s.at[0]), kb = (.5 - s.at[2]) / (s.at[2] - s.at[1]);
    for (let q = 0; q < 7; q++) { let x, y, z; if (q === 0 || q === 6) { const a = q ? o + 6 : o, b = o + 3, k = q ? kb : ka; x = p[a] + (p[a] - p[b]) * k; y = p[a + 1] + (p[a + 1] - p[b + 1]) * k; z = p[a + 2] + (p[a + 2] - p[b + 2]) * k; } else { const v = o + (q - 1 >> 1) * 3; if (q & 1) { x = p[v]; y = p[v + 1]; z = p[v + 2]; } else { x = (p[v] + p[v + 3]) * .5; y = (p[v + 1] + p[v + 4]) * .5; z = (p[v + 2] + p[v + 5]) * .5; } }
      const w = e[3] * x + e[7] * y + e[11] * z + e[15], d = Math.max(w, .05); sW[q] = w; sX[q] = (e[0] * x + e[4] * y + e[8] * z + e[12]) / d; sY[q] = (e[1] * x + e[5] * y + e[9] * z + e[13]) / d; sR[q] = K.reach[q] * scl[j]; }
  }
  let out = -1; const MS = 512, mask = new THREE.WebGLRenderTarget(MS, MS, { generateMipmaps: false }), mScene = new THREE.Scene(), mCam = new THREE.Camera(), mMesh = {}, tX = new Float32Array(5), tY = new Float32Array(5), tZ = new Float32Array(5), occ = [], occN = new Uint8Array(SPECIES.length), OCC = 24, crop = new THREE.Matrix4(), v4 = new THREE.Vector4(), clr = new THREE.Color(); mCam.matrixAutoUpdate = false; mScene.matrixWorldAutoUpdate = false;
  const ring = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false, uniforms: { m: { value: mask.texture }, r: { value: new THREE.Vector4() }, px: { value: new THREE.Vector2() }, c: { value: new THREE.Color(1, .86, .55) }, k: { value: 0 }, uT: U.uT },
    vertexShader: 'uniform vec4 r; varying vec2 v; void main() { v = uv; gl_Position = vec4(r.xy + position.xy * r.zw, 0., 1.); }',
    fragmentShader: `uniform sampler2D m; uniform vec2 px; uniform vec3 c; uniform float k, uT; varying vec2 v;
      void main() { float a = 0., f = 0., w = 0.; for (int i = 0; i < 16; i++) { float t = float(i) * .3927; vec2 d = vec2(cos(t), sin(t)) * px; a += texture2D(m, v + d * .6).r; f += texture2D(m, v + d * 1.7).r; w += texture2D(m, v + d * 4.2).r + texture2D(m, v + d * 6.4).r; } a /= 16.; f /= 16.; w /= 32.;
        float line = smoothstep(.02, .42, f) * (1. - smoothstep(.55, 1., a)), glow = w * (1. - a), inner = a * (1. - w); float s = line * .95 + glow * .5 + inner * .30; gl_FragColor = vec4(c * vec3(1.18, 1.04, .82), clamp(s, 0., 1.) * k); #include <colorspace_fragment>
      }`.replace('#include <colorspace_fragment>', '\n#include <colorspace_fragment>\n') }));
  ring.frustumCulled = false; ring.renderOrder = 900; ring.visible = false; root.add(ring); let ringK = 0;
  crit.outline = (i, color) => { if (i !== out) { ringK = i >= 0 && out >= 0 ? .6 : 0; out = i; } if (color !== undefined && color !== null) ring.material.uniforms.c.value.set(color); else ring.material.uniforms.c.value.setRGB(1, .80, .42); };
  function contour(cam) {
    ring.visible = false; if (out < 0 || !renderer || (core.st[out] !== ST_DECK && core.st[out] !== ST_FLY)) return; const i = out, k = core.sp[i], o = i * 9, p = core.p, s = SPECIES[k];
    /* прямоугольник на экране */
    let x0 = 9, x1 = -9, y0 = 9, y1 = -9; const e = pv.elements; tX.fill(9); for (let q = -1; q < 4; q++) { let x, y, z; if (q < 0) { x = p[o] + (p[o] - p[o + 3]) * .5; y = p[o + 1] + (p[o + 1] - p[o + 4]) * .5; z = p[o + 2] + (p[o + 2] - p[o + 5]) * .5; } else if (q === 3) { x = p[o + 6] + (p[o + 6] - p[o + 3]) * .6; y = p[o + 7] + (p[o + 7] - p[o + 4]) * .6; z = p[o + 8] + (p[o + 8] - p[o + 5]) * .6; } else { x = p[o + q * 3]; y = p[o + q * 3 + 1]; z = p[o + q * 3 + 2]; }
      const w = e[3] * x + e[7] * y + e[11] * z + e[15]; if (w < .12) continue; const X = (e[0] * x + e[4] * y + e[8] * z + e[12]) / w, Y = (e[1] * x + e[5] * y + e[9] * z + e[13]) / w, r = (s.r[1] * 1.35 + .05) / w, rx = r * cam.projectionMatrix.elements[0], ry = r * cam.projectionMatrix.elements[5]; tX[q + 1] = X; tY[q + 1] = Y; tZ[q + 1] = w; x0 = Math.min(x0, X - rx); x1 = Math.max(x1, X + rx); y0 = Math.min(y0, Y - ry); y1 = Math.max(y1, Y + ry); }
    x0 = Math.max(x0, -1.04); y0 = Math.max(y0, -1.04); x1 = Math.min(x1, 1.04); y1 = Math.min(y1, 1.04); if (x1 <= x0 || y1 <= y0) return; const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hx = (x1 - x0) / 2, hy = (y1 - y0) / 2;
    const lv = Math.min(1, lod[i]), key = k * 3 + lv, m = mMesh[key] || (mMesh[key] = meshOf(inst(kinds[k].geo[lv], 1), makeMask(k))); put(m.geometry, 0, p, o, core.flop[i], core.puff[i], core.seed[i], ups, i * 3, scl[i], 1, 0, 0, core.st[i] === ST_DECK ? 0 : 1); flush(m.geometry, 1); for (const q in mMesh) mMesh[q].visible = mMesh[q] === m; if (!m.parent) mScene.add(m);
    /* соседи, которые могут закрыть: пересекают прямоугольник и не целиком позади. Рисуются чёрным со своей глубиной — остаётся только видимая часть силуэта */
    occN.fill(0); const far = Math.hypot(sph[i * 4] - camP.x, sph[i * 4 + 1] - camP.y, sph[i * 4 + 2] - camP.z) + sph[i * 4 + 3], P0 = cam.projectionMatrix.elements[0], P5 = cam.projectionMatrix.elements[5]; let nb = 0;
    for (let j = 0; j < core.n; j++) { if (j === i || core.st[j] !== ST_DECK) continue; const x = sph[j * 4], y = sph[j * 4 + 1], z = sph[j * 4 + 2], r = sph[j * 4 + 3], w = e[3] * x + e[7] * y + e[11] * z + e[15]; if (w < -r || Math.hypot(x - camP.x, y - camP.y, z - camP.z) - r > far) continue;
      project(j, e); let near = false; for (let q = 0; q < 6 && !near; q++) {
        const wa = sW[q], wb = sW[q + 1], R = Math.max(sR[q], sR[q + 1]), wm = Math.min(wa, wb); if (wm < R + .1) { near = Math.max(wa, wb) > -R; continue; } const g = R / wm; if (Math.max(sX[q], sX[q + 1]) + g * P0 < x0 || Math.min(sX[q], sX[q + 1]) - g * P0 > x1 || Math.max(sY[q], sY[q + 1]) + g * P5 < y0 || Math.min(sY[q], sY[q + 1]) - g * P5 > y1) continue;
        /* глубже всего тела цели в этом месте экрана — закрыть не может */
        const X = (sX[q] + sX[q + 1]) / 2, Y = (sY[q] + sY[q + 1]) / 2; let t0 = 1e9, dz = 0; for (let c = 0; c < 5; c++) { const t = Math.abs(tX[c] - X) + Math.abs(tY[c] - Y); if (t < t0) { t0 = t; dz = tZ[c]; } } near = wm - R < dz + s.r[1] * .5; }
      if (!near) continue;
      const h = core.sp[j]; if (occN[h] >= OCC) continue; const q = occ[h] || (occ[h] = meshOf(inst(kinds[h].geo[1], OCC), makeMask(h, 0))); if (!q.parent) mScene.add(q); put(q.geometry, occN[h]++, p, j * 9, core.flop[j], core.puff[j], core.seed[j], ups, j * 3, scl[j], 1, 0, 0, 0); nb++; }
    for (let h = 0; h < occ.length; h++) if (occ[h]) { occ[h].visible = occN[h] > 0; flush(occ[h].geometry, occN[h]); } crit.stats.outlineNear = nb; crit.stats.outlineTris = occ.reduce((a, o, h) => a + (o ? occN[h] * o.geometry.userData.tris : 0), 0);
    crop.set(1 / hx, 0, 0, -cx / hx, 0, 1 / hy, 0, -cy / hy, 0, 0, 1, 0, 0, 0, 0, 1); mCam.projectionMatrix.multiplyMatrices(crop, cam.projectionMatrix); mCam.matrixWorld.copy(cam.matrixWorld); mCam.matrixWorldInverse.copy(cam.matrixWorldInverse); mCam.matrixWorldAutoUpdate = false;
    offscreen(mask, mScene, mCam);
    const u = ring.material.uniforms, W = view * cam.projectionMatrix.elements[5] / cam.projectionMatrix.elements[0]; u.r.value.set(cx, cy, hx, hy); u.px.value.set(1 / (hx * W), 1 / (hy * view)); ringK += (1 - ringK) * .3; u.k.value = ringK * (.90 + .10 * Math.sin(crit.time * 5)); ring.visible = true;
  }

  /* ───────── выбор под лучом ───────── */
  const hitP = new THREE.Vector3();
  crit.pick = (ray, maxDist = 12, padPx = 14) => {
    if (!core) return null; const { n, st, sp, p } = core, O = ray.origin, D = ray.direction, pad = cam3 ? padPx / (cam3.projectionMatrix.elements[5] * view * .5) : .03; const PK = LOOK.PICK; let best = -1, bs = 1e9, bt = 0; // pad — радиан на палец
    for (let i = 0; i < n; i++) {
      if (st[i] !== ST_DECK) continue; const s = SPECIES[sp[i]], o = i * 9, mx = p[o + 3] - O.x, my = p[o + 4] - O.y, mz = p[o + 5] - O.z, tm = mx * D.x + my * D.y + mz * D.z, R = s.len * .62; if (tm < -R || tm > maxDist + R) continue; const q = R + tm * pad; if (mx * mx + my * my + mz * mz - tm * tm > q * q) continue;
      /* пять сплюснутых шаров вдоль цепочки; ширина и высота сняты с самой модели, сплюснуты по спине твари */
      const F = kinds[sp[i]].prof, arms = HAB[sp[i]].limb[0] > 0, ux = ups[i * 3], uy = ups[i * 3 + 1], uz = ups[i * 3 + 2], du = D.x * ux + D.y * uy + D.z * uz, sc0 = scl[i]; // пучок щупалец редкий: сквозь него видно соседей
      for (let k = 0; k < 5; k++) {
        const a = (k >> 1) * 3 + o, h = k & 1, soft = arms && k < 2, r = F[k * 2] * sc0 * PK.grow, e = F[k * 2] / F[k * 2 + 1] - 1, x = (h ? (p[a] + p[a + 3]) * .5 : p[a]) - O.x, y = (h ? (p[a + 1] + p[a + 4]) * .5 : p[a + 1]) - O.y, z = (h ? (p[a + 2] + p[a + 5]) * .5 : p[a + 2]) - O.z;
        const cu = (x * ux + y * uy + z * uz) * e, X = x + ux * cu, Y = y + uy * cu, Z = z + uz * cu, dx = D.x + ux * du * e, dy = D.y + uy * du * e, dz = D.z + uz * du * e, d2 = dx * dx + dy * dy + dz * dz, t = (X * dx + Y * dy + Z * dz) / d2; if (t < .05 || t > maxDist) continue; const ex = X - dx * t, ey = Y - dy * t, ez = Z - dz * t, miss = Math.sqrt(ex * ex + ey * ey + ez * ez); if (miss > r + t * pad * 1.2) continue;
        /* точное попадание: побеждает ближняя точка входа; промах в пределах пальца штрафуется, но верхняя тварь важнее */
        const enter = miss < r ? t - Math.sqrt((r * r - miss * miss) / d2) : t, over = Math.max(0, miss - r) / (t * pad + .01), sc = enter + (miss < r ? miss / r * PK.mid : PK.pen + over * PK.over) + (soft ? .10 : 0) - p[a + 1] * PK.up; if (sc < bs) { bs = sc; best = i; bt = enter; }
      }
    }
    return best < 0 ? null : { i: best, dist: bt, point: hitP.copy(D).multiplyScalar(bt).add(O).clone() };
  };

  /* ───────── точный тап: номера тварей рисуются в квадратик под пальцем — та же гнутость, те же уровни, что на экране. Раз в касание ─────────
     x, y, W, H — точки CSS; попал в тварь — она, пусто — ближайшая к центру в радиусе. Показывает то, что было в последнем crit.update */
  const PN = 48, pRT = new THREE.WebGLRenderTarget(PN, PN, { generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), pScene = new THREE.Scene(), pCam = new THREE.Camera(), pBuf = new Uint8Array(PN * PN * 4), pMesh = [], pN = new Uint16Array(SPECIES.length * 3), pvA = new THREE.Matrix4(); pScene.matrixWorldAutoUpdate = false; pCam.matrixAutoUpdate = pCam.matrixWorldAutoUpdate = false;
  /* рисуются только те, чей силуэт (семь кругов вдоль тела) задевает круг пальца. Точнее (по направлениям сечения, с отсевом закрытых) пробовал: −12 % треугольников за +1 мс процессора — не стоит того. Уровень брать экранный: с lod1 точность падает до 90 % */
  function idPass(x, y, rr, cam, W, H) {
    const T0 = performance.now(), nx = x / W * 2 - 1, ny = 1 - y / H * 2, sx = W / (2 * rr), sy = H / (2 * rr);
    cam.updateMatrixWorld(); pvA.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); const e0 = pvA.elements, P5 = cam.projectionMatrix.elements[5], as = W / H, pad = rr * 2.84 / H; pN.fill(0); let tris = 0; // радиус пальца в долях полувысоты: 2·rr/H, по углам квадрата ×√2
    for (let j = 0; j < core.n; j++) {
      if (core.st[j] !== ST_DECK) continue; { const x = sph[j * 4], y = sph[j * 4 + 1], z = sph[j * 4 + 2], r = SPECIES[core.sp[j]].len * .8 + .25, w = e0[3] * x + e0[7] * y + e0[11] * z + e0[15]; if (w < -r) continue; if (w > r + .1) { const X = ((e0[0] * x + e0[4] * y + e0[8] * z + e0[12]) / w - nx) * as, Y = (e0[1] * x + e0[5] * y + e0[9] * z + e0[13]) / w - ny, q = 1.3 * r * P5 / (w - r * .6) + pad; if (X * X + Y * Y > q * q && !LOOK.PICK_ALL) continue; } }
      project(j, e0); let hit = !!LOOK.PICK_ALL; for (let q = 0; q < 6 && !hit; q++) { const wa = sW[q], wb = sW[q + 1], R = Math.max(sR[q], sR[q + 1]), wm = Math.min(wa, wb); if (wm < R * .6 + .1) { hit = Math.max(wa, wb) > -R; continue; }
        const ax = (sX[q] - nx) * as, ay = sY[q] - ny, bx = (sX[q + 1] - sX[q]) * as, by = sY[q + 1] - sY[q], t = clamp(-(ax * bx + ay * by) / (bx * bx + by * by + 1e-9), 0, 1), dx = ax + bx * t, dy = ay + by * t, g = R * P5 / wm + pad; hit = dx * dx + dy * dy < g * g; }
      if (!hit) continue; const k = core.sp[j], lv = lod[j], key = k * 3 + lv; let m = pMesh[key]; if (!m || pN[key] >= m.geometry.userData.cap) { const g = inst(kinds[k].geo[lv], m ? m.geometry.userData.cap * 2 : 12); if (m) { g.userData.arr.set(m.geometry.userData.arr); drop(m.geometry); m.geometry = g; } else { m = pMesh[key] = meshOf(g, kinds[k].idm || (kinds[k].idm = makeId(k))); pScene.add(m); } }
      put(m.geometry, pN[key]++, core.p, j * 9, core.flop[j], core.puff[j], core.seed[j], ups, j * 3, scl[j], j, 0, 0, 0); tris += m.geometry.userData.tris;
    }
    for (let q = 0; q < pMesh.length; q++) if (pMesh[q]) { pMesh[q].visible = pN[q] > 0; flush(pMesh[q].geometry, pN[q]); } crit.stats.pickTris = tris; crit.stats.pickMs = performance.now() - T0;
    crop.set(sx, 0, 0, -nx * sx, 0, sy, 0, -ny * sy, 0, 0, 1, 0, 0, 0, 0, 1); pCam.projectionMatrix.multiplyMatrices(crop, cam.projectionMatrix); pCam.projectionMatrixInverse.copy(pCam.projectionMatrix).invert(); pCam.matrixWorld.copy(cam.matrixWorld); pCam.matrixWorldInverse.copy(cam.matrixWorldInverse);
    offscreen(pRT, pScene, pCam); const e = cam.projectionMatrix.elements; return Math.hypot(1, nx / e[0], ny / e[5]); // во сколько раз дальность по лучу больше глубины
  }
  /* ближайшая к центру тварь; stick — прежняя цель держится, пока она не дальше keepPx от центра */
  function nearest(buf, rr, slant, stick = -1, keepPx = 0) {
    let best = -1, bd = 1e9, was = -1, wd = 1e9; const c = PN / 2 - .5, k = 2 * rr / PN; for (let b = 0, o = 0; b < PN; b++) for (let a = 0; a < PN; a++, o += 4) { if (!buf[o + 2]) continue; const d = (a - c) * (a - c) + (b - c) * (b - c); if (d > c * c + 1) continue; if (d < bd) { bd = d; best = o; } if (stick >= 0 && d < wd && buf[o] + buf[o + 1] * 256 === stick) { wd = d; was = o; } }
    if (was >= 0 && Math.sqrt(wd) * k <= keepPx) { best = was; bd = wd; } return best < 0 ? null : { i: buf[best] + buf[best + 1] * 256, dist: (buf[best + 2] - .5) / 254 * 20 * slant, miss: Math.sqrt(bd) * k };
  }
  /* three оставляет PIXEL_PACK_BUFFER привязанным, пока ждёт ответ: любое обычное чтение в это время отказывает */
  const unpack = () => { const gl = renderer.getContext(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); };
  crit.pickAt = (x, y, radiusPx = 16, cam = cam3, W = view, H = view) => {
    if (!core || !renderer || !cam) return null; const rr = Math.max(2, radiusPx), sl = idPass(x, y, rr, cam, W, H); unpack(); pBuf.fill(0); renderer.readRenderTargetPixels(pRT, 0, 0, PN, PN, pBuf); return nearest(pBuf, rr, sl);
  };
  /* прицел: звать каждый кадр. Перерисовка ~10 Гц (стоим и ничего не движется — 4 Гц), чтение без остановки кадра; отдаёт последний готовый ответ */
  const aBuf = new Uint8Array(PN * PN * 4), aim = { res: null, busy: false, at: -1e9, gen: 0, sync: false, view: new Float32Array(16) }; crit.aimInfo = { draws: 0, lagMs: 0 };
  crit.aimAt = (x, y, radiusPx = 16, cam = cam3, W = view, H = view) => {
    if (!core || !renderer || !cam) return null; if (aim.core !== core) { aim.core = core; aim.res = null; aim.gen++; aim.at = -1e9; } const now = performance.now(), r = aim.res; if (r && core.st[r.i] !== ST_DECK) { aim.res = null; aim.at = -1e9; } // цель взяли — сразу ищем следующую
    if (!aim.busy) { let mv = 0; const e = cam.matrixWorld.elements; for (let k = 0; k < 16; k++) mv = Math.max(mv, Math.abs(e[k] - aim.view[k])); if (now - aim.at > (mv > .002 || core.active ? 90 : 250)) {
      aim.at = now; aim.view.set(e); crit.aimInfo.draws++; const rr = Math.max(2, radiusPx), sl = idPass(x, y, rr, cam, W, H), gen = aim.gen, take = b => { if (gen !== aim.gen) return; const q = nearest(b, rr, sl, aim.res ? aim.res.i : -1, 4); aim.res = q && core.st[q.i] === ST_DECK ? q : null; };
      if (aim.sync) { renderer.readRenderTargetPixels(pRT, 0, 0, PN, PN, aBuf); take(aBuf); } else { aim.busy = true; const wait = renderer.readRenderTargetPixelsAsync(pRT, 0, 0, PN, PN, aBuf); unpack(); wait.then(b => { crit.aimInfo.lagMs += (performance.now() - now - crit.aimInfo.lagMs) * .2; take(b || aBuf); }, () => { aim.sync = true; }).finally(() => { aim.busy = false; }); }
    } } return aim.res;
  };

  /* ───────── отдельная тварь: руки, кино, титул. Точки — в системе single.root ───────── */
  crit.single = (id, { hi = true, seed = Math.random() } = {}) => {
    const k = typeof id === 'number' ? id : SP[id], K = kinds[k], g = inst(K.geo[hi ? 0 : 1], 1), r = new THREE.Group(), m = new THREE.Mesh(g, K.skinOne), kp = new Float32Array([0, 1, 0]), up = [0, 1, 0], s = SPECIES[k], p0 = new Float32Array(9); m.frustumCulled = false; m.customDepthMaterial = K.depth; m.castShadow = m.receiveShadow = true; r.add(m); r.name = 'one-' + s.id;
    const one = { root: r, mesh: m, species: s, id: s.id, swim: 0, wet: 1, seed, set(p9, side = 0, flop = 0, puff = 0, scale = 1) { upOf(p9, 0, side, kp, 0, up); put(g, 0, p9, 0, flop, puff, one.seed, up, 0, scale, 1, one.swim, one.wet, 1); flush(g, 1); },
      dispose() { r.removeFromParent(); drop(g); } };
    for (let i = 0; i < 3; i++) p0[i * 3] = s.at[i] * s.len; one.set(p0, 0, 0, 0, 1); return one;
  };

  crit.warm = async (scene, cam) => { // текстуры и все программы заранее, чтобы первый кадр не дёрнул
    if (!renderer) return; for (const K of kinds) if (!inLevel || inLevel[K.sp]) renderer.initTexture(K.map); const o = out; if (core && core.n) { out = Math.max(0, core.st.indexOf(ST_DECK)); try { contour(cam); } catch {} out = o; }
    try { crit.pickAt(view, view / 2, 16, cam, view * 2, view); } catch {}
    ring.visible = true; let w; try { w = renderer.compileAsync(scene, cam); } catch { renderer.compile(scene, cam); } ring.visible = false; await w;
  };
  crit.dispose = () => { for (const l of lists) if (l) for (const o of l) o.geometry.dispose(); for (const o of shadows) if (o) o.geometry.dispose(); for (const K of kinds) { K.geo.forEach(g => g.dispose()); K.map.dispose(); K.skin.dispose(); K.skinOne.dispose(); K.depth.dispose(); } mask.dispose(); pRT.dispose(); htex.dispose(); };
  return crit;
}
