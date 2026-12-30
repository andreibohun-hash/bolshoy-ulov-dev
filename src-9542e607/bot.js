/* Бот-разборщик для sim.mjs, test.mjs и автопрогона: играет теми же правилами, что и человек, со скоростью человека. */
import { ST, DT } from './core.js'; import { PLAY, SPECIES } from './cfg.js';
export function createBot(C, { grab = .42, toss = .24, smart = 1, react = .25 } = {}) {
  let wait = 0, mode = 'grab', binK = -1; const B = { walked: 0 };
  const near = pred => { let b = -1, bd = 1e9; for (let i = 0; i < C.n; i++) if (C.st[i] === ST.DECK && (!pred || pred(i))) { const d = C.tdist(i) - C.p[i * 9 + 4] * .5; if (d < bd) { bd = d; b = i; } } return b; };
  B.step = () => {
    C.step(); if (C.wantHaul && !C.net.on) { C.hauled(); C.pack(C.landed, 0, 4.6, -.6); C.drop(1); } wait -= DT; if (wait > 0 || C.won) return; const m = C.me;
    if (mode === 'grab') {
      if (C.full() || (C.held.length && !C.left())) { mode = 'throw'; m.goal = null; } else {
        if (m.goal) return; const heldBin = C.held.length && smart ? C.binOf(C.sp[C.held[0]]) : -1; let i = heldBin >= 0 ? near(j => C.binOf(C.sp[j]) === heldBin) : -1; if (i >= 0 && C.tdist(i) > PLAY.REACH + 1.2) i = -1; if (i < 0) i = near(); if (i < 0) { mode = C.held.length ? 'throw' : 'grab'; return; }
        if (C.tdist(i) <= PLAY.REACH) { C.take(i); wait = grab + (SPECIES[C.sp[i]].w === 2 ? .15 : 0); } else C.go({ kind: 'take', i }); return;
      }
    }
    if (!C.held.length) { mode = 'grab'; wait = react; return; } if (m.goal) return; binK = C.binOf(C.sp[C.held[C.held.length - 1]]); const b = C.bins[binK];
    if (C.bdist(b) <= PLAY.THROW) { C.throwBin(binK, [m.x, 1.3, m.z]); wait = toss; } else C.go({ kind: 'bin', k: binK, close: PLAY.THROW * .82 });
  };
  return B;
}
