/* Жизнь чайки. Правило одно: пока она не летит, под лапами всегда что-то есть.
   Дом — макушка великана или куча над ней: куча тает — чайка опускается вместе с ней. Пугается волны, сети, игрока рядом —
   и перелетает на борт бака или корму, потом возвращается. Кино зовёт то же самое: home / flyHome / hold / soar / leave. */
import { SPECIES } from './cfg.js';
export const HOME = [.1, -1.35];
export const RIMS = [[-4.42, 1.52, -2], [4.42, 1.52, -2], [-4.42, 1.52, 2], [4.42, 1.52, 2], [-2.6, 1.14, -8.1], [2.6, 1.14, -8.1]];   // высоты сняты лучом с модели судна
export function createGullLife({ gull, vec, core, crown = () => 0, sound = () => {}, rnd = Math.random }) {
  const seat = vec(), L = { at: 'none', act: 4, stay: 30, seat, phi: 0 };
  const flying = () => gull.state === 'flyTo', face = (C, x, z) => Math.atan2(C.me.x - x, C.me.z - z);
  /* верх опоры дома: сплюснутые шары тварей, которые правда под лапами, и макушка великана; −1 — опоры нет */
  L.top = C => { let y = crown() || -1; const p = C.p; for (let i = 0; i < C.n; i++) if (C.st[i] === 1) { const o = i * 9; if (Math.abs(p[o + 3] - HOME[0]) > 1.6 || Math.abs(p[o + 5] - HOME[1]) > 1.6) continue; const S = SPECIES[C.sp[i]]; for (let k = 0; k < 3; k++) { const a = o + k * 3, r = S.r[k], d = Math.hypot(p[a] - HOME[0], p[a + 2] - HOME[1]) / r; if (d < 1) y = Math.max(y, p[a + 1] + Math.min(S.v, r) * Math.sqrt(1 - d * d)); } } return y; };
  const busy = C => C.net.on || C.flood > .12, rim = C => { const d = r => Math.hypot(r[0] - C.me.x, r[2] - C.me.z), far = RIMS.filter(r => d(r) > 2.2); return far.length ? far[Math.floor(rnd() * far.length) % far.length] : RIMS[4]; };
  const sit = (r, C) => { seat.set(r[0], r[1], r[2]); gull.perch(seat); gull.play('idle'); gull.root.rotation.y = face(C, r[0], r[2]); };
  /* сразу на место: под затемнением, при загрузке рейса */
  L.home = () => { const C = core(), y = L.top(C); if (y < .3 || busy(C)) { L.at = 'rim'; sit(rim(C), C); } else { L.at = 'home'; sit([HOME[0], y, HOME[1]], C); } L.act = 3; L.stay = 25 + rnd() * 20; };
  L.flyHome = (sec = 1.8) => { const C = core(), y = L.top(C); if (y < .3) return L.leave(sec); L.at = 'home'; seat.set(HOME[0], y, HOME[1]); L.stay = 25 + rnd() * 20; gull.flyTo(seat, sec, { live: true, yaw: face(C, HOME[0], HOME[1]) }); };
  L.leave = sec => { const C = core(), r = rim(C), p = gull.root.position; L.at = 'rim'; seat.set(r[0], r[1], r[2]); L.stay = 9 + rnd() * 9; gull.flyTo(seat, sec || 1.3 + Math.hypot(r[0] - p.x, r[2] - p.z) * .13, { live: true, yaw: face(C, r[0], r[2]) }); };
  /* держаться за опору: плавно вниз и вверх вместе с кучей */
  L.hold = dt => { if (L.at !== 'home') return; const y = L.top(core()); if (y < .3) { if (!flying()) L.leave(); return; } seat.y += (y - seat.y) * Math.min(1, dt * (y < seat.y ? 16 : 8)); };
  /* парит кругами: на месте в воздухе не стоит никогда */
  L.soar = (dt, x, y, z, r = 2.4, start) => { if (start !== undefined) { L.phi = start; gull.play('glide'); } if (flying()) return; L.at = 'air'; L.phi += dt * 3.4 / r; const s = Math.sin(L.phi), c = Math.cos(L.phi); gull.perch(seat.set(x + c * r, y + Math.sin(L.phi * 2) * .12, z + s * r)); if (gull.state !== 'glide') gull.play('glide'); gull.root.rotation.y = Math.atan2(-s, c); };
  L.update = dt => {
    const C = core(), p = gull.root.position; if (flying()) { L.hold(dt); return; }
    if (L.at !== 'home' && L.at !== 'rim' || Math.hypot(p.x - seat.x, p.y - seat.y, p.z - seat.z) > .3) { L.home(); return; }   // откуда бы ни пришли — на опору
    L.hold(dt); if (flying()) return; const near = Math.hypot(C.me.x - seat.x, C.me.z - seat.z);
    if (L.at === 'home' && (busy(C) || near < 1.35)) { sound('gull', .5); L.leave(); return; }
    if (L.at === 'rim' && near < 1.2) { L.leave(); return; }
    L.stay -= dt; if (L.stay < 0) { if (L.at === 'home') L.leave(); else if (!busy(C) && L.top(C) >= .3 && Math.hypot(C.me.x - HOME[0], C.me.z - HOME[1]) > 2) L.flyHome(); else L.stay = 4; return; }
    const e = Math.atan2(Math.sin(face(C, seat.x, seat.z) - gull.root.rotation.y), Math.cos(face(C, seat.x, seat.z) - gull.root.rotation.y)); if (Math.abs(e) > .6) gull.root.rotation.y += e * Math.min(1, dt * 3);   // поглядывает на игрока
    L.act -= dt; if (L.act < 0) { L.act = 4 + rnd() * 6; const cry = rnd() < .35; gull.play(cry ? 'squawk' : 'peck'); if (cry) sound('gull', .35); }
  };
  return L;
}
