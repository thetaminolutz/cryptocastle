// All sound is synthesised here: a slow generative tune that brightens as Nilo climbs, plus effects.
const Sound = (() => {
  let ac, out, on = true, timer, beat = 0, lastTap = 0, height = 0;
  const scale = [0, 3, 5, 7, 10];
  const hz = n => 110 * 2 ** (n / 12);
  function note(f, len, vol, type = 'sine', delay = 0, slide = 0) {
    if (!ac || !on) return;
    const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + Math.min(.04, len / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(out); o.start(t); o.stop(t + len + .05);
  }
  function step() {
    if (!ac || !on || ac.state !== 'running') return;
    const up = height * 12 | 0;
    if (beat % 16 === 0) for (const n of [[0, 7, 15], [-4, 3, 12], [-7, 5, 8], [-2, 5, 10]][(beat / 16 | 0) % 4]) note(hz(n), 6.5, .05, 'triangle');
    if (Math.random() < .42) note(hz(12 + up + scale[Math.random() * 5 | 0] + (Math.random() < .3 ? 12 : 0)), 1.8, .045);
    beat++;
  }
  return {
    start() {
      try {
        if (!ac) {
          ac = new (window.AudioContext || window.webkitAudioContext)();
          out = ac.createGain(); out.gain.value = .8;
          const d = ac.createDelay(1), f = ac.createGain(); d.delayTime.value = .37; f.gain.value = .35;
          out.connect(ac.destination); out.connect(d); d.connect(f); f.connect(d); f.connect(ac.destination);
          timer = setInterval(step, 420);
        }
        if (ac.state !== 'running') ac.resume().catch(() => {});
      } catch {}
    },
    sleep() { ac?.suspend?.().catch(() => {}); },
    toggle(v) { on = v; },
    set height(v) { height = v; },
    tap(power, mass = 8) {
      const now = performance.now(); if (now - lastTap < 45) return; lastTap = now;
      const f = Math.max(70, 260 - mass * 6) + Math.random() * 40; // heavier things thud lower
      note(f, .18, Math.min(.26, .05 + power * .014 + mass * .002), 'triangle', 0, f * .45);
    },
    pearl(n) { note(hz(24 + scale[n % 5] + 12 * (n / 5 | 0)), .5, .1); },
    hold() { note(hz(12), .35, .12, 'triangle'); note(hz(19), .5, .09, 'sine', .07); },
    pulse() { note(90, .9, .3, 'sine', 0, 420); note(hz(31), 1.2, .08, 'triangle', .08); },
    zone() { [12, 19, 24].forEach((n, i) => note(hz(n), .9, .08, 'sine', i * .11)); },
    lose() { note(330, 1.1, .2, 'triangle', 0, 55); },
    win() { [12, 15, 19, 24, 27, 31, 36].forEach((n, i) => note(hz(n), 1.8, .1, 'triangle', i * .16)); }
  };
})();
