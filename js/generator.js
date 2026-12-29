// Level generator with a staged difficulty curve (3 stages of 30 levels by default).
//
// Construction: lines are placed one at a time, and a new line's exit ray must avoid
// every line already placed, so removing them in reverse order always works.
// Difficulty is steered by (a) how often a new line may sit in the way of an older line,
// (b) a preference for "trap" cells (far down an older line's path), and
// (c) measuring the finished level and keeping the candidate closest to the target.
import { CONFIG, stageOf } from './config.js';

const MAX_LEVEL = CONFIG.maxLevel;
// hardest score the builder can reach; targets are scaled to it so the top levels aim at what it can make
const HMAX = .78;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/**
 * Target difficulty 0..1 for a level.
 * Each stage climbs gently inside its own band, and the bands are separated by gaps, so every
 * new stage is a clear step up. The first two levels of a new stage start slightly lower so
 * the step is not a wall.
 */
export function difficulty(level) {
  level = clamp(level, 1, MAX_LEVEL);
  const stages = CONFIG.stages.length, stage = stageOf(level);
  const idx = level - 1 - stage * CONFIG.stageSize;
  const len = Math.min(CONFIG.stageSize, MAX_LEVEL - stage * CONFIG.stageSize);
  const within = len > 1 ? idx / (len - 1) : 0;
  const lo = stage === 0 ? .02 : stage / stages + .08;                    // stage 1: .02, stage 2: .41, stage 3: .75
  const hi = stage === stages - 1 ? 1 : (stage + .62) / stages;           // stage 1: .21, stage 2: .54, stage 3: 1
  let d = lo + (hi - lo) * within;
  if (stage > 0) { if (idx === 0) d -= .03; else if (idx === 1) d -= .015; }
  return clamp(d, 0, 1);
}

function params(level) {
  const t = (clamp(level, 1, MAX_LEVEL) - 1) / (MAX_LEVEL - 1);   // board size grows steadily
  const d = difficulty(level);
  return {
    d,
    w: Math.round(5 + 5 * t),
    h: Math.round(7 + 8 * t),
    maxLen: Math.round(2 + 9 * d),
    cover: .42 + .43 * d,
    pBlock: .03 + .92 * d,                    // chance a new line may block an older one
    pTrap: clamp((d - .3) / .5, 0, .75),      // chance to start a line far down an older line's path
    pFront: clamp((d - .3) / .5, 0, .9)       // ...preferring lines nothing blocks yet
  };
}

function makeLevel(level, salt) {
  const rng = mulberry32(level * 7919 + salt * 104729 + 13);
  const P = params(level), { w, h, maxLen } = P;
  const occ = new Int16Array(w * h).fill(-1);
  const rayCount = new Int16Array(w * h);      // how many placed lines' exit rays cross a cell
  const paths = [];
  const inb = (x, y) => x >= 0 && y >= 0 && x < w && y < h;
  let covered = 0;

  const rayFree = (x, y, dx, dy, self) => {
    x += dx; y += dy;
    while (inb(x, y)) {
      if (occ[y * w + x] !== -1 || self.has(y * w + x)) return false;
      x += dx; y += dy;
    }
    return true;
  };

  // Free cells 3+ steps down an existing line's exit ray make "trap" lines when built on.
  // "frontier" cells belong to lines nothing blocks yet; blocking those shrinks the set of
  // lines the player can start with, which is what makes late levels feel tight.
  const trapCells = () => {
    const all = [], frontier = [];
    for (const p of paths) {
      const [hx, hy] = p.cells[p.cells.length - 1];
      const ray = [];
      let x = hx + p.dx, y = hy + p.dy, k = 1, clear = true;
      while (inb(x, y)) {
        if (occ[y * w + x] !== -1) clear = false;
        else if (k >= 3) ray.push([x, y]);
        x += p.dx; y += p.dy; k++;
      }
      all.push(...ray);
      if (clear) frontier.push(...ray);
    }
    return { all, frontier };
  };

  const goal = Math.floor(w * h * P.cover), tries = w * h * 40;
  let traps = { all: [], frontier: [] };
  for (let t = 0; t < tries && covered < goal; t++) {
    let sx, sy;
    if (traps.all.length && rng() < P.pTrap) {
      const pool = traps.frontier.length && rng() < P.pFront ? traps.frontier : traps.all;
      [sx, sy] = pool[rng() * pool.length | 0];
    } else { sx = rng() * w | 0; sy = rng() * h | 0; }
    if (occ[sy * w + sx] !== -1) continue;

    const len = 2 + (rng() * (maxLen - 1) | 0);
    const cells = [[sx, sy]], self = new Set([sy * w + sx]);
    let last = null;
    while (cells.length < len) {
      const [cx, cy] = cells[cells.length - 1], opts = [];
      for (const d of DIRS) {
        const nx = cx + d[0], ny = cy + d[1];
        if (inb(nx, ny) && occ[ny * w + nx] === -1 && !self.has(ny * w + nx)) opts.push(d);
      }
      if (!opts.length) break;
      let d;
      if (last && rng() < .55) d = opts.find(o => o[0] === last[0] && o[1] === last[1]) || opts[rng() * opts.length | 0];
      else d = opts[rng() * opts.length | 0];
      const nx = cx + d[0], ny = cy + d[1];
      cells.push([nx, ny]); self.add(ny * w + nx); last = d;
    }
    if (cells.length < 2) continue;

    // low difficulty: usually refuse lines that would block an older line
    const blocks = cells.some(([x, y]) => rayCount[y * w + x] > 0);
    if (blocks && rng() > P.pBlock) continue;

    const first = rng() < .5 ? 0 : 1;
    for (let k = 0; k < 2; k++) {
      const cs = (first + k) % 2 ? cells.slice().reverse() : cells;
      const a = cs[cs.length - 2], b = cs[cs.length - 1];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      if (rayFree(b[0], b[1], dx, dy, self)) {
        paths.push({ id: paths.length, cells: cs, dx, dy });
        for (const [x, y] of cs) occ[y * w + x] = paths.length - 1;
        covered += cs.length;
        let x = b[0] + dx, y = b[1] + dy;
        while (inb(x, y)) { rayCount[y * w + x]++; x += dx; y += dy; }
        if (P.pTrap > 0) traps = trapCells();
        break;
      }
    }
  }
  return { w, h, paths, covered };
}

