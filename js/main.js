import { data, persist, markComplete, setSound, exportCode, importCode, resetAll } from './storage.js';
import { setEnabled, sfx } from './audio.js';
import { createGame, MAX_HEARTS } from './game.js';
import { CONFIG, stageOf } from './config.js';

const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const MAX = CONFIG.maxLevel;          // last level (see config.js)
const STAGE = CONFIG.stageSize;       // levels per difficulty stage
const stageName = n => CONFIG.stages[stageOf(n)];
const DEV = new URLSearchParams(location.search).has('dev'); // adds a level jumper to the pause menu

setEnabled(data.sound);

/* ---------- navigation ---------- */
const SCREENS = ['menu', 'levels', 'game', 'settings', 'about'];
let current = 'menu', depth = 0;

function show(name, mode = 'push') {
  if (current === 'game' && name !== 'game') { game.stop(); closeOverlay(); }
  current = name;
  SCREENS.forEach(n => $('#' + n).classList.toggle('active', n === name));
  if (mode === 'push') { depth++; history.pushState({ s: name, d: depth }, ''); }
  else if (mode === 'replace') history.replaceState({ s: name, d: depth }, '');
  else depth = (history.state && history.state.d) || 0;
  if (name === 'menu') renderMenu();
  if (name === 'levels') { levelPage = null; renderLevels(); }
  if (name === 'settings') renderSettings();
  if (name === 'about') renderAbout();
}
function goBack() { depth > 0 ? history.back() : show('menu', 'replace'); }

window.addEventListener('popstate', e => {
  let s = e.state && e.state.s;
  if (!s || s === 'game') s = 'menu';
  show(s, 'pop');
});
document.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', () => { sfx.tap(); goBack(); }));
document.addEventListener('gesturestart', e => e.preventDefault()); // block pinch-zoom on iOS

/* ---------- game wiring ---------- */
const HEART = '<svg viewBox="0 0 24 24"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>';

/* ---------- hints ---------- */
// Hints left on the level being played. Every fresh start of a level (opening it, Reset,
// Restart level, Try again) refills them, because hints belong to one attempt.
const hintBank = new Map();
const hintsFor = n => n < CONFIG.hintsFromLevel ? Infinity : CONFIG.hintsPerLevel;
function hintsLeft(n) { if (!hintBank.has(n)) hintBank.set(n, hintsFor(n)); return hintBank.get(n); }

function renderHintBtn(level) {
  const left = hintsLeft(level), limited = left !== Infinity;
  $('#hintBadge').hidden = !limited;
  $('#hintBadge').textContent = limited ? left : '';
  $('#hint').disabled = limited && left <= 0;
  $('#hint').setAttribute('aria-label', limited ? 'Hint, ' + left + ' left' : 'Hint');
}

// Restarts the current level with full hints and hearts (Reset button, pause-menu Restart, R key).
function restartLevel() {
  hintBank.set(game.level, hintsFor(game.level));
  game.restart();
}

function useHint() {
  if (current !== 'game' || ovOpen() || game.hintActive) return;   // a hint already on screen costs nothing more
  const level = game.level, left = hintsLeft(level);
  if (left <= 0) return;
  if (game.hint() && left !== Infinity) hintBank.set(level, left - 1);
  renderHintBtn(level);
}

function renderHUD(s) {
  const hs = $('#hearts');
  if (hs.children.length !== MAX_HEARTS) hs.innerHTML = HEART.repeat(MAX_HEARTS);
  [...hs.children].forEach((h, i) => {
    h.classList.toggle('lost', i >= s.hearts);
    h.classList.remove('hit');
    if (s.hit && i === s.hearts) { void h.getBoundingClientRect(); h.classList.add('hit'); }
  });
  $('#lvl').textContent = 'Level ' + s.level;
  renderHintBtn(s.level);
  $('#left').textContent = s.left + (s.left === 1 ? ' line left' : ' lines left');
}

const game = createGame($('#c'), $('#stage'), {
  onUpdate: renderHUD,
  onWin: ({ level, hearts }) => {
    if (current !== 'game') return;
    markComplete(level);
    hintBank.delete(level);
    showWin(level, hearts);
  },
  onLose: () => { if (current === 'game') showLose(); }
});

function startLevel(n) {
  n = Math.max(1, Math.min(n, MAX));
  hintBank.set(n, hintsFor(n));   // a fresh start gets fresh hints
  closeOverlay();
  if (current !== 'game') show('game', 'push');
  game.start(n);
  $('#tip').textContent = n <= 2 ? 'Tap a line to slide it out the way its arrow points.'
    : n <= 4 ? 'A line can\u2019t leave if another line is in its way.'
    : n === CONFIG.hintsFromLevel ? 'Hints are limited from here: ' + CONFIG.hintsPerLevel + ' per level.'
    : n > 1 && (n - 1) % STAGE === 0 ? 'Stage ' + (stageOf(n) + 1) + ': ' + stageName(n) + '. Expect more blocked lines from here.' : '';
}

