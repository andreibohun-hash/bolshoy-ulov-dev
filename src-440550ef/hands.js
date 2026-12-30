/* Руки игрока от первого лица. Живут в системе камеры (метры, −Z вперёд). Левая — зеркало правой: вся математика кисти
   считается в «своём» пространстве, где большой палец смотрит к середине кадра (−X), а левую отражает масштаб группы.
   Движение устроено так: у кисти всегда есть цель (функция от времени), а при смене цели запоминаются текущие положение и скорость,
   и разница гасится за заданное время (инерциализация). Поэтому новое взятие подхватывает руку из любой позы без щелчка. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PLAY, SPECIES, SP } from './cfg.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = k => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };
const TAU = Math.PI * 2;

/* ───────── Скелет правой кисти ─────────
   Начало — запястье, пальцы вдоль −Z, ладонь вниз (−Y), большой палец слева (−X). dir — куда смотрит прямой палец.
   bind и bs — сгибы и разведение, при которых вылеплена сетка (тем же числом пользуется tools/hands/build.py через tools/hands/rig.json). */
const SHOULDER = [.33, -.50, .10], ARM = [.72, .92];   // плечо в осях камеры; длина руки вблизи и на пределе, м
export const RIG = {
  fingers: [
    { n: 'thumb', at: [-.030, -.010, -.028], dir: [-.68, -.20, -.70], len: [.046, .038, .033], r: [.0205, .0178, .0160], bind: [.05, .12, .12], bs: 0 },
    { n: 'index', at: [-.0425, .003, -.100], dir: [-.07, 0, -1], len: [.046, .031, .028], r: [.0162, .0154, .0144], bind: [.16, .22, .16], bs: .10 },
    { n: 'middle', at: [-.0140, .006, -.106], dir: [-.015, 0, -1], len: [.050, .034, .029], r: [.0164, .0156, .0146], bind: [.16, .22, .16], bs: .025 },
    { n: 'ring', at: [.0145, .004, -.101], dir: [.045, 0, -1], len: [.046, .032, .028], r: [.0160, .0152, .0142], bind: [.18, .24, .18], bs: -.04 },
    { n: 'pinky', at: [.0415, -.002, -.090], dir: [.12, 0, -1], len: [.037, .026, .025], r: [.0150, .0142, .0134], bind: [.20, .26, .20], bs: -.12 },
  ],
  arm: [0, .10, .20, .32, .46],          // узлы рукава: сколько метров назад от запястья
  PALM: .021,                            // от плоскости костей до поверхности ладони
};
const BONES = ['hand'];
for (const f of RIG.fingers) for (let j = 1; j <= 3; j++) BONES.push(f.n + j);
for (let j = 0; j < 5; j++) BONES.push('arm' + j);

/* Углы пальцев: [большой, указ., средний, безым., мизинец] × [сгиб 1, сгиб 2, сгиб 3, разведение]; у большого четвёртое — противопоставление ладони. */
const F = {
  relax: [.10, .25, .20, .25, .34, .42, .28, .05, .42, .50, .32, 0, .50, .56, .36, -.03, .58, .60, .38, -.06],
  open:  [-.25, .0, .0, .05, -.12, .10, .08, .14, -.10, .10, .08, .03, -.08, .10, .08, -.08, -.02, .12, .10, -.20],
  claw:  [-.15, .15, .15, .35, .05, .45, .35, .12, .05, .48, .38, .02, .08, .48, .38, -.08, .12, .50, .38, -.18],
  fist:  [.50, .55, .55, .85, 1.30, 1.45, .80, 0, 1.36, 1.48, .80, 0, 1.40, 1.48, .80, 0, 1.42, 1.48, .80, 0],
  pinchOpen: [-.05, .10, .10, .55, .25, .35, .25, .05, .30, .40, .28, .02, .70, .80, .45, -.04, .85, .90, .50, -.08],
  flat:  [-.05, .05, .05, .0, .02, .06, .05, .05, .02, .06, .05, .0, .02, .06, .05, -.04, .04, .08, .06, -.08],
  point: [.45, .55, .45, .80, -.02, .05, .04, 0, 1.30, 1.45, .8, 0, 1.36, 1.48, .8, 0, 1.40, 1.48, .8, 0],
  thumbs: [-.30, -.05, -.10, -.35, 1.32, 1.45, .8, 0, 1.36, 1.48, .8, 0, 1.40, 1.48, .8, 0, 1.42, 1.48, .8, 0],
};

const X1 = V(1, 0, 0), Y1 = V(0, 1, 0), Z1 = V(0, 0, 1);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _a = V(), _b = V(), _c = V(), _d = V(), _x = V(), _y = V(), _z = V();
/* Кватернион кисти: f — куда пальцы, u — в какую сторону большой палец. */
function handQuat(f, u, out = new THREE.Quaternion()) {
  _z.copy(f).normalize().negate();
  _x.copy(u).addScaledVector(_z, -u.dot(_z)).normalize().negate();
  _y.crossVectors(_z, _x);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}
/* Кватернион тела: a — к голове, n — к спине. Локально тело вдоль +X, спина +Y. */
function bodyQuat(a, n, out = new THREE.Quaternion()) {
  _x.copy(a).normalize(); _y.copy(n).addScaledVector(_x, -n.dot(_x)).normalize(); _z.crossVectors(_x, _y);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}
const fingerBase = RIG.fingers.map((f, d) => {
  const dir = V(...f.dir).normalize();
  // куда сгибается: у пальцев — к ладони, у большого — поперёк ладони
  const c = d ? V(0, -1, 0) : V(.70, -.72, 0);
  c.addScaledVector(dir, -c.dot(dir)).normalize();
  const z = dir.clone().negate(), y = c.clone().negate(), x = V().crossVectors(y, z);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
});
function jointQuat(d, j, a, s, out) {
  if (j) return out.setFromAxisAngle(X1, -a);
  if (d) return out.copy(fingerBase[d]).multiply(_q2.setFromAxisAngle(Y1, s)).multiply(_q2.setFromAxisAngle(X1, -a));
  // большой: s уводит его под ладонь, на ближнюю сторону хвата, и доворачивает подушечкой к пальцам
  return out.setFromAxisAngle(X1, -.65 * s).multiply(_q2.setFromAxisAngle(Z1, s)).multiply(fingerBase[0]).multiply(_q2.setFromAxisAngle(Z1, Math.max(0, s) * 1.45)).multiply(_q2.setFromAxisAngle(X1, -a));
}

/* ───────── Как держим каждого ─────────
   L — длина в руке (м, рядом с лицом тварь меньше настоящей, но на экране крупная); g — место хвата (доля длины от центра, + к голове);
   B — где в кадре это место; A — куда голова; N — куда спина; F, U — пальцы и большой палец; c — чем держим. */
/* Середина кадра (x 25–70 %, y 15–75 %) всегда чистая: кулак справа внизу, левее большой кнопки, крупное лежит ниже прицела. */
const POSE = {
  fist:  { B: [.415, -.205, -.62], F: [-.48, .30, -.82], U: [-.12, .95, .25] },
  pinch: { B: [.400, -.150, -.62], F: [-.86, .12, -.50], U: [-.10, .97, .20] },
  cup:   { B: [.415, -.195, -.62], F: [-.45, .38, -.80], U: [.75, .55, .30] },
  back:  { B: [.405, -.185, -.62], F: [-.80, .28, -.52], U: [-.15, .93, .30] },
};
/* gr — во сколько раз хват уже тела (мягкие тела кулак сжимает). */
const HOLD = {
  mackerel: { t: 'pinch', L: .36, g: .14, A: [-.06, .95, .20] },
  seabass: { t: 'fist', L: .35, g: -.06, A: [-.12, .92, .30], N: [.95, .28, .0] },
  mahi: { t: 'fist', L: .46, g: .04, A: [-.12, .92, .26], N: [.95, .26, 0] },
  puffer: { t: 'cup', L: .24, g: -.02, A: [-.42, .10, .90], N: [-.1, 1, .1] },
  flounder: { t: 'back', L: .36, g: -.10, A: [-.30, .90, .20] },
  octopus: { t: 'fist', L: .35, g: .02, gr: .75, A: [-.10, .72, .68], N: [-.10, .62, .70] },
  squid: { t: 'fist', L: .42, g: .06, gr: .8, A: [-.30, .72, .62], N: [.55, .60, -.40] },
  crab: { t: 'back', L: .235, g: -.24, A: [-.25, .95, .20] },
  lobster: { t: 'fist', L: .40, g: .00, A: [-.12, .92, .36], N: [.15, .25, .95] },
  shrimp: { t: 'pinch', L: .24, g: -.10, A: [-.25, .85, .40] },
  star: { t: 'pinch', L: .24, g: -.36, A: [-.30, .90, .10] },
  jelly: { t: 'fist', L: .33, g: .08, gr: .7, A: [-.10, .95, .25], N: [-.2, .2, .95] },
  moray: { t: 'fist', L: .74, g: .30, A: [-.16, .86, .46], N: [.92, .36, 0] },
  angler: { t: 'back', L: .32, g: -.26, A: [-.35, .55, .70], N: [.35, .75, .45] },
  boot: { t: 'fist', L: .32, g: .22, A: [-.10, .98, .10], N: [.9, .1, .2] },
  bottle: { t: 'fist', L: .30, g: .28, A: [-.16, .94, .20], N: [.9, .2, 0] },
  tuna: { t: 'hug', L: .72 }, ray: { t: 'hug', L: .60, N: [0, .70, .70] }, hammer: { t: 'hug', L: .92 }, sword: { t: 'hug', L: 1.0, s: .15 },
  turtle: { t: 'hug', L: .46, A: [-.30, .18, .93], N: [0, .92, -.35], s: 0, wide: .15 }, tire: { t: 'hug', L: .40, A: [-1, 0, 0], N: [0, .55, .83], s: .40 },
};

/* Полуразмеры сечения тела (вдоль спины, вбок) на доле t длины от центра, в долях настоящей длины. */
function section(sp, t, out) {
  const [t0, t1, t2] = sp.at, [r0, r1, r2] = sp.r;
  let r = t < t1 ? lerp(r0, r1, smooth((t - t0) / (t1 - t0))) : lerp(r1, r2, smooth((t - t1) / (t2 - t1)));
  const e = Math.min(1, Math.sqrt(Math.max(.02, (.5 - Math.abs(t)) / .16)));
  r *= e; const v = sp.v * (r / r1) * (sp.lie === 'ball' ? 1 : 1);
  if (sp.lie === 'side') { out[0] = r; out[1] = v; } else if (sp.lie === 'belly') { out[0] = v; out[1] = r; } else { out[0] = r; out[1] = sp.r[1] > .15 ? r : v; }
  out[0] /= sp.len; out[1] /= sp.len;
  return out;
}

