// The station's sounds, all made here from oscillators and noise: there are no recordings to load. A browser only lets a
// page speak after a press, so nothing sounds before the first one.
//   window.Sound   the switch and the level, for the settings
//   window.__sfx   one sound by name; `x` places it left or right, `k` is how heavy the thing is
{
  const LOUD = 3.4;
  const store = (k, v) => localStorage.setItem(k, v);
  const kept = localStorage.getItem('sound'),
    loud = parseFloat(localStorage.getItem('volume'));
  const Sound = (window.Sound = {
    mode: ['off', 'fx', 'all'].includes(kept) ? kept : 'fx',
    volume: loud >= 0 && loud <= 1 ? loud : 0.6,
    set(mode) {
      Sound.mode = mode;
      store('sound', mode);
      if (mode === 'off') sea(false);
      else {
        wake();
        sea(mode === 'all');
        window.__sfx('bell');
      }
    },
    level(v) {
      Sound.volume = v;
      store('volume', v);
      if (out) out.gain.setTargetAtTime(v * v * LOUD, ctx.currentTime, 0.03);
    },
  });

  let ctx, out, hall, noise, shore;
  const wake = () => {
    if (ctx) return ctx.state === 'suspended' && ctx.resume();
    ctx = new AudioContext({ latencyHint: 'interactive' });
    out = ctx.createGain();
    out.gain.value = Sound.volume * Sound.volume * LOUD;
    const soft = ctx.createDynamicsCompressor();
    soft.threshold.value = -16;
    soft.ratio.value = 5;
    out.connect(soft).connect(ctx.destination);
    const n = ctx.sampleRate * 2;
    noise = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    // an open platform over water: a short, bright echo
    const len = ctx.sampleRate * 1.5,
      echo = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const e = echo.getChannelData(c);
      for (let i = 0; i < len; i++) e[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.4);
    }
    hall = ctx.createConvolver();
    hall.buffer = echo;
    const wet = ctx.createGain();
    wet.gain.value = 0.2;
    hall.connect(wet).connect(out);
  };

  // where a voice goes: a place from left to right, dry and into the echo
  const place = (x = 0) => {
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-0.8, Math.min(0.8, x / 6));
    p.connect(out);
    p.connect(hall);
    return p;
  };
  const swell = (g, t, a, peak, d) => {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  };
  const tone = (to, f, o = {}) => {
    const t = ctx.currentTime + (o.at || 0),
      s = ctx.createOscillator(),
      g = ctx.createGain();
    s.type = o.type || 'sine';
    s.frequency.setValueAtTime(f, t);
    if (o.to) s.frequency.exponentialRampToValueAtTime(o.to, t + (o.a || 0.003) + (o.d || 0.2));
    swell(g, t, o.a || 0.003, o.g || 0.1, o.d || 0.2);
    s.connect(g).connect(to);
    s.start(t);
    s.stop(t + (o.a || 0.003) + (o.d || 0.2) + 0.05);
  };
  const air = (to, f, o = {}) => {
    const t = ctx.currentTime + (o.at || 0),
      s = ctx.createBufferSource(),
      b = ctx.createBiquadFilter(),
      g = ctx.createGain(),
      end = t + (o.a || 0.004) + (o.d || 0.1);
    s.buffer = noise;
    s.loop = true;
    b.type = o.type || 'bandpass';
    b.Q.value = o.q ?? 1;
    b.frequency.setValueAtTime(f, t);
    if (o.to) b.frequency.exponentialRampToValueAtTime(o.to, end);
    swell(g, t, o.a || 0.004, o.g || 0.1, o.d || 0.1);
    s.connect(b).connect(g).connect(to);
    s.start(t, Math.random());
    s.stop(end + 0.05);
  };
  // a struck bell: a few partials that are not quite in tune with each other
  const bell = (to, f, at, g = 0.09, d = 1.5) => {
    for (const [k, v, l] of [
      [1, 1, 1],
      [2.01, 0.42, 0.6],
      [2.99, 0.22, 0.4],
      [5.4, 0.08, 0.16],
    ])
      tone(to, f * k, { at, g: g * v, d: d * l });
  };

  const VOICE = {
    // an enamelled board clapping over
    flip: (to, k = 1) => {
      air(to, 2300, { g: 0.05 * k, d: 0.05, q: 0.8 });
      tone(to, 330 + 90 / k, { g: 0.05 * k, d: 0.07, to: 200, type: 'triangle' });
    },
    tick: (to) => tone(to, 1900, { g: 0.014, d: 0.035, type: 'triangle' }),
    // a drop on the water
    drop: (to) => {
      tone(to, 520, { g: 0.1, d: 0.12, to: 1250 });
      tone(to, 760, { at: 0.11, g: 0.05, d: 0.1, to: 1700 });
    },
    bell: (to) => {
      bell(to, 1046.5, 0);
      bell(to, 1568, 0.13, 0.07);
    },
    // the platform chime: four notes going up, because something has arrived
    chime: (to) => [659.3, 784, 880, 1174.7].forEach((f, i) => bell(to, f, i * 0.23, 0.085, 1.7)),
    door: (to) => {
      air(to, 900, { g: 0.09, a: 0.03, d: 0.35, to: 3200, q: 0.6 });
      air(to, 240, { at: 0.16, g: 0.12, a: 0.2, d: 0.6, q: 1.2 });
      tone(to, 90, { at: 0.86, g: 0.16, d: 0.16, to: 55 });
    },
    brake: (to) => {
      air(to, 3100, { g: 0.03, a: 0.5, d: 1.2, to: 1500, q: 14 });
      air(to, 300, { g: 0.2, a: 0.4, d: 1.3, to: 110, q: 0.7 });
    },
    // pulling out: the motors climb, then the joints of the rails go by
    depart: (to) => {
      for (const [f, e, at] of [
        [150, 215, 0],
        [200, 300, 0.7],
        [260, 420, 1.4],
      ])
        tone(to, f, { at, g: 0.045, a: 0.25, d: 0.8, to: e, type: 'sawtooth' });
      [1.5, 1.66, 2.3, 2.44, 2.95, 3.07].forEach((at, i) => air(to, 170, { at, g: 0.26 - i * 0.03, d: 0.09, q: 2 }));
    },
    // a panel: something on steel swinging in, and out again
    panel: (to) => {
      air(to, 700, { g: 0.09, a: 0.06, d: 0.26, to: 2400, q: 0.7 });
      bell(to, 1318.5, 0.16, 0.022, 0.5);
    },
    shut: (to) => {
      air(to, 2000, { g: 0.035, a: 0.03, d: 0.2, to: 600, q: 0.7 });
      tone(to, 240, { at: 0.12, g: 0.05, d: 0.09, to: 150, type: 'triangle' });
    },
  };

  // small waves against the platform, only when it is asked for
  const sea = (on) => {
    if (!on || !ctx) {
      if (shore) {
        const s = shore;
        shore = null;
        s.g.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
        setTimeout(() => s.src.forEach((n) => n.stop()), 2500);
      }
      return;
    }
    if (shore) return;
    const g = ctx.createGain();
    g.gain.value = 0;
    g.gain.setTargetAtTime(1, ctx.currentTime, 1.5);
    g.connect(out);
    const src = [];
    for (const [f, level, rate, pan] of [
      [420, 0.05, 0.11, -0.5],
      [650, 0.032, 0.17, 0.4],
      [2600, 0.006, 0.07, 0.1],
    ]) {
      const s = ctx.createBufferSource(),
        b = ctx.createBiquadFilter(),
        v = ctx.createGain(),
        lfo = ctx.createOscillator(),
        depth = ctx.createGain(),
        p = ctx.createStereoPanner();
      s.buffer = noise;
      s.loop = true;
      s.playbackRate.value = 0.8 + rate;
      b.type = 'lowpass';
      b.frequency.value = f;
      v.gain.value = level;
      lfo.frequency.value = rate;
      depth.gain.value = level * 0.75;
      lfo.connect(depth).connect(v.gain);
      p.pan.value = pan;
      s.connect(b).connect(v).connect(p).connect(g);
      s.start();
      lfo.start();
      src.push(s, lfo);
    }
    shore = { g, src };
  };

  // Sixteen boards can turn over in the same moment. Three of one kind within a tenth of a second is a crowd already.
  const recent = {};
  window.__sfx = (name, o = {}) => {
    if (Sound.mode === 'off' || !ctx || ctx.state !== 'running' || document.hidden || !VOICE[name]) return;
    const t = performance.now(),
      r = (recent[name] = (recent[name] || []).filter((q) => t - q < 110));
    if (r.length >= (name === 'tick' ? 1 : 3)) return;
    r.push(t);
    VOICE[name](place(o.x), o.k);
  };

  const first = () => {
    if (Sound.mode === 'off') return;
    wake();
    if (Sound.mode === 'all') sea(true);
  };
  addEventListener('pointerdown', first, { capture: true });
  addEventListener('keydown', first, { capture: true });
  document.addEventListener('visibilitychange', () => {
    if (ctx) document.hidden ? ctx.suspend() : ctx.resume();
  });
}
