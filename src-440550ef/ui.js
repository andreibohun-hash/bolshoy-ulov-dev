/* Интерфейс: эмаль, латунь, крашеная сталь. Правил игры не знает: наверх уходят колбэки cb, вниз приходят готовые числа.
   Всё внутри рисуется в логических пикселях: сцена UI масштабируется целиком (S.k), поэтому на любом экране она около 760–850 × 390–450. Снаружи координаты — обычные px внутри #app. */
import { SPECIES, LEVELS } from './cfg.js';

const BASE = new URL('../assets/', import.meta.url).href, UI = BASE + 'ui/';
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, SLOTS = 10, AIM = 8;
const el = (cls, parent, html, tag = 'div') => { const e = document.createElement(tag); e.className = cls; if (html !== undefined) e.innerHTML = html; if (parent) parent.append(e); return e; };
const num = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
const clock = s => { s = Math.max(0, Math.round(s)); const h = s / 3600 | 0, m = (s / 60 | 0) % 60, z = v => String(v).padStart(2, '0'); return h ? h + ':' + z(m) + ':' + z(s % 60) : m + ':' + z(s % 60); };
const art = (n, cls = '') => `<img class="u-art ${cls}" src="${UI}${n}.webp" alt="" draggable="false">`;

/* ───────── глифы ───────── */
const G = {
  pause: '<rect x="6" y="4" width="4.4" height="16" rx="1.4"/><rect x="13.6" y="4" width="4.4" height="16" rx="1.4"/>',
  play: '<path d="M7 4.4c0-1 1.1-1.6 2-1.1l11 7.4c.8.6.8 1.9 0 2.5l-11 7.5c-.9.5-2-.1-2-1.1z"/>',
  ff: '<path d="M2.6 5.6c0-1 1-1.5 1.8-1l7.6 5.6V5.6c0-1 1-1.5 1.8-1l8.2 6.2c.7.6.7 1.7 0 2.3l-8.2 6.2c-.8.6-1.8 0-1.8-1v-4.5l-7.6 5.5c-.8.6-1.8 0-1.8-1z"/>',
  back: '<path d="M14.6 4.2a1.7 1.7 0 0 1 0 2.5L9.4 12l5.2 5.3a1.7 1.7 0 0 1-2.4 2.5l-6.5-6.6a1.7 1.7 0 0 1 0-2.4l6.5-6.6a1.7 1.7 0 0 1 2.4 0z"/>',
  again: '<path d="M12 4a8 8 0 1 0 7.7 10.2 1.5 1.5 0 0 0-2.9-.9A5 5 0 1 1 12 7c1.2 0 2.3.4 3.2 1.1l-1.4 1.4c-.7.7-.2 1.9.8 1.9h4.5c.6 0 1.1-.5 1.1-1.1V5.800c0-1-1.200-1.500-1.900-.8l-1 1A8 8 0 0 0 12 4z"/>',
  next: '<path d="M4 10.300h9V6.600c0-1.100 1.300-1.700 2.200-.9l6 5.400c.6.500.6 1.400 0 1.900l-6 5.400c-.9.800-2.200.2-2.200-.9v-3.800H4c-.8 0-1.500-.7-1.500-1.500v-.4c0-.8.7-1.500 1.500-1.500z"/>',
  check: '<path d="M9.700 18.700 3.900 13a1.700 1.700 0 0 1 2.400-2.400l3.500 3.500 8-8.300a1.700 1.700 0 0 1 2.500 2.400L12.100 18.700a1.700 1.700 0 0 1-2.400 0z"/>',
  help: '<path d="M8.300 9.200a1.600 1.600 0 0 1-3.200-.3C5.300 5.400 8.300 3 12 3s6.800 2.300 6.800 5.700c0 2.800-1.800 4-3.200 5-1.200.8-1.900 1.300-1.900 2.200a1.700 1.700 0 0 1-3.400 0c0-2.700 1.800-3.900 3.300-4.900 1.100-.7 1.800-1.200 1.800-2.200 0-1.500-1.500-2.500-3.400-2.500-2 0-3.500 1.200-3.700 2.900z"/><circle cx="12" cy="20.200" r="1.900"/>',
};
G.ad = '<path d="M4.500 4h15A2.500 2.500 0 0 1 22 6.500v11a2.500 2.500 0 0 1-2.500 2.500h-15A2.500 2.500 0 0 1 2 17.500v-11A2.500 2.500 0 0 1 4.500 4zm5 4.100v7.800c0 .7.800 1.100 1.400.8l6-3.900c.500-.4.500-1.200 0-1.500l-6-4c-.6-.4-1.400.1-1.400.8z" fill-rule="evenodd"/>';
const glyph = (n, cls = '') => `<svg class="u-g ${cls}" viewBox="0 0 24 24" aria-hidden="true">${G[n]}</svg>`;

