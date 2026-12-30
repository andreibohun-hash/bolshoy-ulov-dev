/* Все числа игры. Метры, секунды, радианы. Судовая система: Y вверх, палуба y = 0, корма −Z, рубка +Z, левый борт −X. */

/* ───────── Виды. Длина вдоль X (голова +X), в игре они крупнее, чем в жизни: видно и легко попасть пальцем.
   len — длина; r — [хвост, середина, голова] полуширина лежащего тела; v — полутолщина лежащего тела; at — где на теле три точки цепочки (доли len от центра).
   lie: 'side' — лежит на боку, 'belly' — на брюхе, 'ball' — катается. stiff 0…1 — насколько тело держит форму (0 — верёвка, 1 — доска).
   w — вес для рук: 0 мелочь, 1 обычная, 2 двумя руками. feel — голос и повадка. */
export const SPECIES = [
  { id: 'mackerel', n: 'скумбрия', len: .66, r: [.055, .095, .085], v: .075, at: [-.34, 0, .32], lie: 'side', stiff: .55, w: 0, feel: 'fish' },
  { id: 'seabass', n: 'морской окунь', len: .70, r: [.07, .150, .125], v: .090, at: [-.32, 0, .30], lie: 'side', stiff: .65, w: 1, feel: 'fish' },
  { id: 'mahi', n: 'корифена', len: 1.05, r: [.06, .150, .150], v: .095, at: [-.35, 0, .33], lie: 'side', stiff: .55, w: 1, feel: 'fish' },
  { id: 'tuna', n: 'тунец', len: 1.35, r: [.08, .215, .170], v: .180, at: [-.34, 0, .32], lie: 'side', stiff: .75, w: 2, feel: 'fish' },
  { id: 'puffer', n: 'рыба-ёж', len: .54, r: [.09, .170, .150], v: .165, at: [-.28, 0, .22], lie: 'ball', stiff: .9, w: 1, feel: 'puffer' },
  { id: 'flounder', n: 'камбала', len: .78, r: [.11, .230, .150], v: .055, at: [-.30, 0, .28], lie: 'belly', stiff: .35, w: 1, feel: 'flat' },
  { id: 'ray', n: 'скат', len: 1.25, r: [.05, .330, .270], v: .075, at: [-.36, .06, .28], lie: 'belly', stiff: .35, w: 2, feel: 'flat' },
  { id: 'octopus', n: 'осьминог', len: .98, r: [.20, .170, .165], v: .125, at: [-.32, .04, .33], lie: 'belly', stiff: .10, w: 1, feel: 'octo' },
  { id: 'squid', n: 'кальмар', len: 1.02, r: [.09, .110, .115], v: .095, at: [-.34, 0, .30], lie: 'belly', stiff: .22, w: 1, feel: 'squid' },
  { id: 'crab', n: 'краб', len: .50, r: [.19, .235, .190], v: .095, at: [-.22, 0, .22], lie: 'belly', stiff: 1, w: 1, feel: 'shell' },
  { id: 'lobster', n: 'омар', len: .88, r: [.10, .120, .175], v: .085, at: [-.33, 0, .30], lie: 'belly', stiff: .8, w: 1, feel: 'shell' },
  { id: 'shrimp', n: 'креветка', len: .46, r: [.055, .080, .070], v: .060, at: [-.28, 0, .28], lie: 'side', stiff: .75, w: 0, feel: 'shrimp' },
  { id: 'star', n: 'морская звезда', len: .54, r: [.15, .215, .150], v: .048, at: [-.24, 0, .24], lie: 'belly', stiff: .5, w: 0, feel: 'star' },
  { id: 'jelly', n: 'медуза', len: .74, r: [.10, .190, .200], v: .105, at: [-.32, .10, .28], lie: 'belly', stiff: .15, w: 1, feel: 'jelly' },
  { id: 'moray', n: 'мурена', len: 1.55, r: [.06, .095, .095], v: .080, at: [-.40, 0, .40], lie: 'side', stiff: .06, w: 1, feel: 'eel' },
  { id: 'hammer', n: 'акула-молот', len: 2.25, r: [.10, .260, .250], v: .215, at: [-.32, 0, .30], lie: 'belly', stiff: .75, w: 2, feel: 'big' },
  { id: 'sword', n: 'меч-рыба', len: 2.45, r: [.10, .210, .110], v: .180, at: [-.30, -.04, .24], lie: 'side', stiff: .85, w: 2, feel: 'big' },
  { id: 'turtle', n: 'черепаха', len: 1.00, r: [.24, .340, .250], v: .170, at: [-.22, 0, .24], lie: 'belly', stiff: 1, w: 2, feel: 'turtle' },
  { id: 'angler', n: 'удильщик', len: .74, r: [.09, .200, .190], v: .160, at: [-.28, 0, .24], lie: 'belly', stiff: .75, w: 1, feel: 'fish' },
  { id: 'boot', n: 'сапог', len: .56, r: [.10, .105, .130], v: .085, at: [-.26, 0, .24], lie: 'side', stiff: .7, w: 1, feel: 'junk' },
  { id: 'bottle', n: 'бутылка', len: .46, r: [.065, .080, .045], v: .070, at: [-.24, 0, .28], lie: 'ball', stiff: 1, w: 0, feel: 'glass' },
  { id: 'tire', n: 'шина', len: .86, r: [.26, .400, .260], v: .110, at: [-.20, 0, .20], lie: 'belly', stiff: 1, w: 2, feel: 'junk' },
];
export const SP = Object.fromEntries(SPECIES.map((s, i) => [s.id, i]));