/* ───────── Заглушка твари: своя гнутая болванка, пока нет crit.single ───────── */
function stubSingle(id) {
  const sp = SPECIES[SP[id]], NR = 15, NS = 12, pos = new Float32Array(NR * (NS + 1) * 3), nor = new Float32Array(pos.length), col = new Float32Array(pos.length), idx = [];
  const hue = { fish: .55, puffer: .13, flat: .08, octo: .03, squid: .93, shell: .99, shrimp: .05, star: .04, jelly: .75, eel: .22, big: .58, turtle: .30, junk: .1, glass: .4 }[sp.feel] ?? .5;
  for (let i = 0; i < NR - 1; i++) for (let j = 0; j < NS; j++) { const a = i * (NS + 1) + j, b = a + NS + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const c = new THREE.Color();
  for (let i = 0; i < NR; i++) for (let j = 0; j <= NS; j++) {
    const up = Math.cos(j / NS * TAU), k = i / (NR - 1), eye = i === NR - 3 && Math.abs(up - .5) < .2;
    c.setHSL(hue, .55, eye ? .02 : .42 + (up < -.2 ? .3 : 0) + (i % 2 ? .05 : 0) + k * .05).toArray(col, (i * (NS + 1) + j) * 3);
  }
  const g = new THREE.BufferGeometry(); g.setIndex(idx);
  for (const [n, a] of [['position', pos], ['normal', nor], ['color', col]]) g.setAttribute(n, new THREE.BufferAttribute(a, 3));
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .38 })), root = new THREE.Group(); root.add(mesh); mesh.frustumCulled = false;
  const s2 = [0, 0], p = V(), T = V(), up = V(), sd = V(), P = [V(), V(), V()];
  const at = sp.at, curve = (t, o) => { // квадратичная кривая через три точки
    const [a, b, c] = at, l0 = (t - b) * (t - c) / ((a - b) * (a - c)), l1 = (t - a) * (t - c) / ((b - a) * (b - c)), l2 = (t - a) * (t - b) / ((c - a) * (c - b));
    return o.set(0, 0, 0).addScaledVector(P[0], l0).addScaledVector(P[1], l1).addScaledVector(P[2], l2);
  };
  return { root, species: SP[id], stub: true, dispose() { g.dispose(); mesh.material.dispose(); },
    set(p9, side = 0, flop = 0, puff = 0, scale = 1) {
      for (let i = 0; i < 3; i++) P[i].fromArray(p9, i * 3);
      for (let i = 0; i < NR; i++) {
        const t = -.5 + i / (NR - 1); curve(t, p); curve(t + .02, T).sub(p).normalize();
        up.set(0, 1, 0).addScaledVector(T, -T.y).normalize(); sd.crossVectors(T, up);
        section(sp, t, s2); const m = sp.len * scale * (1 + puff * .35);
        for (let j = 0; j <= NS; j++) {
          const a = j / NS * TAU + side, o = (i * (NS + 1) + j) * 3, cu = Math.cos(a), cs = Math.sin(a), ru = s2[0] * m * cu, rs = s2[1] * m * cs;
          for (let k = 0; k < 3; k++) { const U = up.getComponent(k), S = sd.getComponent(k); pos[o + k] = p.getComponent(k) + U * ru + S * rs; nor[o + k] = U * cu / (s2[0] + .02) + S * cs / (s2[1] + .02); }
          const l = Math.hypot(nor[o], nor[o + 1], nor[o + 2]) || 1; nor[o] /= l; nor[o + 1] /= l; nor[o + 2] /= l;
        }
      }
      for (const n of ['position', 'normal']) g.attributes[n].needsUpdate = true;
    } };
}

/* ───────── Щупальце осьминога на запястье: труба с присосками, обвивает крагу и сжимается ───────── */
class Wrap {
  constructor(turns, z0, dz, phase, r0) {
    Object.assign(this, { turns, z0, dz, phase, r0 }); const N = this.N = 46, M = this.M = 8, col = [], idx = [], c = new THREE.Color();
    this.pos = new Float32Array((N * (M + 1) + N * 5) * 3); this.nor = new Float32Array(this.pos.length);
    for (let i = 0; i < N; i++) for (let j = 0; j <= M; j++) { const inn = Math.cos(j / M * TAU); c.set('#b3231c').lerp(_col.set('#e98a78'), inn > .5 ? .8 : 0).offsetHSL(0, 0, (i * 7 % 5 - 2) * .008); col.push(c.r, c.g, c.b); }
    for (let i = 0; i < N - 1; i++) for (let j = 0; j < M; j++) { const a = i * (M + 1) + j, b = a + M + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    for (let i = 0; i < N; i++) { const o = N * (M + 1) + i * 5; for (let k = 0; k < 5; k++) { c.set(k ? '#f6cdb8' : '#c76a5c'); col.push(c.r, c.g, c.b); } for (let k = 0; k < 4; k++) idx.push(o, o + 1 + k, o + 1 + (k + 1) % 4, o, o + 1 + (k + 1) % 4, o + 1 + k); }
    const g = this.geo = new THREE.BufferGeometry(); g.setIndex(idx); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .30 })); this.mesh.frustumCulled = false; this.mesh.visible = false; this.k = 0;
  }
  /* k — насколько обвилось, sq — сжатие, t — время */
  set(k, sq, t) {
    this.mesh.visible = k > .01; if (!this.mesh.visible) return; const { N, M, pos, nor } = this, p = [], e = smooth(k);
    for (let i = 0; i < N; i++) {
      const s = i / (N - 1), z = this.z0 + this.dz * s, a = this.phase - s * this.turns * TAU * lerp(.35, 1, e), tip = smooth((s - .80) / .20), root = 1 - smooth(s / .16);
      const R = cuffR(z) + this.r0 * (1 - .5 * s) * .45 - sq * .0022 + (1 - e) * .045 * s + tip * (.020 + .008 * Math.sin(t * 5 + this.phase)) - root * .004;
      p.push(V(Math.sin(a) * R, Math.cos(a) * R * .88 - .002, z + tip * .012 * Math.sin(t * 3.1 + this.phase) - root * .03));
    }
    const T = V(), O = V(), S = V();
    for (let i = 0; i < N; i++) {
      const s = i / (N - 1), r = this.r0 * Math.pow(1 - s, .75) * (1 + sq * .10 * Math.sin(s * 30 - t * 9)) + .0016; T.copy(p[Math.min(N - 1, i + 1)]).sub(p[Math.max(0, i - 1)]).normalize();
      O.set(p[i].x, p[i].y, 0).normalize().negate(); O.addScaledVector(T, -O.dot(T)).normalize(); S.crossVectors(T, O); // O — внутрь, к перчатке
      for (let j = 0; j <= M; j++) { const f = j / M * TAU, o = (i * (M + 1) + j) * 3; for (let k = 0; k < 3; k++) { const n = O.getComponent(k) * Math.cos(f) + S.getComponent(k) * Math.sin(f); nor[o + k] = n; pos[o + k] = p[i].getComponent(k) + n * r; } }
      const o = (N * (M + 1) + i * 5) * 3, side = i % 2 ? 1 : -1, q = r * .62; _a.copy(O).multiplyScalar(.52).addScaledVector(S, side * .854); _b.crossVectors(T, _a); _c.copy(p[i]).addScaledVector(_a, r * 1.02);
      for (let k = 0; k < 5; k++) { const f = k * Math.PI / 2; for (let m = 0; m < 3; m++) { pos[o + k * 3 + m] = _c.getComponent(m) + (k ? T.getComponent(m) * Math.cos(f) * q + _b.getComponent(m) * Math.sin(f) * q + _a.getComponent(m) * r * .16 : 0); nor[o + k * 3 + m] = _a.getComponent(m); } }
    }
    this.geo.attributes.position.needsUpdate = this.geo.attributes.normal.needsUpdate = true;
  }
}
const _col = new THREE.Color(), GR = [[-.03, .040], [-.005, .0385], [.018, .0365], [.040, .0410], [.070, .0560], [.12, .058]];
const cuffR = z => { for (let i = 1; i < GR.length; i++) if (z < GR[i][0]) return lerp(GR[i - 1][1], GR[i][1], clamp((z - GR[i - 1][0]) / (GR[i][0] - GR[i - 1][0]), 0, 1)); return GR[5][1]; };

/* ───────── Сетка из капсул: запасная, если assets/hands/hand.glb не загрузился ───────── */
function capsuleHand(restPts) {
  const pos = [], nor = [], idx = [], si = [], sw = [], col = [];
  const tube = (a, b, ra, rb, bi, color, segs = 6, bi2 = bi) => {
    const ax = b.clone().sub(a), L = ax.length(); ax.normalize();
    const u = Math.abs(ax.y) < .9 ? V(0, 1, 0) : V(1, 0, 0), s = V().crossVectors(ax, u).normalize(); u.crossVectors(s, ax);
    const base = pos.length / 3, N = 12, rows = segs + 5;
    for (let i = 0; i <= rows; i++) {
      let t, r, cap = 0;
      if (i < 3) { const f = (3 - i) / 3 * Math.PI / 2; t = -Math.sin(f) * ra / L; r = Math.cos(f) * ra; cap = -Math.sin(f); }
      else if (i > rows - 3) { const f = (i - rows + 3) / 3 * Math.PI / 2; t = 1 + Math.sin(f) * rb / L; r = Math.cos(f) * rb; cap = Math.sin(f); }
      else { t = (i - 3) / (rows - 6); r = lerp(ra, rb, t); }
      for (let j = 0; j <= N; j++) {
        const f = j / N * TAU, n = u.clone().multiplyScalar(Math.cos(f)).addScaledVector(s, Math.sin(f)), p = a.clone().lerp(b, t).addScaledVector(n, r);
        n.multiplyScalar(Math.sqrt(1 - cap * cap)).addScaledVector(ax, cap); pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); col.push(...color);
        const w = clamp(t, 0, 1); si.push(bi, bi2, 0, 0); sw.push(1 - w, w, 0, 0);
      }
    }
    for (let i = 0; i < rows; i++) for (let j = 0; j < N; j++) { const q = base + i * (N + 1) + j, w = q + N + 1; idx.push(q, w, q + 1, w, w + 1, q + 1); }
  };
  const O = [.95, .28, .04], Ye = [.93, .66, .07];
  RIG.fingers.forEach((f, d) => { for (let j = 0; j < 3; j++) tube(restPts[d][j], restPts[d][j + 1], f.r[j], f.r[Math.min(2, j + 1)], 1 + d * 3 + j, O, 2); });
  for (let d = 1; d < 5; d++) tube(V((d - 2.5) * .017, -.002, -.012), restPts[d][0], .022, .020, 0, O, 2);
  tube(V(-.012, -.010, -.01), restPts[0][0].clone().add(V(.004, 0, -.03)), .024, .024, 0, O, 2);
  tube(V(0, 0, .06), V(0, 0, 0), .040, .034, 16, O, 2, 0);
  for (let j = 0; j < 4; j++) tube(V(0, 0, RIG.arm[j] + (j ? 0 : .045)), V(0, 0, RIG.arm[j + 1]), .048 + j * .004, .052 + j * .004, 16 + j, Ye, 6, 17 + j);
  const g = new THREE.BufferGeometry(); g.setIndex(idx);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  return { geo: g, mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .5 }) };
}

