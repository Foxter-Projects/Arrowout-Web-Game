import { generate } from './generator.js';
import { sfx } from './audio.js';

export const MAX_HEARTS = 3;
const COLORS = { ink: '#00F0FF', red: '#FF2E63', gold: '251,191,36', board: '#1E293B', edge: '#475569' };

if (!CanvasRenderingContext2D.prototype.roundRect) { // older Safari
  CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
    this.moveTo(x + r, y); this.arcTo(x + w, y, x + w, y + h, r); this.arcTo(x + w, y + h, x, y + h, r);
    this.arcTo(x, y + h, x, y, r); this.arcTo(x, y, x + w, y, r); this.closePath();
  };
}

/**
 * hooks: onUpdate({level, hearts, left, hit}), onWin({level, hearts}), onLose()
 */
export function createGame(canvas, stage, hooks) {
  const ctx = canvas.getContext('2d');
  const geo = { cs: 40, ox: 0, oy: 0, W: 300, H: 300 };
  let G = null, paused = false, running = false, lastT = 0, rafId = 0;

  /* ---------- state ---------- */
  const snapshot = hit => ({
    level: G.level, hearts: G.hearts, hit: !!hit,
    left: G.paths.filter(p => p.state === 'idle').length
  });

  function start(level) {
    const lv = generate(level);
    G = {
      level, w: lv.w, h: lv.h, hearts: MAX_HEARTS, done: false, hint: null,
      paths: lv.paths.map(p => ({ ...p, state: 'idle', anim: null, flash: 0 }))
    };
    paused = false;
    layout();
    hooks.onUpdate(snapshot());
    if (!running) { running = true; lastT = performance.now(); rafId = requestAnimationFrame(frame); }
  }
  function stop() { running = false; cancelAnimationFrame(rafId); }
  function restart() { if (G) start(G.level); }
  function setPaused(v) { paused = !!v; }

  function ownerMap() {
    const m = new Array(G.w * G.h).fill(null);
    for (const p of G.paths) if (p.state === 'idle') for (const [x, y] of p.cells) m[y * G.w + x] = p;
    return m;
  }
  function blockerOf(p, m) {
    const [hx, hy] = p.cells[p.cells.length - 1];
    let x = hx + p.dx, y = hy + p.dy;
    while (x >= 0 && y >= 0 && x < G.w && y < G.h) {
      const o = m[y * G.w + x]; if (o) return o;
      x += p.dx; y += p.dy;
    }
    return null;
  }
  function rayCells(p) {
    const [hx, hy] = p.cells[p.cells.length - 1];
    return p.dx > 0 ? G.w - 1 - hx : p.dx < 0 ? hx : p.dy > 0 ? G.h - 1 - hy : hy;
  }

  // Returns true only when a hint was really shown, so the caller can count it.
  function hint() {
    if (!G || G.done || paused) return false;
    const m = ownerMap(), free = G.paths.filter(p => p.state === 'idle' && !blockerOf(p, m));
    if (!free.length) return false;
    G.hint = free[Math.random() * free.length | 0]; sfx.hint();
    return true;
  }

  /* ---------- geometry ---------- */
  function layout() {
    const r = stage.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 3);
    if (!r.width || !r.height) return;
    geo.W = r.width; geo.H = r.height;
    canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!G) return;
    const pad = 14;
    const cs = Math.max(12, Math.min((r.width - pad * 2) / G.w, (r.height - pad * 2) / G.h, 64));
    geo.cs = cs; geo.ox = (r.width - cs * G.w) / 2; geo.oy = (r.height - cs * G.h) / 2;
    for (const p of G.paths) {
      p.pts = p.cells.map(([x, y]) => [geo.ox + (x + .5) * cs, geo.oy + (y + .5) * cs]);
      p.cum = [0];
      for (let i = 1; i < p.pts.length; i++) {
        p.cum.push(p.cum[i - 1] + Math.hypot(p.pts[i][0] - p.pts[i - 1][0], p.pts[i][1] - p.pts[i - 1][1]));
      }
      p.L = p.cum[p.cum.length - 1];
    }
  }
  new ResizeObserver(layout).observe(stage);

  function pointAt(p, d) {
    if (d >= p.L) { const h = p.pts[p.pts.length - 1]; return [h[0] + p.dx * (d - p.L), h[1] + p.dy * (d - p.L)]; }
    let i = 1; while (i < p.cum.length - 1 && p.cum[i] < d) i++;
    const a = p.pts[i - 1], b = p.pts[i], seg = p.cum[i] - p.cum[i - 1] || 1, t = (d - p.cum[i - 1]) / seg;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }
  function windowPts(p, s) {
    const out = [pointAt(p, s)];
    for (let i = 0; i < p.pts.length; i++) if (p.cum[i] > s && p.cum[i] < s + p.L) out.push(p.pts[i]);
    out.push(pointAt(p, s + p.L));
    return out;
  }

  /* ---------- input ---------- */
  function distToSeg(px, py, a, b) {
    const vx = b[0] - a[0], vy = b[1] - a[1], l2 = vx * vx + vy * vy || 1;
    let t = ((px - a[0]) * vx + (py - a[1]) * vy) / l2; t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (a[0] + vx * t), py - (a[1] + vy * t));
  }
  function pick(px, py) {
    let best = null, bd = geo.cs * .58;
    for (const p of G.paths) {
      if (p.state !== 'idle') continue;
      for (let i = 1; i < p.pts.length; i++) {
        const d = distToSeg(px, py, p.pts[i - 1], p.pts[i]);
        if (d < bd) { bd = d; best = p; }
      }
    }
    return best;
  }

  canvas.addEventListener('pointerdown', e => {
    if (!G || G.done || paused || !running) return;
    const r = canvas.getBoundingClientRect(), p = pick(e.clientX - r.left, e.clientY - r.top);
    if (p) tap(p);
  });

  function tap(p) {
    const g = G;
    g.hint = null;
    const m = ownerMap(), blocker = blockerOf(p, m);
    if (!blocker) {
      p.state = 'out';
      p.anim = { s: 0, v: geo.cs * 7, end: rayCells(p) * geo.cs + geo.cs + p.L + geo.cs };
      sfx.out(); hooks.onUpdate(snapshot());
    } else {
      p.anim = { type: 'bump', t: 0 }; p.flash = .55; blocker.flash = .9;
      g.hearts--; sfx.bad(); hooks.onUpdate(snapshot(true));
      if (g.hearts <= 0) {
        g.done = true; sfx.lose();
        setTimeout(() => { if (G === g) hooks.onLose(); }, 800);
      }
    }
  }

  /* ---------- loop ---------- */
  function update(dt) {
    if (!G) return;
    const g = G;
    for (const p of g.paths) {
      if (p.flash > 0) p.flash -= dt;
      const a = p.anim; if (!a) continue;
      if (p.state === 'out') {
        a.v += dt * geo.cs * 70; a.s += a.v * dt;
        if (a.s >= a.end) { p.state = 'gone'; p.anim = null; }
      } else if (a.type === 'bump') {
        a.t += dt / .38; if (a.t >= 1) p.anim = null;
      }
    }
    if (!g.done && g.paths.every(p => p.state === 'gone')) {
      g.done = true; sfx.win();
      setTimeout(() => { if (G === g) hooks.onWin({ level: g.level, hearts: g.hearts }); }, 250);
    }
  }

  function drawPath(p, now) {
    const { cs } = geo, lw = Math.max(2.5, cs * .11);
    let s = 0, alpha = 1;
    if (p.anim) {
      if (p.state === 'out') {
        s = p.anim.s;
        alpha = 1 - Math.max(0, s - rayCells(p) * cs) / (p.L + cs * 2);
      } else if (p.anim.type === 'bump') {
        s = Math.sin(Math.PI * p.anim.t) * cs * .28;
      }
    }
    const pts = windowPts(p, s), head = pts[pts.length - 1];
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const trace = () => { ctx.beginPath(); pts.forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])); };

    // Hinted line turns solid gold with a pulsing glow; a red blocked-flash still wins.
    const isHint = G.hint === p;
    const pulse = .5 + .5 * Math.sin(now / 180);   // 0..1
    const color = p.flash > 0 ? COLORS.red
                : isHint ? `rgb(${COLORS.gold})`
                : COLORS.ink;
    if (isHint) { ctx.shadowColor = `rgb(${COLORS.gold})`; ctx.shadowBlur = cs * (.2 + .25 * pulse); }
    trace(); ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.stroke();

    const ar = cs * .3, px = -p.dy, py = p.dx;
    ctx.beginPath();
    ctx.moveTo(head[0] + p.dx * ar * .95, head[1] + p.dy * ar * .95);
    ctx.lineTo(head[0] - p.dx * ar * .05 + px * ar * .58, head[1] - p.dy * ar * .05 + py * ar * .58);
    ctx.lineTo(head[0] - p.dx * ar * .05 - px * ar * .58, head[1] - p.dy * ar * .05 - py * ar * .58);
    ctx.closePath(); ctx.fillStyle = color; ctx.fill();
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
  }

  function draw(now) {
    ctx.clearRect(0, 0, geo.W, geo.H);
    if (!G || !G.paths[0] || !G.paths[0].pts) return;
    const { cs, ox, oy } = geo;
    ctx.fillStyle = COLORS.board; ctx.strokeStyle = COLORS.edge; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(ox - 8, oy - 8, cs * G.w + 16, cs * G.h + 16, cs * .35); ctx.fill(); ctx.stroke();
    for (const p of G.paths) if (p.state === 'idle') drawPath(p, now);
    for (const p of G.paths) if (p.state === 'out') drawPath(p, now);
  }

  function frame(now) {
    if (!running) return;
    const dt = Math.min(.05, (now - lastT) / 1000); lastT = now;
    if (!paused) update(dt);
    draw(now);
    rafId = requestAnimationFrame(frame);
  }

  return {
    start, stop, restart, hint, setPaused, layout,
    get level() { return G ? G.level : 1; },
    get hintActive() { return !!(G && G.hint); }   // a hint is on screen until the next tap
  };
}