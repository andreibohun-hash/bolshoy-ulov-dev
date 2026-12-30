/* Правила и физика «Большого улова». Без three.js и без DOM: этот же файл исполняют sim.mjs и test.mjs.
   Тварь — цепочка из трёх точек (хвост, середина, голова), точки — сплюснутые шары: полуширина r, полутолщина v.
   Верле с позиционными связями (PBD), сетка соседей, сон. Судно неподвижно, наклоняется тяжесть. */
import { SPECIES, DECK, BINS, PLAY, PHYS, SHIP } from './cfg.js';

export const ST = { SEA: 0, DECK: 1, HAND: 2, FLY: 3, BIN: 4, GONE: 5, NET: 6 };
export const DT = PHYS.DT;
export function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, mix = (a, b, k) => a + (b - a) * k, smooth = k => k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k), PI = Math.PI;
const wrap = a => { while (a > PI) a -= PI * 2; while (a < -PI) a += PI * 2; return a; };

/* Капсулы великана в позе покоя (сняты с giant.capsules) — для сима и до загрузки модели: [ax, ay, az, bx, by, bz, r] */
export const GIANT_CAPS = [[-0.16,0.52,-1.75,-0.1,0.46,-2.2,0.53],[0.16,0.52,-1.75,0.1,0.46,-2.2,0.53],[-0.26,0.52,-1.18,0.26,0.52,-1.18,0.43],[-0.48,0.16,-0.13,-0.83,0.39,0.69,0.18],[-0.83,0.39,0.69,-1.27,0.12,1.23,0.12],[-1.27,0.12,1.23,-1.86,0.04,0.98,0.07],[0.44,0.22,-0.14,0.57,0.68,0.62,0.18],[0.57,0.68,0.62,0.82,0.13,1.03,0.12],[0.82,0.13,1.03,1.1,0.04,0.67,0.07],[-1.07,0.29,-0.74,-1.7,0.75,-0.08,0.21],[-1.7,0.75,-0.08,-1.92,0.24,0.55,0.15],[-1.92,0.24,0.55,-1.41,0.05,0.6,0.08],[1.03,0.16,-0.8,1.85,0.34,-0.49,0.18],[1.85,0.34,-0.49,2.31,0.15,0.02,0.13],[2.31,0.15,0.02,1.8,0.04,0.18,0.07],[-1.11,0.16,-1.32,-1.85,0.41,-1.05,0.18],[-1.85,0.41,-1.05,-2.42,0.12,-0.84,0.12],[-2.42,0.12,-0.84,-2.23,0.04,-0.39,0.07],[1.24,0.32,-1.41,2.16,0.8,-1.42,0.22],[2.16,0.8,-1.42,2.79,0.24,-1.29,0.15],[2.79,0.24,-1.29,2.45,0.05,-0.83,0.08],[-0.98,0.18,-2.15,-1.48,0.65,-2.49,0.17],[-1.48,0.65,-2.49,-1.68,0.24,-2.87,0.12],[-1.68,0.24,-2.87,-1.27,0.04,-2.9,0.07],[0.95,0.15,-2.21,1.63,0.35,-2.58,0.17],[1.63,0.35,-2.58,2.04,0.15,-3.01,0.12],[2.04,0.15,-3.01,1.76,0.04,-3,0.07]].map(v => ({ a: v.slice(0, 3), b: v.slice(3, 6), r: v[6] }));
const STEP = .66;   // через что герой перешагивает, м

