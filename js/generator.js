// Level generator. Paths are placed one at a time and a new path's exit ray must
// avoid every path already placed, so removal in reverse order always works.
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function levelSize(level) {
  return {
    w: Math.min(10, 5 + Math.floor((level - 1) / 4)),
    h: Math.min(15, 7 + Math.floor((level - 1) / 3)),
    maxLen: Math.min(14, 3 + Math.floor(level / 3))
  };
}

function makeLevel(level, salt) {
  const rng = mulberry32(level * 7919 + salt * 104729 + 13);
  const { w, h, maxLen } = levelSize(level);
  const occ = new Int16Array(w * h).fill(-1);
  const paths = [];
  const inb = (x, y) => x >= 0 && y >= 0 && x < w && y < h;

  const rayFree = (x, y, dx, dy, self) => {
    x += dx; y += dy;
    while (inb(x, y)) {
      if (occ[y * w + x] !== -1 || self.has(y * w + x)) return false;
      x += dx; y += dy;
    }
    return true;
  };

  const tries = w * h * 40;
  for (let t = 0; t < tries; t++) {
    const sx = rng() * w | 0, sy = rng() * h | 0;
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
      if (last && rng() < .55) {
        d = opts.find(o => o[0] === last[0] && o[1] === last[1]) || opts[rng() * opts.length | 0];
      } else d = opts[rng() * opts.length | 0];
      const nx = cx + d[0], ny = cy + d[1];
      cells.push([nx, ny]); self.add(ny * w + nx); last = d;
    }
    if (cells.length < 2) continue;

    const first = rng() < .5 ? 0 : 1;
    for (let k = 0; k < 2; k++) {
      const side = (first + k) % 2;
      const cs = side ? cells.slice().reverse() : cells;
      const a = cs[cs.length - 2], b = cs[cs.length - 1];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      if (rayFree(b[0], b[1], dx, dy, self)) {
        const id = paths.length;
        paths.push({ id, cells: cs, dx, dy });
        for (const [x, y] of cs) occ[y * w + x] = id;
        break;
      }
    }
  }
  const covered = occ.reduce((n, v) => n + (v !== -1 ? 1 : 0), 0);
  return { w, h, paths, covered };
}

export function solvable(lv) {
  const { w, h, paths } = lv, owner = new Int16Array(w * h).fill(-1);
  paths.forEach(p => p.cells.forEach(([x, y]) => owner[y * w + x] = p.id));
  const gone = new Set();
  let progress = true;
  while (progress) {
    progress = false;
    for (const p of paths) {
      if (gone.has(p.id)) continue;
      const [hx, hy] = p.cells[p.cells.length - 1];
      let x = hx + p.dx, y = hy + p.dy, free = true;
      while (x >= 0 && y >= 0 && x < w && y < h) {
        const o = owner[y * w + x];
        if (o !== -1 && !gone.has(o)) { free = false; break; }
        x += p.dx; y += p.dy;
      }
      if (free) { gone.add(p.id); progress = true; }
    }
  }
  return gone.size === paths.length;
}

export function generate(level) {
  let best = null;
  for (let salt = 0; salt < 8; salt++) {
    const lv = makeLevel(level, salt);
    if (lv.paths.length < 3 || !solvable(lv)) continue;
    if (!best || lv.covered > best.covered) best = lv;
  }
  return best || makeLevel(level, 0);
}