/* Точки суставов пальца d при углах ang (4 числа), в пространстве кисти. */
const _fq = new THREE.Quaternion(), _jq = new THREE.Quaternion();
function fingerPoints(d, ang, o, out) {
  const f = RIG.fingers[d]; out[0].fromArray(f.at); _fq.identity();
  for (let j = 0; j < 3; j++) { _fq.multiply(jointQuat(d, j, ang[o + j], ang[o + 3], _jq)); out[j + 1].copy(_a.set(0, 0, -f.len[j]).applyQuaternion(_fq)).add(out[j]); }
  return out;
}

/* Подбор сгибов: каждый сустав закрывается, пока фаланга не ляжет на тело (эллиптическое сечение) — пальцы не проходят насквозь. */
const LIM = [[.95, .9, .9], [1.42, 1.6, 1.0], [1.46, 1.6, 1.0], [1.5, 1.6, 1.0], [1.5, 1.6, 1.0]];
function solveGrip(sp, scale, c, bq, g, start, use, gr = 1) {
  const out = start.slice(), pts = [V(), V(), V(), V()], inv = bq.clone().invert(), s2 = [0, 0], m = sp.len * scale, p = V();
  const dist = P => { // расстояние до поверхности тела
    p.copy(P).sub(c).applyQuaternion(inv); section(sp, clamp(p.x / m + g, -.5, .5), s2);
    const a = Math.max(.004, s2[0] * m * gr), b = Math.max(.004, s2[1] * m * gr), k0 = Math.hypot(p.y / a, p.z / b), k1 = Math.hypot(p.y / a / a, p.z / b / b) || 1e-6;
    const over = Math.max(0, Math.abs(p.x + g * m) - m * .5);
    return Math.max(k0 * (k0 - 1) / k1, over);
  };
  for (let d = 0; d < 5; d++) {
    if (use && !use[d]) continue;
    const o = d * 4, R = RIG.fingers[d].r;
    for (let j = 0; j < 3; j++) {
      const lim = LIM[d][j];
      for (let a = d ? -.12 : -.35; ; a += .04) {
        out[o + j] = a; if (a >= lim) break;
        fingerPoints(d, out, o, pts); let hit = false;
        for (let i = j; i < 3 && !hit; i++) for (const t of i === j ? [.5, 1] : [.5, 1]) { if (i > j && j < 2 && i > j) break; if (dist(_b.copy(pts[i]).lerp(pts[i + 1], t)) < R[i] - .004) { hit = true; break; } }
        if (hit) { out[o + j] = a - .02; break; }
      }
    }
  }
  return out;
}