/* ───────── Палуба и баки ─────────
   Свободная палуба: x ±4.3, z от −7 до +7. Баки стоят за её краем, вдоль бортов; игрок подходит к стеклу вплотную.
   at — центр бака на палубе, dir — куда смотрит стекло (к середине палубы), w — ширина вдоль борта, d — глубина, top — верх стекла. */
export const DECK = { X: 4.3, Z0: -7, Z1: 7 };
export const BINS = [
  { k: 0, kind: 'tank', at: [-5.05, -4.7], dir: [1, 0], w: 4.0, d: 1.4, top: 1.5 },
  { k: 1, kind: 'tank', at: [-5.05, 0], dir: [1, 0], w: 4.0, d: 1.4, top: 1.5 },
  { k: 2, kind: 'tank', at: [-5.05, 4.7], dir: [1, 0], w: 4.0, d: 1.4, top: 1.5 },
  { k: 3, kind: 'tank', at: [5.05, -4.7], dir: [-1, 0], w: 4.0, d: 1.4, top: 1.5 },
  { k: 4, kind: 'tank', at: [5.05, 0], dir: [-1, 0], w: 4.0, d: 1.4, top: 1.5 },
  { k: 5, kind: 'tank', at: [5.05, 4.7], dir: [-1, 0], w: 4.0, d: 1.4, top: 1.5 },
  { k: 6, kind: 'sea', at: [0, -7.6], dir: [0, 1], w: 3.2, d: 1.0, top: .9 },      // кормовые ворота: «домой, в море»
  { k: 7, kind: 'junk', at: [2.9, 7.55], dir: [0, -1], w: 1.3, d: 1.1, top: 1.0 }, // бочка для хлама у рубки
];

/* ───────── Рейсы ─────────
   bins[k] — кого берёт бак k (пусто — бак закрыт брезентом). n — сколько кого всего. hauls — доли подъёмов сети.
   nets — вместо n и hauls: кто именно в какой сети. Так сделан первый рейс: сперва по одному виду на бак, остальные приходят потом; баки закрываются по ходу рейса, и руки растут не в самом конце.
   tail — сколько тварей может остаться на палубе, когда поднимают следующую сеть (без него — около трети). */
