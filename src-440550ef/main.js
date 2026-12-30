/* Сборка: загрузка, экраны, кадр, намерения игрока → ядро, отклик на события ядра. */
import * as THREE from 'three';
import { SPECIES, BINS, DECK, LEVELS, PLAY, SHIP, VERSION } from './cfg.js';
import { createCore, ST, DT } from './core.js';
import { createGullLife } from './gull-life.js';
import { createStage } from './stage.js';
import { createInput } from './input.js';
import { createAds } from './ads.js';

const $ = id => document.getElementById(id), app = $('app'), canvas = $('c'), Q = new URLSearchParams(location.search), HASH = location.hash.slice(1);
const V = THREE.Vector3, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, k) => a + (b - a) * k, smooth = k => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); }, ang = a => Math.atan2(Math.sin(a), Math.cos(a));
/* Пустышка: любой вызов и любое поле у модуля, который ещё не доехал */
const nil = new Proxy(function () {}, { get: (t, k) => k === 'then' ? undefined : k === Symbol.toPrimitive ? () => 0 : k === 'isNil' ? true : nil, apply: () => nil, set: () => true, has: () => true });
const real = x => x && !x.isNil;

/* ───────── сохранение ───────── */
/* дев-сборка (или localhost с ?dev): панель читов и своё сохранение — обе ссылки на одном домене, прогресс не должен смешиваться */
const BUILD = document.querySelector('meta[name=build]'), DEV = !!BUILD || (Q.has('dev') && /^(localhost|127\.)/.test(location.hostname)); let dev = null;
const KEY = DEV ? 'bolshoy-ulov.dev.v1' : 'bolshoy-ulov.v1', fresh0 = () => ({ level: 0, runs: {}, done: [], seen: [], unlockAll: DEV, muted: false, sens: 1, lefty: false, taught: 0 });
let save = fresh0(); try { Object.assign(save, JSON.parse(localStorage.getItem(KEY)) || {}); save.level = clamp(save.level | 0, 0, LEVELS.length - 1); for (const k of ['done', 'seen']) if (!Array.isArray(save[k])) save[k] = []; if (!save.runs || typeof save.runs !== 'object') save.runs = {}; } catch { save = fresh0(); }
const store = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch {} };
const log = (kind, name, info = '') => console.log('[game] ' + JSON.stringify({ t: +(performance.now() / 1000).toFixed(3), kind, name, info: String(info) }));
const buzz = p => { try { navigator.vibrate && navigator.vibrate(p); } catch {} };
/* важный файл не доехал — один раз перезагрузиться, потом пустышка */
const RT = 'bolshoy-ulov.retry', again = async why => { let n = 1; try { n = +sessionStorage.getItem(RT) || 0; sessionStorage.setItem(RT, n + 1); } catch {} if (n || Q.has('dev')) return; log('event', 'retry', why); await new Promise(r => setTimeout(r, 900)); location.reload(); await new Promise(() => {}); };
let loaded = 0, total = 1; const bar = () => { const i = document.querySelector('#load i'); if (i) i.style.width = 4 + 96 * loaded / total + '%'; };
const mod = async (path, make) => { total++; let r = nil; if (!(Q.get('off') || '').split(',').includes(path)) try { const m = await import('./' + path + '.js'); r = await make(m) || nil; } catch (e) { await again(path); console.warn('нет модуля ' + path + ': ' + (e.stack || e.message)); r = nil; } loaded++; bar(); return r; };

let stage; try { stage = createStage(canvas, app); } catch (e) { $('load').textContent = 'Не удалось включить 3D-графику. Обнови страницу.'; throw e; }
const { scene, cam, eye, grade } = stage;
if (save.q >= 0 && save.q < 2 && Date.now() - (save.qAt || 0) < 864e5) stage.setQuality(save.q); else if (stage.touch && ((navigator.deviceMemory || 8) <= 4 || (navigator.hardwareConcurrency || 8) <= 4)) stage.setQuality(1);
const ads = createAds(app, (n, place) => log('event', n, place));
let life = null, C, crit = nil, ship = nil, sea = nil, giant = nil, gull = nil, hands = nil, fx = nil, lens = nil, sound = nil, ui = nil, cinema = nil, input, screen = 'boot', level = 0, acc = 0, last = 0, res = null, ftue = null;
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); keep(); }); canvas.addEventListener('webglcontextrestored', () => location.reload());

