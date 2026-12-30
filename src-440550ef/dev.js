/* Дев-панель с читами. Живёт только в дев-сборке (node build-artifact.mjs --dev) и на localhost с ?dev; в основную сборку файл не попадает.
   Читы идут через настоящие правила ядра: тварь «сама» летит в свой бак тем же броском, что и из рук. */
import { LEVELS, PLAY, VERSION } from './cfg.js'; import { ST } from './core.js';
const CSS = `
.dv-b{position:absolute;z-index:8;top:calc(8px + var(--st));right:calc(8px + var(--sr));min-width:64px;height:30px;padding:0 10px;border:0;border-radius:9px;background:#0b1a22cc;color:#ffd27a;font:700 13px/30px Sofia,system-ui,sans-serif;box-shadow:inset 0 0 0 1.5px #ffd27a88;touch-action:manipulation}
.dv{position:absolute;z-index:8;top:calc(44px + var(--st));right:calc(8px + var(--sr));bottom:calc(8px + var(--sb));width:328px;display:none;flex-direction:column;border-radius:12px;background:#0b1a22e6;box-shadow:inset 0 0 0 1.5px #ffd27a55,0 8px 30px #0008;color:#ffe9c4;font:600 13px/1.2 Sofia,system-ui,sans-serif;overflow:hidden}
.dv.on{display:flex}.dv button{font:inherit;color:inherit;border:0;touch-action:manipulation}
.dv nav{display:flex;gap:3px;padding:6px 6px 0}.dv nav button{flex:1;height:32px;border-radius:8px 8px 0 0;background:#ffffff12;padding:0}.dv nav button.on{background:#ffd27a;color:#0b1a22}
.dv main{flex:1;overflow-y:auto;padding:6px 8px;touch-action:pan-x pan-y;overscroll-behavior:contain;border-top:2px solid #ffd27a}
.dv p{margin:5px 2px 3px;opacity:.7;font-size:12px}.dv p:first-child{margin-top:0}.dv .r{display:flex;gap:5px;margin-bottom:5px}
.dv .r button{flex:1;min-height:32px;padding:3px 5px;border-radius:8px;background:#ffffff1c}.dv .r button:active{background:#ff8a2b}.dv .r button.on{background:#2f8f83}.dv .r button.hot{background:#b3432b}
.dv footer{padding:4px 10px;font:500 10.5px/1.3 ui-monospace,Menlo,monospace;color:#9fd8d0;background:#0006;white-space:pre-wrap;min-height:30px}
.dv-clean .dv-b{opacity:0}.dv-clean #ui{visibility:hidden}`;
export function createDev({ g, app, api, cb, build = '' }) {
  const base = { slots: PLAY.SLOTS, reach: PLAY.REACH, walk: PLAY.WALK }, S = { tab: 0, bot: false, bt: 0, q: [], rate: 1, clean: false, fps: 60, note: '', nt: 0, storm: {}, sway: 1, sleep: 0 };
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x !== undefined) e.textContent = x; return e; };
  const css = el('style'); css.textContent = CSS; document.head.append(css);
  const btn = el('button', 'dv-b', 'DEV'), box = el('div', 'dv'), nav = el('nav'), body = el('main'), foot = el('footer'); box.append(nav, body, foot); app.append(btn, box);
  for (const e of [btn, box]) for (const n of ['pointerdown', 'pointermove', 'pointerup', 'touchstart', 'touchend', 'click', 'wheel']) e.addEventListener(n, x => x.stopPropagation(), { passive: true });
  const say = t => { S.note = t; S.nt = 3; paint(); }, C = () => g.core, play = f => () => { if (g.screen !== 'play') return say('Работает внутри рейса'); f(); };
  const log = n => api.log('event', 'cheat', n);

  /* ───── куча ───── */
  const deck = pred => { const c = C(), m = c.me, o = []; for (let i = 0; i < c.n; i++) if (c.st[i] === ST.DECK && (!pred || pred(i))) o.push([c.tdist(i) - c.p[i * 9 + 4] * 2, i]); return o.sort((a, b) => a[0] - b[0]).map(x => x[1]); };
  const send = (list, sec) => { S.q = list; S.qv = Math.max(30, list.length / sec); S.qa = 0; };
  function toss(i) { const c = C(); if (c.st[i] !== ST.DECK) return; const s = [PLAY.REACH, PLAY.SLOTS, PLAY.SLOTS_MAX], [x, y, z] = c.pos(i), e = c.ev.length; PLAY.REACH = 99; PLAY.SLOTS = PLAY.SLOTS_MAX = 99; const ok = c.take(i) > 0; [PLAY.REACH, PLAY.SLOTS, PLAY.SLOTS_MAX] = s; if (!ok) return; c.throwBin(c.binOf(c.sp[i]), [x, y + .25, z]); for (let k = c.ev.length - 1; k >= e; k--) if (c.ev[k].k !== 'throw' || S.q.length % 5) c.ev.splice(k, 1); }
  /* то, что ещё в море, — сразу в баки: иначе до конца рейса ждать две сети */
  const sea = pred => { const c = C(); for (let i = 0; i < c.n; i++) if (c.st[i] === ST.SEA && (!pred || pred(i))) { const b = c.bins[c.binOf(c.sp[i])]; c.st[i] = b.kind === 'tank' ? ST.BIN : ST.GONE; c.bin[i] = b.k; b.got++; c.done++; if (b.got >= b.need) b.full = true; } };
  const some = n => play(() => { const l = deck(); if (!l.length) return say('Палуба пуста'); send(l.slice(0, n), 1.2); log('sort ' + n); });
  const leave = n => play(() => { const c = C(); if (c.net.on || S.busy()) return say('Подожди, пока сеть упадёт'); c.landed = c.hauls; c.wantHaul = false; sea(); const l = deck(); send(l.slice(0, Math.max(0, l.length - n)), 2); if (!l.length && !c.held.length) { c.done = c.n; c.won = true; } log('leave ' + n); say(n ? 'Останется ' + n : 'Разбираю всё — дальше финал'); });
  S.busy = () => C().wantHaul || C().st.includes(ST.NET);
  const oneBin = play(() => { const c = C(), b = c.bins.filter(b => b.open && !b.full && b.got + b.coming < b.need).sort((a, b) => (a.need - a.got) - (b.need - b.got))[0]; if (!b) return say('Все баки полные'); if (S.busy()) return say('Подожди, пока сеть упадёт'); const mine = i => c.binOf(c.sp[i]) === b.k; sea(mine); const l = deck(mine); send(l, 1.2); say(l.length ? 'Наполняю бак: будет +1 место' : 'На палубе таких нет'); });
  const net = play(() => { const c = C(); if (S.busy() || c.net.on) return say('Сеть уже идёт'); if (c.landed >= c.hauls) return say('Все сети этого рейса уже упали'); c.wantHaul = true; say('Сеть пошла'); });

  /* ───── переходы ───── */
  const jump = (i, s) => () => { S.q = []; api.jump(i, s); log(s + ' ' + (i + 1)); }, here = s => () => jump(api.level | 0, s)();
  const five = s => LEVELS.map((L, i) => [String(i + 1), jump(i, s)]);
  const rate = r => [r ? '×' + r : 'стоп', () => { S.rate = api.rate = r; draw(); }, () => S.rate === r];
  const weather = n => async () => { try { await g.sea.setWeather(n); if (g.sea.env) g.stage.scene.environment = g.sea.env; g.fx.setLight && g.fx.setLight(g.sea.light || { weather: n }); say('Погода: ' + n); } catch { say('Небо не загрузилось'); } };
  const sway = k => () => { const L = C().L; if (S.storm[L.id] === undefined) S.storm[L.id] = L.storm; L.storm = S.storm[L.id] * k; S.sway = k; draw(); };
  const beast = (n, sl) => play(() => { if (!C().L.giant) return say('Великана в рейсе нет'); g.giant.play(n); S.sleep = sl || 0; });
  const flip = (name, get, set) => [name, () => { set(!get()); draw(); }, get];

  const TABS = [
    ['Рейс', () => [['Сразу на палубу', five('play')], ['С заставкой', five('cinema')], ['Финал с великаном', five('outro')],
      ['Прочее', [['Титул', () => g.go('title')], ['Обучение снова', () => { g.save.taught = 0; jump(0, 'play')(); }], ['Сбросить всё', () => { cb.onReset ? cb.onReset() : 0; say('Прогресс дев-версии сброшен'); }, null, 'hot']]]]],
    ['Куча', () => [['Само летит по бакам', [['50', some(50)], ['150', some(150)], ['Один бак', oneBin]]], ['Оставить на палубе (остальные сети не ждать)', [['10', leave(10)], ['3', leave(3)], ['Победа', leave(0), null, 'hot']]], ['Следующая сеть', [['Поднять сейчас', net]]],
      ['Бот', [flip('Играет сам', () => S.bot, v => { S.bot = v; say(v ? 'Бот играет твоими руками' : 'Бот остановлен'); })]]]],
    ['Герой', () => [['Время', [0, .5, 1, 2, 4].map(rate)], ['Руки', [flip('10 мест сразу', () => PLAY.SLOTS >= PLAY.SLOTS_MAX, v => { PLAY.SLOTS = v ? PLAY.SLOTS_MAX : base.slots; api.slots(); }), flip('Достаёт до 6 м', () => PLAY.REACH > base.reach, v => { PLAY.REACH = v ? 6 : base.reach; })]],
      ['Реклама за место', [['Ролик 5 с', 'show'], ['Сразу место', 'instant'], ['Нет рекламы', 'none']].map(([n, m]) => [n, () => { api.ads.mode = m; api.slots(); draw(); }, () => api.ads.mode === m])],
      ['Ноги', [flip('Бег ×2', () => PLAY.WALK > base.walk, v => { PLAY.WALK = base.walk * (v ? 2 : 1); })]]]],
    ['Море', () => [['Волна через борт', [['Слева', play(() => { C().wave(-1, 1) || say('Волна уже идёт'); })], ['Справа', play(() => { C().wave(1, 1) || say('Волна уже идёт'); })]]], ['Качка', [['Нет', sway(0), () => S.sway === 0], ['Обычная', sway(1), () => S.sway === 1], ['×2', sway(2), () => S.sway === 2]]],
      ['Погода', [['Шторм', weather('storm')], ['Штиль', weather('clear')], ['Ночь', weather('night')], ['Лёд', weather('ice')], ['Закат', weather('sunset')]]], ['Великан и чайка', [['Ворочается', beast('stir')], ['Глядит', beast('peek')], ['Встаёт', beast('wake', 5)], ['Чайка', play(() => { const L = api.gull; if (L) L.at === 'home' ? L.leave() : L.flyHome(); })]]]]],
    ['Кадр', () => [['Качество картинки', ['Низкое', 'Среднее', 'Высокое'].map((n, q) => [n, () => { api.lockQ = true; g.stage.setQuality(q); g.save.q = q; g.save.qAt = Date.now(); g.store(); draw(); }, () => g.stage.q === q])], ['Для записи видео', [['Спрятать интерфейс', () => { S.clean = true; app.classList.add('dv-clean'); open(false); }], flip('Без рук', () => !!g.hands.root && !g.hands.root.visible, v => { S.nohands = v; g.hands.root.visible = !v; })]], ['Чтобы вернуть интерфейс, тапни в правый верхний угол', []],
      ['Стекло маски и молния', [['Вода', () => { g.lens.sheet(1); g.lens.drops(24); }], ['Чернила', () => g.lens.ink(1)], ['Протереть', () => g.lens.clear(.5)], ['Молния', () => g.sea.lightning(1)]]]]],
  ];
  function draw() {
    nav.replaceChildren(...TABS.map(([n], i) => { const b = el('button', i === S.tab ? 'on' : '', n); b.onclick = () => { S.tab = i; draw(); body.scrollTop = 0; }; return b; }));
    body.replaceChildren(...TABS[S.tab][1]().flatMap(([title, items]) => { const r = el('div', 'r'); r.append(...items.map(([n, f, on, cls]) => { const b = el('button', (on && on() ? 'on ' : '') + (cls || ''), n); b.onclick = () => { try { f(); } catch (e) { say('Ошибка: ' + e.message); console.warn(e); } }; return b; })); return title ? [el('p', '', title), r] : [r]; }));
  }
  const i0 = () => { const I = g.stage.R.info.render, c = C(); return `v${VERSION} ${build}\n${S.fps.toFixed(0)} к/с · кач. ${g.stage.q} · ${I.calls} выз. · ${(I.triangles / 1000).toFixed(0)}к тр.\nразобрано ${c.done}/${c.n} · лежит ${c.left()} · сеть ${c.landed}/${c.hauls}`; };
  const paint = () => { foot.textContent = S.nt > 0 ? S.note : i0(); }, open = v => { box.classList.toggle('on', v); if (v) { draw(); paint(); } };
  btn.onclick = () => { if (S.clean) { S.clean = false; app.classList.remove('dv-clean'); return; } open(!box.classList.contains('on')); };
  addEventListener('keydown', e => { if (e.code === 'Backquote') btn.onclick(); });

  /* бот играет теми же намерениями, что и палец: взять ближайшую, отнести, бросить */
  function bot(dt) { if ((S.bt -= dt) > 0) return; S.bt = .26; const c = C(); if (c.won || c.me.goal || c.flies.length > 6) return; const left = c.left(); if (c.held.length < c.slots() && left) { const l = deck(); if (l.length) g.want(l[0], true); } else if (c.held.length) g.useBin(c.binOf(c.sp[c.held[c.held.length - 1]])); }
  let ft = 0, fn = 0;
  return { S, open, tabs: TABS, tick(real) { ft += real; fn++; if (ft > .5) { S.fps = fn / ft; ft = fn = 0; if (S.nt > 0) S.nt -= .5; btn.textContent = 'DEV ' + S.fps.toFixed(0); if (box.classList.contains('on')) paint(); } },
    update(dt) { if (S.sleep > 0 && (S.sleep -= dt) <= 0) g.giant.play('sleep'); if (S.nohands) g.hands.root.visible = false; if (g.screen !== 'play') { S.q = []; return; } if (S.q.length) { S.qa += dt * S.qv; while (S.qa >= 1 && S.q.length) { S.qa--; toss(S.q.shift()); } if (!S.q.length) api.slots(); } if (S.bot && !S.q.length) bot(dt); } };
}
