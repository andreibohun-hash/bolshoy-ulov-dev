/* Палец, мышь, клавиши. Один палец умеет всё: тап — действие по точке, ведёшь — осмотр. Второй большой палец — стик слева и кнопка справа. */
export function createInput(canvas, stage, h) {
  /* h: { hit(x, y), tap(x, y), look(dx, dy), stick(x, y) | null, stickAt(x0, y0, dx, dy) | null, action(down), slot(n), pause(), any(), hover(x, y), friction() , sens(), lefty() } */
  const ptr = new Map(), I = { on: true, keys: {}, jx: 0, jy: 0, dragging: false, vx: 0, vy: 0, last: 0, mouse: null }; let stick = null, act = null;
  const px = stage.px, py = stage.py, SR = 46;
  canvas.addEventListener('pointerdown', e => {
    h.any(e); const x = px(e), y = py(e); try { canvas.setPointerCapture(e.pointerId); } catch {}
    const p = { id: e.pointerId, x0: x, y0: y, x, y, t: performance.now(), mode: null, hit: null }; ptr.set(e.pointerId, p); if (!I.on) { p.mode = 'off'; return; }
    p.hit = h.hit(x, y); if (p.hit === 'action' && act === null) { act = e.pointerId; p.mode = 'act'; h.action(true); return; } if (p.hit) { p.mode = 'ui'; return; }
    const sx = h.lefty() ? stage.W - x : x; p.stick = e.pointerType !== 'mouse' && stick === null && sx < stage.W * .40 && y > stage.H * .34; I.vx = I.vy = 0;
  });
  canvas.addEventListener('pointermove', e => {
    const p = ptr.get(e.pointerId), x = px(e), y = py(e); if (e.pointerType === 'mouse') I.mouse = [x, y]; if (!p || p.mode === 'off') return; const dx = x - p.x, dy = y - p.y, far = Math.hypot(x - p.x0, y - p.y0);
    if (!p.mode && far > (p.stick ? 9 : 7)) { p.mode = p.stick && stick === null ? 'move' : 'look'; if (p.mode === 'move') stick = e.pointerId; }
    if (p.mode === 'ui' && far > 16) p.moved = true; if (p.mode === 'act' && (p.look || far > 10)) { p.look = true; look(dx, dy, e); }
    if (p.mode === 'look') look(dx, dy, e);
    if (p.mode === 'move') { let a = x - p.x0, b = y - p.y0; const l = Math.hypot(a, b); if (l > SR * 1.5) { const k = (l - SR * 1.5) / l; p.x0 += a * k; p.y0 += b * k; a = x - p.x0; b = y - p.y0; } const m = Math.min(1, l / SR), u = l ? 1 / l : 0; I.jx = a * u * m; I.jy = b * u * m; h.stickAt(p.x0, p.y0, a * u * m * SR, b * u * m * SR); }
    p.x = x; p.y = y;
  });
  function look(dx, dy, e) { const now = performance.now(), dt = Math.max(4, now - I.last); I.last = now; const sp = Math.hypot(dx, dy) / dt, k = h.sens() * (1 + Math.min(.7, sp * .28)) * h.friction(sp); h.look(dx * k, dy * k); I.vx = I.vx * .5 + dx * k / dt * .5; I.vy = I.vy * .5 + dy * k / dt * .5; I.dragging = true; }
  function up(e) {
    const p = ptr.get(e.pointerId); if (!p) return; ptr.delete(e.pointerId); const cancel = e.type === 'pointercancel';
    if (act === e.pointerId) { act = null; h.action(false); } if (stick === e.pointerId) { stick = null; I.jx = I.jy = 0; h.stickAt(null); }
    if (p.mode === 'look' || p.look) { I.dragging = [...ptr.values()].some(q => q.mode === 'look'); if (performance.now() - I.last > 60) I.vx = I.vy = 0; }
    if (cancel || p.mode === 'off') return; if (p.mode === 'ui' && !p.moved) { if (p.hit === 'pause') h.pause(); else if (p.hit === 'next') h.next(); else if (p.hit === 'rv') h.rv(); else if (p.hit && p.hit.bin !== undefined) h.bin(p.hit.bin); else if (p.hit && p.hit.slot !== undefined) h.slot(p.hit.slot); } else if (!p.mode && performance.now() - p.t < 450) h.tap(p.x0, p.y0);
  }
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up); canvas.addEventListener('lostpointercapture', e => { if (ptr.has(e.pointerId)) up({ pointerId: e.pointerId, type: 'pointercancel' }); }); canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('wheel', e => { if (I.on) h.wheel(Math.sign(e.deltaY)); e.preventDefault(); }, { passive: false });
  addEventListener('keydown', e => { I.keys[e.code] = 1; if (e.repeat || !I.on) return; h.any(e); if (e.code === 'KeyE' || e.code === 'Space') { e.preventDefault(); h.action(true); } else if (e.code === 'Escape' || e.code === 'KeyP') h.pause(); else if (/^Digit[1-9]$/.test(e.code)) h.slot(+e.code[5] - 1); });
  addEventListener('keyup', e => { I.keys[e.code] = 0; if (e.code === 'KeyE' || e.code === 'Space') h.action(false); }); addEventListener('blur', () => { I.release(); });
  I.release = () => { I.keys = {}; I.dragging = false; I.jx = I.jy = 0; I.vx = I.vy = 0; stick = null; act = null; ptr.clear(); h.stickAt(null); h.action(false); };
  I.move = () => { const k = I.keys; let x = I.jx + (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0), y = I.jy + (k.KeyS || k.ArrowDown ? 1 : 0) - (k.KeyW || k.ArrowUp ? 1 : 0); const l = Math.hypot(x, y); return l > 1 ? [x / l, y / l] : [x, y]; };
  I.update = dt => { if (!I.dragging && (Math.abs(I.vx) + Math.abs(I.vy)) > .01) { h.look(I.vx * dt * 1000, I.vy * dt * 1000); const k = Math.exp(-dt * 13); I.vx *= k; I.vy *= k; } };   // короткий доезд после отпускания
  return I;
}