async function boot() {
  const R = stage.R, opt = { renderer: R };
  fetch('assets/layout.json').then(r => r.json()).then(d => { baked = d; }).catch(() => {});
  [sound, ui, fx, lens] = await Promise.all([mod('sound', m => m.createSound()), mod('ui', m => m.createUI($('ui'), cb)), mod('fx', m => m.createFx({ scene, renderer: R, stage })), mod('lens', m => stage.half === THREE.HalfFloatType ? m.createLens(opt) : null)]);
  const critP = mod('critters', m => m.loadCritters({ ...opt, scene, cam }));
  [crit, ship, sea, giant, gull, hands] = await Promise.all([critP, mod('ship', m => m.loadShip(opt)), mod('sea', m => m.createSea({ ...opt, scene })), mod('giant', m => m.loadGiant(opt)), mod('gull', m => m.loadGull(opt)), critP.then(c => mod('hands', m => m.loadHands({ ...opt, crit: c })))]);
  for (const x of [crit, ship, sea, giant, gull]) if (real(x) && x.root && !x.root.parent) scene.add(x.root);
  for (const x of [giant, gull, hands]) if (real(x) && x.root) x.root.traverse(o => { if (o.isSkinnedMesh) o.frustumCulled = false; });   // костяные сетки всегда рядом, а их сфера считается по всем вершинам
  if (real(sea) && sea.env) scene.environment = sea.env; if (!real(sea)) { scene.add(new THREE.HemisphereLight('#bcd6e6', '#3a2a20', 1.4)); const d = new THREE.DirectionalLight('#ffd7a0', 2.4); d.position.set(-6, 9, -8); scene.add(d); }
  if (!real(ship)) { const d = new THREE.Mesh(new THREE.PlaneGeometry(12, 18).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#2c2a28', roughness: .5 })); d.receiveShadow = true; scene.add(d); }
  if (real(sea) && sea.sun) { const s = sea.sun; s.castShadow = true; s.shadow.mapSize.setScalar(stage.touch ? 1024 : 2048); const c = s.shadow.camera; c.left = -9; c.right = 9; c.top = 10; c.bottom = -10; c.near = .5; c.far = 60; s.shadow.bias = -.0005; s.shadow.normalBias = .03; s.shadow.radius = 3; c.updateProjectionMatrix(); }
  if (real(hands) && hands.root) { stage.handScene.add(hands.root); stage.hands = true; stage.recoil = hands.recoil && hands.recoil.pos ? hands.recoil : null; const h = handLights; stage.handScene.add(h.sun, h.sun.target, h.hemi, h.lamp, h.lamp.target); }
  stage.setLens(real(lens) ? lens : null);
  if (real(crit)) crit.setBins(BINS.map((b, k) => { const s = real(ship) && ship.bins && ship.bins[k]; const box = s && s.water && s.water.isBox3 ? s.water : new THREE.Box3(new V(b.at[0] - (b.dir[0] ? b.d : b.w) / 2 + .1, .3, b.at[1] - (b.dir[0] ? b.w : b.d) / 2 + .1), new V(b.at[0] + (b.dir[0] ? b.d : b.w) / 2 - .1, 1.28, b.at[1] + (b.dir[0] ? b.w : b.d) / 2 - .1)); return { box, level: 1, kind: b.kind }; }));
  input = createInput(canvas, stage, { hit: (x, y) => screen === 'play' && real(ui) ? ui.hit(x, y) : null, tap, look, action, stickAt: (x, y, dx, dy) => x === null || x === undefined ? ui.stick(null) : ui.stick(x, y, dx, dy), slot: n => cb.onSlot(n), bin: k => { if (screen === 'play' && !pour) { sound.play('button', { v: .6 }); useBin(k); } }, next: () => say('Наполни бак — получишь ещё место', 2.6), rv: () => adSlot(), pause: () => screen === 'play' && cb.onPause(true), any: () => { sound.unlock(); if (screen === 'cinema' || screen === 'outro') ui.skipTap && ui.skipTap(); if (screen === 'title' && !real(ui)) cb.onStart(); }, wheel: d => { if (C.held.length > 1) C.select(d > 0 ? 0 : C.held.length - 2); }, friction: sp => aim.near && sp < .6 ? 1 - PLAY.AIM_FRICTION * .6 : 1, sens: () => save.sens || 1, lefty: () => save.lefty });
  stage.onResize = (w, h) => { input.release(); ui.resize(w, h); }; for (const n of ['pointerup', 'touchend', 'click', 'keydown']) addEventListener(n, () => sound.unlock(), { capture: true, passive: true }); ui.resize(stage.W, stage.H); sound.setMuted(save.muted);
  addEventListener('resize', () => stage.resize()); addEventListener('orientationchange', () => setTimeout(() => stage.resize(), 140)); setInterval(() => { stage.resize(); keep(); }, 5000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { keep(); if (screen === 'play') go('pause'); } }); addEventListener('pagehide', keep);
  const EYE = new V(), crown = () => { if (!C.L.giant || !real(giant) || !giant.eyes) return 0; let y = 0; for (const e of giant.eyes) { e.getWorldPosition(EYE); y = Math.max(y, EYE.y + .52); } return y; };   // макушка над глазом: снято лучом с модели
  if (real(gull)) life = api.gull = createGullLife({ gull, vec: () => new V(), core: () => C, crown, sound: (n, v) => sound.play(n, { v }) });
  cinema = await mod('cinema', m => m.createCinema({ THREE, stage, crit, ship, sea, giant, gull, hands, fx, lens, sound, ui, api }));
  if (/unlock/.test(HASH)) { save.unlockAll = true; store(); } const m = HASH.match(/^(play|level|intro|cinema|outro)(?:=?(\d+))?$/); await load(m && m[2] ? clamp(+m[2] - 1, 0, LEVELS.length - 1) : save.level, m && m[2] && Q.has('new')); progress(); try { warm(); } catch (e) { console.warn('прогрев: ' + (e.stack || e)); }
  if (DEV) try { dev = (await import('./dev.js')).createDev({ g: window.BOLSHOY_ULOV, app, api, cb, build: BUILD ? BUILD.content : 'локально' }); } catch (e) { console.warn('дев-панель: ' + (e.stack || e)); }
  $('load').remove(); try { sessionStorage.removeItem(RT); } catch {}
  if (m) go({ play: 'play', level: 'play', intro: 'cinema', cinema: 'cinema', outro: 'outro' }[m[1]]); else if (HASH && HASH !== 'unlock') go(HASH); else go('title'); requestAnimationFrame(frame); setInterval(() => { if (performance.now() - last > 200) tick(performance.now()); }, 100);
}
const api = { get core() { return C; }, get level() { return level; }, DT, ST, buzz, caps, step: () => C.step(), playPose: () => pose(0, true), log, prepare: () => prepare(), ts: 1, rate: 1, haulDone() { liveHaul = null; }, slots: () => slots(), ads, jump: (i, s) => once(async () => { await load(i, true); progress(); if (s === 'play') prepare(); go(s); }) };
const handLights = { sun: new THREE.DirectionalLight('#ffd9a8', 2), hemi: new THREE.HemisphereLight('#a9c6d6', '#5a4030', .8), lamp: new THREE.DirectionalLight('#ffcf98', 1.5) };

/* первая отрисовка всего, что появится позже, — под экраном загрузки */
function warm() { fx.warm(); crit.warm(scene, cam); pose(.016, true); look3(.016); try { stage.R.compile(scene, cam); } catch {} stage.render(.016); if (real(lens)) { lens.sheet && lens.sheet(.01); lens.update(.016); stage.render(.016); lens.clear && lens.clear(0); lens.update(.2); } }

/* ───────── рейс ───────── */
const keyOf = i => LEVELS[i].id; let loading = false, baked = {};
function keep() { if (!C || C.won || !C.landed || screen === 'cinema' || !(C.done || C.held.length || C.rv) || !Number.isFinite(C.me.x + C.me.z + C.me.yaw + cam.position.x)) return; save.runs[keyOf(level)] = C.save(); store(); }
async function load(i, anew) {
  level = i; const L = LEVELS[i]; if (anew) { delete save.runs[keyOf(i)]; store(); } tasks.length = 0; grabQ.length = 0; reserved.clear(); pour = null; liveHaul = null;
  C = createCore(L, { saved: save.runs[keyOf(i)], giant: !!L.giant }); C.baked = baked[L.id] || null; ftue = save.taught ? null : { step: 'take', n: 0, t: 0 }; C.me.x = C.restored ? C.me.x : 0; if (real(giant) && giant.reset) giant.reset(); if (real(cinema) && cinema.clean) cinema.clean(); caps(); crit.bind(C); try { const w = sea.setWeather(L.weather); if (w && w.then) await w; } catch (e) { console.warn('небо не загрузилось, оставляю прежнее: ' + e); } if (real(sea) && sea.env) scene.environment = sea.env; sea.calm(C.calm); fx.setLight && real(fx) && fx.setLight(sea.light || { weather: L.weather });
  C.bins.forEach((b, k) => { const s = sb(k); s.setOpen(b.open); if (b.open) s.setSign(b.sp.map(x => SPECIES[x].id)); s.flash(b.full ? 'full' : null); s.setLevel(b.need ? b.got / b.need : 0); });
  if (giant.root && real(giant)) giant.root.visible = !!L.giant; hands.hold(null); ui.setLevel({ index: i, name: L.name, total: C.n }); ui.setCount(C.done, C.n); slots(); acc = 0; if (C.restored) handNow();
}
/* палуба готова к игре без заставки */
function prepare() { if (!C.landed) { C.dropNow(0); C.motion.wave = 0; } }
const sb = k => real(ship) && ship.bins && ship.bins[k] || nil;
let capSrc = null; const capA = []; function caps() { if (!C.L.giant) { C.caps = []; return; } const s = real(giant) ? giant.capsules : null; if (!s || !s.length) return; const g = (v, o) => { if (v.isVector3) { o[0] = v.x; o[1] = v.y; o[2] = v.z; } else { o[0] = v[0]; o[1] = v[1]; o[2] = v[2]; } }; while (capA.length < s.length) capA.push({ a: [0, 0, 0], b: [0, 0, 0], r: 0 }); capA.length = s.length; s.forEach((c, k) => { g(c.a, capA[k].a); g(c.b, capA[k].b); capA[k].r = c.r; }); C.caps = capA; }

/* ───────── экраны ───────── */
function go(s) {
  const from = screen; screen = s; api.ts = 1; log('screen', s, 'level ' + (level + 1)); if (input) { input.on = s === 'play'; input.release(); } ui.hand({ mode: null }); grade.fade = 0;
  if (s === 'title') { ui.screen('title'); ui.hud(0); sound.music('title'); if (real(cinema)) cinema.title(); else { prepare(); } }
  else if (s === 'cinema') { ui.screen('cinema'); ui.hud(0); (real(cinema) ? cinema.intro(level) : Promise.resolve(prepare())).then(() => { if (screen === 'cinema') { save.seen[level] = 1; store(); go('play'); } }); }
  else if (s === 'play') { prepare(); ui.screen('play'); sound.music((hot = C.calm > .8) ? 'play_hot' : 'play'); ui.hud(1); if (real(cinema) && from !== 'pause' && from !== 'ad' && from !== 'cinema') cinema.stop && cinema.stop(); slots(); last = performance.now(); }
  else if (s === 'outro') { ui.hud(0); ui.screen('cinema'); (real(cinema) ? cinema.outro(level) : new Promise(r => setTimeout(r, 1200))).then(() => { if (screen === 'outro') go('result'); }); }
  else if (s === 'result') { ui.screen('result'); ui.result(res || { index: level, name: C.L.name, total: C.n, time: C.time, trips: C.trips, last: level === LEVELS.length - 1 }); }
  else ui.screen(s); sound.duck(s === 'pause' || s === 'levels' ? 1 : 0);
}
/* место за рекламу: рейс замирает целиком, звук игры молчит; досмотрел — место в руках до конца рейса */
async function adSlot() {
  if (screen !== 'play' || ads.busy || !C.rvLeft()) return; sound.play('button', { v: .6 }); keep(); const c = C; go('ad'); sound.setMuted(true); const r = await ads.show('slot'); sound.setMuted(save.muted); if (screen !== 'ad') return; go('play'); if (c !== C) return;
  if (r === 'ok' && C.addRv()) { slots(); ui.slotFx(C.slots() - 1, 'new'); sound.play('slot_new'); buzz([20, 50, 30]); say('Ещё место в руках — до конца рейса', 2.6); keep(); } else if (r === 'none') say('Реклама не загрузилась — попробуй позже', 2.6); else say('Досмотри ролик — место откроется', 2.4);
}
const once = async f => { if (loading) return; loading = true; try { await f(); } finally { loading = false; } };   // пока рейс грузится, второй тап ничего не перемешает
const start = i => once(async () => { await load(i); progress(); go(C.restored ? 'play' : 'cinema'); });
const cb = {
  onStart() { if (loading) return; sound.unlock(); go(C.restored ? 'play' : 'cinema'); }, onNext() { start(Math.min(level + 1, LEVELS.length - 1)); }, onRestart() { once(async () => { await load(level, true); prepare(); go('play'); }); },
  onPause(b) { if (b) keep(); go(b ? 'pause' : 'play'); }, onMute(b) { save.muted = b; sound.setMuted(b); store(); }, onSkip() { if (screen === 'cinema' || screen === 'outro') real(cinema) && cinema.skip(); }, onUnlockAll(b) { save.unlockAll = b; store(); progress(); },
  onReset() { const { muted, sens, lefty } = save; save = Object.assign(fresh0(), { muted, sens, lefty }); store(); progress(); once(async () => { await load(0); go('title'); }); }, onLevel(i) { keep(); start(i); },
  onSlot(n) { if (n < C.held.length - 1) { if (C.select(n)) { sound.play('pick'); handNow(); slots(); } } else if (n >= C.slots()) { ui.slotFx(n, 'deny'); sound.play('denied', { v: .5 }); } }, onSens(k) { save.sens = k; store(); }, onLefty(b) { save.lefty = b; store(); progress(); }, onSound: n => sound.play(n), onScreen: s => go(s), log,
};
const progress = () => ui.setProgress({ levels: LEVELS.map((L, i) => { const r = save.runs[keyOf(i)]; let k = save.done[i] ? 1 : 0; if (!k && r && r.s) try { let a = 0; for (const c of atob(r.s)) { const v = c.charCodeAt(0); if (v === ST.BIN || v === ST.GONE) a++; } k = a / r.n; } catch {} return { name: L.name, pct: k, weather: L.weather, total: Object.values(L.n).reduce((a, b) => a + b, 0), open: save.unlockAll || i <= save.level }; }), unlockAll: save.unlockAll, muted: save.muted, sens: save.sens, lefty: save.lefty, level });

/* ───────── отложенное в игровом времени ───────── */
const tasks = []; const later = (t, f) => tasks.push({ t, f }); function runTasks(dt) { for (let i = tasks.length - 1; i >= 0; i--) { const k = tasks[i]; k.t -= dt; if (k.t <= 0) { tasks.splice(i, 1); k.f(); } } }

/* ───────── намерения: взять, бросить, идти ───────── */
const grabQ = [], reserved = new Set(); let grabAt = 0, pour = null, holdT = 0, pressed = false, clock = 0, liveHaul = null, denyT = 0;
const room = () => C.slots() - C.held.length - reserved.size, W3 = new V(), RO = new V(), RD = new V();
const idOf = i => SPECIES[C.sp[i]].id, wOf = i => SPECIES[C.sp[i]].w;
function want(i, quiet) { if (reserved.has(i) || C.st[i] !== ST.DECK) return false; if (room() <= 0) { if (!quiet) deny(); return false; } if (C.tdist(i) <= PLAY.REACH) { reserved.add(i); grabQ.push(i); if (C.me.goal && C.me.goal.kind === 'take') C.me.goal = null; return true; } C.go({ kind: 'take', i }); return true; }
function deny() { if (clock < denyT) return; denyT = clock + .5; hands.deny(); sound.play('slots_full', { v: .7 }); ui.slotFx(-1, 'full'); buzz([10, 30, 10]); if (fullTip-- > 0) say(`Руки полны — жми «${ui.word('carry', BINS[C.binOf(C.sp[C.active0()])].kind)}»${!ftue && ads.ready() && C.rvLeft() ? ' или открой место за рекламу' : ''}`, 2.8); }
function grabs() {
  if (!grabQ.length || clock < grabAt || pour) return; const i = grabQ.shift(); if (C.st[i] !== ST.DECK) { reserved.delete(i); return; } const [x, y, z] = C.pos(i), w = wOf(i); grabAt = clock + PLAY.T_GRAB + (w === 2 ? .16 : .04); hands.reach(W3.set(x, y, z), w, idOf(i), C.p.subarray(i * 9, i * 9 + 9), real(crit) ? crit.upAt(i) : null); crit.touch && real(crit) && crit.touch(i);
  later(PLAY.T_GRAB, () => { reserved.delete(i); if (C.take(i) <= 0) return; hands.hold(idOf(i), w, C.p.subarray(i * 9, i * 9 + 9)); });
}
function handNow() { const i = C.active0(); if (i < 0) hands.hold(null); else hands.hold(idOf(i), wOf(i)); }
function throwTo(k) { const b = C.bins[k]; if (!C.held.length || pour) return; if (!b.open) { sb(k).flash('no'); sound.play('denied', { v: .6 }); hands.deny(); return; } pour = { k, t: 0, n: 0, any: C.fits(k) < 0 }; }
function pouring(dt) {
  if (!pour) return; const b = C.bins[pour.k]; pour.t -= dt; if (pour.t > 0) return; if (!pour.n && face && face.k === pour.k && (pour.w = (pour.w || 0) + dt) < .5 && Math.abs(ang(Math.atan2(-(b.at[0] - C.me.x), -(b.at[1] - C.me.z)) - C.me.yaw)) > .55) return; const a = C.fits(pour.k); if ((a < 0 && !(pour.any && !pour.n)) || !C.held.length || C.bdist(b) > PLAY.THROW + .6) { if (pour.n) hands.push(.3); pour = null; if (C.me.goal && C.me.goal.kind === 'bin') C.me.goal = null; handNow(); return; }
  const i = C.held[a < 0 ? C.held.length - 1 : a], w = wOf(i), g = C.glass(b); W3.set(mix(g[0], b.at[0], .5), 1.35, g[1]); hands.throwAt(W3, w, idOf(i)); pour.n++; pour.t = PLAY.T_THROW + (w === 2 ? .08 : 0); const k = pour.k;
  later(.06, () => { const f = real(hands) && hands.releasePos && hands.releasePos.isVector3 && hands.releasePos.lengthSq() > .01 ? hands.releasePos : V3(.28, -.22, -.75); if (C.throwBin(k, [f.x, f.y, f.z]) >= 0) slots(); handNow(); });
}
const V3 = (x, y, z) => new V(x, y, z).applyQuaternion(cam.quaternion).add(cam.position);
function rayAt(x, y) { RD.set(x / stage.W * 2 - 1, 1 - y / stage.H * 2, .5).unproject(cam); RO.copy(cam.position); RD.sub(RO).normalize(); return { origin: RO, direction: RD }; }
/* бак под лучом: коробка от палубы до верха таблички */
const lo = new V(), hi = new V(), box = new THREE.Box3(), ray3 = new THREE.Ray(), hitP = new V();
function binAt(r, pad = .1) { let best = -1, bd = 1e9; ray3.origin.copy(r.origin); ray3.direction.copy(r.direction); BINS.forEach((b, k) => { if (!C.bins[k].open) return; const hx = (b.dir[0] ? b.d : b.w) / 2 + pad, hz = (b.dir[0] ? b.w : b.d) / 2 + pad; box.min.set(b.at[0] - hx, .1, b.at[1] - hz); box.max.set(b.at[0] + hx, 2.55 + pad, b.at[1] + hz); if (ray3.intersectBox(box, hitP)) { const d = hitP.distanceTo(r.origin); if (d < bd) { bd = d; best = k; } } }); return [best, bd]; }
const pick = (r, pad, max = 16) => { const h = real(crit) ? crit.pick(r, max, pad) : null; return h && h.i !== undefined && h.i >= 0 ? h : null; };
function tap(x, y) {
  if (screen !== 'play' || busy()) return; const r = rayAt(x, y), h = (real(crit) && crit.pickAt && crit.pickAt(x, y, stage.touch ? 26 : 12, cam, stage.W, stage.H)) || pick(r, stage.touch ? 22 : 10), [k, kd] = binAt(r);
  if (h && (k < 0 || h.dist < kd)) { if (!want(h.i)) return; crit.outline(h.i, '#ffe2a0'); tapped = { i: h.i, t: .5 }; return; }
  if (k >= 0) { useBin(k); return; }
  if (r.direction.y < -.02) { const d = -r.origin.y / r.direction.y; if (d < 22) C.go({ kind: 'spot', x: clamp(r.origin.x + r.direction.x * d, -DECK.X + .4, DECK.X - .4), z: clamp(r.origin.z + r.direction.z * d, DECK.Z0 + .4, DECK.Z1 - .4) }); }
}
let tapped = null;
function useBin(k) { const b = C.bins[k]; if (!C.held.length) { C.go({ kind: 'bin', k }); sb(k).flash('ok'); return; } face = { k, i: -1, t: .9 }; C.me.look = 0; if (C.bdist(b) <= PLAY.THROW * .8) { throwTo(k); if (C.fits(k) >= 0 && C.bdist(b) > 3) C.go({ kind: 'bin', k, close: 2.6 }); } else C.go({ kind: 'bin', k, close: PLAY.THROW * .62, pour: true }); }
const busy = () => screen !== 'play';
/* прицел в центре: что сделает большая кнопка */
const aim = { near: false, mode: null, i: -1, k: -1, t: 0 };
/* ответ прицела приходит с опозданием: после резкого поворота он про старое место — такой не берём */
const PA = {}; function underAim(i) { const o = i * 9, H = stage.H, f = H * .5 / Math.tan(cam.fov * Math.PI / 360); let m = 1e9; for (let k = 0; k < 3; k++) { project(C.p[o + k * 3], C.p[o + k * 3 + 1], C.p[o + k * 3 + 2], PA); if (PA.back) continue; const d = Math.max(.4, C.dist(C.p[o + k * 3], C.p[o + k * 3 + 2])); m = Math.min(m, Math.hypot(PA.x - stage.W / 2, PA.y - H / 2) - SPECIES[C.sp[i]].len * .30 * f / d); } return m < 34; }
function aiming(dt) {
  const live = real(crit) && crit.aimAt ? crit.aimAt(stage.W / 2, stage.H * .5, 30, cam, stage.W, stage.H) : null; aim.t -= dt; if (aim.t > 0) return; aim.t = .05; const r = rayAt(stage.W / 2, stage.H * .5), h = (live && live.i >= 0 && C.st[live.i] === ST.DECK && underAim(live.i) ? live : null) || pick(r, pressed ? 95 : 34, 12), [k, kd] = binAt(r, .15); let mode = null, i = -1, bk = k;
  const fitK = C.held.length ? k >= 0 && C.fits(k) >= 0 ? k : -1 : -1, bd = k >= 0 ? C.bdist(C.bins[k]) : 99, near = h && C.tdist(h.i) <= PLAY.REACH;
  /* запрета нет ни в одном случае: полны руки или бак чужой — ведём к своему, под прицелом пусто — к ближайшей твари */
  const act0 = C.active0(), home = act0 >= 0 ? C.binOf(C.sp[act0]) : -1, full = room() <= 0 || !!(ftue && ftue.step === 'throw' && home >= 0); if (fitK >= 0 && !(near && h.dist < kd && !full)) mode = bd <= PLAY.THROW ? 'throw' : 'carry'; else if (h && !full) { mode = near ? 'take' : 'walk'; i = h.i; } else if (!full && (i = closest(home)) >= 0) mode = C.tdist(i) <= PLAY.REACH ? 'take' : 'walk'; else if (home >= 0) { mode = 'carry'; bk = home; }
  aim.mode = mode; aim.i = i; aim.k = bk; aim.near = mode === 'take'; ui.setAction({ mode, id: mode === 'throw' || mode === 'carry' ? idOf(C.held[Math.max(0, C.fits(bk) >= 0 ? C.fits(bk) : C.held.length - 1)]) : i >= 0 ? idOf(i) : null, full, kind: mode === 'throw' || mode === 'carry' ? BINS[bk].kind : '' }); ui.setAim(mode === 'throw' ? 'ok' : mode === 'take' ? 'near' : 'far');
  if (tapped && (tapped.t -= .05) > 0 && C.st[tapped.i] === ST.DECK) crit.outline(tapped.i, '#ffe2a0'); else { tapped = null; crit.outline(i >= 0 && mode === 'take' ? i : -1, '#fff3d6'); }
}
/* под прицелом пусто: кого предложить. С пустыми руками — просто ближайшего; с занятыми — только тех, кто рядом, и сперва в тот же бак. Никого рядом — пора нести */
function closest(home) { let b = -1, bd = 1e9; for (let i = 0; i < C.n; i++) if (C.st[i] === ST.DECK && !reserved.has(i)) { let d = C.tdist(i); if (home >= 0) { const same = C.binOf(C.sp[i]) === home; if (d > (same ? 5 : 3)) continue; if (same) d -= 2.5; } if (d < bd) { bd = d; b = i; } } return b; }
function action(down) { pressed = down; ui.press(down); holdT = 0; if (down && screen === 'play') act(false); }
function act(rep) { if (busy() || pour) return; if (rep) { aim.t = 0; aiming(0); } if (aim.mode === 'take' && aim.i >= 0) want(aim.i, rep); else if (aim.mode === 'throw' && aim.k >= 0) { if (!rep) useBin(aim.k); else throwTo(aim.k); } else if (aim.mode === 'carry') { if (!rep && !grabQ.length) useBin(aim.k); } else if (aim.mode === 'walk' && !C.me.goal && !grabQ.length) want(aim.i, rep); }
function look(dx, dy) { if (screen !== 'play') return; const m = C.me, k = .0052; m.yaw = ang(m.yaw - dx * k); m.pitch = clamp(m.pitch - dy * k * .92, -1.35, .8); m.look = 1.1; }

/* когда герой идёт сам, взгляд идёт с ним; палец всегда главнее */
let face = null;   // куда довернуть голову: к твари, к баку; живёт, пока идём или бросаем
function follow(dt) {
  const m = C.me, g = m.goal; m.look = Math.max(0, (m.look || 0) - dt); if (g && g.kind !== 'spot') face = { k: g.kind === 'bin' ? g.k : -1, i: g.kind === 'take' ? g.i : -1, t: .8 }; if (face && (pour || g)) face.t = Math.max(face.t, .35); if (!face || (face.t -= dt) <= 0 || m.look > 0) { face = null; return; }
  let x, z, y = 0; if (face.i >= 0) { if (C.st[face.i] !== ST.DECK) { face = null; return; } [x, y, z] = C.pos(face.i); } else { const b = C.bins[face.k], g2 = C.glass(b); x = (b.at[0] + g2[0]) / 2; z = (b.at[1] + g2[1]) / 2; y = 1.15; }
  const d = Math.max(.6, C.dist(x, z)), yaw = Math.atan2(-(x - m.x), -(z - m.z)), pit = clamp(Math.atan2(y - PLAY.EYE, d) + .08, -.95, .1), e = ang(yaw - m.yaw), lim = face.k >= 0 ? .10 : .28, k = 1 - Math.exp(-dt * 8); if (Math.abs(e) > lim) m.yaw = ang(m.yaw + clamp((e - Math.sign(e) * lim) * k, -5.2 * dt, 5.2 * dt)); m.pitch += (pit - m.pitch) * k * .5;
}

/* ───────── отклик на события ядра ───────── */
const pan = (x, z) => clamp(Math.sin(ang(Math.atan2(-(x - C.me.x), -(z - C.me.z)) - C.me.yaw)) * -.7, -.7, .7), vol = (x, z) => 1 / (1 + C.dist(x, z) * .16), SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28]; let hot = false, run = { k: -1, n: 0, t: 0 }, foot = 0, flops = 0;
function slots() { ui.setSlots(C.held.map(i => ({ id: idOf(i) })), C.slots(), C.held.length - 1); ui.setRv(ftue || !ads.ready() ? 0 : C.rvLeft()); nextSlot(); }   // пока идёт обучение, рекламы нет
/* чей бак закроется следующим: ближе всех к полному */
function nextSlot() { let b = null, m = -1; if (C.moreByBin()) for (const q of C.bins) if (q.open && !q.full && q.need) { const v = q.got / q.need; if (v > m) { m = v; b = q; } } ui.setNext(b ? { id: SPECIES[b.sp[0]].id, k: m } : null); ui.setNets(C.netAt.map(v => v / C.n), C.done / C.n); }
/* подсказка словами: одна строка под счётчиком. say — на время, coach — пока идёт обучение */
let fullTip = 3, slotTip = 1, sayT = 0, sayS = ''; const say = (t, sec = 2.4) => { sayS = t; sayT = sec; };
function coach(dt) {
  if (sayT > 0) { sayT -= dt; ui.setTip(sayS); return; } if (ftue) { ui.setTip(ftue.step === 'take' ? 'Жми на морских — возьмёшь в руки' : C.me.goal || pour ? 'Неси в бак с такой же картинкой' : 'Жми «К баку» — отнесёшь к своей картинке'); return; }
  const v = C.input.x || C.input.y; if (!save.moved && v && (walkT += dt) > 1.2) { save.moved = 1; store(); } ui.setGhost(!save.moved && !v && stage.touch); ui.setTip(!save.moved && stage.touch ? save.lefty ? 'Правый палец — ходить, левый — смотреть' : 'Левый палец — ходить, правый — смотреть' : '');
}
let walkT = 0;
function events() {
  for (const e of C.ev) switch (e.k) {
    case 'take': { const s = SPECIES[e.sp]; sound.play('grab', { kind: s.feel, v: .9, pan: pan(e.x, e.z) }); if (s.feel === 'octo' && Math.random() < .5) later(.18, () => sound.play('pop', { v: .5 })); fx.slap(W3.set(e.x, e.y, e.z), null, .25 + s.w * .15); juice(e.i, s, e.x, e.y, e.z); buzz(s.w === 2 ? 18 : 8); if (s.w === 2) stage.kick(.5); slots(); ui.slotFx(C.held.length - 1, 'in'); if (ftue && ftue.step === 'take') ftue.n++; break; }
    case 'full': sound.play('slots_full', { v: .35 }); break;
    case 'nospace': deny(); break;
    case 'throw': sound.play('throw', { v: .5 + (wOf(e.i) * .2) }); break;
    case 'drop1': { const s = SPECIES[e.sp], b = sb(e.bin); run.n = run.k === e.bin && clock - run.t < 2.2 ? run.n + 1 : 0; run.k = e.bin; run.t = clock; const w = .46 + s.w * .32; W3.set(e.x, e.y, e.z); if (BINS[e.bin].kind === 'junk') sound.play('slap', { kind: s.feel, v: .8, pan: pan(e.x, e.z) }); else sound.play('splash', { kind: s.feel, pitch: SCALE[Math.min(12, run.n)], v: .75 + s.w * .12, pan: pan(e.x, e.z) }); if (BINS[e.bin].kind !== 'junk') { fx.splash(W3, w, {}); b.splash(e.x, e.z, w); } b.setLevel(e.got / Math.max(1, e.need)); nextSlot(); b.flash('ok'); buzz(6); ui.setCount(C.done, C.n); sea.calm(C.calm); if (hot !== C.calm > .8) sound.music((hot = !hot) ? 'play_hot' : 'play'); if (ftue && ftue.step === 'throw' && !C.held.length) { save.taught = 1; ftue = null; store(); slots(); ui.hand({ mode: null }); } break; }
    case 'wrong': sound.play('wrong', { pan: pan(e.x, e.z) }); sb(e.bin).flash('no'); fx.splash(W3.set(e.x, e.y, e.z), .2, {}); buzz([12, 40, 12]); handNow(); break;
    case 'binfull': sb(e.bin).flash('full'); sound.play('bin_full'); fx.stars(W3.set(BINS[e.bin].at[0], 1.6, BINS[e.bin].at[1]), '#ffd27a', 26); ui.binFull(e.bin, C.bins[e.bin].sp.map(x => SPECIES[x].id), e.plus); if (e.plus) later(.7, () => { slots(); ui.slotFx(C.slots() - 1, 'new'); sound.play('slot_new'); if (slotTip-- > 0) say('Полный бак — ещё место в руках', 3); }); buzz([20, 50, 30]); log('event', 'binfull', e.bin); keep(); break;
    case 'slap': if (e.v > 3) { sound.play('slap', { kind: SPECIES[C.sp[e.i]].feel, v: clamp(e.v / 9, .15, .9) * vol(e.x, e.z), pan: pan(e.x, e.z) }); fx.slap(W3.set(e.x, .02, e.z), null, clamp(e.v / 10, .2, 1)); } break;
    case 'flop': if (flops > 0) break; flops = .16; sound.play('flop', { kind: SPECIES[C.sp[e.i]].feel, v: .28 / (1 + e.d), pan: pan(e.x, e.z) }); break;
    case 'warn': sound.play('horn', { v: .8 }); sea.board(e.side, e.power); log('event', 'wave', e.side); break;
    case 'wave': sound.play('wave_hit'); fx.wave(e.side, e.power); stage.shake(.9 * e.power); lens.sheet && lens.sheet(.75 * e.power); lens.drops(26); hands.brace(1); buzz([30, 40, 60]); if (giant.play && Math.random() < .5) giant.play('stir'); break;
        case 'drop': sound.play('net_thud'); stage.shake(e.haul ? 1 : 1.5); fx.thud && fx.thud(W3.set(C.net.x, 0, C.net.z), e.n / 300); lens.drops(30); buzz([60, 40, 90]); break;
    case 'arrive': { const g = e.g; if (g.kind === 'take') want(g.i); else if (g.kind === 'bin' && g.pour) throwTo(g.k); break; }
  }
  C.ev.length = 0;
}
/* характер твари в руке: слизь тянется за осьминогом, ёж надувается, каждый девятый кальмар плюёт в маску */
const slA = new V(), slB = new V(), dripAt = new V(); let slT = 0, squids = 0, dripK = 0;
function juice(i, s, x, y, z) {
  dripK = 1; if (s.feel === 'octo' || s.feel === 'jelly' || s.feel === 'squid') { slB.set(x, y + .05, z); slA.copy(slB); slT = .8; fx.slime(slA, slB, { w: .02, sec: .7 }); }
  if (s.feel === 'puffer') later(.12, () => { sound.play('puff', { v: .5 }); fx.puff(dripAt.clone(), null); });
  if (s.feel === 'squid' && ++squids % 9 === 3 && save.taught) later(.34, () => { if (screen !== 'play') return; fx.ink(dripAt.clone(), RD.set(0, 0, 1).applyQuaternion(cam.quaternion)); sound.play('ink'); lens.ink(.42); buzz([15, 20, 30]); later(.55, () => lens.clear(1.5)); });
}
function wetHand(dt) { if (C.active0() < 0) return; dripAt.set(.24, -.24, -.62).applyQuaternion(cam.quaternion).add(cam.position); if (slT > 0) { slT -= dt; slA.copy(dripAt); } dripK = Math.max(.12, dripK - dt * .5); fx.drip(dripAt, 7 * dripK); }
/* новая сеть посреди рейса: кран выносит и роняет, управление не отбираем */
function doHaul(h) {
  C.hauled(); log('event', 'haul', h); ui.haul(C.n); sound.play('horn', { v: .6 }); if (real(cinema) && cinema.haul) { liveHaul = cinema.haul(h); return; }
  let t = 0; C.pack(h, 0, 5.2, -9); liveHaul = { update(dt) { t += dt; const k = smooth((t - .5) / 3.2); C.carryNet(Math.sin(t * 1.7) * .3 * k, 4.6 + (1 - k) * 1.5, mix(-9, -.6, k)); if (t > 4.6) { C.drop(1); liveHaul = null; } } };
}
function win() { C.winHandled = true; res = { index: level, name: C.L.name, total: C.n, time: C.time, trips: C.trips, last: level === LEVELS.length - 1 }; save.done[level] = 1; delete save.runs[keyOf(level)]; save.level = Math.max(save.level, Math.min(level + 1, LEVELS.length - 1)); store(); progress(); log('event', 'win', 'level ' + (level + 1) + ' time ' + C.time.toFixed(0) + ' trips ' + C.trips); later(1.1, () => screen === 'play' && go('outro')); }