$('#pause').onclick = () => { if (current === 'game' && !ovOpen()) showPause(); };
$('#reset').onclick = () => { if (current === 'game' && !ovOpen()) restartLevel(); };
$('#hint').onclick = useHint;

/* ---------- overlay ---------- */
const ov = $('#ov');
const ovOpen = () => !ov.classList.contains('hidden');
function pill(label, cls, fn) { const b = el('button', 'pill ' + (cls || ''), label); b.onclick = () => { sfx.tap(); fn(b); }; return b; }
function openOverlay(title, text, nodes) {
  $('#ovT').textContent = title; $('#ovP').textContent = text || '';
  const B = $('#ovB'); B.replaceChildren(...nodes);
  ov.classList.remove('hidden');
  const first = B.querySelector('button'); if (first) first.focus({ preventScroll: true });
}
function closeOverlay() { ov.classList.add('hidden'); }

function showWin(level, hearts) {
  if (level >= MAX) {   // last level: finale instead of "Next level"
    openOverlay('You finished Arrowout!', 'All ' + MAX + ' levels cleared. Thanks for playing.',
      [pill('Levels', 'main', () => { closeOverlay(); show('levels', 'replace'); }),
       pill('Play again from level 1', '', () => startLevel(1)),
       pill('Main menu', '', () => { closeOverlay(); show('menu', 'replace'); })]);
    return;
  }
  if (level % STAGE === 0) {   // last level of a stage
    openOverlay('Stage ' + (stageOf(level) + 1) + ' cleared', stageName(level + 1) + ' levels come next. They are harder.',
      [pill('Next level', 'main', () => startLevel(level + 1)),
       pill('Levels', '', () => { closeOverlay(); show('levels', 'replace'); }),
       pill('Main menu', '', () => { closeOverlay(); show('menu', 'replace'); })]);
    return;
  }
  openOverlay('Level ' + level + ' cleared',
    hearts === MAX_HEARTS ? 'Flawless. No hearts lost.' : 'You finished with ' + hearts + (hearts === 1 ? ' heart' : ' hearts') + ' left.',
    [pill('Next level', 'main', () => startLevel(level + 1)),
     pill('Levels', '', () => { closeOverlay(); show('levels', 'replace'); }),
     pill('Main menu', '', () => { closeOverlay(); show('menu', 'replace'); })]);
}
function showLose() {
  openOverlay('Out of hearts', 'Each blocked tap costs one heart. Try the level again.',
    [pill('Try again', 'main', () => startLevel(game.level)),
     pill('Levels', '', () => { closeOverlay(); show('levels', 'replace'); }),
     pill('Main menu', '', () => { closeOverlay(); show('menu', 'replace'); })]);
}
function resume() { closeOverlay(); game.setPaused(false); }
function showPause() {
  game.setPaused(true);
  const nodes = [
    pill('Resume', 'main', resume),
    pill('Restart level', '', () => { closeOverlay(); restartLevel(); }),
    pill('Levels', '', () => { closeOverlay(); show('levels', 'replace'); }),
    pill('Main menu', '', () => { closeOverlay(); show('menu', 'replace'); }),
    pill('Sound: ' + (data.sound ? 'on' : 'off'), '', b => {
      setSound(!data.sound); setEnabled(data.sound); b.textContent = 'Sound: ' + (data.sound ? 'on' : 'off');
    })
  ];
  if (DEV) {
    let target = game.level;
    const step = el('div', 'stepper'), lab = el('span', '', 'Level ' + target);
    const prev = el('button', '', '\u2039'), next = el('button', '', '\u203A');
    prev.onclick = () => { target = Math.max(1, target - 1); lab.textContent = 'Level ' + target; };
    next.onclick = () => { target = Math.min(MAX, target + 1); lab.textContent = 'Level ' + target; };
    step.append(prev, lab, next);
    nodes.push(step, pill('Dev: jump to level', '', () => startLevel(target)));
  }
  openOverlay('Paused', '', nodes);
}

/* ---------- menu ---------- */
function renderMenu() {
  const fresh = data.completed.length === 0 && data.furthest === 1;
  const finished = data.completed.includes(MAX);
  $('#playLabel').textContent = finished ? 'Play again' : fresh ? 'Play' : 'Continue';
  $('#playSub').textContent = finished ? 'All ' + MAX + ' levels cleared' : 'Level ' + data.furthest;
  $('#foot').textContent = CONFIG.studio;
}
$('#playBtn').onclick = () => { sfx.tap(); startLevel(data.completed.includes(MAX) ? 1 : data.furthest); };
$('#levelsBtn').onclick = () => { sfx.tap(); levelPage = null; show('levels'); };
$('#settingsBtn').onclick = () => { sfx.tap(); show('settings'); };
$('#infoBtn').onclick = () => { sfx.tap(); show('about'); };

