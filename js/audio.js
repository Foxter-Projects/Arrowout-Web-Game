let actx = null;
let enabled = true;

export function setEnabled(v) { enabled = !!v; }

function beep(freq, dur, type = 'sine', vol = .07, slide = 0, delay = 0) {
  if (!enabled) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    const t = actx.currentTime + delay;
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    o.connect(g); g.connect(actx.destination);
    o.start(t); o.stop(t + dur + .02);
  } catch (e) { /* audio is optional */ }
}

export const sfx = {
  out:  () => beep(380, .22, 'triangle', .08, 2.2),
  bad:  () => { beep(140, .25, 'square', .06, .6); if (navigator.vibrate) navigator.vibrate(60); },
  win:  () => [523, 659, 784, 1047].forEach((f, i) => beep(f, .25, 'triangle', .08, 0, i * .1)),
  lose: () => [330, 262, 196].forEach((f, i) => beep(f, .3, 'sawtooth', .05, 0, i * .14)),
  hint: () => beep(880, .12, 'sine', .05),
  tap:  () => beep(520, .06, 'sine', .04)
};