/* ───────── обучение: рука показывает жест на месте ───────── */
function project(x, y, z, o = {}) { W3.set(x, y, z).project(cam); const back = W3.z > 1; o.x = (W3.x * .5 + .5) * stage.W; o.y = (.5 - W3.y * .5) * stage.H; o.on = !back && o.x > 0 && o.x < stage.W && o.y > 0 && o.y < stage.H; o.back = back; return o; }
const PO = {}; let teach = -1; function tutor(dt) {
  if (!ftue) return; const f = ftue; f.t += dt; if (f.step === 'take') { if (f.n >= 3) { f.step = 'throw'; f.t = 0; teach = -1; return; } if (f.t < .8) return; if (teach < 0 || C.st[teach] !== ST.DECK || reserved.has(teach) || C.tdist(teach) > 5) { teach = nearest(); f.lost = 0; } if (teach >= 0) { const [x, y, z] = C.pos(teach); project(x, y + .1, z, PO); if (PO.on && !grabQ.length) ui.hand({ mode: 'tap', x: PO.x, y: PO.y }); else ui.hand({ mode: null }); } }
  else { const a = C.active0(); if (a < 0) { ui.hand({ mode: null }); return; } const k = C.binOf(C.sp[a]), b = BINS[k]; project(b.at[0] + b.dir[0] * .6, 1.1, b.at[1] + b.dir[1] * .5, PO); if (PO.on && PO.x > 40 && PO.x < stage.W - 40) ui.hand({ mode: 'tap', x: PO.x, y: PO.y }); else { const [x, y] = ui.actAt(); ui.hand({ mode: 'tap', x, y }); } }
}
function nearest() { let b = -1, bd = 1e9; for (let i = 0; i < C.n; i++) if (C.st[i] === ST.DECK && wOf(i) < 2) { const [x, y, z] = C.pos(i); project(x, y, z, PO); if (!PO.on || PO.x < stage.W * .25 || PO.x > stage.W * .75 || PO.y > stage.H * .66) continue; const d = C.tdist(i) - y * 1.2 - (SPECIES[C.sp[i]].feel === 'octo' ? .8 : 0); if (d < bd) { bd = d; b = i; } } return b; }
const ptrs = []; function pointers() {
  ptrs.length = 0; if (screen === 'play' && C.held.length) { const seen = new Set(); for (let u = C.held.length - 1; u >= 0 && ptrs.length < 1; u--) { const i = C.held[u], k = C.binOf(C.sp[i]); if (k < 0 || seen.has(k)) continue; seen.add(k); const b = BINS[k]; project(b.at[0], 1.9, b.at[1], PO); if (PO.on && PO.x > 30 && PO.x < stage.W - 30) continue; const a = ang(Math.atan2(-(b.at[0] - C.me.x), -(b.at[1] - C.me.z)) - C.me.yaw); ptrs.push({ x: a > 0 ? 26 : stage.W - 26, y: clamp(stage.H * .44, 60, stage.H - 120), angle: a > 0 ? Math.PI : 0, ids: C.bins[k].sp.map(s => SPECIES[s].id), id: idOf(i), k, on: true }); } } ui.pointers(ptrs);
  const a = C.active0(), want = a >= 0 && screen === 'play' ? C.binOf(C.sp[a]) : -1; if (want !== aimBin) { if (aimBin >= 0 && !C.bins[aimBin].full) sb(aimBin).flash(null); aimBin = want; if (want >= 0) sb(want).flash('aim'); }
}
let aimBin = -1;

