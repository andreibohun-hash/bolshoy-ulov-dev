/* Режиссура: титул, заставка рейса, подъём сети посреди игры, финал. Каждый план — функция от времени на живой сцене: камера, темп, звук, кто в кадре.
   Физику шагаем сами (cinema.sim = false) и рисуем между шагами: при замедлении в 20 раз тварь плывёт, а не дёргается раз в 20 кадров. */
import { LEVELS, SHIP, SPECIES } from './cfg.js';
import { createNet } from './net.js';

export async function createCinema({ THREE, stage, crit, ship, sea, giant, gull, hands, fx, lens, sound, ui, api }) {
  const V3 = THREE.Vector3, V = (x = 0, y = 0, z = 0) => new V3(x, y, z), clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x, mix = (a, b, k) => a + (b - a) * k, ss = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); }, out3 = x => 1 - Math.pow(1 - clamp(x), 3), in2 = x => { x = clamp(x); return x * x; };
  const { DT, ST } = api, real = x => x && !x.isNil, PI = Math.PI, NET0 = -10.2;
  const net = createNet({ fx: real(fx) ? fx : null }); stage.scene.add(net.root);
  const cinema = { from: 0, sim: false, mix: false, net, title, intro, outro, skip, stop, clean, update, events, haul, get shot() { return film ? film.i : -1; }, get time() { return film ? film.T : 0; } };

  /* ───────── шаг мира с дробным показом ───────── */
  let acc = 0, held = null, pA = null, pB = null, sA = null, sB = null, onStep = null; const nA = V(), nB = V(), nP = V(); let tB = 0;
  function restore() { const C = held; if (!C) return; C.p.set(pB); C.side.set(sB); C.time = tB; held = null; }
  function world(dt) {
    const C = api.core; if (held && held !== C) held = null; restore(); acc = Math.min(acc + dt, DT * 4);
    while (acc >= DT) { if (acc < DT * 2) keepA(C); api.step(); onStep && onStep(DT); acc -= DT; }
    if (!pA || pA.length !== C.p.length) keepA(C); if (!pB || pB.length !== C.p.length) { pB = new Float32Array(C.p.length); sB = new Float32Array(C.n); } pB.set(C.p); sB.set(C.side); tB = C.time; nB.set(C.net.x, C.net.y, C.net.z);
    const k = acc / DT, p = C.p; if (api.ts < .9) { for (let i = 0; i < p.length; i++) { const d = pB[i] - pA[i]; p[i] = d > 1 || d < -1 ? pB[i] : pA[i] + d * k; } for (let i = 0; i < C.n; i++) { let d = sB[i] - sA[i]; if (Math.abs(d) > 3) d = 0; C.side[i] = sB[i] - d * (1 - k); } C.time = tB - DT * (1 - k); nP.lerpVectors(nA, nB, k); } else nP.copy(nB); held = C;
  }
  function keepA(C) { if (!pA || pA.length !== C.p.length) { pA = new Float32Array(C.p.length); sA = new Float32Array(C.n); } pA.set(C.p); sA.set(C.side); nA.set(C.net.x, C.net.y, C.net.z); }

  /* ───────── кран держит сеть ───────── */
  const HK = V(), HD = V(), DN = V(), rig = { reach: 0, drop: 1.9, load: 0, swing: 0 }; let crane = false;
  const hookAt = () => { if (real(ship) && ship.crane && ship.crane.hook && ship.crane.hook.getWorldPosition) { ship.crane.hook.getWorldPosition(HK); HD.copy(ship.crane.head && ship.crane.head.isVector3 ? ship.crane.head : HK).setY(Math.max(HK.y + .5, (ship.crane.head && ship.crane.head.y) || HK.y + 1)); } else { const a = mix(-24, 52, ss(0, 1, rig.reach)) * PI / 180; HD.set(0, 1.25 + 6.54 * Math.cos(a), -7.55 + 6.54 * Math.sin(a)); HK.set(HD.x, HD.y - rig.drop - 1, HD.z); } DN.subVectors(HK, HD).normalize(); return HK; };
  const setRig = () => { ship.crane.reach(rig.reach); ship.crane.drop(rig.drop); ship.crane.load(rig.load); };
  const hangAt = (R, o) => { hookAt(); return o.copy(HK).addScaledVector(DN, R * 1.10 + .68); }, TA = V();
  /* carryNet везёт содержимое с запаздыванием 10 % — на больших переездах улов отстаёт от сети; здесь едем точно */
  const move = (C, x, y, z, k = 1) => { if (held === C) restore(); const N = C.net, f = (a, b, q) => a + (b - a) * mix(1, 1 / q, k); C.carryNet(f(N.x, x, .9), f(N.y, y, .97), f(N.z, z, .9)); N.x = x; N.y = y; N.z = z; };
  function carry() { const C = api.core; if (!C.net.on || !crane) return; hangAt(C.net.R, TA); TA.x += rig.swing; move(C, TA.x, TA.y, TA.z, .8); }
  const packAt = h => { const C = api.core; hookAt(); C.pack(h, HK.x, HK.y - 3, HK.z); hangAt(C.net.R, TA); move(C, TA.x, TA.y, TA.z); crane = true; };
  const ground = (x, z) => { const r2 = x * x / 6 + (z + .3) * (z + .3) / 7; return .95 * Math.exp(-r2); };

  /* ───────── камера: у неё есть вес — цель, дыхание рук, удар ───────── */
  const K = { pos: V(0, 1.6, 6), at: V(0, 1, 0), roll: 0, fov: 50, hand: 1, hit: 0, up: V(0, 1, 0), free: null }, P = { pos: V(), quat: new THREE.Quaternion(), fov: 50 }, M4 = new THREE.Matrix4(), q0 = new THREE.Quaternion(), eu = new THREE.Euler(), Zv = V(0, 0, 1); let ct = 0;
  const wob = (s, f) => Math.sin(ct * f + s) * .6 + Math.sin(ct * f * 1.83 + s * 2.7) * .4;
  function shoot(dt) {
    ct += dt; K.hit *= Math.exp(-dt * 5.2); const a = K.hit * K.hit; if (K.free) { P.pos.copy(K.free.pos); P.quat.copy(K.free.quat); P.fov = K.free.fov; } else { M4.lookAt(K.pos, K.at, K.up); P.quat.setFromRotationMatrix(M4); if (K.roll) P.quat.multiply(q0.setFromAxisAngle(Zv, K.roll)); P.pos.copy(K.pos); P.fov = K.fov; }
    const h = K.hand * .0042 * P.fov / 50, z = P.fov / 50; P.quat.multiply(q0.setFromEuler(eu.set(wob(1, 1.15) * h + wob(4, 31) * a * .030 * z, wob(2, .9) * h * 1.2 + wob(5, 27) * a * .024 * z, wob(3, .7) * h * .7 + wob(6, 23) * a * .030))); P.pos.x += wob(7, .8) * K.hand * .010 + wob(9, 29) * a * .05; P.pos.y += wob(8, 1.05) * K.hand * .012 + wob(10, 33) * a * .06; stage.apply(P);
  }
  const shake = a => { K.hit = Math.min(1.6, Math.max(K.hit, a)); };
  const view = (px, py, pz, ax, ay, az, fov) => { K.free = null; K.pos.set(px, py, pz); K.at.set(ax, ay, az); if (fov) K.fov = fov; };
  const gamePose = (dt, o) => { const p = stage.playPose(Math.max(dt, .0001), api.core.me, api.core.motion, SHIP.HEAD); o.pos.copy(p.pos); o.quat.copy(p.quat); o.fov = p.fov; return o; };
  const pose = () => ({ pos: V(), quat: new THREE.Quaternion(), fov: 56 }), G0 = pose(), G1 = pose(), lookQ = (o, p, a) => { M4.lookAt(p, a, K.up); o.pos.copy(p); o.quat.setFromRotationMatrix(M4); return o; };
  /* мир моря: за бортом камера стоит в нём, а не на палубе */
  const SM = new THREE.Matrix4(), seaM = () => { const m = api.core.motion; eu.set(-(m.pitch || 0), 0, m.roll || 0, 'XYZ'); SM.makeRotationFromEuler(eu); eu.order = 'XYZ'; SM.setPosition(0, -2.2 - (m.heave || 0), 0); return SM; }, wave = (x, z) => real(sea) && sea.localHeight ? sea.localHeight(x, z) : 0;
  const surf = (x, z) => { const y = real(sea) && sea.height ? sea.height(x, z, api.core.time) : -2.2; return Number.isFinite(y) ? y : -2.2; };

  /* ───────── кто в кадре ───────── */
  function show({ out = false, crit: c = true, giant: g = false, gull: b = false, hands: h = false } = {}) { if (real(ship)) ship.view && ship.view(out ? 'sea' : 'deck'); if (crit.root) crit.root.visible = c && !out; net.root.userData.off = out; if (giant.root) giant.root.visible = g && !!LEVELS[api.level].giant && !out; api.caps && api.caps(); if (gull.root) gull.root.visible = b && !out; if (hands.root) hands.root.visible = h; }
  const flow = (n, v) => sound.flow(n, v), snd = (n, v = 1, o) => sound.play(n, { v, ...o });
  const mixer = (o = {}) => { for (const n of ['sea', 'wind', 'rain', 'creak', 'winch', 'deckwater', 'squirm', 'slide']) flow(n, o[n] || 0); };
  let duckK = 0; const hush = k => { if (Math.abs(k - duckK) > .01) { duckK = k; sound.duck(k); } };

  const KL = real(ship) && ship.lights && ship.lights[1], KL0 = KL && { p: KL.position.clone(), t: KL.target.position.clone(), k: KL.userData.k, c: KL.color.clone(), a: KL.angle, d: KL.decay };
  function key(p, t, k, c = '#ffd9a4', a = .9) { if (!KL) return; KL.position.copy(p); KL.target.position.copy(t); KL.userData.k = k; KL.color.set(c); KL.angle = a; KL.target.updateMatrixWorld(); }
  const keyOff = () => { if (!KL) return; key(KL0.p, KL0.t, KL0.k, KL0.c, KL0.a); };

  /* ───────── летящие в объектив ───────── */
  const heroes = []; const FW = V(), RT = V(), UP = V(), X0 = V(), X1 = V(), p9 = new Float32Array(9);
  function hero(id, x, y, o = {}) { if (!real(crit) || !crit.single) return null; let s = null; try { s = crit.single(id, { hi: true }); } catch { return null; } if (!s || !s.root) return null; stage.scene.add(s.root); const h = { s, x, y, z0: 3.2, z1: 1.0, yaw: 0, pit: 0, side: 0, spin: 0, puff: 0, scale: 1, bend: 0, t: 0, ...o }; heroes.push(h); return h; }
  const dropHeroes = () => { for (const h of heroes) { try { h.s.dispose(); } catch {} } heroes.length = 0; };
  /* тварь ставится в системе камеры: x, y — доли полукадра, z — метры до объектива; yaw 0 — летит на нас мордой */
  function fly(h, z, ang = 0) {
    FW.set(0, 0, -1).applyQuaternion(P.quat); RT.set(1, 0, 0).applyQuaternion(P.quat); UP.set(0, 1, 0).applyQuaternion(P.quat); const hh = Math.tan(P.fov * PI / 360), as = stage.W / stage.H, sp = h.s.species, L = sp.len * h.scale; X0.copy(P.pos).addScaledVector(FW, z).addScaledVector(RT, h.x * hh * as * z).addScaledVector(UP, h.y * hh * z);
    const cy = Math.cos(h.yaw), sy = Math.sin(h.yaw), cp = Math.cos(h.pit), spn = Math.sin(h.pit); X1.set(0, 0, 0).addScaledVector(FW, -cy * cp).addScaledVector(RT, sy * cp).addScaledVector(UP, spn);
    for (let k = 0; k < 3; k++) { const a = sp.at[k] * L, b = (k === 1 ? 1 : -1) * h.bend * L * .5; p9[k * 3] = X0.x + X1.x * a + UP.x * b; p9[k * 3 + 1] = X0.y + X1.y * a + UP.y * b; p9[k * 3 + 2] = X0.z + X1.z * a + UP.z * b; } h.s.set(p9, h.side + ang, h.flop ?? .7, h.puff, h.scale);
  }

  /* склейка: стрела встала на новое место рывком — маятник гака не должен этого почувствовать */
  const calmHook = () => { setRig(); const C = api.core; if (real(ship)) ship.update(0, C.time, C.motion); };

  /* ───────── лента планов ───────── */
  let film = null, tail = null; const cue = (s, at, f) => { if (s.t >= at && !(s.done || (s.done = {}))[at]) { s.done[at] = 1; f(); } };
  function roll(shots, end) { cinema.mix = true; api.core.auto = false; return new Promise(res => { film = { shots, i: (cinema.from | 0) - 1, t: 0, T: 0, res, end, s: null }; next(); }); }
  function next() { const f = film; keyOff(); f.i++; f.t = 0; if (f.i >= f.shots.length) { finish(); return; } f.s = f.shots[f.i]; f.s.t = 0; f.s.done = {}; f.s.on && f.s.on(f.s); calmHook(); }
  function finish() { keyOff(); const f = film; film = null; if (!f) return; f.end && f.end(); const r = f.res; r && r(); }
  function update(dt) {
    if (tail) { fadeTail(dt); return; } if (!film) { world(dt * api.ts); setRig(); shoot(dt); drawNet(dt); return; }
    const f = film; f.T += dt; let s = f.s; s.t += dt; if (s.t >= s.d) { const over = s.t - s.d; s.off && s.off(s); next(); if (film !== f) { drawNet(dt); return; } s = f.s; s.t = over; }
    world(dt * api.ts); hookAt(); s.up && s.up(s.t, dt, clamp(s.t / s.d), s); setRig(); shoot(dt); s.post && s.post(s.t, dt, s); drawNet(dt * api.ts);
  }
  const NO = {}; function drawNet(dt) { const C = api.core; if (net.root.userData.core !== C) { net.root.userData.core = C; net.bind(C); } NO.pos = C.net.on ? nP : null; if (C.net.on && api.ts >= .9) nP.set(C.net.x, C.net.y, C.net.z); NO.hook = hookAt(); NO.ground = ground; net.update(dt, NO); if (net.root.userData.off) net.root.visible = false; }
  function stop(soft) { keyOff(); lift(false); if (film && film.s && film.s.off) film.s.off(film.s); film = null; tail = null; dropHeroes(); restore(); acc = 0; onStep = null; api.ts = 1; hush(0); K.free = null; K.roll = 0; K.up.set(0, 1, 0); K.hand = 1; stage.grade.fade = 0; if (!soft) release(); }
  /* вернуть мир игре */
  /* новый рейс: ни сети, ни света, ни плана от прошлого */
  function clean() { stop(); glow(0); net.off(); snap0 = null; }
  function release() { glow(0); const C = api.core; restore(); keyOff(); cinema.mix = false; C.auto = true; crane = false; api.ts = 1; rig.load = 0; rig.reach = 0; rig.drop = 1.9; setRig(); ship.winch.spin(0); ship.winch.strain(0); show({ giant: true, gull: true, hands: true }); ship.lamps.power(1); hush(0); ui.letterbox && ui.letterbox(0); stage.grade.fade = 0; stage.grade.exposure = 1; }

  /* ───────── пропуск: тёмный кадр, под ним доигрываем ───────── */
  function skip() { if (!film || tail) return; tail = { t: 0, st: 0, film }; }
  function fadeTail(dt) {
    const k = tail; k.t += dt; if (k.st === 0) { stage.grade.fade = clamp(k.t / .13); shoot(dt); drawNet(dt); if (k.t < .13) return; k.st = 1; k.t = 0; const f = k.film; if (f.s && f.s.off) f.s.off(f.s); film = null; dropHeroes(); restore(); lens.clear && lens.clear(0); net.off(); f.skip = true; settle(f); k.f = f; return; }
    gamePose(dt, G0); K.free = G0; K.hand = 0; shoot(dt); stage.grade.fade = 1 - clamp(k.t / .16); if (k.t >= .16) { const f = k.f; tail = null; f.end && f.end(); f.res && f.res(); }
  }
  function settle(f) { const C = api.core; keyOff(); if (f.kind === 'outro') return; api.ts = 1; if (giant.root) giant.root.visible = !!LEVELS[api.level].giant; giant.update && giant.root && giant.update(.016, { buried: 1, motion: C.motion }); api.caps && api.caps(); if (!C.landed) { for (let i = 0; i < C.n; i++) if (C.st[i] === ST.NET) C.st[i] = ST.SEA; C.net.on = false; if (snap0 && snap0.core === C) thaw(C); else { C.dropNow(0, 2.2); } } C.motion.wave = 0; C.excite = .6; api.gull && api.gull.home(); }

  /* снимок улёгшейся кучи: с титула в заставку и обратно при пропуске */
  let snap0 = null; const freeze0 = C => { snap0 = { core: C, p: C.p.slice(), side: C.side.slice(), st: C.st.slice() }; };
  function thaw(C) { for (let i = 0; i < C.n; i++) if (snap0.st[i] === ST.DECK) C.st[i] = ST.DECK; C.p.set(snap0.p); C.side.set(snap0.side); C.resetVelocity && C.resetVelocity(); C.landed = 1; C.wakeAll && C.wakeAll(); }
  function unland() { const C = api.core; restore(); if (C.landed === 1 && !C.done && !C.held.length) { if (!snap0 || snap0.core !== C) freeze0(C); for (let i = 0; i < C.n; i++) if (C.st[i] === ST.DECK) C.st[i] = ST.SEA; C.landed = 0; C.net.on = false; } }
  const top = (x, z, r = .7) => { const C = api.core; let y = 0; for (let i = 0; i < C.n; i++) if (C.st[i] === ST.DECK) { const o = i * 9; for (let k = 0; k < 3; k++) { const a = o + k * 3; if (Math.abs(C.p[a] - x) < r && Math.abs(C.p[a + 2] - z) < r) y = Math.max(y, C.p[a + 1] + .10); } } return y; };

  /* ═════════ ТИТУЛ ═════════ */
  const big = (C, i) => SPECIES[C.sp[i]].w === 2; let lifted = false; const lift = b => { if (real(giant) && giant.root && lifted !== b) { giant.root.position.y = b ? .24 : 0; lifted = b; giant.root.updateMatrixWorld(true); } };
  const clearView = (C, eye, from, r) => { GD.subVectors(from, eye).normalize(); const p = C.p; for (let i = 0; i < C.n; i++) if (C.st[i] === ST.DECK) for (let o = i * 9, e = o + 9; o < e; o += 3) { const x = p[o] - eye.x, y = p[o + 1] - eye.y, z = p[o + 2] - eye.z, a = x * GD.x + y * GD.y + z * GD.z; if (a < -.35 || a > 4.4) continue; const rr = C.R && 0 || (big(C, i) ? r * 1.7 : r); const ux = x - GD.x * a, uz = z - GD.z * a, d = Math.hypot(ux, y - GD.y * a, uz) || .01; if (d < rr) { const q = (rr - d) * .5, h = Math.hypot(ux, uz) || .01; p[o] += ux / h * q; p[o + 2] += uz / h * q * .3; } } };
  function title() {
    stop(true); const C = api.core; restore(); if (!C.landed) api.prepare(); cinema.mix = true; C.auto = false; net.off(); crane = false; rig.reach = 0; rig.load = 0; rig.drop = 1.9; show({ giant: true, gull: true }); sea.calm(C.calm); const from = V(-.95, 1.25, 4.0);
    if (C.landed === 1 && !C.done && real(giant) && giant.eyes) { lift(true); giant.root.visible = true; { let k = 0; for (let i = 0; i < C.n; i++) if (C.st[i] === ST.DECK && big(C, i)) { const o = i * 9, z = C.p[o + 5], x = C.p[o + 3]; if (z > -2.2 && z < 3.8 && x > -2.4 && x < 1.9 && C.place) { const L = k++ % 2; C.place(i, L ? 2.9 : -3.0, .35 + .22 * (k >> 2), -3.6 + (k * .83) % 5.6, PI / 2 + (k % 3 - 1) * .3); } } } for (let i = 0; i < 46; i++) { giant.update(DT, { look: from, buried: 1, motion: C.motion }); api.caps(); for (const e of giant.eyes) { e.getWorldPosition(EY); clearView(C, EY, from, .42); } api.step(); } C.ev.length = 0; }
    C.motion.wave = 0; if (C.landed === 1 && !C.done) freeze0(C); const gx = .1, gz = -1.35; const perchY = () => api.gull ? Math.max(.3, api.gull.top(C)) : .95, seat = V(gx, perchY(), gz); gull.perch(seat); if (gull.root) gull.root.rotation.y = -.3; let peek = 1.6, act = 4;
    const s = { d: 1e9, up(t, dt) {
      const m = C.motion, b = Math.sin(t * .42), c = Math.sin(t * .23 + 1); view(-.95 + .14 * c, 1.25 + .07 * b, 4.0 + .20 * Math.sin(t * .17), -1.55 + .10 * c, 1.02 + .05 * b, -1.6, 46); K.roll = m.roll * .5; K.hand = 1.1;
      seat.y += (perchY() - seat.y) * Math.min(1, dt * 4); peek -= dt; if (peek < 0) { peek = 8 + Math.random() * 2; giant.play('peek'); } act -= dt; if (act < 0) { act = 3 + Math.random() * 3; gull.play(Math.random() < .5 ? 'peck' : Math.random() < .6 ? 'hop' : 'squawk'); if (Math.random() < .3) snd('gull', .4); }
      const q = m.storm; mixer({ sea: .4 + q * .25, wind: q * .4, rain: C.L.weather === 'storm' ? .3 : 0, creak: Math.min(1, Math.abs(m.roll) * 5), squirm: .3 }); } };
    film = { shots: [s], i: 0, t: 0, T: 0, s, res: null }; s.t = 0; s.done = {};
  }

  /* ═════════ ЗАСТАВКА ═════════ */
  function intro(level) {
    stop(true); const C = api.core, L = LEVELS[level]; unland(); net.bind(C); net.root.userData.core = C; netLook(L.weather); C.motion.wave = 0; C.me.look = 0; sea.calm(0); sound.music('cinema'); ui.hud(0); ui.letterbox && ui.letterbox(1); lens.clear && lens.clear(0); rig.reach = 0; rig.load = 0; rig.drop = 9; rig.swing = 0; crane = false; setRig(); onStep = carry;
    const list = level === 0 ? storm() : (VAR[L.weather] || VAR.sunset)(); const p = roll(list, () => { release(); }); return p;
  }
  const netLook = w => net.look(w === 'night' ? { color: '#6f8f86', glow: '#0a4038' } : w === 'ice' ? { color: '#a99c84', frost: 1 } : w === 'clear' ? { color: '#c9a86a' } : { color: '#b39a6c' });

  /* ── 1. Общий, с воды ── */
  const L0 = V(), L1 = V(); function outside(cx, cz, h, ax, ay, az, fov, dry = .45) { seaM(); const y = Math.max(h, wave(cx, cz) + dry); L0.set(cx, y, cz).applyMatrix4(SM); L1.set(ax, ay, az).applyMatrix4(SM); K.free = null; K.pos.copy(L0); K.at.copy(L1); K.up.set(0, 1, 0).transformDirection(SM); K.fov = fov; }
  const shotSea = () => ({ d: 3.5, on() { show({ out: true }); api.ts = 1; snd('horn', .35); K.hand = 1.6; }, up(t, dt, k) {
    const m = api.core.motion; m.pitch = mix(.10, -.25, ss(.2, 2.7, t)); m.roll = .10 * Math.sin(t * 1.1 + .4); m.heave = mix(-1.5, 1.7, ss(.1, 3, t)); outside(mix(30, 27, k), mix(66, 58, k), .4, 1, 4.4, 4, 27); K.roll = .02 * Math.sin(t * .9);
    cue(this, 2.95, () => { lens.sheet && lens.sheet(1.15); lens.drops && lens.drops(18); snd('wave_hit', .7); }); mixer({ sea: 1, wind: .8, rain: .35 }); }, off() { K.up.set(0, 1, 0); K.roll = 0; } });

  /* ── 2. Лебёдка и эхолот ── */
  const shotWinch = () => ({ d: 3.2, on() { show({ crit: false }); api.ts = 1; packAt(0); rig.load = .8; K.hand = 1.3; snd('chain', .8); snd('rope_creak', .7); if (ship.sonar.draw) ship.sonar.draw(0, 0); }, up(t, dt) {
    rig.drop = 9; rig.load = .8 + .15 * Math.sin(t * 31); ship.winch.spin(t < .25 ? 9 : 5.5 + 2.5 * Math.sin(t * 9)); ship.winch.strain(1); const w = ss(1.35, 1.85, t), p = ss(1.75, 3.1, t);
    X0.set(mix(-1.35, .1, w), mix(.62, 1.35, w), mix(6.35, 5.6, w)); X1.set(mix(-2.75, 2.05, w), mix(1.0, 1.63, w), mix(7.6, 8.03, w)); X0.lerp(TA.set(1.98, 1.62, 7.12), p); X0.x -= .10 * Math.min(t, 1.4); view(X0.x, X0.y, X0.z, X1.x, X1.y, X1.z, mix(40, 36, p)); K.roll = -.10 * (1 - w) + .06 * Math.sin(w * PI);
    if (t < 1.5) { shake(.22); L0.set(-2.75 + (Math.random() - .5) * .1, 1.2 + Math.random() * 1.6, 7.52); fx.spray(L0, L1.set((Math.random() - .5) * .8, .1, -1), 2, .5); } if (ship.sonar.draw) ship.sonar.draw(t, ss(1.6, 2.75, t));
    cue(this, 1.95, () => snd('sonar', .8)); cue(this, 2.6, () => snd('sonar', 1)); cue(this, 1.0, () => snd('rope_creak', .8)); mixer({ sea: .3, wind: .15, winch: .95 * (1 - ss(1.4, 2.2, t) * .6), creak: .5 }); } });

  /* ── 3. Корма: свесились за борт — вода кипит, сеть лезет и вырастает над нами ── */
  const shotStern = () => ({ d: 3.4, on() { show({ gull: false }); api.ts = 1; if (!api.core.net.on) packAt(0); rig.drop = 7.0; rig.load = 1.2; K.hand = 1.8; net.water = 1; snd('giant_groan', .5); snd('giant_splash', .5); }, up(t, dt) {
    const k = ss(-.9, 3.0, t), y = surf(0, NET0), N = api.core.net; rig.drop = mix(8.4, .5, k); rig.load = 1.2 + .6 * ss(.4, 1.6, t) + .12 * Math.sin(t * 17); net.strain = .5 + .5 * k; ship.winch.spin(4); shake(.18 + .35 * (1 - ss(.8, 2.2, t)));
    const m = api.core.motion, u = ss(.5, 2.9, t); m.pitch = mix(m.pitch, -.13, ss(0, 2.4, t)); view(mix(.75, 2.0, u), mix(2.35, 1.15, u), mix(-7.55, -5.5, u), mix(.1, 0, u), mix(y + .5, N.y + .35, ss(.1, 1.8, t)), NET0 + .2, mix(54, 66, u)); K.roll = mix(.08, -.08, u);
    const boil = 1 - ss(1.4, 2.4, t); if (Math.random() < boil) { const a = Math.random() * PI * 2, r = 2.5 * Math.sqrt(Math.random()); fx.splash(L0.set(Math.cos(a) * r, y, NET0 + Math.sin(a) * r * .8), .4 + Math.random() * .9, {}); } if (N.y - N.R < y + .4) for (let i = 0; i < 3; i++) { const a = Math.random() * PI * 2; L0.set(N.x + Math.cos(a) * N.R * .9, y + .1, N.z + Math.sin(a) * N.R * .9); fx.spray(L0, L1.set(Math.cos(a) * 1.5, 3.4, Math.sin(a) * 1.5), 5, .5); }
    cue(this, .35, () => { snd('giant_splash', .7); fx.splash(L0.set(0, y, NET0), 2.6, {}); shake(.6); }); cue(this, 1.0, () => snd('rope_creak', 1)); cue(this, 1.5, () => lens.drops && lens.drops(16)); cue(this, 2.2, () => { snd('chain', .7); snd('rope_creak', .9, { pitch: -3 }); }); mixer({ sea: .8, wind: .4, winch: .7, creak: 1, squirm: .5 }); } });

  /* ── 4. Из глаз, снизу вверх ── */
  const EYE0 = V(.25, .5, -3.5), reachUp = .52;
  const shotOver = (d = 2.0) => ({ d, on() { show({ hands: false }); api.ts = 1; if (!api.core.net.on) packAt(0); rig.drop = .5; rig.reach = .36; rig.load = 1.5; calmHook(); hookAt(); if (api.core.net.on) { hangAt(api.core.net.R, TA); move(api.core, TA.x, TA.y, TA.z); } net.strain = .7; net.water = 1; K.hand = 1.5; }, up(t, dt) {
    const k = ss(0, d * .95, t); rig.reach = mix(.36, reachUp, k); const N = api.core.net; const far = N.R + mix(2.9, 1.35, k), low = mix(.62, .80, k); EYE0.set(N.x + mix(.8, .3, k), Math.max(.32, N.y - far * low), 0); EYE0.z = N.z + Math.sqrt(Math.max(.5, far * far - (N.y - EYE0.y) ** 2)); view(EYE0.x, EYE0.y, EYE0.z, N.x, mix(N.y - .9, N.y + .05, k), N.z, mix(60, 66, k)); K.roll = mix(.05, -.07, k); if (Math.random() < .10) lens.drops && lens.drops(1); shake(.12);
    cue(this, .5, () => snd('rope_creak', .9)); cue(this, 1.4, () => snd('rope_creak', 1, { pitch: -4 })); mixer({ sea: .35 * (1 - k * .6), wind: .3 * (1 - k), creak: .9, squirm: .9, deckwater: .5 }); } });
  /* глаз великана между тварями: раздвигаем соседей от луча, за ними — он */
  const EY = V(), GD = V(); function part(eye, r, dt) { const C = api.core; if (held === C) restore(); GD.subVectors(K.pos, eye).normalize(); const p = C.p; for (let i = 0; i < C.n; i++) if (C.st[i] === ST.NET) for (let o = i * 9, e = o + 9; o < e; o += 3) { const x = p[o] - eye.x, y = p[o + 1] - eye.y, z = p[o + 2] - eye.z, a = x * GD.x + y * GD.y + z * GD.z; if (a < -.5) continue; const ux = x - GD.x * a, uy = y - GD.y * a, uz = z - GD.z * a, d = Math.hypot(ux, uy, uz) || .01; if (d < r) { const s = (r - d) / d * Math.min(1, dt * 7); p[o] += ux * s; p[o + 1] += uy * s; p[o + 2] += uz * s; } } }
  const gHome = V(), gS = V(1, 1, 1); let gIn = false; const giantIn = b => { if (!real(giant) || !giant.root) return; if (b && !gIn) { gHome.copy(giant.root.position); gS.copy(giant.root.scale); gIn = true; } if (!b && gIn) { giant.root.position.copy(gHome); giant.root.scale.copy(gS); giant.root.rotation.set(0, 0, 0); giant.root.updateMatrixWorld(true); gIn = false; } };
  const shotEye = (d = 1.8) => ({ d, place() {
      const N = api.core.net, g = giant.root; GD.set(EYE0.x - N.x, EYE0.y - N.y, EYE0.z - N.z).normalize(); if (!real(giant) || !g) { EY.copy(GD).multiplyScalar(N.R).add(L0.set(N.x, N.y, N.z)); return; }
      g.scale.setScalar(.85); g.position.set(0, 0, 0); g.rotation.set(0, 0, 0); g.updateMatrixWorld(true); giant.eye.getWorldQuaternion(q0); L1.copy(Zv).applyQuaternion(q0); g.quaternion.setFromUnitVectors(L1.normalize(), GD); g.updateMatrixWorld(true); giant.eye.getWorldPosition(EY); g.position.set(N.x + GD.x * N.R * .80 - EY.x, N.y + GD.y * N.R * .80 - EY.y, N.z + GD.z * N.R * .80 - EY.z); g.updateMatrixWorld(true); giant.eye.getWorldPosition(EY); },
    on() { show({ giant: true }); api.ts = 1; giantIn(true); K.hand = .8; snd('giant_groan', .55); K.pos.copy(EYE0); for (let i = 0; i < 16; i++) { this.place(); if (real(giant)) giant.update(.1, { look: EYE0, buried: 1, motion: api.core.motion }); part(EY, .50, .2); } giant.play('peek', { hold: true, dur: 9 }); for (let i = 0; i < 5; i++) if (real(giant)) giant.update(.08, { look: EYE0, buried: 1, motion: api.core.motion }); },
    up(t, dt, k) { this.place(); X0.copy(EY).addScaledVector(GD, mix(1.30, .98, ss(0, d, t))); if (real(giant) && giant.root) { L1.set(0, 1, 0).applyQuaternion(giant.root.quaternion); X0.addScaledVector(L1, .34); X1.copy(EY).addScaledVector(L1, .09); } else X1.copy(EY); /* над щупальцем, иначе камера режет его */ view(X0.x, X0.y, X0.z, X1.x, X1.y, X1.z, mix(42, 35, ss(.3, d, t))); part(EY, mix(.50, .60, k), dt * 2); net.hole.k = mix(.55, 1, ss(.1, .9, t)); net.hole.p.copy(EY); net.hole.d.copy(GD); net.hole.r = .30; key(L0.copy(X0).add(L1.set(-.9, .9, .3)), EY, 11, '#ffe2b4', .7); K.roll = .04; if (Math.random() < .05) lens.drops && lens.drops(1); mixer({ sea: .12, creak: .5, squirm: .5 * (1 - k), deckwater: .3 }); },
    off() { net.hole.k = 0; giantIn(false); if (giant.root) giant.root.visible = false; giant.play('sleep'); } });
  /* гак, пряди лопаются по одной, тишина, чайка */
  const seat = V(); const shotHook = (d = 2.9) => ({ d, on() { show({ gull: true }); api.ts = 1; net.strain = 1; net.water = .15; K.hand = .55; if (real(gull)) api.gull.soar(0, 1.6, 8.2, -10.5, 2.2, -.9); }, up(t, dt) {
    if (real(gull) && t < .75) api.gull.soar(dt, 1.6, 8.2, -10.5, 2.2);
    const k = ss(0, d, t); seat.copy(net.neck).add(L1.set(.16, .02, .13)); const up = ss(1.2, 1.95, t); view(net.neck.x + .55, net.neck.y + .22 + .08 * k + .10 * up, net.neck.z + mix(2.05, 1.6, k) + .42 * up, net.neck.x + .12, net.neck.y + .17 + .17 * up, net.neck.z, 34); K.roll = -.03; key(L0.copy(net.neck).add(L1.set(1.5, .9, 2.2)), net.neck, 34, '#ffcf96', .5);
    const pops = [.18, .62, 1.05, 1.5]; pops.forEach((a, i) => cue(this, a, () => { net.fray = i + 1; snd('rope_snap', .28 + i * .06, { pitch: i * 2 }); shake(.35); L0.copy(net.neck).y += .2; fx.spray(L0, L1.set(.4, .5, .6), 10, 1.2); })); cue(this, .75, () => { if (real(gull)) gull.flyTo(seat, 1.05, { live: true, yaw: .25 }); });
    cue(this, 1.86, () => { shake(.18); snd('rope_creak', .3); }); if (t > 1.8 && real(gull)) { const e = Math.atan2(Math.sin(.32 - gull.root.rotation.y), Math.cos(.32 - gull.root.rotation.y)); gull.root.rotation.y += e * Math.min(1, dt * (t > 2.2 ? 12 : 0)); if (t > 2.1) { gull.S.hy = 0; gull.S.ht = .25 * ss(2.45, 2.6, t); } } const q = 1 - ss(1.4, 1.75, t); mixer({ sea: .12 * q, wind: .06, creak: .4 * q }); } });

  /* ── 5. БАХ ── */
  const POV = V(), POVA = V();
  function shotBoom({ ink = true, d = 2.0, stopT = .45, cast = null } = {}) {
    return { d, on(s) {
      const C = api.core; show({ gull: true, hands: true }); restore(); hookAt(); net.fray = 5; snd('rope_snap', 1.15); api.buzz([15]); move(C, 0, 3.3, -.5); C.drop(1.35); C.ev.length = 0; crane = false; net.snap({ ground }); keepA(C); acc = 0; api.ts = .05; hush(.55); rig.load = -.6; if (api.core.L.weather === 'night') { ship.lamps.power(1); ship.lamps.flicker(.12); glow(0); } s.hit = 0; s.landed = false; if (real(gull)) gull.play('shock');
      POV.set(.2, .75, 3.7); POVA.set(0, 2.75, -.5); view(POV.x, POV.y, POV.z, POVA.x, POVA.y, POVA.z, 60); K.hand = .5; K.roll = -.06; dropHeroes();
      (cast || [['octopus', -.40, .22, { z0: 2.2, z1: .95, yaw: .25, pit: .15, side: .3, scale: 1.15 }], ['squid', .52, .34, { z0: 2.6, z1: 1.15, yaw: -.55, pit: -.1, side: -.5, scale: 1.1 }], ['puffer', .10, -.30, { z0: 2.0, z1: .90, yaw: .35, puff: 1, side: .2 }], ['crab', .80, -.36, { z0: 2.4, z1: 1.1, yaw: -.3, pit: .7, side: .4, scale: 1.1 }]]).forEach(h => hero(...h));
    }, up(t, dt, k, s) {
      const C = api.core, b = t - stopT; if (b < 0) { api.ts = .05; const q = ss(0, stopT, t); K.pos.copy(POV); K.at.copy(POVA); K.fov = mix(60, 54, q); K.roll = mix(-.06, .05, q); if (t > stopT - .22) cue(s, stopT - .22, () => hands.pose && hands.pose('shield', .9)); mixer({ wind: .05 }); return; }
      api.ts = mix(.2, 1, ss(0, .16, b)); cue(s, stopT + .02, () => { if (real(gull) && gull.root.position.y > 2.2) gull.flyTo(L0.set(-7, 9.5, -11), 1.5, { land: false }); }); hush(.55 * (1 - ss(0, .1, b))); cue(s, stopT, () => { rig.load = 0; fx.wave && fx.wave(-1, 1); });
      const f = out3(b / .75); gamePose(dt, G0); lookQ(G1, POV, POVA); K.free = G1; G1.pos.lerp(G0.pos, f); G1.pos.y += .55 * Math.sin(PI * clamp(b / .8)); G1.quat.slerp(G0.quat, ss(.05, .62, b)); G1.fov = mix(66, G0.fov, f); q0.setFromAxisAngle(Zv, .22 * Math.sin(b * 9) * Math.exp(-b * 4)); G1.quat.multiply(q0);
      if (!s.landed && b > .30) { s.landed = true; slam(1.4); } if (b > .55 && giant.root) giant.root.visible = !!LEVELS[api.level].giant;
      cue(s, stopT + .62, () => { lens.sheet && lens.sheet(1.1); lens.drops && lens.drops(30); snd('wave_hit', 1); });
      if (ink) { cue(s, stopT + .80, () => { snd('squeak', .5); hero('squid', .05, -.05, { z0: 2.2, z1: .8, yaw: .35, pit: .25, side: .2, scale: .8, ink: 1 }); }); cue(s, stopT + 1.12, () => { lens.ink && lens.ink(1.15); snd('ink', 1.2); fx.ink && fx.ink(X0.copy(P.pos).addScaledVector(FW, .8), L1.copy(FW).multiplyScalar(-1)); }); const e = b - 1.18; if (e > 0) stage.grade.fade = ss(0, .16, e); }
      rig.reach = mix(reachUp, 0, ss(.2, 1.6, b)); mixer({ sea: .7, wind: .5, deckwater: ss(.3, .5, b), squirm: ss(.3, .6, b), slide: ss(.35, .5, b) * .7 });
    }, post(t, dt, s) {
      const b = t - stopT; for (const h of heroes) { h.t += dt; if (h.ink) { const q = clamp(h.t / .34); fly(h, mix(h.z0, h.z1, 1 - (1 - q) * (1 - q)), Math.sin(h.t * 30) * .1); h.s.root.visible = b < 1.2; continue; } const z = b < 0 ? mix(h.z0, h.z1, 1 - Math.pow(1 - clamp(t / stopT), 2)) : h.z1 - in2(b / .22) * (h.z1 + .9); h.x *= b > 0 ? 1 + dt * 5 : 1 + dt * .10; fly(h, Math.max(z, .02), h.side * .3 + (b < 0 ? t * .5 : b * 9)); h.s.root.visible = z > .42; }
    }, off() { dropHeroes(); } };
  }
  function slam(a) { const N = api.core.net; shake(a); snd('net_thud', 1.2); api.buzz([60, 40, 90]); L0.set(0, .05, -.6); fx.thud && fx.thud(L0, 1); fx.splash && fx.splash(L0, 1.6, {}); ship.lamps.flicker(.5); lens.drops && lens.drops(16); }

  /* ── 6. Перчатка ── */
  const shotWipe = () => ({ d: 3.3, on(s) { show({ giant: true, gull: true, hands: true }); api.ts = 1; stage.grade.fade = 1; hush(.7); api.core.excite = 1; s.w = [null, null]; net.water = 0; if (real(gull)) api.gull.home(); }, up(t, dt, k, s) {
      api.gull && api.gull.hold(dt);
      gamePose(dt, G0); K.free = G0; const c = 1 - ss(2.1, 3.0, t); q0.setFromEuler(eu.set(.045 * c * Math.sin(t * 1.7), .03 * c * Math.sin(t * 1.1), .035 * c * Math.sin(t * 1.3 + 1), 'XYZ')); G0.quat.multiply(q0); G0.pos.y -= .22 * c; K.hand = c * 1.2; stage.grade.fade = t < .25 ? 1 : (1 - ss(.25, .45, t)); hush(.7 * (1 - ss(.3, 1.6, t)));
      cue(s, .30, () => { hands.pose && hands.pose('wipe', .72); snd('squeak', .6); }); cue(s, 1.12, () => { hands.pose && hands.pose('wipe', .66); snd('squeak', .6, { pitch: 3 }); });
      const wipe = (a, sec, dy, w, i) => { const u = (t - a - .15) / (sec - .29); if (u <= 0 || u >= 1.05 || !hands.wipePath) return; const q = hands.wipePath(clamp(u)); if (!Number.isFinite(q.x)) return; const o = s.w[i] || q; lens.wipe && lens.wipe(o.x, o.y + dy, q.x, q.y + dy, w); s.w[i] = { x: q.x, y: q.y }; }; wipe(.30, .72, 0, .46, 0); wipe(1.12, .66, .16, .62, 1); cue(s, 1.95, () => lens.clear && lens.clear(.7));
      cue(s, 1.75, () => { gull.play && gull.play('squawk'); snd('gull', .8); }); cue(s, 2.25, () => { ui.setCount && ui.setCount(0, api.core.n); snd('pick', .7); }); if (t > 2.2) { ui.hud(ss(2.2, 2.6, t)); ui.letterbox && ui.letterbox(1 - ss(2.2, 2.9, t)); }
      rig.reach = mix(rig.reach, 0, dt); mixer({ sea: .3 + .45 * ss(.6, 3, t), wind: .5 * ss(1, 3, t), rain: api.core.L.weather === 'storm' ? .45 * ss(1, 3, t) : 0, deckwater: .5 * (1 - ss(1, 3, t)), squirm: .5 }); } });
  const storm = () => [shotSea(), shotWinch(), shotStern(), shotOver(1.6), shotEye(1.8), shotHook(2.8), shotBoom(), shotWipe()];

  /* ── короткий стык: без чернил, сразу в игровой глаз ── */
  const shotLand = (d = 1.5) => ({ d, on() { show({ giant: true, gull: true, hands: true }); api.ts = 1; if (real(gull)) api.gull.flyHome(1.3); }, up(t, dt) { api.gull && api.gull.hold(dt); gamePose(dt, G0); K.free = G0; K.hand = 1 - ss(.4, 1.3, t); cue(this, .3, () => { ui.setCount && ui.setCount(0, api.core.n); snd('pick', .7); }); ui.hud(ss(.3, .8, t)); ui.letterbox && ui.letterbox(1 - ss(.3, 1, t)); rig.reach = mix(rig.reach, 0, dt * 2); const s = api.core.motion.storm; mixer({ sea: .35 + s * .4, wind: s * .6, deckwater: .3 * (1 - ss(0, 1, t)), squirm: .5 }); } });
  /* сколько троса вытравить, чтобы сеть плавала, высунувшись на треть */
  const hangLow = y => { const R = api.core.net.R; return y - R * .25 - (HD.y - 1 - (R * 1.10 + .68)); };
  const VAR = {
    /* штиль: слишком тихо; сеть всплывает сама, как поплавок */
    clear: () => [{ d: 3.5, on() { show({ gull: true }); sea.calm(1); api.ts = 1; rig.drop = 9.5; packAt(0); K.hand = .8; net.water = .2; seat.set(-.42, 1.37, -7.81); gull.perch(seat); if (gull.root) gull.root.rotation.y = .75; }, up(t, dt) {
      const y = surf(0, NET0), k = ss(1.5, 2.15, t), q = Math.max(0, t - 2.1), base = -hangLow(y) - api.core.net.R * .95, bob = Math.exp(-q * 1.7) * Math.sin(q * 5.5) * 1.3; rig.drop = mix(base + 4.6, base, k) - bob; net.strain = 0; net.water = .6 * k; view(mix(1.9, 1.6, t / 3.5), mix(2.6, 2.75, k), mix(-4.4, -4.9, t / 3.5), -.1, mix(.35, .8, k), -9.4, 52);
      if (t > .7 && t < 1.5 && Math.random() < .3) fx.splash(L0.set((Math.random() - .5) * 1.2, y, NET0 + (Math.random() - .5)), .18, {}); cue(this, .8, () => snd('flop', .3, { kind: 'jelly' })); cue(this, 1.2, () => { snd('flop', .5, { kind: 'jelly' }); if (real(gull)) gull.S.hy = 1; }); cue(this, 1.7, () => { snd('pop', 1); snd('splash', 1, { pitch: 0 }); fx.splash(L0.set(0, y, NET0), 2.4, {}); }); cue(this, 2.0, () => { gull.play && gull.play('shock'); }); cue(this, 2.75, () => { gull.play && gull.play('squawk'); snd('gull', .6); }); mixer({ sea: .12, squirm: k * .4 }); }, off() { sea.calm(0); } }, shotOver(1.5), shotBoom({ ink: false, d: 1.7, stopT: .35 }), shotLand()],
    /* ночь: лампы гаснут, а сеть светит сама */
    night: () => [{ d: 3.2, on() { show({ gull: true }); api.ts = 1; packAt(0); rig.drop = 7.6; K.hand = 1; seat.set(1.15, 1.17, -8.1); gull.perch(seat); if (gull.root) gull.root.rotation.y = PI; snd('sonar', .5); }, up(t, dt) {
      const k = ss(.6, 3, t), y = surf(0, NET0); rig.drop = mix(7.6, .7, k); rig.load = 1; if (t > .35) ship.lamps.power(.0); cue(this, .3, () => { ship.lamps.flicker(.3); snd('glass_tap', .6); }); net.look({ color: '#6f8f86', glow: L2.setRGB(.02, .20 * k, .17 * k) }); glow(k * 26); view(mix(-2.1, -1.5, k), 1.1, mix(-3.2, -4.0, k), 0, mix(.6, 2.9, k), NET0, 54); if (Math.random() < .5 * (1 - k)) { L0.set((Math.random() - .5) * 3, y, NET0 + (Math.random() - .5) * 2); fx.splash(L0, .7, {}); } cue(this, 2.1, () => { gull.play && gull.play('shock'); snd('gull', .5); }); mixer({ sea: .4, winch: .5, creak: .5, squirm: .3 }); } }, shotOver(1.6), shotBoom({ ink: false, d: 1.7, stopT: .35, cast: [['jelly', -.42, .2, { z0: 2.2, z1: 1.0, yaw: .4, side: .3, scale: 1.2 }], ['angler', .22, -.10, { z0: 2.0, z1: .8, yaw: .3, side: .1, scale: 1.2 }], ['squid', .66, .36, { z0: 2.6, z1: 1.2, yaw: -.5, side: -.5 }]] }), { ...shotLand(1.7), off() { glow(0); netLook('night'); ship.lamps.power(1); } }],
    /* льды: сеть с размаху бьётся о портал — звенит, как ледышка */
    ice: () => [{ d: 3.3, on() { show({ gull: true }); api.ts = 1; packAt(0); rig.drop = 2.6; rig.load = 1; net.strain = .6; K.hand = 1; seat.set(-1.1, 1.17, -8.1); gull.perch(seat); if (gull.root) gull.root.rotation.y = .9; }, up(t, dt) {
      rig.drop = mix(2.6, .8, ss(0, 1.2, t)); const a = ss(.3, 1.0, t) * (1 - ss(1.0, 1.35, t)) * -1.1 + ss(1.05, 1.42, t) * 1.5; const back = t > 1.45 ? Math.exp(-(t - 1.45) * 2.4) * Math.cos((t - 1.45) * 5) : 1; rig.swing = a * back; view(-1.6, 1.25, mix(-2.6, -3.1, ss(0, 3, t)), .6, 2.7, -9.4, 58); K.roll = .03;
      cue(this, 1.44, () => { snd('glass_tap', 1.4); snd('chain', .9); snd('bin_full', .5); shake(.9); L0.set(api.core.net.x + api.core.net.R * .8, api.core.net.y + .3, api.core.net.z + .6); fx.spray(L0, L1.set(-1.5, 1.5, 2.5), 60, 1.4); fx.stars(L0, '#dff4ff', 26); lens.drops && lens.drops(8); }); cue(this, 2.0, () => snd('glass_tap', .6)); cue(this, 2.4, () => { snd('glass_tap', .35); gull.play && gull.play('squawk'); snd('gull', .5); }); mixer({ sea: .4, wind: .6, creak: .6, winch: .3 }); }, off() { rig.swing = 0; } }, shotOver(1.5), shotBoom({ ink: false, d: 1.7, stopT: .35 }), shotLand()],
    /* закат: старый знакомый сам подаёт сеть из-за кормы */
    sunset: () => [{ d: 3.7, on() { show({ gull: false, giant: true }); if (real(gull)) gull.perch(seat.set(-2.6, 1.14, -8.1)); giantIn(true); api.ts = 1; packAt(0); rig.drop = 7.6; K.hand = 1.2; giant.play('wake'); snd('giant_groan', .8); }, up(t, dt) {
      const k = ss(.3, 2.6, t), g = giant.root, y = surf(0, -12.5); if (real(giant) && g) { g.scale.setScalar(1.75); g.position.set(-3.75, mix(-4.2, 2.0, ss(.2, 1.4, t)) + .15 * Math.sin(t * 2), -10.2); g.rotation.set(0, .35, 0); key(L0.set(-1.6, 3.0, -4.6), L1.set(-3.75, 3.2, -10), 75, '#ffb27a', .5); g.updateMatrixWorld(true); } rig.drop = mix(7.6, .6, k); rig.load = .3; view(mix(-.2, -.6, k), 1.35, mix(-2.8, -3.5, k), mix(-2.4, -1.7, k), mix(1.3, 2.3, k), -10.5, 58); if (Math.random() < .4 * (1 - ss(1.6, 2.4, t))) { L0.set(-4.4 + (Math.random() - .5) * 4, y, -10.6 + (Math.random() - .5) * 2); fx.splash(L0, 1.2, {}); }
      cue(this, .5, () => { snd('giant_splash', .8); shake(.6); }); cue(this, 1.9, () => { giant.play('wave'); snd('giant_groan', .6); }); mixer({ sea: .8, wind: .5, creak: .7, squirm: .4 }); }, off() { keyOff(); giantIn(false); giant.play('sleep'); if (giant.root) giant.root.visible = false; } }, shotOver(1.5), shotBoom({ ink: false, d: 1.8, stopT: .4 }), shotLand()],
  };
  const L2 = new THREE.Color(), lamp = new THREE.PointLight('#9fe6ff', 0, 14, 1.6); lamp.name = 'netglow'; let lampOn = false; const glow = k => { if (k > 0 && !lampOn) { stage.scene.add(lamp); lampOn = true; } if (k <= 0 && lampOn) { stage.scene.remove(lamp); lampOn = false; } lamp.intensity = k; const N = api.core.net; lamp.position.set(N.x, N.y, N.z); };

  /* ═════════ СЕТЬ ПОСРЕДИ РЕЙСА ═════════ 4,6 с, управление у игрока */
  function haul(h) {
    const C = api.core; let t = 0, st = 0; netLook(C.L.weather); net.bind(C); net.root.userData.core = C; net.root.userData.off = false; rig.reach = 0; rig.drop = 7; rig.swing = 0; setRig(); hookAt(); C.pack(h, HK.x, HK.y - 3, HK.z); hangAt(C.net.R, TA); move(C, TA.x, TA.y, TA.z); let vy = 0, vz = 0; const cues = {}, once = (a, f) => { if (t >= a && !cues[a]) { cues[a] = 1; f(); } }, at = V();
    sound.play('chain', { v: .5 });
    return { update(dt) {
      t += dt; hookAt(); if (st === 0) {
        rig.drop = mix(7, .5, ss(.1, 1.7, t)); rig.reach = .58 * ss(1.1, 3.6, t); rig.load = 1 + .2 * Math.sin(t * 13); net.strain = ss(1, 3.4, t); net.water = 1 - .5 * ss(2, 3.6, t); ship.winch.spin(5); ship.winch.strain(.8); sound.flow('winch', .6 * (1 - ss(2.8, 3.4, t))); setRig(); hangAt(C.net.R, at); move(C, at.x, at.y, at.z, .85);
        once(1.0, () => sound.play('rope_creak', { v: .7 })); once(2.7, () => sound.play('rope_creak', { v: .9 })); [3.0, 3.3, 3.55].forEach((a, i) => once(a, () => { net.fray = i + 2; sound.play('rope_snap', { v: .25 + .08 * i, pitch: i * 2 }); })); if (t > 3.9) { st = 1; net.fray = 5; sound.play('rope_snap', { v: 1 }); rig.load = -.5; ship.winch.spin(0); ship.winch.strain(0); at.set(C.net.x, C.net.y, C.net.z); vy = 2.6; const fl = (vy + Math.sqrt(vy * vy + 25 * Math.max(.2, at.y - C.net.R * .8 - .3))) / 12.5; vz = (1.5 - at.z) / fl; }
      } else if (st === 1) { vy -= 12.5 * dt; at.y += vy * dt; at.z += vz * dt; move(C, at.x, at.y, at.z); if (vy < 0 && at.y < C.net.R * .8 + .30) { st = 2; t = 0; C.drop(.95); if (real(fx)) fx.splash(at.setY(.05), 1.2, {}); } }
      else { rig.reach = mix(rig.reach, 0, 1 - Math.exp(-dt * 1.4)); rig.load = 0; sound.flow('winch', 0); setRig(); if (t > 2.6) { rig.reach = 0; rig.drop = 1.9; setRig(); st = 3; } }
      net.update(dt, { hook: st === 0 ? HK : null, ground, soft: true }); if (st === 3 && net.mode === 'off') api.haulDone();
    } };
  }

  /* ═════════ ФИНАЛ ═════════ */
  function outro(level) {
    stop(true); const C = api.core; net.off(); crane = false; sound.music('win'); ui.letterbox && ui.letterbox(1); show({ giant: true, gull: true }); C.auto = false; gamePose(.016, G0); const A = pose(); A.pos.copy(stage.cam.position); A.quat.copy(stage.cam.quaternion); A.fov = stage.cam.fov; rig.reach = 0; if (real(gull)) api.gull.soar(0, 3.2, 5.6, -11, 2.6, 0); const soar = dt => real(gull) && gull.state === 'glide' && api.gull.soar(dt, 3.2, 5.6, -11, 2.6);
    const g = LEVELS[level].giant, B = pose();
    const s1 = { d: 3.4, on() { giant.play('wake'); snd('giant_groan', .9); K.hand = 1; }, up(t, dt) { soar(dt); lookQ(B, X0.set(1.15, 1.35, mix(4.6, 3.9, ss(0, 4.6, t))), X1.set(-.1, 1.05, -1.4)); const k = ss(0, 1.3, t); G1.pos.lerpVectors(A.pos, B.pos, k); G1.quat.slerpQuaternions(A.quat, B.quat, k); G1.fov = mix(A.fov, 46, k); K.free = G1; cue(this, .8, () => { snd('slap', .8, { kind: 'octo' }); shake(.4); L0.set(0, .9, -1); fx.spray(L0, L1.set(0, 2, 1), 50, 2); }); cue(this, 1.3, () => { giant.play('wave'); snd('giant_groan', .5, { pitch: 5 }); }); cue(this, 2.2, () => sea.calm(1)); mixer({ sea: .5, wind: .2 }); } };
    const s2 = { d: 4.8, on() { giant.play('leave'); C.wave && C.wave(1, .8); K.hand = 1.3; }, up(t, dt) { soar(dt); view(mix(-1.9, -1.2, ss(0, 5, t)), mix(1.35, 1.8, ss(1.5, 5, t)), mix(1.6, 2.6, ss(0, 3, t)) - 5.4 * ss(3.0, 6.2, t), mix(0, .8, ss(3, 5, t)), mix(1.0, 1.75, ss(1.5, 4.5, t)), -8.6, mix(56, 40, ss(3.2, 5.3, t))); cue(this, 3.55, () => { snd('giant_splash', 1.2); L0.set(0, surf(0, -11.5), -11.5); fx.splash(L0, 3, {}); fx.spray(L0, L1.set(0, 9, 1), 160, 3); shake(1); lens.sheet && lens.sheet(.5); lens.drops && lens.drops(20); }); cue(this, 2.6, () => { if (real(gull)) gull.flyTo(seat.set(1.72, 1.80, -8.05), 1.9, { yaw: -.3 }); }); cue(this, 4.65, () => { gull.play && gull.play('squawk'); snd('gull', .7); }); mixer({ sea: .55, wind: .15, slide: .3 * (1 - ss(2, 4, t)) }); } };
    const calm = { d: 4.2, on() { sea.calm(1); snd('horn', .6); }, up(t, dt) { soar(dt); lookQ(B, X0.set(0, 1.9, 3.4), X1.set(0, 2.0, -9)); const k = ss(0, 3.6, t); G1.pos.lerpVectors(A.pos, B.pos, k); G1.quat.slerpQuaternions(A.quat, B.quat, k); G1.fov = mix(A.fov, 50, k); K.free = G1; cue(this, 1.4, () => { gull.play && gull.play('squawk'); snd('gull', .7); }); mixer({ sea: .4 }); } };
    const p = roll(g && real(giant) ? [s1, s2] : [calm], () => { cinema.mix = false; ui.letterbox && ui.letterbox(0); }); film.kind = 'outro'; return p;
  }

  /* ───────── события ядра во время кино ───────── */
  let slapT = 0; function events(ev) { slapT -= 1 / 60; for (const e of ev) { if (e.k === 'slap' && e.v > 3) { const v = clamp(e.v / 9, .2, .9); if (slapT <= 0) { slapT = .035; snd('slap', v * .6, { pan: clamp(e.x * .15, -.6, .6) }); } fx.slap(L0.set(e.x, .02, e.z), null, clamp(e.v / 10, .2, 1)); } else if (e.k === 'warn') sea.board && sea.board(e.side, e.power); else if (e.k === 'wave') { snd('wave_hit', .8); shake(.6 * e.power); } } }
  return cinema;
}
