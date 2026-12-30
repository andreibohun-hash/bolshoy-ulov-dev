/* Реклама за награду. Здесь единственная точка подключения: настоящая сеть приходит как window.ULOV_ADS = { ready(), show(place) → Promise<'ok' | 'skip' | 'none'> },
   а пока её нет, ролик изображает заглушка. 'ok' — досмотрел, награда; 'skip' — закрыл раньше; 'none' — показать нечего. */
const SEC = 5, CSS = `
.ad{position:absolute;inset:0;z-index:7;display:grid;place-items:center;background:radial-gradient(90% 120% at 50% 35%,#5a35a6,#24124f 62%,#120828);color:#fff6e2;font-family:Sofia,'Arial Narrow',system-ui,sans-serif;font-weight:800;text-align:center;touch-action:none;opacity:0;transition:opacity .16s}.ad.on{opacity:1}
.ad .m{display:flex;flex-direction:column;align-items:center;gap:12px;padding:0 24px}.ad img{width:min(44vmin,190px);filter:drop-shadow(0 6px 12px #0009)}.ad b{font-size:26px;line-height:1.1}.ad span{font-size:18px;font-weight:650;opacity:.8}
.ad .t{position:absolute;left:0;right:0;bottom:0;height:6px;background:#0006}.ad .t i{display:block;height:100%;background:#ffb33d;transform-origin:0 50%;transform:scaleX(0)}
.ad p{position:absolute;margin:0;top:calc(max(14px,var(--st)) + 4px);left:calc(max(18px,var(--sl)) + 2px);padding:8px 14px;border-radius:18px;font-size:16px;background:#0007}
.ad button{position:absolute;top:max(12px,var(--st));right:max(16px,var(--sr));width:48px;height:48px;border:0;border-radius:50%;background:#0008;color:#fff;font:800 22px/48px system-ui;touch-action:manipulation}`;
export function createAds(app, log) {
  const A = { mode: 'show', busy: false, get net() { return window.ULOV_ADS || null; } }; let css = null;
  A.ready = () => A.mode !== 'none' && (!A.net || !A.net.ready || !!A.net.ready());
  A.show = async place => {
    if (A.busy) return 'none'; A.busy = true; log('rv_show', place); let r = 'none';
    try { r = A.mode === 'instant' ? 'ok' : A.mode === 'none' ? 'none' : A.net ? await A.net.show(place) : await stub(); } catch (e) { console.warn('реклама: ' + (e.message || e)); } finally { A.busy = false; }
    log('rv_' + r, place); return r;
  };
  /* время идёт только при открытой вкладке */
  const stub = () => new Promise(done => {
    if (!css) { css = document.createElement('style'); css.textContent = CSS; document.head.append(css); }
    const e = document.createElement('div'); e.className = 'ad'; e.innerHTML = '<div class="m"><img src="assets/ui/logo.webp" alt=""><b>Здесь будет рекламный ролик</b><span>Досмотри — и место в руках твоё</span></div><p></p><button type="button" aria-label="Закрыть">✕</button><div class="t"><i></i></div>'; app.append(e); requestAnimationFrame(() => e.classList.add('on'));
    const p = e.querySelector('p'), bar = e.querySelector('i'); let t = 0, last = performance.now(), out = false; const end = r => { if (out) return; out = true; e.classList.remove('on'); setTimeout(() => e.remove(), 170); done(r); };
    e.querySelector('button').onclick = () => end(t >= SEC ? 'ok' : 'skip'); const step = () => { if (out) return; const n = performance.now(); t += Math.min(.1, (n - last) / 1000); last = n; bar.style.transform = `scaleX(${Math.min(1, t / SEC)})`; const s = Math.ceil(SEC - t), x = s > 0 ? 'Награда через ' + s : 'Место открыто'; if (p.textContent !== x) p.textContent = x; if (t > SEC + .7) return end('ok'); requestAnimationFrame(step); }; step();
  });
  return A;
}