/* ---------- level select ---------- */
const PER_PAGE = STAGE;   // one page of the level select = one difficulty stage
const LOCK = '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
let levelPage = null;

function renderLevels() {
  const maxPage = Math.ceil(MAX / PER_PAGE) - 1;
  if (levelPage === null) levelPage = Math.floor((data.furthest - 1) / PER_PAGE);
  levelPage = Math.max(0, Math.min(levelPage, maxPage));
  const start = levelPage * PER_PAGE + 1, end = Math.min(start + PER_PAGE - 1, MAX);
  $('#pageLabel').innerHTML = start + '\u2013' + end + '<small>' + stageName(start) + '</small>';
  $('#prevPage').disabled = levelPage === 0;
  $('#nextPage').disabled = levelPage >= maxPage;
  $('#progress').textContent = data.completed.length + ' / ' + MAX + ' cleared';
  const done = new Set(data.completed), grid = $('#grid'), cells = [];
  for (let n = start; n <= end; n++) {
    const b = el('button', 'lv');
    if (n > data.furthest) {
      b.classList.add('locked'); b.disabled = true; b.innerHTML = LOCK; b.setAttribute('aria-label', 'Level ' + n + ', locked');
    } else {
      b.textContent = n;
      b.classList.add(done.has(n) ? 'done' : 'now');
      b.setAttribute('aria-label', 'Level ' + n + (done.has(n) ? ', cleared' : ''));
      b.onclick = () => { sfx.tap(); startLevel(n); };
    }
    cells.push(b);
  }
  grid.replaceChildren(...cells);
}
$('#prevPage').onclick = () => { levelPage--; renderLevels(); };
$('#nextPage').onclick = () => { levelPage++; renderLevels(); };

/* ---------- settings ---------- */
function setMsg(text, ok) { const m = $('#msg'); m.textContent = text || ''; m.className = 'msg' + (text ? (ok ? ' ok' : ' err') : ''); }
function renderSettings() {
  $('#soundBtn').setAttribute('aria-checked', String(data.sound));
  $('#exportWrap').hidden = true; $('#exportBox').value = ''; $('#importBox').value = ''; setMsg('');
  disarm();
}
$('#soundBtn').onclick = () => {
  setSound(!data.sound); setEnabled(data.sound);
  $('#soundBtn').setAttribute('aria-checked', String(data.sound));
  if (data.sound) sfx.hint();
};
$('#exportBtn').onclick = () => {
  const box = $('#exportBox'); box.value = exportCode();
  $('#exportWrap').hidden = false; box.focus(); box.select();
};
$('#copyBtn').onclick = async () => {
  const box = $('#exportBox'); box.focus(); box.select();
  let ok = false;
  try { await navigator.clipboard.writeText(box.value); ok = true; }
  catch (e) { try { ok = document.execCommand('copy'); } catch (e2) { /* ignore */ } }
  setMsg(ok ? 'Save code copied.' : 'Copy failed. Select the code and copy it manually.', ok);
};
$('#importBtn').onclick = () => {
  const r = importCode($('#importBox').value);
  setMsg(r.message, r.ok);
  if (r.ok) { $('#importBox').value = ''; setEnabled(data.sound); $('#soundBtn').setAttribute('aria-checked', String(data.sound)); }
};
let armTimer = 0;
function disarm() {
  clearTimeout(armTimer);
  const b = $('#resetAll'); b.classList.remove('armed'); b.textContent = 'Erase all progress';
}
$('#resetAll').onclick = () => {
  const b = $('#resetAll');
  if (!b.classList.contains('armed')) {
    b.classList.add('armed'); b.textContent = 'Tap again to erase everything';
    armTimer = setTimeout(disarm, 4000);
    return;
  }
  resetAll(); setEnabled(data.sound); disarm(); renderSettings(); setMsg('All progress erased.', true);
};

/* ---------- about ---------- */
function renderAbout() {
  $('#abName').textContent = CONFIG.name;
  $('#abVer').textContent = 'Version ' + CONFIG.version;
  $('#abStudio').textContent = CONFIG.studio;
  $('#abAuthor').textContent = CONFIG.author;
  $('#abCopy').textContent = '\u00A9 ' + CONFIG.year + ' ' + CONFIG.studio + '. All rights reserved.';
}

/* ---------- keyboard ---------- */
window.addEventListener('keydown', e => {
  if (e.target.matches('textarea,input')) return;
  if (e.key === 'Escape') {
    if (current === 'game') { ovOpen() ? ($('#ovT').textContent === 'Paused' && resume()) : showPause(); }
    else if (current !== 'menu') goBack();
  }
  if (current === 'game' && !ovOpen()) {
    if (e.key === 'h') useHint();
    if (e.key === 'r') restartLevel();
  }
});

/* ---------- boot ---------- */
persist();                                  // writes migrated / default save
history.replaceState({ s: 'menu', d: 0 }, '');
show('menu', 'replace');