/** Wave analysis: how many removal rounds, how many lines start free, how many are traps. */
export function analyze(lv) {
  const { w, h, paths } = lv, owner = new Int16Array(w * h).fill(-1);
  paths.forEach(p => p.cells.forEach(([x, y]) => owner[y * w + x] = p.id));
  const gone = new Set();
  const blockerDist = p => {           // steps to the first still-present blocker, or 0 if free
    const [hx, hy] = p.cells[p.cells.length - 1];
    let x = hx + p.dx, y = hy + p.dy, k = 1;
    while (x >= 0 && y >= 0 && x < w && y < h) {
      const o = owner[y * w + x];
      if (o !== -1 && !gone.has(o)) return k;
      x += p.dx; y += p.dy; k++;
    }
    return 0;
  };
  let waves = 0, free0 = 0, blocked0 = 0, traps = 0, solved = true;
  while (gone.size < paths.length) {
    const free = paths.filter(p => !gone.has(p.id) && blockerDist(p) === 0);
    if (!free.length) { solved = false; break; }
    if (waves === 0) {
      free0 = free.length;
      for (const p of paths) { const k = blockerDist(p); if (k > 0) { blocked0++; if (k >= 3) traps++; } }
    }
    free.forEach(p => gone.add(p.id));
    waves++;
  }
  const n = paths.length;
  return { n, waves, free0, blocked0, traps, solved,
    blockedFrac: n ? blocked0 / n : 0, trapFrac: blocked0 ? traps / blocked0 : 0 };
}

export function solvable(lv) { return analyze(lv).solved; }

/** 0..1 score of how hard a finished level is. */
export function hardness(a) {
  return clamp(.4 * a.blockedFrac + .4 * clamp((a.waves - 1) / 7, 0, 1) + .2 * a.trapFrac, 0, 1);
}

export function generate(level) {
  level = clamp(Math.round(level) || 1, 1, MAX_LEVEL);
  const target = difficulty(level);
  const minLines = level <= 3 ? 3 : 4;
  let best = null, bestScore = Infinity;
  for (let salt = 0; salt < 24; salt++) {
    const lv = makeLevel(level, salt);
    if (lv.paths.length < minLines) continue;
    const a = analyze(lv);
    if (!a.solved) continue;
    let score = Math.abs(hardness(a) - target * HMAX);
    if (level >= 3 && a.blocked0 < 1) score += 1;   // from level 3 on, at least one line starts blocked
    if (score < bestScore) { best = lv; bestScore = score; best.stats = a; }
  }
  return best || makeLevel(level, 0);
}