/* ───────── картинки видов: значок из assets/critters/icon, пока его нет — силуэт цветом вида ───────── */
const F = (c, body, tail, more = '') => `<path fill="${c}" d="${body}${tail}"/>${more}<circle cx="80" cy="28" r="3.400" fill="#fff6e2"/><circle cx="81" cy="28" r="1.800" fill="#10202b"/>`;
const legs = (c, xs, y0, y1) => xs.map((x, i) => `<path d="M50 ${y0}Q${x} ${y0 + 4} ${x} ${y1 - (i % 2) * 4}" fill="none" stroke="${c}" stroke-width="5.500" stroke-linecap="round"/>`).join('');
const SIL = {
  mackerel: F('#4aa3b8', 'M8 32Q46 12 92 32Q46 50 8 32z', 'M20 32 2 18 8 32 2 46z'), seabass: F('#d5452f', 'M12 34Q42 4 92 34Q56 60 12 34z', 'M22 34 4 18 9 34 4 50zM34 20 44 4 70 14z'),
  mahi: F('#3f9fd0', 'M10 34Q60 2 92 26Q92 44 70 44Q40 46 10 34z', 'M20 33 2 14 8 33 2 52zM28 26Q56 0 82 16z'), tuna: F('#39628c', 'M8 32Q48 6 94 32Q48 56 8 32z', 'M18 32 2 10 9 32 2 54zM46 14 54 2 60 14z'),
  puffer: F('#e9b730', 'M20 32a34 26 0 1 0 68 0a34 26 0 1 0-68 0z', 'M24 32 6 20 10 32 6 44zM40 8 44 0 50 6zM62 6 68 0 70 9zM40 56 46 64 52 58zM62 58 70 64 72 54z'), flounder: F('#a98a58', 'M14 32Q50-4 88 32Q50 66 14 32z', 'M24 32 4 20 9 32 4 44z'),
  ray: F('#c99a5a', 'M34 32Q56-10 74 12 94 24 92 32 94 40 74 52 56 74 34 32z', 'M40 29 2 31 2 33 40 35z'), octopus: legs('#c44a4a', [14, 30, 44, 58, 72, 88], 34, 60) + '<circle cx="50" cy="24" r="20" fill="#c44a4a"/><circle cx="43" cy="26" r="4" fill="#fff6e2"/><circle cx="58" cy="26" r="4" fill="#fff6e2"/>',
  squid: '<path fill="#e07a94" d="M4 32 20 12 60 20Q72 32 60 44L20 52z"/>' + [20, 27, 34, 40, 46].map(y => `<path d="M60 ${28 + (y - 32) * .3}Q78 ${y} 96 ${y + (y - 32) * .6}" fill="none" stroke="#e07a94" stroke-width="4" stroke-linecap="round"/>`).join('') + '<circle cx="60" cy="30" r="3.500" fill="#fff6e2"/>',
  crab: '<path d="M30 40 12 54M36 46 24 62M70 40 88 54M64 46 76 62M30 30 14 18M70 30 86 18" stroke="#e8702a" stroke-width="5" stroke-linecap="round"/><ellipse cx="50" cy="36" rx="26" ry="17" fill="#e8702a"/><path d="M14 20a9 9 0 1 1 12-8l-9 3zM86 20a9 9 0 1 0-12-8l9 3z" fill="#e8702a"/><circle cx="43" cy="22" r="3.500" fill="#fff6e2"/><circle cx="57" cy="22" r="3.500" fill="#fff6e2"/>',
  lobster: '<path fill="#2456c8" d="M4 32 14 20 60 22Q74 32 60 42L14 44zM62 26 78 8Q96 6 94 20L82 22 70 30zM62 38 78 56Q96 58 94 44L82 42 70 34z"/>', shrimp: '<path d="M18 50Q10 14 48 14 78 14 84 34" fill="none" stroke="#f0936b" stroke-width="15" stroke-linecap="round"/><path d="M84 32 98 14M84 34 98 26" stroke="#f0936b" stroke-width="2.500"/><circle cx="82" cy="30" r="3" fill="#10202b"/>',
  star: '<path fill="#8a3aa0" stroke="#8a3aa0" stroke-width="7" stroke-linejoin="round" d="M50 6 58 24 78 26 63 39 68 58 50 48 32 58 37 39 22 26 42 24z"/>', jelly: '<path fill="#ee6fa8" d="M22 32Q24 4 50 4 76 4 78 32 64 26 50 32 36 26 22 32z"/><path d="M34 32Q28 46 36 60M50 34Q44 48 52 62M66 32Q60 46 68 60" fill="none" stroke="#ee6fa8" stroke-width="4" stroke-linecap="round"/>',
  moray: '<path d="M8 44Q26 10 46 34 66 56 86 28" fill="none" stroke="#a8862c" stroke-width="13" stroke-linecap="round"/><circle cx="85" cy="26" r="2.800" fill="#fff6e2"/>', hammer: '<path fill="#5c7ea6" d="M14 32Q50 14 82 28L82 12 92 10 92 54 82 52 82 36Q50 50 14 32zM16 32 2 12 8 32 4 46zM44 20 52 2 60 18z"/>',
  sword: F('#3e5c93', 'M8 32Q42 12 74 27L100 31 74 36Q42 50 8 32z', 'M18 32 2 12 8 32 2 52zM44 18 52 0 58 20z').replace(/80/g, '70').replace(/81/g, '71'), turtle: '<path fill="#5f8f45" d="M76 24Q96 20 96 32 96 42 76 40zM30 18 18 4 40 10zM30 46 18 60 40 54zM60 12 74 2 70 16zM60 52 74 62 70 48z"/><ellipse cx="48" cy="32" rx="32" ry="22" fill="#7d9a3a"/>',
  angler: F('#6b3a2c', 'M16 36Q40 6 78 16 96 28 88 44 60 62 16 36z', 'M24 36 6 22 10 36 6 50z', '<path d="M66 14Q72-2 90 6" fill="none" stroke="#6b3a2c" stroke-width="3"/><circle cx="91" cy="7" r="5" fill="#ffe27a"/>'), boot: '<path fill="#d2602a" d="M28 4H56V34Q88 34 88 52V60H28z"/>',
  bottle: '<path fill="#4f9c7a" d="M4 20H56Q68 26 78 26H96V38H78Q68 38 56 44H4z"/>', tire: '<circle cx="50" cy="32" r="22" fill="none" stroke="#3b4148" stroke-width="17"/>',
};
const lost = new Set(), drawing = id => `<svg class="u-pic" viewBox="0 0 100 64" aria-hidden="true">${SIL[id] || SIL.mackerel}</svg>`;
const pic = id => id ? lost.has(id) ? drawing(id) : `<img class="u-pic" src="${BASE}critters/icon/${id}.webp" data-id="${id}" alt="" draggable="false">` : '';