/* Рукав мнётся: сжался или согнулся — по нему встают косые складки, вытянулся — расправился. Координаты — поза лепки, до скелета. */
function sleeveMat(src, u) {
  const m = src.clone(); m.onBeforeCompile = sh => {
    sh.uniforms.uCrease = u; sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      uniform float uCrease;
      vec2 fold(vec3 p) { float a = atan(p.x, p.y), k = smoothstep(.095, .15, p.z) * uCrease, f = p.z * 165. + 1.5 * sin(a + 1.) + 1.1 * sin(a * 2. + p.z * 30.); return vec2(sin(f), cos(f) * 165.) * k * .0048 * (.65 + .35 * sin(a * 3. + p.z * 21.)); }`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n vec2 fd = fold(position); objectNormal = normalize(objectNormal - vec3(0., 0., fd.y * .8));')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed += normal * fd.x;');
  }; m.customProgramCacheKey = () => 'sleeve'; return m;
}

/* ───────── Кисть ───────── */
class Hand {
  constructor(k, tmpl) {
    this.k = k; this.sx = k ? -1 : 1;
    this.root = new THREE.Group(); this.root.scale.x = this.sx;
    this.bones = BONES.map(n => { const b = new THREE.Bone(); b.name = n; return b; });
    this.root.add(this.bones[0]);
    RIG.fingers.forEach((f, d) => { for (let j = 0; j < 3; j++) { const b = this.bones[1 + d * 3 + j]; (j ? this.bones[d * 3 + j] : this.bones[0]).add(b); if (j) b.position.set(0, 0, -f.len[j - 1]); else b.position.fromArray(f.at); } });
    for (let j = 0; j < 5; j++) this.root.add(this.bones[16 + j]);
    // поза лепки
    this.f = new Float32Array(20); this.fv = new Float32Array(20); this.fg = F.relax.slice();
    RIG.fingers.forEach((f, d) => { f.bind.forEach((a, j) => { this.f[d * 4 + j] = a; }); this.f[d * 4 + 3] = f.bs; }); this.applyFingers();
    RIG.arm.forEach((z, j) => this.bones[16 + j].position.set(0, 0, z));
    this.bones[0].updateWorldMatrix(true, true);
    const inv = this.bones.map(b => { b.updateWorldMatrix(true, false); return b.matrixWorld.clone().premultiply(new THREE.Matrix4().makeScale(this.sx, 1, 1)).invert(); });
    this.uCrease = { value: 0 }; this.mesh = new THREE.SkinnedMesh(tmpl.geo, sleeveMat(tmpl.mat, this.uCrease)); this.mesh.frustumCulled = false;
    this.root.add(this.mesh); this.mesh.bind(new THREE.Skeleton(this.bones, inv), new THREE.Matrix4());
    this.p = V(.27, -.3, -.4); this.q = new THREE.Quaternion(); this.v = V(); this.w = V(); this.lp = this.p.clone(); this.lq = this.q.clone();
    this.op = V(.27, -.3, -.4); this.oq = new THREE.Quaternion();       // итог с качкой
    this.gp = V(); this.gq = new THREE.Quaternion();
    this.x0 = V(); this.v0 = V(); this.r0 = V(); this.w0 = V(); this.ve = V(); this.t = 1; this.T = 1; this.goal = null;
    this.s = V(); this.sv = V(); this.sr = V(); this.srv = V();         // пружины качки: сдвиг и поворот
    this.wn = k ? 10.4 : 12.2; this.snap = 85; this.zeta = .52; this.crease = 0;
    this.f.set(F.relax);
  }
  /* Новая цель: fn(p, q, t). T — за сколько догнать. end — какую долю средней скорости сохранить в конце (хлёсткий приход), kick — толчок в начале. */
  go(fn, T, { end = 0, kick } = {}) {
    this.goal = fn; fn(this.gp, this.gq, 0);
    this.x0.copy(this.p).sub(this.gp); this.v0.copy(this.v); if (kick) this.v0.add(kick);
    qlog(_q.copy(this.gq).invert().premultiply(this.q), this.r0); this.w0.copy(this.w).multiplyScalar(.8);
    this.t = 0; this.T = T; this.end = end;
  }
  step(dt) {
    this.t += dt; this.goal(this.gp, this.gq, this.t);
    const k = this.t / this.T;
    if (k < 1) {
      decay(this.x0, this.v0, this.end, k, this.T, _c); this.p.copy(this.gp).add(_c);
      decay(this.r0, this.w0, this.end * .5, k, this.T, _c); this.q.copy(this.gq).premultiply(qexp(_c, _q));
    } else { this.p.copy(this.gp); this.q.copy(this.gq); }
    // скорость по факту — из неё стартует следующее движение
    const i = 1 / Math.max(dt, 1e-4); _a.copy(this.p).sub(this.lp).multiplyScalar(i); this.v.lerp(_a, .7).clampLength(0, 14);
    qlog(_q.copy(this.lq).invert().premultiply(this.q), _a).multiplyScalar(i); this.w.lerp(_a, .7).clampLength(0, 40);
    this.lp.copy(this.p); this.lq.copy(this.q);
    // пальцы: недодемпфированные пружины — сжатие с перелётом
    const n = Math.max(1, Math.ceil(dt / .004)), h = dt / n, w2 = this.snap * this.snap, c = 2 * this.zeta * this.snap;
    for (let s = 0; s < n; s++) for (let i = 0; i < 20; i++) { this.fv[i] += (w2 * (this.fg[i] - this.f[i]) - c * this.fv[i]) * h; this.f[i] += this.fv[i] * h; }
  }
  applyFingers() { for (let d = 0; d < 5; d++) for (let j = 0; j < 3; j++) jointQuat(d, j, this.f[d * 4 + j], this.f[d * 4 + 3], this.bones[1 + d * 3 + j].quaternion); }
  /* Рукав: кубическая кривая от запястья к плечу за кадром. У запястья она выходит вдоль кисти, поэтому сгиб всегда мягкий. */
  applyArm() {
    const W = this.op, q = this.oq, B = this.bones; B[0].position.copy(W); B[0].quaternion.copy(q);
    const S = _d.fromArray(SHOULDER), back = _a.set(0, 0, 1).applyQuaternion(q), to = _b.copy(S).sub(W), D = to.length(); to.multiplyScalar(1 / D);
    const cosA = clamp(back.dot(to), -1, 1), ang = Math.acos(cosA), lim = .62; // запястье гнётся не больше ~35° на первом узле
    const dir = ang > lim ? slerpDir(to, back, 1 - lim / ang * .55, V()) : back.clone().lerp(to, .45).normalize();
    const P1 = W.clone().addScaledVector(dir, Math.min(.26, D * .40)), P2 = S.clone().addScaledVector(to, -D * .22).add(_c.set(.10, -.13, 0));
    const pt = (t, o) => { const u = 1 - t; return o.set(0, 0, 0).addScaledVector(W, u * u * u).addScaledVector(P1, 3 * u * u * t).addScaledVector(P2, 3 * u * t * t).addScaledVector(S, t * t * t); };
    let L = 0; const N = 16, len = [0], prev = W.clone(), cur = V(); for (let i = 1; i <= N; i++) { pt(i / N, cur); L += cur.distanceTo(prev); len.push(L); prev.copy(cur); }
    const at = s => { let i = 1; while (i < N && len[i] < s) i++; return (i - 1 + (s - len[i - 1]) / (len[i] - len[i - 1])) / N; };
    const st = L / RIG.arm[4]; this.stretch = st;
    for (let j = 0; j < 5; j++) {
      const s = j === 1 ? RIG.arm[1] * clamp(st, .8, 1.25) : j ? lerp(RIG.arm[1] * clamp(st, .8, 1.25), L, (RIG.arm[j] - .1) / .36) : 0, t = at(Math.min(s, L));
      const b = B[16 + j]; pt(t, b.position); pt(Math.min(1, t + .03), cur); pt(Math.max(0, t - .03), prev); cur.sub(prev).normalize(); // касательная назад
      if (!j) cur.lerp(back, .5).normalize();
      // поперечный «верх» плавно переходит от кисти к плечу
      _x.set(0, 1, 0).applyQuaternion(q); _y.set(-.25, .95, .1); const k = j / 4; _x.lerp(_y, smooth(k * .9)); _x.addScaledVector(cur, -_x.dot(cur)).normalize();
      _y.crossVectors(_x, cur); b.quaternion.setFromRotationMatrix(_m.makeBasis(_y, _x, cur));
      const thin = lerp(1, clamp(1.12 / Math.sqrt(Math.max(.6, st)), .74, 1.04), j ? 1 : .35); b.scale.set(thin, thin, 1); // вытянутый рукав тоньше: кисть за ним видна
    }
    this.crease = lerp(this.crease, clamp(1.35 - st * .75 + ang * .35, 0, 1), .25); this.uCrease.value = this.crease;
  }
}
/* Гашение разницы: кубика от (x0, v0) к нулю с конечной скоростью −x0/T·end. */
function decay(x0, v0, end, k, T, out) {
  const k2 = k * k, k3 = k2 * k;
  return out.copy(x0).multiplyScalar(2 * k3 - 3 * k2 + 1 - end * (k3 - k2)).addScaledVector(v0, (k3 - 2 * k2 + k) * T);
}
function qlog(q, out) { const s = q.w < 0 ? -1 : 1, w = clamp(q.w * s, -1, 1), l = Math.hypot(q.x, q.y, q.z); const a = l < 1e-6 ? 2 : 2 * Math.atan2(l, w) / l; return out.set(q.x * s * a, q.y * s * a, q.z * s * a); }
function qexp(r, out) { const a = r.length(); return a < 1e-6 ? out.identity() : out.setFromAxisAngle(_y.copy(r).multiplyScalar(1 / a), a); }
function slerpDir(a, b, k, out) { _q2.setFromUnitVectors(a, b); return out.copy(a).applyQuaternion(_q.identity().slerp(_q2, k)); }

/* ───────── Загрузка ───────── */
export async function loadHands({ base = 'assets/hands/', renderer, crit } = {}) {
  let tmpl = null;
  try { tmpl = await loadModel(base, renderer); } catch (e) { console.info('Руки: модель не загрузилась, показываю капсулы —', e.message || e); }
  if (!tmpl) {
    const rest = RIG.fingers.map((f, d) => { const a = new Array(20).fill(0); f.bind.forEach((x, j) => { a[d * 4 + j] = x; }); a[d * 4 + 3] = f.bs; return fingerPoints(d, a, d * 4, [V(), V(), V(), V()]); });
    tmpl = capsuleHand(rest);
  }
  return new Hands(tmpl, crit);
}
async function loadModel(base, renderer) {
  const r = await fetch(base + 'hand.glb'); if (!r.ok) throw new Error('нет ' + base + 'hand.glb');
  const gltf = await new GLTFLoader().parseAsync(await r.arrayBuffer(), base);
  let m; gltf.scene.traverse(o => { if (o.isMesh) m = o; });
  const geo = m.geometry, mat = m.material; if (mat.map && renderer) mat.map.anisotropy = 4;
  return { geo, mat };
}

class Hands {
  constructor(tmpl, crit) {
    this.crit = crit; this.root = new THREE.Group(); this.root.name = 'hands';
    this.R = new Hand(0, tmpl); this.L = new Hand(1, tmpl); this.h = [this.R, this.L];
    for (const h of this.h) this.root.add(h.root);
    this.pool = {}; this.items = []; this.item = null; this.act = null; this.time = 0; this.grips = {};
    this.F = F; this.releasePos = V(); this.lean = { k: 0, hold: 0, to: V() }; this.recoil = { lean: V(), pos: V(), rot: V(), vp: V(), vr: V(), valueOf() { return Math.min(1, this.pos.length() * 14 + this.rot.length() * 9); } };
    this.cam = null; this.cq = new THREE.Quaternion(); this.cp = V(); this.lastCq = null; this.down = V(0, -1, 0); this.camV = V(); this.yaw = 0; this.pitch = 0; this.roll = 0;
    this.pushK = 0; this.pushG = 0; this.braceK = 0; this.braceG = 0; this.braceT = 9; this.pushT = 9; this.stepPh = 0; this.stepN = 0; this.lastThrow = -9; this.lastHand = 1; this.lastGrab = -9; this.grabHand = 0; this.poseName = 'idle'; this.poseT = 0; this.poseSec = 0; this.wait = [];
    for (const h of this.h) h.go((p, q, t) => this.restGoal(h, p, q, t), .01);
    // свой мягкий свет от лица: без него тварь в кулаке видна против солнца тёмной
    const fill = this.fill = new THREE.DirectionalLight('#ffe9d2', .85); fill.position.set(-.5, .7, 1); this.root.add(fill, fill.target);
    for (const h of this.h) { h.wraps = [new Wrap(1.55, -.012, .070, 2.6, .0125), new Wrap(1.2, .030, -.075, .4, .0095)]; for (const w of h.wraps) h.bones[0].add(w.mesh); h.wk = 0; }
    this.setLayer(3);
  }
  setLayer(n) { this.layer = n; this.root.traverse(o => o.layers.set(n)); }

  /* ───────── цели кистей (в своём пространстве) ───────── */
  restGoal(h, p, q, t) {
    const it = this.item, T = this.time;
    if (it && it.hug) this.hugGoal(it, h, p, q);
    else if (it && it.h === h) this.gripPose(it, h, p, q);
    else {
      p.set(h.k ? .375 : .355, h.k ? -.292 : -.262, h.k ? -.42 : -.45); handQuat(_a.set(h.k ? -.26 : -.30, h.k ? .20 : .24, -.93), _b.set(-.78, .62, 0), q);
    }
    // дыхание: две несоразмерные волны, у рук разные
    const b = h.k ? 1.7 : 0; p.y += .0032 * Math.sin(T * 1.55 + b) + .0014 * Math.sin(T * 2.63 + b * 2); p.z += .0022 * Math.sin(T * 1.12 + b + 1);
    if (this.pushK > .002) { // ладони упёрты в стекло бака
      const k = smooth(this.pushK); _a.set(h.k ? .24 : .27, h.k ? -.20 : -.17, -.52); p.lerp(_a, it && (it.h === h || it.hug) ? k * .3 : k);
      if (!it || (it.h !== h && !it.hug)) q.slerp(handQuat(_a.set(-.10, .93, -.35), _b.set(-1, -.05, -.25), _jq), k);
    }
    if (this.braceK > .002) { // качнуло: левая ловит леер над собой, правая прижимается
      const k = smooth(this.braceK);
      if (h.k) { p.lerp(_a.set(.42, .045 + .012 * Math.sin(T * 9), -.60), k); q.slerp(handQuat(_a.set(.10, .80, -.60), _b.set(-.95, .1, -.2), _jq), k); }
      else p.add(_a.set(-.02 * k, -.02 * k, .05 * k));
    }
  }
  /* Кисть под тварь в кулаке: место хвата в кадре минус вынос хвата от запястья. */
  gripPose(it, h, p, q) {
    const G = it.grip; q.copy(G.hq); p.copy(G.c).applyQuaternion(q).negate().add(G.B);
  }
  hugGoal(it, h, p, q) {
    const G = it.grip, s = h.k ? G.sideL : G.sideR; q.copy(s.q); p.copy(s.p);
    p.y -= it.sag; p.z += it.sag * .2;
  }
  /* mir — крупную, что лежит головой вправо, так и держим: не крутить её через нос */
  gripFor(id, mir) {
    const key = mir ? id + '~' : id;
    const plate = (sp, H, hq) => { // без N: плоской стороной между большим и остальными, к глазам
      if (H.N) return bodyQuat(V(...H.A), V(...H.N)); const Y = V(0, 1, 0).applyQuaternion(hq), A = V(...H.A).addScaledVector(Y, -V(...H.A).dot(Y)).normalize();
      return bodyQuat(A, sp.lie === 'side' ? V().crossVectors(A, Y).multiplyScalar(V().crossVectors(A, Y).x < 0 ? -1 : 1) : Y.negate());
    };
    if (this.grips[key]) return this.grips[key];
    const sp = SPECIES[SP[id]], H = HOLD[id], scale = H.L / sp.len, s2 = [0, 0]; let G;
    if (H.t === 'hug') {
      const A = V(...(H.A || [-.90, .16, .40])).normalize(), N = V(...(H.N || [.05, .95, .30])); if (mir) { A.x *= -1; N.x *= -1; } const bq = bodyQuat(A, N), g = 0, s = H.s ?? .24; section(sp, 0, s2); const top = Math.hypot(s2[0] * N.y, s2[1] * Math.sqrt(1 - N.y * N.y)) * H.L, B = V(.05, -.225 - top, -.74);
      G = { hug: true, scale, bq, g, B, L: H.L };
      const side = (sg, left) => { // сторона хвоста — правая рука, головы — левая (в своём, отражённом пространстве)
        const c = V(sg * s * H.L, 0, 0); section(sp, sg * s, s2);
        const wide = H.wide || 0, lat = V(0, 0, 0);
        const at = c.applyQuaternion(bq).add(B); if (wide) at.x += (left ? -1 : 1) * wide;
        if (left) at.x *= -1;
        const hq = handQuat(V(-.42, .30, -.86), V(.45, .72, .52));     // ладонь снизу-спереди, большой палец сверху
        const bl = left ? bodyQuat(V(-A.x, A.y, A.z), V(-N.x, N.y, N.z)) : bq, inv = hq.clone().invert();
        const pd = V(0, -1, 0).applyQuaternion(hq), pb = pd.clone().applyQuaternion(bl.clone().invert()), far = wide ? .012 : Math.hypot(pb.y * s2[0], pb.z * s2[1]) * H.L; // ладонь ложится на поверхность снизу
        const p = V(.0, -RIG.PALM, -.070).applyQuaternion(hq).negate().add(at).addScaledVector(pd, -far);
        const fg = solveGrip(sp, scale, at.clone().sub(p).applyQuaternion(inv), inv.clone().multiply(bl), sg * s, F.claw);
        return { p, q: hq, fg };
      };
      G.sideR = side(mir ? 1 : -1, false); G.sideL = side(mir ? -1 : 1, true);
    } else {
      const P = POSE[H.t], hq = handQuat(V(...(H.F || P.F)), V(...(H.U || P.U))), bq = plate(sp, H, hq), rel = hq.clone().invert().multiply(bq);
      section(sp, H.g, s2); const ny = Math.abs(_a.set(0, 1, 0).applyQuaternion(rel).y), ly = Math.abs(_a.set(0, 0, 1).applyQuaternion(rel).y);
      const gr = H.gr || 1, ext = Math.hypot(s2[0] * ny, s2[1] * ly) * H.L * gr, c = V(), start = (H.t === 'pinch' ? F.pinchOpen : F.claw).slice();
      if (H.t === 'pinch') c.set(-.030, -.034 - ext * .5, -.138); else if (H.t === 'back') c.set(-.010, -.016 - ext, -.128); else if (H.t === 'cup') c.set(.0, -RIG.PALM - ext * .96, -.085); else c.set(-.004, -RIG.PALM - ext * .92, -.072 - Math.min(.026, ext * .35));
      start[3] = H.t === 'cup' ? .10 : H.t === 'pinch' ? .85 : H.t === 'back' ? .80 : 1.0;
      const fg = solveGrip(sp, scale, c, rel, H.g, start, H.t === 'pinch' ? [1, 1, 1, 0, 0] : null, gr);
      G = { scale, hq, rel, c, g: H.g, fg, B: V(...(H.B || P.B)), L: H.L, t: H.t };
    }
    return this.grips[key] = G;
  }

  /* ───────── твари в руках ───────── */
  single(id) {
    const list = this.pool[id] || (this.pool[id] = []); let s = list.find(x => !x.busy);
    if (!s) {
      let c = null; try { c = this.crit && this.crit.single && this.crit.single(SP[id], { hi: true }); } catch (e) { console.warn('crit.single', e); }
      s = { c: c || stubSingle(id), wrap: new THREE.Group() }; s.wrap.add(s.c.root); list.push(s);
      s.wrap.traverse(o => { o.layers.set(this.layer); o.frustumCulled = false; });
    }
    s.busy = true; return s;
  }
  drop(it) { it.s.busy = false; it.s.wrap.removeFromParent(); const i = this.items.indexOf(it); if (i >= 0) this.items.splice(i, 1); if (this.item === it) this.item = null; }
  /* в корзину на поясе. Только что взятую рука сама доносит до пояса и возвращается пустой */
  stow(it, T = .12) {
    if (it.t < .9 && !it.hug && it.fresh && !it.carry) { const h = it.h; if (this.item === it) this.item = null; it.carry = true; it.mode = 'carry'; it.ct = 0; it.cT = .24; h.go((p, q, t) => { this.restGoal(h, p, q, t); const k = 1 - smooth((t - .24) / .16); p.lerp(_a.set(.36, -.56, -.36), k); q.multiply(_jq.setFromAxisAngle(X1, -.5 * k)); }, .24); return; }
    if (this.item === it) this.item = null; it.mode = 'stow'; it.t = 0; it.T = T; it.p0 = it.p.clone(); it.q0 = it.q.clone(); it.s0 = it.scale; it.v0 = it.hug ? V() : it.h.v.clone().multiplyScalar(.35); it.v0.y += .25;
    for (const h of it.hug ? this.h : [it.h]) { h.go((p, q, t) => this.restGoal(h, p, q, t), .2); h.fg = F.relax.slice(); }
  }
  tintWraps(c) { // щупальца на запястье — того же цвета, что сам осьминог
    if (this.tinted || !c || c.stub) return; this.tinted = true;
    try { const m = c.mesh.material, im = (m.map || (m.uniforms && (m.uniforms.map || m.uniforms.uMap) || {}).value || {}).image; if (!im) return; const cv = document.createElement('canvas'); cv.width = cv.height = 8; const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, 8, 8);
      const d = g.getImageData(0, 0, 8, 8).data, a = []; for (let i = 0; i < 256; i += 4) a.push([d[i], d[i + 1], d[i + 2], d[i] - (d[i + 1] + d[i + 2]) / 2]); a.sort((x, y) => y[3] - x[3]); const n = 24, q = [0, 1, 2].map(k => a.slice(0, n).reduce((s, x) => s + x[k], 0) / n / 255);
      _col.setRGB(...q, THREE.SRGBColorSpace); const b = new THREE.Color('#b3231c'); for (const h of this.h) for (const w of h.wraps) w.mesh.material.color.setRGB(clamp(_col.r / b.r, .3, 2), clamp(_col.g / b.g, .3, 3), clamp(_col.b / b.b, .3, 3)); } catch (e) { /* останется свой красный */ }
  }
  hold(species, w, from) {
    if (this.act && this.act.kind === 'throw' && !this.act.out) this.release(this.act);
    if (species == null || species === -1) { if (this.item) this.stow(this.item); return; }
    const idx = typeof species === 'number' ? species : SP[species], sp = SPECIES[idx], id = sp.id, a = this.act;
    const fresh = a && a.kind === 'reach' && !a.held;
    if (fresh && !a.hitDone) { a.queued = [species, w, from && Float32Array.from(from)]; return; }
    if (this.item && this.item.id === id && !fresh) return;
    if (this.item) this.stow(this.item);
    const G = fresh && a.sp === sp ? a.G : this.gripFor(id), series = this.time - this.lastThrow < .45, h = G.hug ? this.R : fresh ? a.h : series && this.lastHand === 0 ? this.L : this.R;
    const it = { id, sp, idx, grip: G, hug: !!G.hug, h, s: this.single(id), mode: fresh ? 'grab' : 'raise', t: 0, T: fresh ? PLAY.T_LIFT[a.w] : .13, Q: fresh ? PLAY.T_HOLD : 0, sq: 9, p: V(), q: new THREE.Quaternion(), scale: G.scale, fresh, x0: V(), r0: V(), k: [0, 0, 0, 0], kv: [0, 0, 0, 0],
      flop: 0, puff: 0, nb: .25 + Math.random() * .5, bt: 9, bd: 0, bs: 1, sag: 0, sv: 0, drive: [0, 0, 0, 0], ph: Math.random() * TAU, hv: V() };
    (it.hug ? this.root : h.root).add(it.s.wrap); this.items.push(it); this.item = it;
    if (fresh) { // тварь остаётся там, где её накрыла ладонь; размер «в руке» принимает по дороге к лицу
      a.held = true; it.s0 = a.k; it.sag = 0; it.sq = 0; it.nb = .42;
      it.from = from && from.length === 9 ? Float32Array.from(from) : null; it.up = a.up;
      this.kick(.0, -.05 - .05 * sp.w, -.02, -.08 - .06 * sp.w, 0, .03 * (h.k ? -1 : 1)); // касание: голова чуть клюёт вслед за рукой
    } else { it.s0 = G.scale * .8; for (const x of it.hug ? this.h : [h]) x.go((p, q, t) => this.restGoal(x, p, q, t), .13); }
    if (sp.feel === 'octo') this.tintWraps(it.s.c);
    this.fingersFor(it, fresh); this.solveItem(it, 0, true);
  }
  /* soft — сжатие при взятии: пальцы ложатся на тело, а не захлопываются */
  fingersFor(it, soft) {
    const set = (h, fg) => { h.snap = soft ? 58 : 95; h.zeta = soft ? .66 : .48; h.fg = fg.slice(); };
    if (it.hug) { set(this.R, it.grip.sideR.fg); set(this.L, it.grip.sideL.fg); } else set(it.h, it.grip.fg);
  }
  kick(x, y, z, p, w, r) { const R = this.recoil; R.vp.add(_a.set(x, y, z)); R.vr.add(_a.set(p, w, r)); }

  /* ───────── действия ───────── */
  /* Взятие в четыре фазы: раскрытая кисть заходит сверху и ложится вдоль тела (T_GRAB) → пальцы сжимаются, всё стоит (T_HOLD) → тварь отрывается с весом и по дуге едет к лицу (T_LIFT).
     Хват у касания тот же, что потом в руке: ладонь и тело не прыгают друг относительно друга. pts — три точки тела, up — его спина, оба в мире. */
  reach(target, w = 1, species, pts, up) {
    this.finish();
    const id = typeof species === 'number' ? SPECIES[species].id : species, H0 = HOLD[id || 'mackerel'], right = H0.t === 'hug' && !H0.A && pts && _a.set(pts[6] - pts[0], pts[7] - pts[1], pts[8] - pts[2]).applyQuaternion(_q.copy(this.cq).invert()).x > .12, G = this.gripFor(id || 'mackerel', right), two = !!G.hug, P = this.toCam(target, V()), side = P.x / Math.max(.3, -P.z), it = this.item;
    // чья очередь: свободная рука, пока другая несёт; без груза — та, что ближе; далеко через весь кадр не тянемся
    let h = this.R; if (!two) { const busy = it && !it.hug ? it.h : this.time - this.lastGrab < .7 ? this.h[this.grabHand] : null; h = busy ? (busy.k ? this.R : this.L) : side < -.12 ? this.L : this.R; if (side > .42) h = this.R; else if (side < -.42) h = this.L; }
    if (it) this.stow(it);
    this.setPose('idle'); this.endDeny(); this.lastGrab = this.time; this.grabHand = h.k;
    const a = this.act = { kind: 'reach', t: 0, target: target.clone(), w: two ? 2 : Math.min(w, 1), two, h, hs: two ? this.h : [h], G, sp: SPECIES[SP[id]] || SPECIES[0], hitDone: false, backDone: false, k: 1, held: false, up: up ? V(...up) : V(0, 1, 0), ax: null };
    if (pts) { a.ax = V(pts[6] - pts[0], pts[7] - pts[1], pts[8] - pts[2]); if (a.ax.lengthSq() < 1e-4) a.ax = null; else { a.ax.normalize(); a.target.addScaledVector(a.ax, (G.g || 0) * a.sp.len); } }
    const hit = new Promise(r => { a.hitR = r; }), back = new Promise(r => { a.backR = r; });
    for (const x of a.hs) { x.go((p, q, t) => this.reachGoal(a, x, p, q, t), PLAY.T_GRAB, { end: .12 }); x.snap = 48; x.zeta = .8; x.fg = (G.t === 'pinch' ? F.pinchOpen : F.open).slice(); }
    if (!two) { const o = this.h[1 - h.k]; o.srv.z += .5; o.sv.z += .10; } // другая рука чуть отходит противовесом
    return { hit, back };
  }
  toCam(v, out) { return out.copy(v).sub(this.cp).applyQuaternion(_q.copy(this.cq).invert()); }
  /* центр хвата в осях кисти, когда тварь в m раз крупнее, чем «в руке» */
  gripC(G, m, out) { out.copy(G.c); const b = G.t === 'fist' || G.t === 'cup' ? -RIG.PALM : G.t === 'back' ? -.016 : -.030; out.y = b + (G.c.y - b) * Math.min(m, 1.9); return out; }
  reachGoal(a, h, p, q, t = 9) {
    /* рука не длиннее человеческой: от плеча до твари не больше ARM. Дальше — достаёт наклон корпуса (lean), а ладонь на экране всё равно ложится точно на тварь */
    const G = a.G, P = this.toCam(a.target, V()), d = P.length(), mir = v => { if (h.k) v.x *= -1; return v; }; mir(P);
    const A = lerp(ARM[0], ARM[1], smooth((d - .7) / 1.8)), n1 = 1 / Math.max(d, .01), sx = a.two ? 0 : SHOULDER[0], b = (P.x * sx + P.y * SHOULDER[1] + P.z * SHOULDER[2]) * n1, ss = sx * sx + SHOULDER[1] ** 2 + SHOULDER[2] ** 2;
    const de = clamp(b + Math.sqrt(Math.max(.02, b * b - ss + A * A)), .40, Math.max(.40, d)); a.k = de * n1; P.multiplyScalar(a.k);
    const dir = P.clone().normalize(), dn = mir(this.down.clone()), late = 1 - smooth((t / PLAY.T_GRAB - .30) / .70), m = a.k / G.scale;   // late: 1 в начале пути → 0 у касания
    if (a.two) { // обе ладони заходят под бока с двух сторон и смыкаются на теле
      /* ширина объятия — по тому, как тело лежит в кадре: поперёк — ладони у хвоста и головы, вдоль взгляда — у самых боков. Пальцы идут вперёд и вниз, под брюхо; ладонями вверх кисти развернутся уже на подъёме */
      const s = h.k ? G.sideL : G.sideR, ax = a.ax ? _c.copy(a.ax).applyQuaternion(_q.copy(this.cq).invert()) : null, cross = ax ? Math.abs(ax.x) : .6, r = a.sp.r[1] * a.k;
      const wide = lerp(r * 1.25 + .015, Math.min(.30, Math.abs(s.p.x) * Math.min(m, 1.2)), smooth(cross * 1.15 - .15)), kk = smooth(cross * 1.15 - .15), long = a.sp.r[1] / a.sp.len < .26;
      p.copy(P).add(_a.set(wide + RIG.PALM, -.015, .062)); if (ax && long) p.y += clamp((ax.x > 0 ? 1 : -1) * ax.y * (h.k ? -1 : 1) * (2 * kk - 1) * wide, -.09, .09);   // ладони вдоль наклона тела, а у боков — поперёк
      handQuat(_a.set(-.30, -.36 + .30 * late, -.90), _b.set(-.10 + .25 * late, .95, -.30), q); q.slerp(s.q, .22);
      p.x += .13 * late; p.y += .05 * late; p.z += .07 * late; return;
    }
    const cup = G.t === 'cup', n = dir.clone().multiplyScalar(cup ? 1 : .60).addScaledVector(dn, cup ? -.10 : .62).normalize();   // куда давит ладонь
    const f = P.clone().sub(_a.set(.27, -.40, .02)); f.addScaledVector(n, -f.dot(n)).normalize(); const e2 = V().crossVectors(n, f);
    if (a.ax && !cup) { // кисть доворачивается вдоль тела, но не дальше, чем гнётся запястье; остаток тварь довернёт в руке сама
      const ax = mir(_c.copy(a.ax).applyQuaternion(_q.copy(this.cq).invert())), u = ax.dot(f), v = ax.dot(e2); if (u * u + v * v > .06) {
        const g = _x.set(1, 0, 0).applyQuaternion(G.rel); let y = Math.atan2(v, u) - Math.atan2(g.x, -g.z); y -= Math.PI * Math.round(y / Math.PI); y = clamp(y, -.60, .85); f.multiplyScalar(Math.cos(y)).addScaledVector(e2, Math.sin(y)); }
    }
    f.addScaledVector(n, .22 * (1 - late) - .30 * late).normalize();   // подлетает с приподнятыми пальцами, ложится ладонью
    handQuat(f, V().crossVectors(n, f).negate(), q); this.gripC(G, m, _c).applyQuaternion(q); p.copy(P).sub(_c).addScaledVector(n, -.13 * late).addScaledVector(dn, -.05 * late);
  }
  /* отрыв и дуга к лицу: сперва вверх, потом к себе */
  lift(a) { const it = this.item, T = it.T; for (const h of a.hs) { h.go((p, q, t) => { this.restGoal(h, p, q, t); const k = clamp(t / T, 0, 1); p.y += Math.sin(Math.PI * k) * (it.hug ? .045 : .075) * (1 - k * .4); }, T); h.snap = 80; h.zeta = .55; } if (it.hug) { it.sv = .55; this.kick(0, -.12, .10, -.35, 0, (Math.random() - .5) * .25); } }
  finish() { // незавершённое действие закрывается сразу: ни один Promise не должен повиснуть
    const a = this.act; if (!a) return; this.act = null;
    if (a.kind === 'reach') { if (!a.hitDone) a.hitR(); if (!a.backDone) a.backR(); }
    if (a.kind === 'throw' && !a.out) this.release(a);
  }
  throwAt(target, w, species) {
    this.finish(); this.setPose('idle'); this.endDeny();
    if (species && this.item && this.item.id !== species) { this.drop(this.item); this.hold(species, w); const n = this.item; if (n) { n.t = n.Q + n.T; n.mode = 'hold'; } }   // летит то, что в руке: другую достаём из-за пояса прямо в замах
    const it = this.item, two = it ? it.hug : w === 2, h = it && !two ? it.h : this.time - this.lastThrow < .45 && this.lastHand === 0 ? this.L : this.R;
    const a = this.act = { kind: 'throw', t: 0, target: target.clone(), it, two, h, ph: 0, out: false };
    for (const x of two ? this.h : [h]) x.go((p, q, t) => { this.restGoal(x, p, q, t); p.add(_a.set(.035, two ? -.05 : .075, .12)); q.multiply(_jq.setFromAxisAngle(X1, two ? -.25 : .45)); }, .042);
    this.aimRelease(a);
    return new Promise(r => { a.outR = r; });
  }
  aimGoal(a, h, p, q) { // конец маха: рука смотрит в цель
    const P = this.toCam(a.target, _d).normalize(); if (h.k) P.x *= -1; P.y += .10;
    p.set(.24, -.17, -.10).addScaledVector(P, a.two ? .50 : .62); const f = P.clone(); f.y -= .25; handQuat(f, _b.set(-.75, .65, 0), q);
  }
  aimRelease(a) { // откуда полетит: то же место на экране, но в настоящем размере твари
    const it = a.it, h = a.h; let far = 1; _a.copy(it ? it.p : h.op); if (it ? !it.hug && it.h.k : h.k) _a.x *= -1;
    if (it) far = Math.max(1, Math.min(1 / clamp(it.scale, .3, 1), .55 * this.toCam(a.target, _d).length() / Math.max(.2, _a.length())));
    this.releasePos.copy(_a.multiplyScalar(far)).applyQuaternion(this.cq).add(this.cp);
  }
  release(a) {
    a.out = true; const it = a.it, h = a.h; this.aimRelease(a); if (it) this.drop(it);
    this.lastThrow = this.time; this.lastHand = h.k;
    for (const x of a.two ? this.h : [h]) { x.snap = 120; x.zeta = .6; x.fg = F.open.slice(); }
    if (a.two) this.kick(0, .12, -.35, .55, 0, 0); else this.kick(-.03 * h.sx, 0, -.05, .07, .10 * h.sx, -.05 * h.sx);
    a.outR();
  }
  deny() { this.den = { t: 0, on: true }; const L = this.L; L.go((p, q, t) => { p.set(.16 + .035 * Math.sin(t * 24) * Math.exp(-t * 3), -.135, -.50); handQuat(_a.set(.05 + .16 * Math.sin(t * 24) * Math.exp(-t * 2.5), 1, -.22), _b.set(-1, 0, -.05), q); }, .11); L.snap = 110; L.zeta = .6; L.fg = F.open.slice(); this.R.srv.y += 5; }
  endDeny() { if (this.den) { this.den = null; this.L.go((p, q, t) => this.restGoal(this.L, p, q, t), .2); this.L.fg = F.relax.slice(); } }
  push(k = 1) { this.pushG = clamp(k, 0, 1); this.pushT = 0; }
  brace(k = 1) { this.braceG = clamp(k, 0, 1); this.braceT = 0; }

  /* ───────── позы для кино ───────── */
  /* Путь ладони по стеклу маски: доли экрана, x слева направо, y сверху вниз. */
  wipePath(k) { k = clamp(k, 0, 1); return { x: lerp(.10, .92, k), y: .60 - .30 * Math.sin(Math.PI * clamp(k, 0, 1)) }; }
  setPose(name) { if (name === this.poseName) return; this.poseName = name; if (name === 'idle') { for (const h of this.h) { h.go((p, q, t) => this.restGoal(h, p, q, t), .28); h.snap = 40; h.zeta = .8; h.fg = F.relax.slice(); } if (this.poseR) { const r = this.poseR; this.poseR = null; r(); } } }
  pose(name, sec = 1) {
    if (this.poseR) { const r = this.poseR; this.poseR = null; r(); }
    if (name === 'idle') { this.setPose('idle'); return Promise.resolve(); }
    this.finish(); if (this.item) this.stow(this.item);
    this.poseName = name; this.poseT = 0; this.poseSec = sec; const R = this.R, L = this.L, set = (h, f, fn, T) => { h.snap = 60; h.zeta = .75; h.fg = f.slice(); h.go(fn, T); };
    const aspect = () => this.cam ? this.cam.aspect : 2.16, tan = () => Math.tan((this.cam ? this.cam.fov : 56) * Math.PI / 360);
    if (name === 'wipe') {
      const In = Math.min(.18, sec * .2);
      set(R, F.flat, (p, q, t) => {
        const k = clamp((t - In) / (sec - In * 1.6), 0, 1), w = this.wipePath(k), w2 = this.wipePath(Math.min(1, k + .02)), z = -.30, hh = -z * tan();
        this.wipeK = k; const ang = Math.atan2(-(w2.y - w.y) * 2 * hh, Math.max(.001, (w2.x - w.x) * 2 * hh * aspect()));
        handQuat(_a.set(-.55 + .25 * k + .3 * Math.sin(ang), .82, .06), _b.set(.85, .5, 0), q); // ладонью к глазам
        p.set((w.x * 2 - 1) * hh * aspect(), (1 - w.y * 2) * hh, z).sub(_c.set(0, -.02, -.085).applyQuaternion(q));
      }, In);
    } else if (name === 'shield') {
      set(R, F.open, (p, q, t) => { const s = .006 * Math.sin(t * 31); p.set(.135 + s, -.13, -.40); handQuat(_a.set(-.42, .88, -.18), _b.set(-.9, -.4, -.1), q); }, .16);
      set(L, F.open, (p, q, t) => { const s = .006 * Math.sin(t * 27 + 1); p.set(.13, -.17 + s, -.36); handQuat(_a.set(-.50, .84, -.15), _b.set(-.85, -.5, -.1), q); }, .19);
    } else if (name === 'point') set(R, F.point, (p, q, t) => { p.set(.20, -.15, -.52 - .02 * Math.exp(-t * 4) * Math.sin(t * 16)); handQuat(_a.set(-.24, .16, -.95), _b.set(-.75, .65, 0), q); }, .2);
    else if (name === 'thumbs') set(R, F.thumbs, (p, q, t) => { p.set(.21, -.16 + .018 * Math.exp(-t * 5) * Math.cos(t * 15), -.50); handQuat(_a.set(-.78, .05, -.60), _b.set(.05, 1, .10), q); }, .22);
    return new Promise(r => { this.poseR = r; });
  }

  /* ───────── характер твари: рывки, хвост, щупальца ───────── */
  temper(it, dt) {
    const f = it.sp.feel, h = it.h, D = it.drive; D[0] = D[1] = D[2] = D[3] = 0; it.bt += dt; it.nb -= dt; let flop = .12;
    const jolt = (x, y, z, rx, ry, rz) => { for (const o of it.hug ? this.h : [h]) { o.sv.add(_a.set(x, y, z)); o.srv.add(_a.set(rx, ry, rz)); } };
    const burst = (dur, every, fn) => { if (it.nb <= 0) { it.nb = every * (.75 + Math.random() * .6); it.bt = 0; it.bd = dur; it.bs = Math.random() < .5 ? -1 : 1; fn && fn(); } };
    const env = it.bt < it.bd ? Math.sin(Math.PI * Math.pow(it.bt / it.bd, .6)) : 0, t = this.time + it.ph;
    // D: хвост по спине, хвост вбок, голова по спине, голова вбок — целевая кривизна, рад на длину
    if (f === 'fish') { burst(.42, 1.25, () => jolt(-.22, .10, .05, 0, 3.5 * (Math.random() - .5), 5)); const s = Math.sin(it.bt * 56); D[0] = env * s * 2.1; D[1] = env * s * 2.6; D[2] = -env * s * .5; flop = .15 + env * .85; h.srv.z += env * s * 60 * dt; }
    else if (f === 'big') { burst(.7, 1.7, () => { jolt(0, .18, 0, 1.5, 0, 2.5 * it.bs); this.kick(.05 * it.bs, .06, 0, .15, .12 * it.bs, .25 * it.bs); }); const s = Math.sin(it.bt * 24); D[1] = env * s * 1.5; D[0] = env * s * .8; D[3] = -env * s * .6; flop = .1 + env * .8; }
    else if (f === 'puffer') { burst(1.5, 2.6, () => { this.snapOpen(h, .10); jolt(.10, .32, .10, 4, 0, -3); }); const k = it.bt < it.bd ? smooth(it.bt / .16) * (1 - smooth((it.bt - 1.0) / .5)) : 0; it.puff = k; D[1] = Math.sin(t * 9) * .5; flop = .3; }
    else if (f === 'flat') { burst(.55, 1.6, () => jolt(-.05, .14, 0, 2, 0, 3)); const s = Math.sin(it.bt * 30); D[0] = env * s * 2.4 + Math.sin(t * 2.6) * .35; D[2] = env * -s * 1.0 + Math.sin(t * 2.6 + 1) * .25; flop = .2 + env * .8; }
    else if (f === 'octo') { burst(1.1, 1.9, () => jolt(.08, -.05, .1, 1.5, 2, 0)); D[0] = -2.6 - .7 * Math.sin(t * 1.7) - env * 1.3; D[1] = 1.0 * Math.sin(t * 1.25) + env * 1.1 * it.bs; D[2] = .35 * Math.sin(t * 2.1); flop = .35 + env * .5; }
    else if (f === 'squid') { burst(.34, 1.0, () => { jolt(-.30, .05, -.25, -4, 0, 3); }); D[0] = env * 1.6 + .5 * Math.sin(t * 3); D[1] = Math.sin(t * 2.3) * .8 - env * 1.4 * it.bs; D[2] = -env * .7; flop = .25 + env * .75; }
    else if (f === 'shell') { burst(.5, .95, () => jolt(.03, .08, 0, 0, 2.2 * it.bs, 1.5)); D[0] = it.id === 'lobster' ? env * 3.2 * Math.abs(Math.sin(it.bt * 19)) : 0; D[3] = Math.sin(t * 5) * .15; flop = .45 + env * .55; }
    else if (f === 'shrimp') { burst(.30, .8, () => jolt(-.1, .14, 0, 0, 0, 5)); D[0] = -1.2 - env * 3.2 * Math.abs(Math.sin(it.bt * 21)); flop = .3 + env * .7; }
    else if (f === 'star') { D[0] = .55 * Math.sin(t * 1.1); D[2] = .55 * Math.sin(t * .9 + 2); flop = .12; }
    else if (f === 'jelly') { burst(.5, 1.4); D[0] = .5 * Math.sin(t * 2.2) + env * Math.sin(it.bt * 40) * .8; D[1] = .6 * Math.sin(t * 1.7 + 1); D[2] = env * Math.sin(it.bt * 44) * .5; flop = .5 + env * .4; }
    else if (f === 'eel') { burst(.9, 1.5, () => jolt(.10 * it.bs, .06, 0, 0, 3 * it.bs, 2)); D[0] = 3.4 * Math.sin(t * 2.9) + env * 2.0 * Math.sin(it.bt * 15); D[1] = 2.6 * Math.cos(t * 2.3); D[2] = .8 * Math.sin(t * 2.9 + 1.2); D[3] = .7 * Math.sin(t * 2.2); flop = .35 + env * .6; }
    else if (f === 'turtle') { burst(.9, 1.8, () => jolt(0, .06, 0, 1, 0, 1.2 * it.bs)); D[3] = Math.sin(t * 1.3) * .2; flop = .5 + env * .5; }
    else flop = 0;
    it.flop += (flop - it.flop) * Math.min(1, dt * 22);
  }
  snapOpen(h, sec) { h.flinch = sec; }

  /* Где тварь сейчас: сцепка с кистью, гашение стартового сдвига, провисание по трём точкам. */
  solveItem(it, dt, init) {
    const G = it.grip, h = it.h, sp = it.sp, wrap = it.s.wrap; it.t += dt; it.sq += dt; if (it.carry) it.ct += dt;
    if (it.mode === 'stow') {
      const k = clamp(it.t / it.T, 0, 1), e = k * k * (2 - k) ; it.p.copy(it.p0).addScaledVector(it.v0, it.t * (1 - k)); _a.set(it.hug ? .30 : .34, -.60, -.34); it.p.lerp(_a, e);
      it.q.copy(it.q0).multiply(_q.setFromAxisAngle(Z1, -1.1 * e)); it.scale = lerp(it.s0, it.s0 * .72, e);
    } else {
      const k = clamp((it.t - it.Q) / it.T, 0, 1);
      it.scale = lerp(it.s0, G.scale, smooth(k)); const m = it.scale / G.scale;
      if (it.hug) { // тело лежит между двух кистей и повторяет их общий сдвиг
        _a.copy(this.R.op).sub(G.sideR.p); _b.copy(this.L.op).sub(G.sideL.p); _b.x *= -1; it.p.copy(_a).add(_b).multiplyScalar(.5).add(G.B);
        qlog(_q.copy(G.sideR.q).invert().premultiply(this.R.oq), _c); it.q.copy(G.bq).premultiply(qexp(_c.multiplyScalar(.5), _q));
      } else {
        this.gripC(G, m, _b);
        it.p.copy(_b).applyQuaternion(h.oq).add(h.op); it.q.copy(h.oq).multiply(G.rel);
      }
      if (init && it.mode === 'raise') { it.x0.set(.33, -.62, -.36).sub(it.p); it.r0.set(0, 0, -.8); }
      if (init && it.mode === 'grab') { // стартовая поза — та же, что в куче: место, поворот, изгиб
        const a = this.act, inv = _q2.copy(this.cq).invert().clone(), mir = v => { if (!it.hug && h.k) v.x *= -1; return v; };
        if (a) { mir(this.toCam(a.target, _d).multiplyScalar(a.k)); it.x0.copy(_d).sub(it.p).clampLength(0, .35); }
        if (it.from) { const f = it.from, A = mir(V(f[6] - f[0], f[7] - f[1], f[8] - f[2]).applyQuaternion(inv)); if (A.lengthSq() > .001) {
          const U = mir((it.up || V(0, 1, 0)).clone().applyQuaternion(inv)), Q0 = bodyQuat(A, U).clone(); qlog(Q0.clone().multiply(it.q.clone().invert()), it.r0);
          const iq = Q0.clone().invert(), bend = (o, i) => { const v = mir(V(f[o] - f[3], f[o + 1] - f[4], f[o + 2] - f[5]).applyQuaternion(inv)).applyQuaternion(iq), l = Math.max(.02, v.lengthSq()); it.k[i] = clamp(2 * v.y / l * sp.len, -3, 3); it.k[i + 1] = clamp(2 * v.z / l * sp.len, -3, 3); }; bend(0, 0); bend(6, 2); } }
        else it.r0.set(0, 0, 0);
      }
      if (k < 1) { decay(it.x0, _c.set(0, 0, 0), 0, k, it.T, _d); it.p.add(_d); decay(it.r0, _c.set(0, 0, 0), 0, Math.pow(k, 1.25), it.T, _d); it.q.premultiply(qexp(_d, _q)); } else if (it.mode !== 'hold' && !it.carry) it.mode = 'hold';
    }
    wrap.position.copy(it.p); wrap.quaternion.copy(it.q);
    { const e = it.sq < .5 ? Math.exp(-it.sq * 11) * Math.sin(Math.min(1, it.sq / .05) * 1.57) * Math.cos(it.sq * 26) * (1.15 - sp.stiff) * .26 : 0; wrap.scale.set(1 + e * .45, 1 - e, 1 + e * .45); } // сжали — мягкое тело сплющилось и отыграло
    // провисание: по две кривизны на хвост и голову; тянут вес, рывок кисти и характер
    const soft = 1 - sp.stiff, inv = _q.copy(it.q).invert(); _c.copy(this.down); if (!it.hug && h.k) _c.x *= -1; _c.applyQuaternion(inv);
    _d.copy(it.p).sub(it.lp || it.p).multiplyScalar(dt ? 1 / dt : 0); it.lp = (it.lp || V()).copy(it.p); _a.copy(_d).sub(it.hv).multiplyScalar(dt ? 1 / dt : 0).clampLength(0, 60); it.hv.copy(_d); _a.applyQuaternion(inv);
    const gT = [_c.y, _c.z, _c.y, _c.z], aT = [_a.y, _a.z, _a.y, _a.z], n = Math.max(1, Math.ceil(dt / .006)), hh = dt / n, wn = lerp(13, 26, sp.stiff);
    for (let i = 0; i < 4; i++) {
      const tail = i < 2, reach = tail ? G.g + .5 : .5 - G.g, goal = (gT[i] * soft * 2.6 - aT[i] * soft * .05) * (it.hug ? .5 : 1) * reach * 1.6 + it.drive[i] * (tail ? 1 : .8);
      for (let s = 0; s < n; s++) { it.kv[i] += (wn * wn * (goal - it.k[i]) - 2 * .32 * wn * it.kv[i]) * hh; it.k[i] += it.kv[i] * hh; } it.k[i] = clamp(it.k[i], -4.2, 4.2);
    }
    const p9 = it.p9 || (it.p9 = new Float32Array(9)), L = sp.len * it.scale;
    for (let i = 0; i < 3; i++) {
      const s = (sp.at[i] - G.g) * L, o = s < 0 ? 0 : 2, ky = it.k[o] / L, kz = it.k[o + 1] / L, kk = Math.hypot(ky, kz), as = Math.abs(s);
      if (kk < 1e-4) { p9[i * 3] = s; p9[i * 3 + 1] = p9[i * 3 + 2] = 0; continue; }
      const th = kk * as, b = (1 - Math.cos(th)) / kk; p9[i * 3] = Math.sign(s) * Math.sin(th) / kk; p9[i * 3 + 1] = b * ky / kk; p9[i * 3 + 2] = b * kz / kk;
    }
    it.s.c.set(p9, 0, it.flop, it.puff, it.scale);
  }

  /* ───────── кадр ───────── */
  update(dt, { cam, v = 0, bob = 0, motion } = {}) {
    dt = Math.min(dt, .05); if (!(dt > 0)) return; this.time += dt; const T = this.time;
    if (cam) {
      this.cam = cam; cam.updateMatrixWorld(); cam.matrixWorld.decompose(this.cp, this.cq, _a);
    }
    // что чувствует корпус: повороты головы, крен, шаг
    const roll = motion ? motion.roll || 0 : 0, pit = motion ? motion.pitch || 0 : 0; let wy = 0, wp = 0;
    if (this.lastCq) { qlog(_q.copy(this.lastCq).invert().multiply(this.cq), _a); wp = clamp(_a.x / dt, -9, 9); wy = clamp(_a.y / dt, -9, 9); } else this.lastCq = new THREE.Quaternion(); this.lastCq.copy(this.cq);
    this.yaw += (wy - this.yaw) * Math.min(1, dt * 18); this.pitch += (wp - this.pitch) * Math.min(1, dt * 18); const dRoll = (roll - this.roll) / dt; this.roll = roll;
    this.down.set(-Math.sin(roll) * -1, -1, Math.sin(pit)).normalize().applyQuaternion(_q.copy(this.cq).invert());
    const sp = typeof v === 'number' ? Math.abs(v) : v ? Math.hypot(v.x || 0, v.z || 0) : 0, walk = clamp(sp / PLAY.WALK, 0, 1.3);
    // шаг: не синус, а толчок в пружину на каждое касание палубы
    if (walk > .08) { this.stepPh += dt * lerp(1.5, 2.15, walk); if (this.stepPh >= 1) { this.stepPh -= 1; this.stepN ^= 1; const s = this.stepN ? 1 : -1; for (const h of this.h) { h.sv.y -= .26 * walk * (h.k === this.stepN ? 1.25 : .8); h.sv.x += .13 * s * h.sx * walk; h.srv.x -= .9 * walk; h.srv.z += .8 * s * h.sx * walk; } } } else this.stepPh = .7;
    this.pushT += dt; this.braceT += dt; if (this.pushT > .5) this.pushG = 0; if (this.braceT > .9) this.braceG = 0;
    this.pushK += (this.pushG - this.pushK) * Math.min(1, dt * 12); this.braceK += (this.braceG - this.braceK) * Math.min(1, dt * (this.braceG > this.braceK ? 11 : 5));

    this.runAct(dt);
    if (this.poseName !== 'idle') { this.poseT += dt; if (this.poseT >= this.poseSec) this.setPose('idle'); }
    if (this.den) { this.den.t += dt; if (this.den.t > .42) this.endDeny(); }
    const it = this.item; if (it) { this.temper(it, dt); if (it.hug) { it.sv += (-it.sag * 190 - it.sv * 17) * dt; it.sag += it.sv * dt; } }

    for (const h of this.h) {
      const mine = it && (it.h === h || it.hug), busy = this.act && (this.act.two || this.act.h === h);
      if (!mine && !busy && this.poseName === 'idle' && !(h.k && this.den)) { // свободная кисть
        const src = h.k && this.braceK > .3 ? F.fist : this.pushK > .3 ? F.flat : F.relax, k = Math.min(1, dt * 10); if (h.t > .06) { for (let i = 0; i < 20; i++) h.fg[i] += (src[i] + (i % 4 < 3 ? .04 * Math.sin(T * 1.3 + i * .7) : 0) - h.fg[i]) * k; h.snap = 45; h.zeta = .8; }
      }
      h.step(dt);
      // качка: у каждой руки своя пружина
      const n = Math.max(1, Math.ceil(dt / .008)), e = dt / n, w2 = h.wn * h.wn, c = 2 * .34 * h.wn, s = h.sx, load = mine ? 1.25 : 1;
      _a.set(s * (this.yaw * .020 + roll * .22 + dRoll * .02), this.pitch * -.018 * load, Math.abs(this.yaw) * .004 + walk * .012).add(_b.set(0, -.010 * walk, 0));
      _c.set(this.pitch * .035 + pit * .5, s * this.yaw * .045, s * (this.yaw * .03 - roll * .9 - dRoll * .06));
      for (let j = 0; j < n; j++) { h.sv.addScaledVector(_b.copy(_a).sub(h.s), w2 * e).multiplyScalar(1 - c * e); h.s.addScaledVector(h.sv, e); h.srv.addScaledVector(_b.copy(_c).sub(h.sr), w2 * 1.35 * e).multiplyScalar(1 - c * 1.1 * e); h.sr.addScaledVector(h.srv, e); }
      h.s.clampLength(0, .075); h.sr.clampLength(0, .55);
      const damp = busy && this.act.kind === 'reach' && !this.act.lifted ? .3 : 1; // к цели рука идёт точно
      h.op.copy(h.p).addScaledVector(h.s, damp); h.oq.copy(h.q).premultiply(qexp(_c.copy(h.sr).multiplyScalar(damp), _q));
      if (h.flinch > 0) { h.flinch -= dt; for (let i = 4; i < 20; i++) if (i % 4 < 2) h.f[i] = lerp(h.f[i], h.fg[i] - .45, Math.min(1, dt * 40)); }
      h.applyFingers(); h.applyArm();
      const oc = it && it.h === h && it.sp.feel === 'octo' && it.t > it.Q + it.T * .75; h.wk = clamp(h.wk + (oc ? dt / .34 : -dt / .11), 0, 1);
      if (h.wk > 0 || h.wraps[0].mesh.visible) { const sq = oc ? .5 + .5 * Math.sin(T * 2.3) : 0; h.wraps[0].set(h.wk, sq, T); h.wraps[1].set(clamp(h.wk * 1.4 - .4, 0, 1), sq, T + 1); }
    }
    for (const x of this.items.slice()) { this.solveItem(x, dt); if (x.mode === 'stow' && x.t >= x.T || x.carry && x.ct >= x.cT) this.drop(x); }
    // отдача: ведущий прибавляет её к камере (метры и радианы в осях камеры: rot.x — кивок, y — рыскание, z — крен)
    /* наклон корпуса: вдоль луча к твари, поэтому на экране она не уезжает; в серии взятий тело не качается туда-сюда, а остаётся наклонённым */
    { const l = this.lean, a = this.act, on = a && a.kind === 'reach' && !a.lifted && !a.empty; if (on) { l.hold = .16; l.to.copy(a.target).sub(this.cp); const d = l.to.length(); l.to.multiplyScalar(clamp((d - 1.1) * .22, 0, .42) / Math.max(d, .01)); } else l.hold -= dt; const go = l.hold > 0; this.recoil.lean.lerp(go ? l.to : _a.set(0, 0, 0), 1 - Math.exp(-dt * (go ? 15 : 6))); }
    const R = this.recoil; for (const [x, vv] of [[R.pos, R.vp], [R.rot, R.vr]]) { vv.addScaledVector(x, -230 * dt).multiplyScalar(Math.max(0, 1 - 19 * dt)); x.addScaledVector(vv, dt); }
  }
  runAct(dt) {
    const a = this.act; if (!a) return; a.t += dt;
    if (a.kind === 'reach') {
      const T = PLAY.T_GRAB, Q = PLAY.T_HOLD, own = a.G; if (a.t > T * .55 && !a.shaped) { a.shaped = true; for (const h of a.hs) { const fg = a.two ? h.k ? own.sideL.fg : own.sideR.fg : own.fg, open = own.t === 'pinch' ? F.pinchOpen : F.open; h.snap = 60; h.zeta = .85; h.fg = open.map((x, i) => lerp(x, fg[i], i % 4 === 3 ? .8 : .38)); } }   // по дороге кисть принимает ширину тела
      if (a.t >= T && !a.hitDone) { a.hitDone = true; a.hitR(); if (a.queued) this.hold(...a.queued); }
      if (a.held && !a.lifted && a.t >= T + Q && this.item) { a.lifted = true; this.lift(a); }
      if (a.hitDone && !a.held && a.t > T + .06 && !a.empty) { a.empty = true; for (const h of a.hs) { h.go((p, q, t) => this.restGoal(h, p, q, t), .24); h.fg = F.relax.slice(); } } // пусто — просто вернуть
      if (a.t >= T + Q + PLAY.T_LIFT[a.w]) { a.backDone = true; this.act = null; a.backR(); }
    } else {
      if (a.t >= .038 && !a.ph) { a.ph = 1; for (const x of a.two ? this.h : [a.h]) x.go((p, q) => this.aimGoal(a, x, p, q), .075, { end: .5 }); }
      if (!a.out) { if (a.t >= .056) this.release(a); else this.aimRelease(a); }
      if (a.t >= .125) { this.act = null; for (const x of a.two ? this.h : [a.h]) if (!(this.item && this.item.h === x && this.item.t < .1 && !this.item.hug)) { x.go((p, q, t) => this.restGoal(x, p, q, t), .22); if (!this.item || (this.item.h !== x && !this.item.hug)) x.fg = F.relax.slice(); } }
    }
  }
}