export function createCore(L, { saved = null, giant = true } = {}) {
  const rnd = mulberry32(L.seed * 7919 + 13), P = PHYS;
  /* ───────── кто в сети ───────── */
  const ids = SPECIES.map(s => s.id), list = [];
  for (const net of L.nets || [L.n]) { const a = []; for (const k in net) for (let j = 0; j < net[k]; j++) a.push(ids.indexOf(k)); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } list.push(...a); }
  const n = list.length, N3 = n * 3;
  const cuts = []; { let a = 0; L.hauls.forEach((h, k) => { a += h; cuts.push(k === L.hauls.length - 1 ? n : Math.round(a * n)); }); }
  const sp = new Uint8Array(list), st = new Uint8Array(n), haul = new Uint8Array(n), bin = new Int8Array(n).fill(-1), awake = new Uint8Array(n);
  const p = new Float32Array(n * 9), q = new Float32Array(n * 9), side = new Float32Array(n), sideV = new Float32Array(n), flop = new Float32Array(n), flopAt = new Float32Array(n), puff = new Float32Array(n), seed = new Float32Array(n), still = new Float32Array(n), lean = new Float32Array(n);
  const R = new Float32Array(N3), Vv = new Float32Array(N3), D01 = new Float32Array(n), D12 = new Float32Array(n), D02 = new Float32Array(n), stiff = new Float32Array(n), im = new Float32Array(n), hit = new Uint8Array(N3), wet = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const s = SPECIES[sp[i]], f = .92 + rnd() * .16; seed[i] = rnd(); lean[i] = (rnd() - .5) * .5; for (let h = 0; h < cuts.length; h++) if (i < cuts[h]) { haul[i] = h; break; }
    for (let k = 0; k < 3; k++) { R[i * 3 + k] = s.r[k]; Vv[i * 3 + k] = Math.min(s.v, s.r[k] * 1.05); }
    D01[i] = (s.at[1] - s.at[0]) * s.len; D12[i] = (s.at[2] - s.at[1]) * s.len; D02[i] = (s.at[2] - s.at[0]) * s.len; stiff[i] = s.stiff; im[i] = 1 / (.35 + s.len * s.r[1] * s.v * 90); flopAt[i] = rnd() * 6;
  }

  const C = {
    L, n, sp, st, p, side, flop, puff, bin, seed, haul, awake, len: i => SPECIES[sp[i]].len,
    time: 0, tick: 0, ev: [], motion: { roll: 0, pitch: 0, heave: 0, storm: L.storm, wave: 0, side: 1 }, flood: 0, floodDir: 1, slick: 0, calm: 0, excite: 0,
    caps: giant ? GIANT_CAPS : [], net: { on: false, x: 0, y: 5, z: 0, R: 1.6, haul: -1 },
    me: { x: 0, z: 6.1, y: 0, v: 0, vx: 0, vz: 0, yaw: 0, pitch: -.3, walked: 0, deep: 0 }, held: [], hauls: cuts.length, landed: 0, done: 0, trips: 0, carry: false, won: false, stats: { taken: 0, wrong: 0 },
    bins: BINS.map((b, k) => { const s = (L.bins[k] || []).map(id => ids.indexOf(id)); let need = 0; for (const x of s) need += L.n[ids[x]] || 0; return { ...b, sp: s, need, got: 0, coming: 0, full: false, open: s.length > 0 }; }),
  };
  const binOf = new Int8Array(SPECIES.length).fill(-1); C.bins.forEach(b => b.sp.forEach(s => { binOf[s] = b.k; })); C.binOf = s => binOf[s];
  /* места в руках: свои + открытые за рекламу + за полные баки, но не больше доли баков */
  C.rv = 0; const rvMax = () => Math.max(0, Math.min(PLAY.SLOTS_RV, PLAY.SLOTS_MAX - PLAY.SLOTS)), share = () => Math.max(0, PLAY.SLOTS_MAX - PLAY.SLOTS - rvMax()), earned = () => Math.min(share(), C.bins.reduce((a, b) => a + (b.full ? 1 : 0), 0));
  C.slots = () => Math.min(PLAY.SLOTS_MAX, PLAY.SLOTS + C.rv + earned()); C.rvLeft = () => Math.max(0, rvMax() - C.rv); C.moreByBin = () => earned() < share(); C.addRv = () => C.rvLeft() > 0 && (C.rv++, true);
  C.left = () => { let a = 0; for (let i = 0; i < n; i++) if (st[i] === ST.DECK) a++; return a; };
  const ev = (k, o) => { const e = o || {}; e.k = k; C.ev.push(e); return e; };

  /* ───────── сетка соседей ───────── */
  const CELL = P.CELL, GX0 = -DECK.X - 1.4, GZ0 = DECK.Z0 - 1.6, GW = Math.ceil((DECK.X * 2 + 2.8) / CELL), GH = Math.ceil((DECK.Z1 - DECK.Z0 + 3.2) / CELL), head = new Int32Array(GW * GH + 1), items = new Int32Array(N3), cellOf = new Int32Array(N3), act = new Int32Array(n);
  const cell = (x, z) => clamp((x - GX0) / CELL | 0, 0, GW - 1) + clamp((z - GZ0) / CELL | 0, 0, GH - 1) * GW;
  function buildGrid() {
    head.fill(0); let m = 0; for (let i = 0; i < n; i++) if (st[i] === ST.DECK || st[i] === ST.NET) for (let k = 0; k < 3; k++) { const a = i * 3 + k, c = cell(p[a * 3], p[a * 3 + 2]); cellOf[a] = c; head[c + 1]++; m++; } else cellOf[i * 3] = -1;
    for (let c = 0; c < GW * GH; c++) head[c + 1] += head[c]; for (let i = n - 1; i >= 0; i--) if (cellOf[i * 3] >= 0) for (let k = 2; k >= 0; k--) { const a = i * 3 + k; items[--head[cellOf[a] + 1]] = a; }
    /* после раскладки head[c+1] указывает на начало ячейки c */
  }
  const cellFrom = c => head[c + 1], cellTo = c => c + 2 <= GW * GH ? head[c + 2] : m3;
  let m3 = 0;
  /* перебор точек рядом: fn(точка a) */
  C.near = (x, z, r, fn) => { if (!gridOk) { grid(); } const x0 = clamp((x - r - GX0) / CELL | 0, 0, GW - 1), x1 = clamp((x + r - GX0) / CELL | 0, 0, GW - 1), z0 = clamp((z - r - GZ0) / CELL | 0, 0, GH - 1), z1 = clamp((z + r - GZ0) / CELL | 0, 0, GH - 1); for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) { const c = i + j * GW; for (let u = cellFrom(c), e = cellTo(c); u < e; u++) fn(items[u]); } };
  let gridOk = false; const grid = () => { m3 = 0; for (let i = 0; i < n; i++) if (st[i] === ST.DECK || st[i] === ST.NET) m3 += 3; buildGrid(); gridOk = true; };

  const wake = i => { awake[i] = 1; still[i] = 0; };
  C.wakeNear = (x, z, r) => C.near(x, z, r, a => { const i = a / 3 | 0; if (st[i] === ST.DECK) wake(i); });
  C.wakeAll = () => { for (let i = 0; i < n; i++) if (st[i] === ST.DECK) wake(i); };

  /* ───────── шаг физики ───────── */
  let pa = new Int32Array(1 << 15), pb = new Int32Array(1 << 15), np = 0; const WAKE = .010;
  function physics(h) {
    const M = C.motion, sr = Math.sin(M.roll), cr = Math.cos(M.roll), sp0 = Math.sin(M.pitch), hh = h * h, gx = P.G * sr * hh, gz = P.G * sp0 * hh, gy = -P.G * cr * hh, mu = mix(P.MU, P.MU_WET, Math.max(C.flood, C.slick));
    if (Math.hypot(sr, sp0) > mu * .92) C.wakeAll();
    const lazyNet = C.net.on && (netTick++ % 3) !== 0; let na = 0; const vm = P.VMAX * h;
    for (let i = 0; i < n; i++) {
      if (!awake[i] || (st[i] !== ST.DECK && (st[i] !== ST.NET || lazyNet))) continue; act[na++] = i;
      for (let o = i * 9, e = o + 9, a = i * 3; o < e; o += 3, a++) {
        let vx = (p[o] - q[o]) * P.DAMP, vy = (p[o + 1] - q[o + 1]) * P.DAMP, vz = (p[o + 2] - q[o + 2]) * P.DAMP; hit[a] = 0;
        if (C.flood > .02 && p[o + 1] < C.flood * .55 + .1) { const k = C.flood * .05; vx += (C.floodDir * 3.4 * C.flood * h - vx) * k; vy += .0006 * C.flood; }
        const l = vx * vx + vy * vy + vz * vz; if (l > vm * vm) { const k = vm / Math.sqrt(l); vx *= k; vy *= k; vz *= k; }
        q[o] = p[o]; q[o + 1] = p[o + 1]; q[o + 2] = p[o + 2]; p[o] += vx + gx; p[o + 1] += vy + gy; p[o + 2] += vz + gz;
      }
    }
    C.active = na; if (!na) return; grid();
    /* пары */
    np = 0; for (let u = 0; u < na; u++) {
      const i = act[u]; for (let k = 0; k < 3; k++) {
        const a = i * 3 + k, o = a * 3, x = p[o], y = p[o + 1], z = p[o + 2], ra = R[a], va = Vv[a], cx = clamp((x - GX0) / CELL | 0, 0, GW - 1), cz = clamp((z - GZ0) / CELL | 0, 0, GH - 1);
        for (let zz = cz > 0 ? cz - 1 : 0, z1 = cz < GH - 1 ? cz + 1 : cz; zz <= z1; zz++) for (let xx = cx > 0 ? cx - 1 : 0, x1 = cx < GW - 1 ? cx + 1 : cx; xx <= x1; xx++) {
          const c = xx + zz * GW; for (let w = cellFrom(c), e = cellTo(c); w < e; w++) {
            const b = items[w], j = b / 3 | 0; if (j === i || (awake[j] && j < i)) continue; const f = b * 3, H = (ra + R[b]) * 1.08, dx = p[f] - x; if (dx > H || dx < -H) continue; const dz = p[f + 2] - z; if (dx * dx + dz * dz > H * H) continue; const dy = p[f + 1] - y, W = (va + Vv[b]) * 1.25; if (dy > W || dy < -W) continue;
            if (np >= pa.length) { const A = new Int32Array(pa.length * 2), B = new Int32Array(pa.length * 2); A.set(pa); B.set(pb); pa = A; pb = B; } pa[np] = a; pb[np++] = b;
          }
        }
      }
    }
    C.pairs = np; const me = C.me, caps = C.caps, N = C.net;
    const IT = na > 420 ? P.ITER - 1 : P.ITER; for (let it = 0; it < IT; it++) {
      for (let u = 0; u < na; u++) {   // цепочка
        const o = act[u] * 9, i = act[u]; link(o, o + 3, D01[i], 1); link(o + 3, o + 6, D12[i], 1); const dx = p[o + 6] - p[o], dy = p[o + 7] - p[o + 1], dz = p[o + 8] - p[o + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-4, m = D02[i], s = stiff[i], need = m * mix(.55, .985, s); if (d < need) { const k = (need - d) / d * .5; p[o] -= dx * k * .5; p[o + 1] -= dy * k * .5; p[o + 2] -= dz * k * .5; p[o + 6] += dx * k * .5; p[o + 7] += dy * k * .5; p[o + 8] += dz * k * .5; }
      }
      for (let w = 0; w < np; w++) {   // тела
        const a = pa[w], b = pb[w], o = a * 3, f = b * 3, i = a / 3 | 0, j = b / 3 | 0, H = R[a] + R[b], W = Vv[a] + Vv[b], dx = p[f] - p[o], dy = p[f + 1] - p[o + 1], dz = p[f + 2] - p[o + 2], iH = 1 / (H * H), iW = 1 / (W * W), s2 = (dx * dx + dz * dz) * iH + dy * dy * iW; if (s2 >= 1) continue;
        const s = Math.sqrt(s2) + 1e-5; let nx = dx * iH / s, ny = dy * iW / s, nz = dz * iH / s; const g2 = nx * nx + ny * ny + nz * nz + 1e-6, wj = awake[j] ? im[j] : 0, wi = im[i]; let l = (1 - s) / g2; const c = l * Math.sqrt(g2); if (c > .045) l *= .045 / c; l *= .8 / (wi + wj);
        if (!wj && c > WAKE && st[j] === ST.DECK) wakeQ.push(j);
        p[o] -= nx * l * wi; p[o + 1] -= ny * l * wi; p[o + 2] -= nz * l * wi; p[f] += nx * l * wj; p[f + 1] += ny * l * wj; p[f + 2] += nz * l * wj; hit[a] = 1; hit[b] = 1;
      }
      for (let u = 0; u < na; u++) {   // палуба, борта, баки, великан, ноги игрока
        const i = act[u], net = st[i] === ST.NET;
        for (let a = i * 3, e = a + 3; a < e; a++) {
          const o = a * 3, r = R[a], v = Vv[a];
          if (net) { const dx = p[o] - N.x, dy = p[o + 1] - N.y, dz = p[o + 2] - N.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz), m = N.R * (dy > 0 ? 1 - .10 * dy / N.R : 1) - r * .55; if (d > m) { const k = (d - m) / d; p[o] -= dx * k; p[o + 1] -= dy * k; p[o + 2] -= dz * k; hit[a] = 1; } continue; }
          if (p[o + 1] < v) { if (it === 0) { const vy = (q[o + 1] - p[o + 1]) / h; if (vy > 2.6 && !(hit[a] & 2)) slap(i, a, vy); } p[o + 1] = v; hit[a] |= 2; }
          if (p[o] < -DECK.X + r * .6) p[o] = -DECK.X + r * .6; else if (p[o] > DECK.X - r * .6) p[o] = DECK.X - r * .6; if (p[o + 2] < DECK.Z0 + r * .6) p[o + 2] = DECK.Z0 + r * .6; else if (p[o + 2] > DECK.Z1 - r * .6) p[o + 2] = DECK.Z1 - r * .6;
          for (let c = 0; c < caps.length; c++) capsule(caps[c], o, r, v, a);
          { const dx = p[o] - me.x, dz = p[o + 2] - me.z, m = PLAY.R + r * .7; if (p[o + 1] < 1.1) { const d2 = dx * dx + dz * dz; if (d2 < m * m) { const d = Math.sqrt(d2) || .01, k = Math.min(.04, (m - d) * .5) / d; p[o] += dx * k; p[o + 2] += dz * k; } } }
        }
      }
    }
    /* трение, сон, поворот вокруг своей оси */
    const fr = mu * P.G * cr * hh;
    for (let u = 0; u < na; u++) {
      const i = act[u], o0 = i * 9; let mv = 0, touch = 0, lat = 0;
      for (let k = 0; k < 3; k++) {
        const a = i * 3 + k, o = o0 + k * 3; if (hit[a]) {
          touch++; let tx = p[o] - q[o], tz = p[o + 2] - q[o + 2]; const l = Math.sqrt(tx * tx + tz * tz), f = hit[a] & 2 ? fr : fr * .8 + l * .10; if (l <= f) { q[o] = p[o]; q[o + 2] = p[o + 2]; } else { const s = f / l; q[o] += tx * s; q[o + 2] += tz * s; }
          const vy = p[o + 1] - q[o + 1]; if (vy > 0) q[o + 1] = p[o + 1] - vy * .12; else q[o + 1] = p[o + 1] - vy * .55;   // мокрый шлепок: без отскока
        }
        const dx = p[o] - q[o], dy = p[o + 1] - q[o + 1], dz = p[o + 2] - q[o + 2], v = dx * dx + dy * dy + dz * dz; if (v > mv) mv = v; if (k === 1) lat = Math.sqrt(dx * dx + dz * dz);
      }
      mv = Math.sqrt(mv) / h; const s = SPECIES[sp[i]];
      if (touch && s.stiff >= .55 && s.len > .9) { const dy = p[o0 + 7] - p[o0 + 1], m = D02[i] * .36, e = Math.abs(dy) - m; if (e > 0) { const f = Math.min(.012, e * .05) * Math.sign(dy); p[o0 + 7] -= f; q[o0 + 7] -= f; p[o0 + 1] += f; q[o0 + 1] += f; } }   // длинные рыбы не стоят свечой: заваливаются
      if (touch) { const T = restSide(i, s), d = wrap(T - side[i]); sideV[i] = 0; side[i] += d * Math.min(1, h * (s.lie === 'ball' ? 3 : 9)); if (s.lie === 'ball') side[i] += lat / s.r[1] * .7; } else { side[i] = wrap(side[i] + sideV[i] * h); }
      if (st[i] === ST.DECK && touch && mv < P.SLEEP_V) { still[i] += h; if (still[i] > P.SLEEP_T && Math.abs(wrap(restSide(i, s) - side[i])) < .06) { awake[i] = 0; for (let o = o0; o < o0 + 9; o++) q[o] = p[o]; } } else still[i] = 0;
    }
    if (wakeQ.length) { for (const j of wakeQ) if (!awake[j]) { wake(j); for (let o = j * 9; o < j * 9 + 9; o++) q[o] = p[o]; } wakeQ.length = 0; }
  }
  const wakeQ = []; let netTick = 0;
  function restSide(i, s) { if (s.lie === 'side') return (seed[i] < .5 ? 1 : -1) * PI / 2 + lean[i] * .6; if (s.feel === 'puffer') { const a = wrap(side[i]); return a > .55 ? 1.1 : a < -.55 ? -1.1 : 0; } if (s.lie === 'ball') return side[i]; return lean[i] * .5; }
  function link(o, f, L0, k) { const dx = p[f] - p[o], dy = p[f + 1] - p[o + 1], dz = p[f + 2] - p[o + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-4, s = (d - L0) / d * .5 * k; p[o] += dx * s; p[o + 1] += dy * s; p[o + 2] += dz * s; p[f] -= dx * s; p[f + 1] -= dy * s; p[f + 2] -= dz * s; }
  function capsule(c, o, r, v, a) {
    const A = c.a, B = c.b, bx = B[0] - A[0], by = B[1] - A[1], bz = B[2] - A[2], x = p[o] - A[0], y = p[o + 1] - A[1], z = p[o + 2] - A[2], t = clamp((x * bx + y * by + z * bz) / (bx * bx + by * by + bz * bz + 1e-6), 0, 1), dx = x - bx * t, dy = y - by * t, dz = z - bz * t, H = c.r + r * .6, W = c.r + v, s2 = (dx * dx + dz * dz) / (H * H) + dy * dy / (W * W); if (s2 >= 1) return;
    const s = Math.sqrt(s2) + 1e-4; let nx = dx / (H * H) / s, ny = dy / (W * W) / s, nz = dz / (H * H) / s; if (s < .12) { ny += 1 / W; } const g2 = nx * nx + ny * ny + nz * nz, l = Math.min((1 - s) / g2, .07 / Math.sqrt(g2)); p[o] += nx * l; p[o + 1] += ny * l; p[o + 2] += nz * l; hit[a] |= 1;
  }
  let slaps = 0; function slap(i, a, v) { if (slaps > 5) return; slaps++; ev('slap', { i, v, x: p[a * 3], y: p[a * 3 + 1], z: p[a * 3 + 2] }); }

  /* ───────── сеть ───────── */
  const DIR = [0, 0, 0]; function put(i, x, y, z, yaw, el = 0) { const s = SPECIES[sp[i]], cx = Math.cos(yaw) * Math.cos(el), cy = Math.sin(el), cz = -Math.sin(yaw) * Math.cos(el); for (let k = 0; k < 3; k++) { const t = s.at[k] * s.len, o = i * 9 + k * 3; p[o] = q[o] = x + cx * t; p[o + 1] = q[o + 1] = y + cy * t; p[o + 2] = q[o + 2] = z + cz * t; } }
  C.place = put;
  /* упаковать подъём h в шар сети с центром (x, y, z); радиус считается по объёму тел */
  C.pack = (h, x, y, z) => {
    let vol = 0; const who = []; for (let i = 0; i < n; i++) if (haul[i] === h && st[i] === ST.SEA) { who.push(i); const s = SPECIES[sp[i]]; vol += s.len * s.r[1] * s.v * 3.1; }
    const N = C.net; N.on = true; N.haul = h; N.x = x; N.y = y; N.z = z; N.R = Math.cbrt(vol / .52 * 3 / (4 * PI)) + .12; const r = mulberry32(L.seed + h * 31 + 5);
    for (const i of who) { const u = Math.cbrt(r()) * N.R * .92, a = r() * PI * 2, c = r() * 2 - 1, w = Math.sqrt(1 - c * c); st[i] = ST.NET; put(i, x + Math.cos(a) * w * u, y + c * u, z + Math.sin(a) * w * u, r() * PI * 2, (r() - .5) * 1.6); side[i] = r() * PI * 2 - PI; wake(i); }
    C.carryNet(x, y, z); return N;
  };
  /* сдвинуть сеть: содержимое едет вместе с ней и чуть запаздывает */
  C.carryNet = (x, y, z) => { const N = C.net, dx = (x - N.x) * .9, dy = (y - N.y) * .97, dz = (z - N.z) * .9; N.x = x; N.y = y; N.z = z; for (let i = 0; i < n; i++) if (st[i] === ST.NET) for (let o = i * 9, e = o + 9; o < e; o += 3) { p[o] += dx; p[o + 1] += dy; p[o + 2] += dz; q[o] += dx; q[o + 1] += dy; q[o + 2] += dz; } };
  C.drop = (power = 1) => {
    const N = C.net, r = mulberry32(L.seed + N.haul + 77); let c = 0; for (let i = 0; i < n; i++) if (st[i] === ST.NET) { c++; st[i] = ST.DECK; wake(i); const o0 = i * 9, x = p[o0 + 3] - N.x, z = p[o0 + 5] - N.z, y = p[o0 + 4] - N.y, a = Math.atan2(z, x) + (r() - .5) * .9, v = (.6 + r() * r() * 9.5) * power, vx = Math.cos(a) * v * .8, vz = Math.sin(a) * v * 1.25, vy = -1.5 - r() * 2 - (y < 0 ? 1 : 0); for (let k = 0; k < 3; k++) { const o = o0 + k * 3, w = (r() - .5) * 1.6; q[o] = p[o] - (vx + w) * DT; q[o + 1] = p[o + 1] - vy * DT; q[o + 2] = p[o + 2] - (vz - w) * DT; } sideV[i] = (r() - .5) * 14; flop[i] = 1; flopAt[i] = C.time + r() * 1.5; }
    N.on = false; C.landed = Math.max(C.landed, N.haul + 1); C.excite = 1; C.slick = 1; gridOk = false; ev('drop', { haul: N.haul, n: c }); return c;
  };
  /* без зрителей: уронить и дать улечься */
  C.baked = null;   // улёгшаяся первая сеть, снятая заранее (tools/bake.mjs): телефону не нужно досчитывать падение
  C.sig = `${L.seed}/${n}/${cuts[0]}`; C.resetVelocity = () => { q.set(p); };
  C.lay = d => { if (!d || d.sig !== C.sig) return false; const a = new Int16Array(un64(d.p).buffer), sd = new Int8Array(un64(d.side).buffer), k = cuts[0]; if (a.length !== k * 9) return false; for (let i = 0; i < k; i++) { st[i] = ST.DECK; side[i] = sd[i] / 40; for (let o = 0; o < 9; o++) p[i * 9 + o] = q[i * 9 + o] = a[i * 9 + o] / 1000; wake(i); flopAt[i] = C.time + seed[i] * 6; } C.net.on = false; C.landed = Math.max(1, C.landed); C.excite = .35; gridOk = false; return true; };
  C.bake = () => { const k = cuts[0], a = new Int16Array(k * 9); for (let o = 0; o < a.length; o++) a[o] = Math.round(p[o] * 1000); return { sig: C.sig, p: b64(new Uint8Array(a.buffer)), side: b64(new Uint8Array(Int8Array.from(side.subarray(0, k), x => Math.round(wrap(x) * 40)).buffer)) }; };
  C.dropNow = (h, sec = 5) => { if (h === 0 && C.lay(C.baked)) return; C.pack(h, 0, 2.7, .1); for (let i = 0; i < 40; i++) physics(DT); C.drop(1.25); const k = Math.round(sec / DT); for (let i = 0; i < k && (i < 60 || C.active > 6); i++) { slaps = 9; C.slick = Math.max(0, C.slick - DT / 1.7); physics(DT); } C.ev.length = 0; };
  C.settle = sec => { for (let i = 0, k = Math.round(sec / DT); i < k; i++) { slaps = 9; physics(DT); } };

  /* ───────── качка и волны ───────── */
  const W = { next: mix(...SHIP.WAVE_EVERY, .35), t: -1, side: -1, power: 1, hitAt: 0, warned: false }; C.waveIn = W;
  C.wave = (s, power = 1) => { if (W.t >= 0) return false; W.t = 0; W.side = s || (rnd() < .5 ? -1 : 1); W.power = power; W.warned = false; W.hit = false; ev('warn', { side: W.side, power }); return true; };
  function sway(h) {
    const M = C.motion, t = C.time, s = M.storm = L.storm * mix(1, .3, C.calm), A = 2 * PI;
    let roll = s * SHIP.ROLL * (Math.sin(A * t / SHIP.T_ROLL) + .32 * Math.sin(A * t / 3.7 + 1)), pitch = s * SHIP.PITCH * (Math.sin(A * t / SHIP.T_PITCH + .7) + .3 * Math.sin(A * t / 3.1)); M.heave = s * SHIP.HEAVE * Math.sin(A * t / SHIP.T_PITCH);
    if (W.t >= 0) {
      W.t += h; const k = W.t / SHIP.WAVE_T; M.side = W.side; M.wave = smooth(k / .30) * (1 - smooth((k - .42) / .34)); // сначала валит навстречу, потом резко от волны
      const to = -smooth(k / .22) * (1 - smooth((k - .24) / .12)) * .35, off = smooth((k - .26) / .14) * (1 - smooth((k - .52) / .48)); roll += (to + off) * -W.side * SHIP.WAVE_ROLL * W.power; M.wave *= Math.min(1.2, W.power);
      if (!W.hit && k > .33) { W.hit = true; C.excite = Math.max(C.excite, .8); C.wakeAll(); ev('wave', { side: W.side, power: W.power }); }
      const f = smooth((k - .30) / .10) * (1 - smooth((k - .55) / .40)) * Math.min(1, W.power); C.flood = f; C.floodDir = -W.side; if (k >= 1) { W.t = -1; M.wave = 0; C.flood = 0; W.next = C.time + mix(...SHIP.WAVE_EVERY, rnd()); }
    } else if (C.auto !== false && C.time > W.next && !C.net.on && C.left() > 25) C.wave(0, L.storm > .5 ? 1 : .75);
    M.roll = roll; M.pitch = pitch; M.flood = C.flood; M.floodDir = C.floodDir;
  }

  /* ───────── возня: кто сейчас трепыхается ───────── */
  /* придавлен ли соседями: таким трепыхаться некуда, иначе они дёргаются сквозь тех, кто сверху */
  const under = i => { const o = i * 9 + 3, y = p[o + 1]; let k = 0; C.near(p[o], p[o + 2], .24, a => { if ((a / 3 | 0) !== i && p[a * 3 + 1] > y + .07 && Math.hypot(p[a * 3] - p[o], p[a * 3 + 2] - p[o + 2]) < .24) k++; }); return k > 0; };
  let fi = 0; function life(h) {
    C.excite = Math.max(.10, C.excite - h * .11);
    for (let i = 0; i < n; i++) { const s = SPECIES[sp[i]]; if (flop[i] > 0) flop[i] = Math.max(0, flop[i] - h * (s.feel === 'octo' || s.feel === 'jelly' ? .8 : 1.5)); if (s.feel === 'puffer') puff[i] += ((st[i] === ST.HAND || C.time < flopAt[i] - 4 + 0 && flop[i] > .3 ? 1 : 0) - puff[i]) * Math.min(1, h * 9); }
    const m = 1 + n / 900; for (let k = 0; k < m; k++) { fi = (fi + 1) % n; const i = fi; if (st[i] !== ST.DECK || C.time < flopAt[i]) continue; const s = SPECIES[sp[i]]; if (s.feel === 'junk' || s.feel === 'glass') { flopAt[i] = 1e9; continue; }
      flopAt[i] = C.time + mix(16 + seed[i] * 24, 1.4 + seed[i] * 2.6, C.excite); const o = i * 9, low = under(i); flop[i] = (.5 + seed[i] * .5) * (low ? .22 : 1); if (low) continue; const dx = p[o + 3] - C.me.x, dz = p[o + 5] - C.me.z, d = dx * dx + dz * dz; if (d < 9) ev('flop', { i, x: p[o + 3], z: p[o + 5], d: Math.sqrt(d) });
      if (rnd() < (d < 30 ? .32 : .12) && s.w < 2) { wake(i); const up = (.35 + rnd() * .75) * (s.feel === 'fish' || s.feel === 'shrimp' ? 1.35 : .5) * DT, a = rnd() * PI * 2, v = (.2 + rnd() * .5) * DT; for (let k3 = 0; k3 < 3; k3++) { const f = o + k3 * 3, w = k3 === 1 ? .3 : 1; q[f] = p[f] - Math.cos(a) * v; q[f + 1] = p[f + 1] - up * w; q[f + 2] = p[f + 2] - Math.sin(a) * v; } } }
  }

  /* ───────── игрок ───────── */
  const me = C.me; me.goal = null; C.input = { x: 0, y: 0 };
  C.dist = (x, z) => Math.hypot(x - me.x, z - me.z);
  C.pos = i => [p[i * 9 + 3], p[i * 9 + 4], p[i * 9 + 5]];
  C.tdist = i => Math.max(0, C.dist(p[i * 9 + 3], p[i * 9 + 5]) - R[i * 3 + 1] * .8);
  /* ближайшая к игроку точка стекла бака */
  C.glass = (b, x = me.x, z = me.z) => b.dir[0] ? [b.at[0] + b.dir[0] * b.d / 2, clamp(z, b.at[1] - b.w / 2 + .5, b.at[1] + b.w / 2 - .5)] : [clamp(x, b.at[0] - b.w / 2 + .3, b.at[0] + b.w / 2 - .3), b.at[1] + b.dir[1] * b.d / 2];
  C.bdist = b => { const g = C.glass(b); return C.dist(g[0], g[1]); };
  C.go = g => { me.goal = g; roadT = 0; if (g) { g.t = 0; g.near = 1e9; g.stuck = 0; } };
  /* дорога в обход великана: поле расстояний от цели по клеткам, дальше — к самой дальней видимой точке пути */
  const RC = .35, RX = Math.ceil(DECK.X * 2 / RC), RZ = Math.ceil((DECK.Z1 - DECK.Z0) / RC), rd = new Float32Array(RX * RZ), rb = new Uint8Array(RX * RZ), wallAt = (x, z, m) => { for (const c of C.caps) { if (c.a[1] + c.r < STEP && c.b[1] + c.r < STEP) continue; const A = c.a, B = c.b, bx = B[0] - A[0], bz = B[2] - A[2], t = clamp(((x - A[0]) * bx + (z - A[2]) * bz) / (bx * bx + bz * bz + 1e-6), 0, 1), dx = x - A[0] - bx * t, dz = z - A[2] - bz * t, r = c.r + m; if (A[1] + (B[1] - A[1]) * t + c.r > STEP && dx * dx + dz * dz < r * r) return true; } return false; };
  const cx = u => -DECK.X + (u + .5) * RC, cz = v => DECK.Z0 + (v + .5) * RC, clear = (x0, z0, x1, z1) => { const d = Math.hypot(x1 - x0, z1 - z0), k = Math.ceil(d / .16); for (let i = 1; i <= k; i++) if (wallAt(mix(x0, x1, i / k), mix(z0, z1, i / k), PLAY.R * .8)) return false; return true; };
  let roadT = 0; const way = [0, 0]; function road(x, z, r) {
    if (!C.caps.length || clear(me.x, me.z, x, z) || C.dist(x, z) < r) { way[0] = x; way[1] = z; return; }
    if ((roadT -= DT) <= 0) {
      roadT = .35; for (let v = 0; v < RZ; v++) for (let u = 0; u < RX; u++) { const o = u + v * RX; rb[o] = wallAt(cx(u), cz(v), PLAY.R * .95) ? 1 : 0; rd[o] = !rb[o] && Math.hypot(cx(u) - x, cz(v) - z) < Math.max(r * .9, .4) ? 0 : 1e6; }
      for (let s = 0; s < 10; s++) { let ch = false; const f = s & 1, g = s & 2; for (let a = 0; a < RZ; a++) for (let b = 0; b < RX; b++) { const v = f ? RZ - 1 - a : a, u = g ? RX - 1 - b : b, o = u + v * RX; if (rb[o]) continue; let m = rd[o]; for (let dv = -1; dv < 2; dv++) for (let du = -1; du < 2; du++) { const uu = u + du, vv = v + dv; if ((!du && !dv) || uu < 0 || vv < 0 || uu >= RX || vv >= RZ) continue; const q2 = rd[uu + vv * RX] + (du && dv ? 1.414 : 1); if (q2 < m) m = q2; } if (m < rd[o] - 1e-4) { rd[o] = m; ch = true; } } if (!ch && s > 3) break; }
    }
    let u = clamp((me.x + DECK.X) / RC | 0, 0, RX - 1), v = clamp((me.z - DECK.Z0) / RC | 0, 0, RZ - 1); way[0] = x; way[1] = z; let far = 0;
    for (let k = 0; k < 14; k++) { let bu = u, bv = v, bd = rb[u + v * RX] ? 1e7 : rd[u + v * RX]; for (let dv = -1; dv < 2; dv++) for (let du = -1; du < 2; du++) { const uu = u + du, vv = v + dv; if (uu < 0 || vv < 0 || uu >= RX || vv >= RZ || rb[uu + vv * RX]) continue; if (rd[uu + vv * RX] < bd) { bd = rd[uu + vv * RX]; bu = uu; bv = vv; } } if (bu === u && bv === v) break; u = bu; v = bv; if (k < 1 || clear(me.x, me.z, cx(u), cz(v))) { way[0] = cx(u); way[1] = cz(v); far++; } else if (far > 1) break; }
  }
  function walk(h) {
    let ix = C.input.x, iy = C.input.y; const g = me.goal; let tx = 0, tz = 0, on = false;
    if (Math.hypot(ix, iy) > .06) { me.goal = null; const s = Math.sin(me.yaw), c = Math.cos(me.yaw); tx = ix * c + iy * s; tz = -ix * s + iy * c; on = true; }
    else if (g) {
      let x, z, r; if (g.kind === 'take') { if (st[g.i] !== ST.DECK) { me.goal = null; ev('lost', { g }); } else { x = p[g.i * 9 + 3]; z = p[g.i * 9 + 5]; r = PLAY.REACH * .8 + R[g.i * 3 + 1] * .8; } } else if (g.kind === 'bin') { const b = C.bins[g.k]; [x, z] = C.glass(b); r = g.close || 2.3; } else { x = g.x; z = g.z; r = .15; }
      if (me.goal) { const d = C.dist(x, z); g.t += h; if (d < g.near - .02 || (me.v > .8 && g.t < 9)) { g.near = Math.min(g.near, d); g.stuck = 0; } else g.stuck += h; if (d <= r || (g.stuck > .7 && d < r + 1.2) || g.stuck > 1.6) { me.goal = null; ev('arrive', { g, d }); } else { road(x, z, r); const e = Math.hypot(way[0] - me.x, way[1] - me.z) || .01, k = Math.min(1, d / .6) / e; tx = (way[0] - me.x) * k; tz = (way[1] - me.z) * k; on = true; } }
    }
    let deep = 0; C.near(me.x, me.z, .55, a => { const o = a * 3; if (Math.hypot(p[o] - me.x, p[o + 2] - me.z) < .62) deep += p[o + 1] + Vv[a]; }); me.deep += (Math.min(1, deep / 2.6) - me.deep) * Math.min(1, h * 6);
    const V = PLAY.WALK * mix(1, .62, me.deep), k = Math.min(1, PLAY.ACC * h / PLAY.WALK * (on ? 1.4 : 2)); me.vx += (tx * V - me.vx) * k; me.vz += (tz * V - me.vz) * k;
    const push = C.flood * C.floodDir * .55; let x = me.x + (me.vx + push) * h, z = me.z + me.vz * h; const ox = me.x, oz = me.z;
    for (const c of C.caps) { if (c.a[1] + c.r < STEP && c.b[1] + c.r < STEP) continue; const A = c.a, B = c.b, bx = B[0] - A[0], bz = B[2] - A[2], t = clamp(((x - A[0]) * bx + (z - A[2]) * bz) / (bx * bx + bz * bz + 1e-6), 0, 1), dx = x - A[0] - bx * t, dz = z - A[2] - bz * t; if (A[1] + (B[1] - A[1]) * t + c.r < STEP) continue; const d = Math.hypot(dx, dz) || .01, m = c.r + PLAY.R; if (d < m) { x += dx / d * (m - d); z += dz / d * (m - d); } }
    me.x = clamp(x, -DECK.X + PLAY.R, DECK.X - PLAY.R); me.z = clamp(z, DECK.Z0 + PLAY.R, DECK.Z1 - PLAY.R); me.v = Math.hypot(me.x - ox, me.z - oz) / h; me.walked += me.v * h;
  }

  /* ───────── правила ───────── */
  C.full = () => C.held.length >= C.slots();
  C.active0 = () => C.held.length ? C.held[C.held.length - 1] : -1;
  C.take = i => {   // 1 — взяли, 0 — далеко, −1 — нет места
    if (st[i] !== ST.DECK) return 0; if (C.full()) { ev('nospace', { i }); return -1; } if (C.tdist(i) > PLAY.REACH + .25) return 0;
    const s = SPECIES[sp[i]], [x, y, z] = C.pos(i); C.wakeNear(x, z, .75); st[i] = ST.HAND; awake[i] = 0; gridOk = false; C.held.push(i); C.carry = true; C.stats.taken++; ev('take', { i, sp: sp[i], x, y, z, w: s.w, n: C.held.length }); if (C.full()) ev('full', {}); return 1;
  };
  C.select = k => { if (k < 0 || k >= C.held.length - 1) return false; const [i] = C.held.splice(k, 1); C.held.push(i); ev('select', { i }); return true; };
  C.fits = k => { const b = C.bins[k]; if (!b || !b.open) return -1; for (let a = C.held.length - 1; a >= 0; a--) if (b.sp.includes(sp[C.held[a]])) return a; return -1; };
  const flies = []; C.flies = flies;
  /* бросок: из точки from в бак k. Подходящую берём сами, иначе летит то, что в руке, и бак его выплёвывает */
  C.throwBin = (k, from) => {
    const b = C.bins[k]; if (!C.held.length) return -1; let a = C.fits(k), ok = a >= 0; if (!ok) a = C.held.length - 1; const [i] = C.held.splice(a, 1), g = C.glass(b), s = SPECIES[sp[i]], u = (seed[i] - .5) * .9; if (C.carry && ok) { C.trips++; C.carry = false; }
    const to = ok ? [b.at[0] + (b.dir[0] ? (seed[i] - .5) * b.d * .3 : u * b.w * .4), b.kind === 'tank' ? 1.28 : b.kind === 'sea' ? .2 : .75, b.at[1] + (b.dir[0] ? 0 : (seed[i] - .5) * b.d * .3)] : [g[0] + b.dir[0] * .1, 1.15, g[1] + b.dir[1] * .1]; if (b.dir[0]) to[2] = clamp(g[1] + u, b.at[1] - b.w / 2 + .5, b.at[1] + b.w / 2 - .5); if (b.kind === 'sea') to[2] -= 1.7;
    const d = Math.hypot(to[0] - from[0], to[2] - from[2]); st[i] = ST.FLY; bin[i] = k; if (ok) b.coming++; flies.push({ i, k, ok, t: 0, d: .34 + d * .035 + s.w * .03, a: from.slice(0, 3), b: to, h: .16 + d * .10, yaw: Math.atan2(-(to[2] - from[2]), to[0] - from[0]), spin: (seed[i] < .5 ? -1 : 1) * (s.w === 2 ? 3 : 7), roll: side[i] }); ev('throw', { i, k, ok, d }); return i;
  };
  /* выронить под ноги (или бросить вперёд) */
  C.toss = (from, dir, v = 3) => { if (!C.held.length) return -1; const i = C.held.pop(); land(i, from[0], from[1], from[2], dir[0] * v, 1.4, dir[1] * v); ev('toss', { i }); return i; };
  function land(i, x, y, z, vx, vy, vz) { st[i] = ST.DECK; bin[i] = -1; put(i, x, y, z, Math.atan2(-vz, vx)); wake(i); gridOk = false; for (let k = 0; k < 3; k++) { const o = i * 9 + k * 3; q[o] = p[o] - vx * DT; q[o + 1] = p[o + 1] - vy * DT; q[o + 2] = p[o + 2] - vz * DT; } sideV[i] = 9; flop[i] = 1; flopAt[i] = C.time + 1 + seed[i]; }
  function fly(h) {
    for (let u = flies.length - 1; u >= 0; u--) {
      const f = flies[u], i = f.i, s = SPECIES[sp[i]]; f.t += h; const k = Math.min(1, f.t / f.d), x = mix(f.a[0], f.b[0], k), z = mix(f.a[2], f.b[2], k), y = mix(f.a[1], f.b[1], k) + f.h * 4 * k * (1 - k), el = Math.atan2(f.b[1] - f.a[1] + f.h * 4 * (1 - 2 * k), Math.hypot(f.b[0] - f.a[0], f.b[2] - f.a[2]) + .2) * .9, yaw = f.yaw + Math.sin(k * PI) * .5 * Math.sign(f.spin), cx = Math.cos(yaw) * Math.cos(el), cy = Math.sin(el), cz = -Math.sin(yaw) * Math.cos(el), bend = Math.sin(f.t * 26 + seed[i] * 6) * .10 * s.len * (1 - s.stiff);
      for (let j = 0; j < 3; j++) { const t = s.at[j] * s.len, o = i * 9 + j * 3, w = j === 1 ? bend : -bend; p[o] = x + cx * t - cz * w; p[o + 1] = y + cy * t + w * .5; p[o + 2] = z + cz * t + cx * w; } side[i] = wrap(f.roll + f.spin * f.t); flop[i] = .8;
      if (k < 1) continue; flies.splice(u, 1); const b = C.bins[f.k];
      if (f.ok) { b.coming--; b.got++; C.done++; st[i] = b.kind === 'tank' ? ST.BIN : ST.GONE; bin[i] = f.k; ev('drop1', { i, sp: sp[i], bin: f.k, x: f.b[0], y: f.b[1], z: f.b[2], w: s.w, got: b.got, need: b.need }); if (b.got >= b.need && !b.full) { const was = C.slots(); b.full = true; ev('binfull', { bin: f.k, plus: C.slots() > was }); } C.calm = C.done / n; check(); }
      else { C.stats.wrong++; ev('wrong', { i, bin: f.k, x: f.b[0], y: f.b[1], z: f.b[2] }); land(i, f.b[0] + b.dir[0] * .3, 1.2, f.b[2] + b.dir[1] * .3, b.dir[0] * 2.6, 1.6, b.dir[1] * 2.6 + (seed[i] - .5)); }
    }
  }
  /* следующая сеть — когда палуба заметно опустела; победа — когда всё разобрано */
  C.netAt = cuts.slice(0, -1).map((rel, k) => Math.ceil(rel - (L.tail !== undefined ? L.tail : k ? Math.max(24, (rel - cuts[k - 1]) * .4) : Math.max(40, rel * .30))));   // на каком счёте поднимут сеть k + 2
  C.wantHaul = false; function check() {
    if (C.done >= n) { if (!C.won) { C.won = true; ev('win', {}); } return; }
    if (C.landed < C.hauls && !C.net.on && !C.wantHaul) { if (C.landed && C.done >= C.netAt[C.landed - 1]) { C.wantHaul = true; ev('haul', { haul: C.landed }); } }
  }
  C.hauled = () => { C.wantHaul = false; };

  /* ───────── шаг ───────── */
  C.step = () => { C.time += DT; C.tick++; slaps = 0; if (C.slick > 0) C.slick = Math.max(0, C.slick - DT / 1.7); gridOk = false; sway(DT); life(DT); walk(DT); fly(DT); physics(DT); };

  /* ───────── сохранение: раскладка по сиду постоянна, храним состояние и точки лежащих ───────── */
  C.save = () => { const s = new Uint8Array(n), a = new Int16Array(n * 9); for (let i = 0; i < n; i++) { s[i] = st[i] === ST.FLY ? (flies.find(f => f.i === i) || {}).ok ? ST.BIN : ST.DECK : st[i] === ST.NET ? ST.SEA : st[i]; } for (let k = 0; k < a.length; k++) a[k] = Math.round(clamp(p[k], -30, 30) * 1000); return { v: 1, n, s: b64(s), p: b64(new Uint8Array(a.buffer)), side: b64(new Uint8Array(Int8Array.from(side, x => Math.round(wrap(x) * 40)).buffer)), held: [...C.held], landed: C.landed, time: Math.round(C.time), trips: C.trips, rv: C.rv, me: [me.x, me.z, me.yaw, me.pitch].map(x => +x.toFixed(3)) }; };
  function restore(d) {
    if (!d || d.v !== 1 || d.n !== n) return false; if (d.me && !d.me.every(Number.isFinite)) return false; const s = un64(d.s), a = new Int16Array(un64(d.p).buffer), sd = new Int8Array(un64(d.side).buffer); if (s.length !== n || a.length !== n * 9) return false;
    st.set(s); for (let k = 0; k < a.length; k++) p[k] = q[k] = a[k] / 1000; C.held = (d.held || []).filter(i => st[i] === ST.HAND); for (let i = 0; i < n; i++) { side[i] = sd[i] / 40; if (st[i] === ST.HAND && !C.held.includes(i)) st[i] = ST.DECK; if (st[i] === ST.BIN || st[i] === ST.GONE) { const b = C.bins[binOf[sp[i]]]; bin[i] = b.k; b.got++; C.done++; } if (st[i] === ST.DECK) wake(i); }
    C.bins.forEach(b => { b.full = b.open && b.got >= b.need; }); C.calm = C.done / n; C.landed = d.landed; C.time = d.time || 0; C.trips = d.trips || 0; C.rv = clamp(d.rv | 0, 0, rvMax()); W.next = C.time + 30; if (d.me) [me.x, me.z, me.yaw, me.pitch] = d.me; C.restored = true; return true;
  }
  if (saved) try { restore(saved); } catch {}
  if (C.restored) check();
  C.physics = physics; return C;
}
const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s); };
const un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