export const LEVELS = [
  { id: 'val', name: 'Девятый вал', weather: 'storm', seed: 11, storm: 1, giant: 1, tail: 0,
    bins: [['octopus', 'squid'], ['crab', 'shrimp'], ['flounder'], ['mackerel', 'tuna'], ['mahi', 'puffer'], ['hammer', 'sword']],
    nets: [{ octopus: 40, flounder: 36, crab: 36, mackerel: 56, mahi: 28, hammer: 4 }, { squid: 30, puffer: 28, tuna: 14, mackerel: 10, sword: 6, hammer: 4 }, { shrimp: 40, mahi: 18, crab: 10 }] },
  { id: 'shtil', name: 'Полный штиль', weather: 'clear', seed: 22, storm: .35, giant: 1, hauls: [.62, .20, .18],
    bins: [['octopus', 'star'], ['crab', 'lobster'], ['flounder', 'ray'], ['mackerel', 'tuna'], ['seabass', 'mahi'], ['hammer', 'moray'], ['turtle']],
    n: { octopus: 58, star: 68, crab: 62, lobster: 50, flounder: 50, ray: 30, mackerel: 96, tuna: 26, seabass: 68, mahi: 56, hammer: 14, moray: 42, turtle: 20 } },
  { id: 'svet', name: 'Светящаяся вода', weather: 'night', seed: 33, storm: .55, giant: 1, hauls: [.6, .21, .19],
    bins: [['octopus', 'squid'], ['jelly'], ['flounder', 'ray'], ['mackerel', 'mahi'], ['puffer', 'angler'], ['hammer', 'moray'], ['turtle'], ['boot', 'bottle', 'tire']],
    n: { octopus: 70, squid: 82, jelly: 102, flounder: 56, ray: 28, mackerel: 112, mahi: 62, puffer: 56, angler: 64, hammer: 14, moray: 52, turtle: 18, boot: 32, bottle: 36, tire: 16 } },
  { id: 'led', name: 'Кромка льдов', weather: 'ice', seed: 44, storm: .7, giant: 1, hauls: [.58, .22, .20],
    bins: [['octopus', 'squid', 'jelly'], ['crab', 'lobster', 'shrimp'], ['flounder', 'star'], ['mackerel', 'tuna'], ['seabass', 'angler'], ['sword', 'moray'], ['turtle'], ['boot', 'bottle', 'tire']],
    n: { octopus: 60, squid: 66, jelly: 56, crab: 74, lobster: 62, shrimp: 84, flounder: 66, star: 70, mackerel: 104, tuna: 30, seabass: 80, angler: 54, sword: 16, moray: 48, turtle: 16, boot: 22, bottle: 30, tire: 12 } },
  { id: 'ulov', name: 'Большой улов', weather: 'sunset', seed: 55, storm: 1, giant: 1, hauls: [.56, .23, .21],
    bins: [['octopus', 'squid', 'jelly'], ['crab', 'lobster', 'shrimp'], ['flounder', 'ray', 'star'], ['mackerel', 'tuna'], ['seabass', 'mahi', 'puffer'], ['hammer', 'sword', 'moray'], ['turtle'], ['boot', 'bottle', 'tire']],
    n: { octopus: 78, squid: 74, jelly: 60, crab: 84, lobster: 66, shrimp: 98, flounder: 70, ray: 30, star: 66, mackerel: 130, tuna: 32, seabass: 82, mahi: 64, puffer: 62, hammer: 14, sword: 14, moray: 54, turtle: 20, boot: 26, bottle: 34, tire: 14 } },
];

for (const L of LEVELS) if (L.nets) { const size = L.nets.map(q => Object.values(q).reduce((a, b) => a + b, 0)), all = size.reduce((a, b) => a + b, 0); L.n = {}; for (const q of L.nets) for (const id in q) L.n[id] = (L.n[id] || 0) + q[id]; L.hauls = size.map(v => v / all); }

/* ───────── Игрок, руки, прицел ───────── */
export const PLAY = {
  EYE: 1.66, WALK: 4.4, ACC: 16, R: .34,          // рост глаз, скорость, разгон, радиус тела
  REACH: 2.3,                                     // досюда рука дотягивается с места
  THROW: 6.2,                                     // отсюда добрасывает до своего бака
  /* Места в руках: SLOTS открыты сразу, SLOTS_RV — за рекламу (каждое отдельно, до конца рейса), остальные до SLOTS_MAX — по одному за полный бак */
  SLOTS: 4, SLOTS_RV: 3, SLOTS_MAX: 10,
  T_GRAB: .20, T_HOLD: .07, T_LIFT: [.26, .31, .44], T_THROW: .20,   // рука до касания, сжатие на месте, подъём к себе (мелочь, обычная, двумя руками), шаг серии бросков
  HOLD_REPEAT: .24,                               // повтор при удержании кнопки
  AIM_CONE: .11, AIM_FRICTION: .55,               // помощь прицела: угол захвата, замедление осмотра над целью
};
/* ───────── Физика кучи ───────── */
export const PHYS = {
  DT: 1 / 60, ITER: 3, G: 12.5, DAMP: .985, MU: .55, MU_WET: .12, SLEEP_V: .075, SLEEP_T: .35, CELL: .62, VMAX: 14, GRIP: .82,
};
/* ───────── Качка и волны ───────── */
export const SHIP = {
  ROLL: .060, PITCH: .026, HEAVE: .55, T_ROLL: 7.4, T_PITCH: 5.3,  // спокойная качка при storm = 1
  WAVE_EVERY: [52, 82], WAVE_ROLL: .30, WAVE_T: 5.2,               // борт черпает волну: как часто, на сколько кренит, сколько длится
  HEAD: .55,                                                       // какую долю крена голова гасит (0 — камера приколочена к палубе)
};
export const VERSION = '0.3.0';