/* ───────── кадр ───────── */
const P0 = {}; function pose(dt, snap) { const p = stage.playPose(dt || .0001, C.me, C.motion, SHIP.HEAD); if (snap) stage.apply(p); return p; }
function deckWet() { const u = real(ship) && ship.deckMaterial; if (!u) return; const q = u.uniforms || u; if (q.uRain && sea.rainLevel !== undefined && real(sea)) q.uRain.value = sea.rainLevel; if (q.uFlood) q.uFlood.value = C.flood * .6; if (q.uFloodDir) q.uFloodDir.value && q.uFloodDir.value.set ? q.uFloodDir.value.set(C.floodDir, 0) : q.uFloodDir.value = C.floodDir; }
const LK = new V(), QI = new THREE.Quaternion(); function look3(dt) {
  const t = C.time, M = C.motion; sea.update(dt, t, M, cam); ship.update(dt, t, M); deckWet(); if (C.L.giant) { giant.update(dt, { look: LK.copy(cam.position), buried: clamp(C.left() / Math.max(60, C.n * .6), 0, 1), motion: M }); caps(); } if (life && screen === 'play') life.update(dt); gull.update(dt, { motion: M, look: cam.position }); crit.update(dt, cam, M); fx.update(dt, cam); lens.update(dt);
  hands.update(dt, { cam, v: C.me.v || 0, bob: stage.eye.bob, motion: M }); 
  if (stage.hands) { QI.copy(cam.quaternion).invert(); const h = handLights; if (real(sea) && sea.sun) { h.sun.position.copy(sea.sun.position).sub(sea.sun.target ? sea.sun.target.position : W3.set(0, 0, 0)).normalize().applyQuaternion(QI).multiplyScalar(5); h.sun.color.copy(sea.sun.color); h.sun.intensity = sea.sun.intensity * .8; } if (real(sea) && sea.hemi) { h.hemi.color.copy(sea.hemi.color); h.hemi.groundColor.copy(sea.hemi.groundColor); h.hemi.intensity = sea.hemi.intensity * 1.5 + .5; h.hemi.position.set(0, 1, 0).applyQuaternion(QI); } h.lamp.position.set(-1.4, 2.2, 3.4); stage.handScene.environmentRotation.setFromQuaternion(QI); if (scene.environmentIntensity !== undefined) stage.handScene.environmentIntensity = scene.environmentIntensity; }
}
function sounds(dt) {
  const m = C.motion, s = m.storm; flops -= dt; sound.flow('sea', .35 + s * .4 + m.wave * .5); sound.flow('wind', s * .7); sound.flow('rain', C.L.weather === 'storm' ? s * .5 : 0); sound.flow('creak', Math.min(1, Math.abs(m.roll) * 5)); sound.flow('deckwater', C.flood); sound.flow('squirm', clamp(C.excite * .5 + C.left() / 900, 0, .8) * .6); sound.flow('slide', C.flood * clamp((C.active || 0) / 160, 0, 1)); foot += (C.me.v || 0) * dt; if (foot > 1.25) { foot = 0; sound.play('step', { v: .3 + C.me.deep * .4, kind: C.me.deep > .25 ? 'wet' : 'deck' }); }
}
let slow = 0, frames = 0, qT = 0, haulU = 0;
function update(dt) {
  if (dev) dev.update(dt); clock += dt; stage.R.info.reset(); if (crit && crit.LOOK) crit.LOOK.TRIS = [150e3, 190e3, stage.touch ? 220e3 : 270e3][stage.q];   // вместе с качеством грубеет и куча
  const film = screen === 'cinema' || screen === 'title' || screen === 'outro', play = screen === 'play';
  if (play) { input.update(dt); const [x, y] = input.move(); C.input.x = x; C.input.y = y; if (pressed) { holdT += dt; if (holdT > PLAY.HOLD_REPEAT) { holdT = 0; act(true); } } follow(dt); runTasks(dt); grabs(); pouring(dt); }
  if (play || (film && real(cinema) && cinema.sim !== false) || (film && !real(cinema))) { acc = Math.min(acc + dt, DT * 3); while (acc >= DT) { C.step(); acc -= DT; } }
  if (play && C.won && !C.winHandled) win();   // тоже опросом: последняя тварь могла долететь при закрытой странице
  if (play && C.wantHaul && !liveHaul && !C.net.on) doHaul(C.landed);   // опрос, а не событие: сохранение могло застать нас ровно перед подъёмом
  if (play && liveHaul && liveHaul.update) liveHaul.update(dt);
  if (play) events(); else if (film && real(cinema)) { cinema.events ? cinema.events(C.ev) : events(); C.ev.length = 0; } else C.ev.length = 0;
  if (film && real(cinema)) cinema.update(dt); else pose(dt, true);
  look3(film ? dt * api.ts : dt); if (play) { wetHand(dt); aiming(dt); pointers(); tutor(dt); coach(dt); } if (play || (film && !(real(cinema) && cinema.mix))) sounds(dt); sound.update(dt);
}
function tick(now) {
  const dt = clamp((now - last) / 1000 || 0, 0, .05); last = now; if (!(dt > 0)) return; if (screen === 'pause' || screen === 'levels' || screen === 'ad') { if (drawn < 2) { stage.render(dt); drawn++; } return; } drawn = 0; if (dev) dev.tick(dt); if (!api.rate && screen === 'play') { stage.R.info.reset(); pose(0, true); crit.update(1e-4, cam, C.motion); } else for (let i = 0, n = Math.max(1, api.rate); i < n; i++) update(dt * Math.min(1, api.rate || 1)); stage.render(dt);
  if (screen === 'play' && !document.hidden && !api.lockQ && api.rate === 1) { slow += dt; frames++; if (slow > 2.5) { const ms = slow / frames * 1000; if (ms > 23 && stage.q > 0 && ++qT > 1) { stage.setQuality(stage.q - 1); save.q = stage.q; save.qAt = Date.now(); store(); qT = 0; log('event', 'quality', stage.q); } else if (ms <= 23) qT = 0; slow = frames = 0; } }
}
let drawn = 0; function frame(now) { requestAnimationFrame(frame); if (!manual) tick(performance.now()); } let manual = false;