export function createUI(root, cb) {
  const call = (n, ...a) => cb[n] && cb[n](...a), snd = n => call('onSound', n), calm = matchMedia('(prefers-reduced-motion: reduce)');
  const S = { W: 844, H: 390, k: 1, w: 844, h: 390, in: [0, 0, 0, 0], screen: '', from: 'title', hud: 1, lefty: false, muted: false, sens: 1, slots: [], open: 4, active: -1, prog: null, level: { index: 0, name: '', total: 0 } };
  const probe = el('u-probe', root), U = el('u', root); probe.innerHTML = '<i></i><i></i>';
  root.addEventListener('error', e => { const t = e.target; if (t.tagName !== 'IMG') return; if (t.dataset.id) { lost.add(t.dataset.id); const s = document.createElement('template'); s.innerHTML = drawing(t.dataset.id); t.replaceWith(s.content); } else t.style.display = 'none'; }, true);
  /* движение только через transform; при «меньше движения» — без полётов */
  const anim = (e, frames, ms, o = {}) => calm.matches && !o.keep ? null : e.animate(frames, { duration: ms, easing: 'cubic-bezier(.2,.8,.3,1)', ...o });

  /* ═════════ экран игры ═════════ */
  const hud = el('u-hud', U);
  const pauseB = el('u-round u-pause', hud, glyph('pause'));
  const count = el('u-count', hud, '<div class="u-num"><b>0</b><i>/ 0</i></div><div class="u-bar"><i></i></div><div class="u-nets"></div>'), cN = count.querySelector('b'), cT = count.querySelector('.u-num i'), cB = count.querySelector('.u-bar i');
  const tag = el('u-tag', hud, art('net') + '<span>Ещё сеть!</span>');
  const tip = el('u-tip', hud), row = el('u-row', hud), tray = el('u-tray', row), slotE = [];
  for (let i = 0; i < SLOTS; i++) { const s = el('u-slot', row); s.innerHTML = '<div class="w"><div class="p"></div></div>'; slotE.push({ e: s, w: s.firstChild, p: s.querySelector('.p'), key: '', id: null, x: 0, s: 0 }); }
  /* места за рекламу: каждая карточка открывает одно */
  const rvE = Array.from({ length: 4 }, () => { const e = el('u-rv', row, `<div class="w">${glyph('ad')}<b>+1</b></div>`); return { e, x: 0 }; }); S.rv = 0;
  /* следующее место в руках: чей бак ближе всех к полному и сколько осталось */
  const nxt = el('u-next', row, '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="21"/><circle class="v" cx="24" cy="24" r="21" pathLength="100"/></svg><div class="p"></div><b>+1</b>'), nxP = nxt.querySelector('.p'), nxV = nxt.querySelector('.v');
  const act = el('u-act', hud, `<div class="f"><div class="sea"></div>${art('tank', 'tank')}<div class="p"></div>${art('boots', 'boots')}${art('grab', 'grab')}${art('throw', 'throw')}</div><div class="r"></div><span class="lb"></span>`), actL = act.querySelector('.lb'), actP = act.querySelector('.p'); act.dataset.m = 'none';
  const aim = el('u-aim', hud, '<i></i><b></b>'); const ptrs = el('u-ptrs', hud), ptrE = [];
  const ghost = el('u-ghost', hud, '<i></i><i></i><i></i><i></i><b></b>'), stick = el('u-stick', hud, '<i></i>'), knob = stick.firstChild;
  const hand = el('u-hand', U, `<div class="path"></div><div class="mv"><div class="ring"></div>${art('point')}</div>`);

  /* ═════════ экраны ═════════ */
  const scr = {}, mk = (n, html) => scr[n] = el('u-scr u-' + n, U, html), btn = (id, cls, html) => `<button type="button" class="u-btn ${cls}" data-b="${id}">${html}</button>`;
  const stat = (ic, id) => `<div class="u-stat">${art(ic)}<b data-v="${id}">0</b></div>`;
  mk('title', `<div class="logo">${art('logo')}</div><div class="press"><div class="ring"></div>${art('point')}<span>Нажми</span></div>
    <div class="side">${btn('levels', 'steel', art('compass') + '<span>Рейсы</span>')}${btn('unlock', 'dash', '<span>Открыть все рейсы</span>')}${btn('reset', 'text', '<span>Сбросить прогресс</span>')}</div>`);
  mk('pause', `<div class="u-panel"><header><h2></h2><p class="cnt"></p></header>
    <div class="cols"><div class="go">${btn('resume', 'main', glyph('play') + '<span>Продолжить</span>')}<div class="two">${btn('levels', 'steel', art('compass') + '<span>Рейсы</span>')}${btn('how', 'steel', glyph('help') + '<span>Как играть</span>')}</div>${btn('restart', 'steel thin', glyph('again') + '<span>Начать рейс заново</span>')}</div>
    <div class="set"><button type="button" class="u-sw" data-b="mute">${art('horn')}<span>Звук</span><i></i></button>
      <div class="u-sld"><div class="cap">${art('glass')}<span>Скорость осмотра</span></div><div class="tr" data-s="sens"><i></i><b></b></div></div>
      <button type="button" class="u-sw" data-b="lefty">${art('throw')}<span>Для левши</span><i></i></button></div></div></div>`);
  mk('levels', `<header>${btn('back', 'round', glyph('back'))}<h2>Рейсы</h2><div class="r">${btn('unlock', 'dash', '<span>Открыть все рейсы</span>')}${btn('reset', 'text', '<span>Сбросить прогресс</span>')}</div></header><div class="cards"></div>`);
  mk('result', `<div class="u-panel"><h2></h2><div class="sum"><div class="big">${art('net')}<b data-v="n">0</b></div>${stat('clock', 'time')}${stat('tank', 'trips')}</div><div class="kinds"></div>
    <div class="row">${btn('again', 'steel', glyph('again') + '<span>Ещё раз</span>')}${btn('next', 'main', '<span>Дальше</span>' + glyph('next'))}</div></div>`);
  const how = el('u-how', U, `<div class="u-panel"><div class="three">
      <figure><div class="v v1">${pic('octopus')}${art('point')}</div><figcaption>Нажми — возьмёшь</figcaption></figure>
      <figure><div class="v v2">${art('tank', 'tank')}<div class="sg">${pic('octopus')}${pic('squid')}</div>${art('throw', 'thr')}<div class="fly">${pic('octopus')}</div></div><figcaption>Неси в бак с такой же картинкой</figcaption></figure>
      <figure><div class="v v3">${art('tank', 'tank')}${art('token', 'tok')}<b class="p1">+1</b><div class="sl"><i></i><i></i><i></i><i class="n">+1</i></div></div><figcaption>Полный бак или реклама — ещё место в руках</figcaption></figure></div>
      ${btn('howok', 'main', glyph('check') + '<span>Понятно</span>')}</div>`);
  const ask = el('u-ask', U, `<div class="u-panel"><p></p><div class="row">${btn('no', 'steel', '<span>Нет</span>')}${btn('yes', 'main', '<span>Да</span>')}</div></div>`); let askF = null;
  const bars = el('u-bars', U, '<i></i><i></i>'), skip = el('u-skip', U, glyph('ff')), toast = el('u-toast', U), fade = el('u-fade', root);
  const $ = (q, r = U) => r.querySelector(q), set = (e, t) => { if (e.textContent !== t) e.textContent = t; };

  /* ═════════ раскладка ═════════ */
  const L = { act: { x: 0, y: 0, r: 56 }, pause: { x: 0, y: 0, r: 24 }, row: { x0: 0, x1: 0, y0: 0 }, next: { x: 0, y: 0, r: 0 } };
  function resize(w, h) {
    w = w || S.W; h = h || S.H; S.W = w; S.H = h; const k = S.k = clamp(Math.min(h / 390, w / 760), .8, 1.6); S.w = w / k; S.h = h / k;
    const [a, b] = probe.children; S.in = [a.offsetHeight / k, b.offsetWidth / k, b.offsetHeight / k, a.offsetWidth / k];
    const s = U.style; s.width = S.w + 'px'; s.height = S.h + 'px'; s.transform = k === 1 ? '' : `scale(${k})`; S.in.forEach((v, i) => s.setProperty('--' + 'trbl'[i], v.toFixed(1) + 'px')); layout();
  }
  function layout() {
    const [t, r, b, l] = S.in, m = S.lefty ? -1 : 1, R = 56, ax = S.w - Math.max(18, r + 4) - R, ay = S.h - Math.max(22, b * .75 + 8) - R;
    L.act = { x: m > 0 ? ax : Math.max(18, l + 4) + R, y: ay, r: R }; L.pause = { x: m > 0 ? Math.max(14, l + 4) + 24 : S.w - Math.max(14, r + 4) - 24, y: Math.max(10, t + 2) + 24, r: 24 };
    ghost.style.transform = `translate(${m > 0 ? Math.max(18, l + 4) + 62 : S.w - Math.max(18, r + 4) - 62}px,${S.h - Math.max(18, b * .75 + 4) - 62}px)`;
    act.style.transform = `translate(${L.act.x - R}px,${L.act.y - R}px)`; pauseB.style.transform = `translate(${L.pause.x - 24}px,${L.pause.y - 24}px)`; U.classList.toggle('lefty', S.lefty); rowLayout();
  }
  /* лоток: только открытые места и один значок «+1» — без ряда замков */
  function rowLayout() {
    const half = Math.min(S.w / 2 - 40, (S.lefty ? S.w / 2 - L.act.x : L.act.x - S.w / 2) - L.act.r - 24), o = S.open, more = o < SLOTS && nx.on, rv = Math.min(S.rv, SLOTS - o, rvE.length), g = o + rv > 7 ? 5 : 7, nz = 44, rz = 44, ex = (more ? nz + 10 : 0) + rv * (rz + g) + (rv ? 4 : 0);
    const size = clamp((half * 2 - ex - 20) / o - g, 34, 56), yb = S.h - Math.max(14, S.in[2] * .7 + 4), tot = o * (size + g) - g + ex; let x = S.w / 2 - tot / 2; L.row = { x0: x - 10, x1: x + tot + 10, y0: yb - size - 14, size };
    tray.style.transform = `translate(${(x - 9).toFixed(1)}px,${(yb - size - 8).toFixed(1)}px)`; tray.style.width = tot + 18 + 'px'; tray.style.height = size + 16 + 'px';
    slotE.forEach((s, i) => { const op = i < o; s.s = op ? size : 0; if (op) { s.x = x + size / 2; s.e.style.transform = `translate(${s.x.toFixed(1)}px,${(yb - size / 2).toFixed(1)}px)`; s.e.style.setProperty('--z', size + 'px'); x += size + g; } else s.x = x + nz / 2; });
    if (rv) x += 4; L.rv = []; rvE.forEach((s, i) => { const op = i < rv; s.e.classList.toggle('on', op); if (!op) return; s.x = x + rz / 2; L.rv.push(s.x); s.e.style.transform = `translate(${s.x.toFixed(1)}px,${(yb - size / 2).toFixed(1)}px)`; x += rz + g; });
    L.next = { x: x + 3 + nz / 2, y: yb - size / 2, r: more ? nz / 2 : 0 }; nxt.style.transform = `translate(${L.next.x.toFixed(1)}px,${L.next.y.toFixed(1)}px)`; nxt.classList.toggle('on', more);
  }
  function setRv(n) { n = clamp(n | 0, 0, rvE.length); if (n === S.rv) return; const was = S.rv; S.rv = n; rowLayout(); if (n > was) rvE.slice(was, n).forEach((s, i) => anim(s.e.firstChild, [{ transform: 'scale(.2)', opacity: 0 }, { transform: 'scale(1.16)', opacity: 1, offset: .6 }, { transform: 'none' }], 380, { delay: i * 90, fill: 'backwards' })); }
  const nx = { on: false, key: '', v: -1 }; function setNext(o) {
    const on = !!o; if (on) { if (o.id !== nx.key) { nx.key = o.id; nxP.innerHTML = pic(o.id); } const v = Math.round(clamp(o.k, 0, 1) * 100); if (v !== nx.v) { if (v > nx.v && nx.v >= 0) anim(nxP, [{ transform: 'scale(1.18)' }, { transform: 'none' }], 200); nx.v = v; nxV.style.strokeDasharray = v + ' 100'; nxV.style.opacity = v ? 1 : 0; } } if (on !== nx.on) { nx.on = on; rowLayout(); }
  }

  /* ═════════ HUD ═════════ */
  let cPrev = -1, cTot = -1;
  function setCount(done, total) {
    if (done === cPrev && total === cTot) return; if (done > cPrev && cPrev >= 0) anim(cN, [{ transform: 'scale(1.16)' }, { transform: 'none' }], 180);
    cPrev = done; if (total !== cTot) { cTot = total; set(cT, '/ ' + num(total)); } set(cN, num(done)); cB.style.transform = `scaleX(${total ? clamp(done / total, 0, 1) : 0})`;
  }
  function setSlots(list, open, active) {
    open = clamp(open, 1, SLOTS); if (open !== S.open) { S.open = open; rowLayout(); } S.active = active; row.classList.toggle('brim', list.length >= open);
    for (let i = 0; i < SLOTS; i++) { const it = list[i], id = it ? it.id : null, s = slotE[i], on = i === active && !!id, key = (i >= open ? 'lock' : id ? 'has' : 'free') + (on ? ' on' : ''); if (s.key !== key) { s.key = key; s.e.className = 'u-slot ' + key; } if (s.id !== id) { s.id = id; s.p.innerHTML = pic(id); } }
  }
  function slotFx(n, kind) {
    if (n < 0 || kind === 'full') { row.classList.remove('full'); void row.offsetWidth; row.classList.add('full'); clearTimeout(row._t); row._t = setTimeout(() => row.classList.remove('full'), 520); anim(row, [0, -7, 6, -4, 2, 0].map(x => ({ transform: `translateX(${x}px)` })), 320, { easing: 'linear' }); return; }
    const s = slotE[n]; if (!s) return;
    if (kind === 'in') anim(s.p, [{ transform: 'translateY(-26px) scale(1.5) rotate(-14deg)' }, { transform: 'translateY(3px) scale(.86) rotate(4deg)', offset: .55 }, { transform: 'none' }], 260);
    else if (kind === 'out') anim(s.w, [{ transform: 'translateY(-10px) scale(1.12)' }, { transform: 'none' }], 200);
    else if (kind === 'deny') anim(s.w, [0, -5, 5, -3, 0].map(x => ({ transform: `translateX(${x}px)` })), 260, { easing: 'linear' });
    else if (kind === 'new') { s.e.classList.add('new'); setTimeout(() => s.e.classList.remove('new'), 1400); anim(s.w, [{ transform: 'scale(.4)' }, { transform: 'scale(1.3)', offset: .5 }, { transform: 'none' }], 420); }
  }
  /* кнопка всегда говорит словом, что сделает. Запретных состояний нет: нечего брать или некуда — ведёт туда, где есть дело */
  const VERB = { take: 'Взять', walk: 'Подойти', throw: { tank: 'Бросить', sea: 'Отпустить', junk: 'Бросить' }, carry: { tank: 'К баку', sea: 'К воротам', junk: 'К бочке' } }, word = (m, kind) => { const v = VERB[m]; return !v ? '' : v[kind || 'tank'] || v; }; let aKey = '';
  function setAction({ mode, id, full, kind }) { const k = mode + '|' + id + '|' + !!full + '|' + kind; if (k === aKey) return; const was = aKey.split('|'); aKey = k; act.dataset.m = mode || 'none'; act.classList.toggle('call', mode === 'carry' && !!full); set(actL, word(mode, kind)); if (String(id) !== was[1]) actP.innerHTML = pic(id); if (mode && mode !== was[0]) anim(actL, [{ transform: 'translateX(-50%) scale(.86)' }, { transform: 'translateX(-50%)' }], 140); }
  let tipS = null; function setTip(t) { t = t || ''; if (t === tipS) return; tipS = t; if (t) set(tip, t); tip.classList.toggle('on', !!t); }
  const setGhost = b => ghost.classList.toggle('on', !!b);
  const netsE = count.querySelector('.u-nets'); let nK = ''; function setNets(list, done) { const k = list.map(v => v.toFixed(3) + (done >= v ? '+' : '')).join(); if (k === nK) return; nK = k; netsE.innerHTML = list.map(v => `<i class="${done >= v ? 'was' : ''}" style="left:${(v * 100).toFixed(1)}%">${art('net')}</i>`).join(''); }
  const press = b => act.classList.toggle('down', !!b);
  let aimS = null; aim.dataset.s = 'none'; function setAim(s) { if (s !== aimS) { aimS = s; aim.dataset.s = s || 'none'; } }
  function pointers(list) {
    for (let i = 0; i < Math.max(list.length, ptrE.length); i++) {
      const p = list[i]; let q = ptrE[i]; if (!p || !p.on) { if (q && q.on) { q.on = false; q.e.classList.remove('on'); } continue; } if (!q) { q = ptrE[i] = { e: el('u-ptr', ptrs, '<div class="b"></div><i></i>'), key: '', on: false, st: '' }; }
      const key = p.ids.join() + '|' + p.id; if (key !== q.key) { q.key = key; const ids = p.id && p.ids.includes(p.id) ? [p.id, ...p.ids.filter(x => x !== p.id)] : p.ids; q.e.firstChild.innerHTML = ids.map((x, j) => `<span class="${j ? 's' : ''}">${pic(x)}</span>`).join(''); q.wd = 46 + (ids.length - 1) * 28 + 10; q.e.style.setProperty('--wd', q.wd + 'px'); }
      const [t, r, b, l] = S.in, c = Math.cos(p.angle), s = Math.sin(p.angle), hw = q.wd / 2 + 16, hh = 30; let x = clamp(p.x / S.k - c * hw * 0, l + 6 + hw, S.w - r - 6 - hw), y = clamp(p.y / S.k, t + 62 + hh, S.h - b - 90 - hh);
      if (Math.abs(x - L.act.x) < L.act.r + hw && y > L.act.y - L.act.r - hh - 6) y = L.act.y - L.act.r - hh - 6; const st = `translate(${x.toFixed(0)}px,${y.toFixed(0)}px)`; if (st !== q.st) { q.st = st; q.e.style.transform = st; } q.x = x; q.y = y; q.k = p.k; q.hw = hw; const an = Math.round(p.angle * 57.3); if (an !== q.an) { q.an = an; const ex = Math.abs(c) > .3 ? Math.sign(c) * (q.wd / 2 + 9) : 0, ey = Math.abs(c) > .3 ? 0 : Math.sign(s) * 31; q.e.lastChild.style.transform = `translate(${ex}px,${ey}px) rotate(${an}deg)`; }
      if (!q.on) { q.on = true; q.e.classList.add('on'); }
    }
  }
  let stOn = false; function setStick(x, y, dx, dy) { if (x === null || x === undefined || dx === null) { if (stOn) { stOn = false; stick.classList.remove('on'); } return; } if (!stOn) { stOn = true; stick.classList.add('on'); } stick.style.transform = `translate(${x / S.k}px,${y / S.k}px)`; knob.style.transform = `translate(${(dx || 0) / S.k}px,${(dy || 0) / S.k}px)`; }
  let hM = '', hD = ''; function setHand(o) { const m = o && o.mode || ''; if (m !== hM) { hM = m; hand.className = 'u-hand ' + m; } if (!m) return; hand.style.transform = `translate(${(o.x / S.k).toFixed(1)}px,${(o.y / S.k).toFixed(1)}px)`; if (m === 'drag') { const d = Math.round((o.x2 - o.x) / S.k) + ',' + Math.round((o.y2 - o.y) / S.k); if (d !== hD) { hD = d; const [a, b] = d.split(','); hand.style.setProperty('--dx', a + 'px'); hand.style.setProperty('--dy', b + 'px'); hand.style.setProperty('--len', Math.hypot(a, b) + 'px'); hand.style.setProperty('--ang', Math.atan2(b, a) + 'rad'); } } }
  /* жетон «+1 место»: появляется над серединой кадра, показывает, чей бак собран, и ложится в новый слот */
  /* plus — дал ли бак место: без него жетон не обещает «+1» и гаснет над баком */
  function binFull(k, ids, plus = true) {
    const s = { x: L.next.x }, y = L.next.y, x0 = S.w / 2, y0 = S.h * .40, t = el('u-token', U, `<div class="ids">${(ids || []).map(pic).join('')}</div><div class="c">${art('token')}${plus ? '<b>+1</b>' : `<b class="ok">${glyph('check')}</b>`}</div>`);
    t.style.transform = `translate(${x0}px,${y0}px)`; const a = t.animate([{ transform: `translate(${x0}px,${y0 + 16}px) scale(.55)` }, { transform: `translate(${x0}px,${y0}px) scale(1.12)`, offset: .2 }, { transform: `translate(${x0}px,${y0}px) scale(1)`, offset: .58 }, plus ? { transform: `translate(${s.x}px,${y}px) scale(.3)` } : { transform: `translate(${x0}px,${y0 - 24}px) scale(.9)`, opacity: 0 }], { duration: 740, easing: 'cubic-bezier(.4,0,.3,1)' }); const end = () => t.remove(); a.onfinish = end; a.oncancel = end; setTimeout(end, 1500);
  }
  let tagT = 0; function haul(n) { tag.classList.add('on'); anim(tag, [{ transform: 'translate(-50%,-70px) rotate(-9deg)' }, { transform: 'translate(-50%,8px) rotate(5deg)', offset: .4 }, { transform: 'translate(-50%,-2px) rotate(-3deg)', offset: .7 }, { transform: 'translate(-50%,0)' }], 620); clearTimeout(tagT); tagT = setTimeout(() => tag.classList.remove('on'), 2400); if (n) setCount(cPrev, n); }
  let toT = 0; function setToast(s) { clearTimeout(toT); if (!s) return toast.classList.remove('on'); toast.textContent = s; toast.classList.add('on'); toT = setTimeout(() => toast.classList.remove('on'), 1800); }
  function setHud(k) { k = clamp(k, 0, 1); if (k === S.hud) return; S.hud = k; hud.style.opacity = k; hud.style.visibility = k ? '' : 'hidden'; }
  const setFade = (k, color) => { if (color) fade.style.background = color; fade.style.opacity = clamp(k, 0, 1); fade.style.visibility = k > 0 ? 'visible' : 'hidden'; };
  const letterbox = k => { bars.style.visibility = k > 0 ? 'visible' : 'hidden'; bars.children[0].style.transform = `translateY(${(clamp(k, 0, 1) - 1) * 101}%)`; bars.children[1].style.transform = `translateY(${(1 - clamp(k, 0, 1)) * 101}%)`; };
  const skipHint = k => { skip.style.opacity = clamp(k, 0, 1); skip.style.visibility = k > 0 ? 'visible' : 'hidden'; };
  let skT = 0, skOn = 0; function skipTap() { if (S.screen !== 'cinema') return; const now = performance.now(); if (skOn && now - skOn > 260) { skOn = 0; clearTimeout(skT); skipHint(0); call('onSkip'); return; } if (skOn) return; skOn = now; skipHint(1); anim(skip, [{ transform: 'translateX(14px)' }, { transform: 'none' }], 220); clearTimeout(skT); skT = setTimeout(() => { skOn = 0; skipHint(0); }, 2800); }

  /* ═════════ экраны: показ и данные ═════════ */
  function screen(n) {
    if (n !== S.screen) { if ((n === 'pause' || n === 'levels' || n === 'title') && n !== S.screen) { if (n === 'levels') S.from = S.screen === 'pause' || S.screen === 'result' ? S.screen : 'title'; } S.screen = n; }
    for (const k in scr) scr[k].classList.toggle('on', k === n); how.classList.remove('on'); ask.classList.remove('on'); U.dataset.s = n; hud.classList.toggle('dim', n !== 'play' && n !== 'cinema'); if (n !== 'play') { press(0); setStick(null); setHand(null); } if (n !== 'cinema') { skOn = 0; skipHint(0); if (bars.style.visibility === 'visible') { bars.classList.add('out'); bars.children[0].style.transform = 'translateY(-101%)'; bars.children[1].style.transform = 'translateY(101%)'; setTimeout(() => { bars.classList.remove('out'); if (S.screen !== 'cinema') letterbox(0); }, 380); } } if (n !== 'cinema' && n !== 'title') setFade(0); if (n === 'pause') pauseInfo(); if (n !== 'result') cancelAnimationFrame(resRAF);
  }
  function pauseInfo() { set($('h2', scr.pause), S.level.name); set($('.cnt', scr.pause), num(Math.max(0, cPrev)) + ' / ' + num(Math.max(0, cTot))); }
  function setLevel(o) { Object.assign(S.level, o); pauseInfo(); }
  const fromSens = k => clamp(Math.log(k / .4) / Math.log(5), 0, 1), toSens = v => +(.4 * Math.pow(5, v)).toFixed(2), sld = $('.tr', scr.pause);
  const paint = () => { sld.style.setProperty('--v', fromSens(S.sens)); $('[data-b=mute]', scr.pause).classList.toggle('on', !S.muted); $('[data-b=lefty]', scr.pause).classList.toggle('on', S.lefty); };
  function setProgress(p) {
    S.prog = p; S.muted = !!p.muted; S.sens = p.sens || 1; if (!!p.lefty !== S.lefty) { S.lefty = !!p.lefty; layout(); } paint();
    U.querySelectorAll('[data-b=unlock]').forEach(b => { b.classList.toggle('on', !!p.unlockAll); set(b.lastChild, p.unlockAll ? 'Все рейсы открыты' : 'Открыть все рейсы'); });
    const cards = $('.cards', scr.levels); cards.innerHTML = p.levels.map((l, i) => { const id = (LEVELS[i] || {}).id, w = l.weather || (LEVELS[i] || {}).weather, pc = Math.floor((l.pct || 0) * 100), full = l.pct >= .9999; return `<button type="button" class="u-card ${w} ${l.open ? '' : 'shut'} ${full ? 'full' : ''} ${i === p.level ? 'cur' : ''}" data-l="${i}"><div class="im"><img src="${UI}map-${id}.webp" alt="" draggable="false"></div><h3>${l.name}</h3><div class="n">${art('net')}<b>${num(l.total)}</b></div><div class="pg" style="--p:${l.pct || 0}"><i></i></div><div class="pc">${full ? glyph('check') : pc ? pc + ' %' : ''}</div>${l.open ? '' : `<div class="lk">${art('lock')}</div>`}</button>`; }).join('');
  }
  let resRAF = 0; function result(o) {
    const q = v => $(`[data-v=${v}]`, scr.result); set($('h2', scr.result), o.name || ''); const n = (LEVELS[o.index] || {}).n || {}; $('.kinds', scr.result).innerHTML = Object.keys(n).map(id => `<div>${pic(id)}<b>${n[id]}</b></div>`).join(''); $('.kinds', scr.result).classList.toggle('many', Object.keys(n).length > 12); $('.kinds', scr.result).style.setProperty('--n', Object.keys(n).length > 12 ? Math.ceil(Object.keys(n).length / 2) : Math.max(1, Object.keys(n).length));
    const nx = $('[data-b=next]', scr.result); set(nx.firstChild, o.last ? 'Рейсы' : 'Дальше'); S.last = !!o.last; const t0 = performance.now(), D = calm.matches ? 1 : 1500; cancelAnimationFrame(resRAF); let tick = 0;
    const f = now => { const k = clamp((now - t0) / D, 0, 1), e = 1 - Math.pow(1 - k, 3); set(q('n'), num(o.total * e)); set(q('time'), clock(o.time * e)); set(q('trips'), num(o.trips * e)); if (k < 1) { if (now - tick > 90) { tick = now; snd('pick'); } resRAF = requestAnimationFrame(f); } else anim(q('n'), [{ transform: 'scale(1.22)' }, { transform: 'none' }], 320); }; f(t0); resRAF = requestAnimationFrame(f);
    if (document.hidden) { set(q('n'), num(o.total)); set(q('time'), clock(o.time)); set(q('trips'), num(o.trips)); }
  }

  /* ═════════ нажатия на экранах (игровой экран касаний не ловит: их ведёт canvas) ═════════ */
  const confirm = (text, f) => { askF = f; set($('p', ask), text); ask.classList.add('on'); }, to = s => cb.onScreen ? cb.onScreen(s) : screen(s);
  const B = {
    resume: () => call('onPause', false), levels: () => to('levels'), back: () => to(S.from), how: () => how.classList.add('on'), howok: () => how.classList.remove('on'),
    restart: () => confirm('Высыпать весь улов обратно на палубу?', () => call('onRestart')), again: () => call('onRestart'), next: () => S.last ? to('levels') : call('onNext'),
    mute: () => { S.muted = !S.muted; paint(); call('onMute', S.muted); }, lefty: () => { S.lefty = !S.lefty; layout(); paint(); call('onLefty', S.lefty); },
    unlock: () => { const v = !(S.prog && S.prog.unlockAll); call('onUnlockAll', v); }, reset: () => confirm('Сбросить весь прогресс?', () => call('onReset')), no: () => ask.classList.remove('on'), yes: () => { ask.classList.remove('on'); const f = askF; askF = null; f && f(); },
  };
  U.addEventListener('click', e => {
    const b = e.target.closest('[data-b],[data-l]'); if (b) { e.stopPropagation(); if (b.dataset.l !== undefined) { if (b.classList.contains('shut')) { snd('denied'); anim(b, [0, -6, 6, -3, 0].map(x => ({ transform: `translateX(${x}px)` })), 260, { easing: 'linear' }); return; } snd('button'); call('onLevel', +b.dataset.l); return; } B[b.dataset.b](); snd('button'); return; }
    if (S.screen === 'title' && !ask.classList.contains('on') && e.target.closest('.u-title')) { snd('button'); call('onStart'); } else if (S.screen === 'cinema') skipTap();
  });
  /* ползунок: считаем вдоль дорожки по её рамке на экране — кадр может быть повёрнут на 90° */
  const slide = e => { const r = sld.getBoundingClientRect(), v = r.height > r.width * 1.5 ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width; S.sens = toSens(clamp((v - .04) / .92, 0, 1)); if (Math.abs(S.sens - 1) < .07) S.sens = 1; paint(); };
  let sl = null; sld.addEventListener('pointerdown', e => { sl = e.pointerId; try { sld.setPointerCapture(sl); } catch {} slide(e); }); sld.addEventListener('pointermove', e => { if (e.pointerId === sl) slide(e); }); for (const t of ['pointerup', 'pointercancel']) sld.addEventListener(t, e => { if (e.pointerId === sl) { sl = null; call('onSens', S.sens); snd('button'); } });
  /* большая кнопка проминается под пальцем сама, касание при этом целиком остаётся у canvas */
  const app = root.closest('#app') || root, local = e => { const r = app.getBoundingClientRect(); return app.classList.contains('rot') ? [e.clientY - r.top, r.right - e.clientX] : [e.clientX - r.left, e.clientY - r.top]; }; let pr = null;
  addEventListener('pointerdown', e => { if (S.screen === 'play' && pr === null && hit(...local(e)) === 'action') { pr = e.pointerId; press(1); } }, true); for (const t of ['pointerup', 'pointercancel']) addEventListener(t, e => { if (e.pointerId === pr) { pr = null; press(0); } }, true);
  addEventListener('keydown', e => { const go = f => { e.stopImmediatePropagation(); e.preventDefault(); f(); }, esc = e.code === 'Escape' || e.code === 'KeyP', ok = e.code === 'Enter' || e.code === 'Space'; if (e.repeat || S.screen === 'play') return; if (ask.classList.contains('on')) { if (esc) go(B.no); else if (ok) go(B.yes); } else if (how.classList.contains('on')) { if (esc || ok) go(B.howok); } else if (S.screen === 'pause') { if (esc) go(B.resume); } else if (S.screen === 'levels') { if (esc) go(B.back); } else if (S.screen === 'title') { if (ok) go(() => call('onStart')); } else if (S.screen === 'cinema') { if (esc || ok) go(skipTap); } else if (S.screen === 'result' && ok) go(B.next); }, true);

  /* ═════════ что под точкой ═════════ */
  function hit(x, y) {
    if (S.screen !== 'play' || S.hud < .5) return null; x /= S.k; y /= S.k; const a = L.act, p = L.pause;
    if (Math.hypot(x - a.x, y - a.y) < a.r + AIM) return 'action'; if (Math.hypot(x - p.x, y - p.y) < p.r + 10) return 'pause'; for (const q of ptrE) if (q.on && Math.abs(x - q.x) < q.hw + 8 && Math.abs(y - q.y) < 34) return { bin: q.k }; if (y > L.row.y0 - 4) for (const q of L.rv || []) if (Math.abs(x - q) <= 25) return 'rv'; if (L.next.r && Math.hypot(x - L.next.x, y - L.next.y) < L.next.r + 5) return 'next';
    if (y > L.row.y0 && x > L.row.x0 && x < L.row.x1) { let b = 0, d = 1e9; slotE.forEach((s, i) => { if (i >= S.open) return; const v = Math.abs(x - s.x) - s.s / 2; if (v < d) { d = v; b = i; } }); return { slot: b }; } return null;
  }

  setFade(0); letterbox(0); skipHint(0); resize(root.clientWidth || 844, root.clientHeight || 390); setSlots([], 4, -1);
  setProgress({ levels: LEVELS.map((l, i) => ({ name: l.name, weather: l.weather, pct: 0, open: !i, total: Object.values(l.n).reduce((a, b) => a + b, 0) })), unlockAll: false, muted: false, sens: 1, lefty: false, level: 0 });
  for (const s of SPECIES) { const im = new Image(); im.onerror = () => lost.add(s.id); im.src = BASE + 'critters/icon/' + s.id + '.webp'; }
  return { resize, screen, setLevel, setCount, setSlots, slotFx, setAction, press, word, actAt: () => [L.act.x * S.k, (L.act.y - 14) * S.k], setAim, setNext, setRv, rvAt: () => L.rv && L.rv.length ? [L.rv[0] * S.k, L.next.y * S.k] : null, setTip, setGhost, setNets, pointers, stick: setStick, hand: setHand, binFull, haul, toast: setToast, fade: setFade, letterbox, hud: setHud, skipHint, skipTap, result, setProgress, hit, how: b => how.classList.toggle('on', b !== false), ask: confirm, get screenName() { return S.screen; } };
}
