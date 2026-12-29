// Save data lives in localStorage on the player's device.
// Shape: { v, furthest, completed:[levels], sound }
import { CONFIG } from './config.js';

const KEY = 'arrowout.save';
const VERSION = 2;
const MAX_LEVEL = CONFIG.maxLevel;   // levels are 1..maxLevel
const PARSE_LIMIT = 100000;          // sanity limit when reading save codes
const CODE_PREFIX = 'AO1';

const defaults = () => ({ v: VERSION, furthest: 1, completed: [], sound: true });
const isLevel = n => Number.isInteger(n) && n >= 1 && n <= MAX_LEVEL;
const toLevel = n => Number.isInteger(n) && n >= 1 ? Math.min(n, MAX_LEVEL) : 1;   // clamps old saves

function sanitize(o) {
  if (!o || typeof o !== 'object') return defaults();
  const completed = [...new Set((Array.isArray(o.completed) ? o.completed : []).filter(isLevel))].sort((a, b) => a - b);
  let furthest = toLevel(o.furthest);
  if (completed.length) furthest = Math.min(MAX_LEVEL, Math.max(furthest, completed[completed.length - 1] + 1));
  return { v: VERSION, furthest, completed, sound: o.sound !== false };
}

function read(k) {
  try { const v = localStorage.getItem(k); return v === null ? null : JSON.parse(v); }
  catch (e) { return null; }
}

function load() {
  const saved = read(KEY);
  if (saved) return sanitize(saved);

  // Migrate the early prototype's keys (level / best / sound).
  const level = read('arrowout.level'), best = read('arrowout.best'), sound = read('arrowout.sound');
  if (level || best) {
    const furthest = Math.max(toLevel(level), toLevel(best));
    const completed = [];
    for (let i = 1; i < furthest; i++) completed.push(i);
    return sanitize({ furthest, completed, sound: sound !== false });
  }
  return defaults();
}

export const data = load();

export function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* private mode: stays in memory */ }
}

export function markComplete(level) {
  if (!isLevel(level)) return;
  if (!data.completed.includes(level)) {
    data.completed.push(level);
    data.completed.sort((a, b) => a - b);
  }
  data.furthest = Math.min(MAX_LEVEL, Math.max(data.furthest, level + 1));
  persist();
}

export function setSound(on) { data.sound = !!on; persist(); }

export function resetAll() {
  Object.assign(data, defaults());
  persist();
}

/* ---------- save code (backup / transfer) ---------- */
function toRanges(arr) {
  const out = [];
  for (let i = 0; i < arr.length;) {
    let j = i;
    while (j + 1 < arr.length && arr[j + 1] === arr[j] + 1) j++;
    out.push(j > i ? arr[i] + '-' + arr[j] : String(arr[i]));
    i = j + 1;
  }
  return out.join(',');
}

function fromRanges(s) {
  const res = [];
  for (const part of String(s).split(',')) {
    if (!part) continue;
    const m = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!m) return null;
    const a = +m[1], b = m[2] ? +m[2] : a;
    if (a < 1 || b < a || b > PARSE_LIMIT) return null;
    for (let x = a; x <= Math.min(b, MAX_LEVEL); x++) res.push(x);   // anything above the last level is ignored
  }
  return res;
}

function checksum(str) { // FNV-1a, enough to catch typos and truncated codes
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

const b64 = s => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = s => atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));

export function exportCode() {
  const body = b64(JSON.stringify({ f: data.furthest, c: toRanges(data.completed), s: data.sound ? 1 : 0 }));
  return `${CODE_PREFIX}.${body}.${checksum(body)}`;
}

// Merges the code into the current save, so importing can never lower progress.
export function importCode(raw) {
  const code = String(raw || '').replace(/\s+/g, '');
  if (!code) return { ok: false, message: 'Paste a save code first.' };
  const parts = code.split('.');
  if (parts.length !== 3 || parts[0] !== CODE_PREFIX) return { ok: false, message: 'That is not an Arrowout save code.' };
  if (checksum(parts[1]) !== parts[2]) return { ok: false, message: 'The code looks incomplete or mistyped. Copy it again.' };
  let obj;
  try { obj = JSON.parse(unb64(parts[1])); } catch (e) { return { ok: false, message: 'The code could not be read.' }; }
  const completed = fromRanges(obj && obj.c);
  if (!completed || !Number.isInteger(obj.f) || obj.f < 1) return { ok: false, message: 'The code could not be read.' };

  const before = data.furthest;
  const merged = sanitize({
    furthest: Math.max(data.furthest, obj.f),
    completed: [...data.completed, ...completed],
    sound: data.sound
  });
  Object.assign(data, merged);
  persist();
  return { ok: true, message: merged.furthest > before ? `Progress restored. You can play up to level ${merged.furthest}.` : 'Code accepted. Your progress was already as far or further.' };
}