window.BOLSHOY_ULOV = {
  version: VERSION, THREE, stage, api, get core() { return C; }, get crit() { return crit; }, get ship() { return ship; }, get sea() { return sea; }, get giant() { return giant; }, get gull() { return gull; }, lifeTop: () => life ? life.top(C) : 0, get hands() { return hands; }, get fx() { return fx; }, get lens() { return lens; }, get sound() { return sound; }, get ui() { return ui; }, get cinema() { return cinema; }, get screen() { return screen; }, get save() { return save; }, aim, input: () => input, tap, action, useBin, want, go, load, start, store,
  state: () => ({ screen, level: level + 1, done: C.done, n: C.n, left: C.left(), held: C.held.map(idOf), slots: C.slots(), time: +C.time.toFixed(1), me: { x: +C.me.x.toFixed(2), z: +C.me.z.toFixed(2), yaw: +C.me.yaw.toFixed(2) }, active: C.active, calls: stage.R.info.render.calls, tris: stage.R.info.render.triangles }),
  play: n => start((n || 1) - 1), goto: go, unlockAll() { save.unlockAll = true; store(); progress(); }, freeze(b = true) { manual = b; }, drive(sec, dt = 1 / 60) { manual = true; for (let t = 0; t < sec - 1e-6; t += dt) update(dt); stage.render(dt); return this.state(); }, look(yaw, pitch) { C.me.yaw = yaw; C.me.pitch = pitch; C.me.look = 9; },
};
boot();
