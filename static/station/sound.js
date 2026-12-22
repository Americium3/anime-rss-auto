// The station's sounds. voices.js makes them, sample by sample, in a worker; this file plays them. Nothing is loaded
// from a recording, and a browser only lets a page speak after a press, so nothing sounds before the first one.
//   window.Sound                  the switch (off, fx, all) and the level, for the settings
//   window.__sfx(name, o)         one sound; `x` places it left or right, `k` is how heavy the thing is, and whatever
//                                 else the voice takes (size, kind, speed) goes along
//   window.__train_sound(state)   called on every frame while there is a train: { s, v, dist, pan, inside, doors, engine }
//   window.__bed({ wind, clock }) how hard the wind blows in the trees, and how near the station clock is
//   window.__ride_sound(state)    called on every frame of the ride in: { u, v, P, open, step, out }, or { end: 1 }
// The same file is the worker: started as one, it has no document and only makes takes.
if (typeof document === 'undefined') {
  // ---- the workshop -----------------------------------------------------------------------------------------------
  const ready = import(new URL('voices.js', self.location.href).href).then((m) => {
    const by = {};
    for (const v of m.VOICES) by[v.name] = v;
    self.postMessage({ list: m.VOICES.map((v) => ({ name: v.name, takes: v.takes, loop: !!v.loop, gain: v.gain })) });
    return by;
  });
  self.onmessage = async (e) => {
    const { key, name, take, params, rate } = e.data,
      v = (await ready)[name],
      chs = v ? v.render(rate, take, params) : null;
    self.postMessage(
      { key, chs, rate },
      chs ? chs.map((x) => x.buffer) : [],
    );
  };
} else {
  const HERE = document.currentScript.src,
    LOUD = 1.6;
  const store = (k, v) => {
    try {
      localStorage.setItem(k, v);
    } catch (e) {
      // a private window may refuse; the choice then lasts as long as the page
    }
  };
  let kept = null,
    loud = NaN;
  try {
    kept = localStorage.getItem('sound');
    loud = parseFloat(localStorage.getItem('volume'));
  } catch (e) {
    // as above
  }
  const Sound = (window.Sound = {
    mode: ['off', 'fx', 'all'].includes(kept) ? kept : 'fx',
    volume: loud >= 0 && loud <= 1 ? loud : 0.6,
    set(mode) {
      Sound.mode = mode;
      store('sound', mode);
      if (mode === 'off') {
        hush();
        media.off();
      } else {
        media.on();
        wake();
        stock();
        bed();
        window.__sfx('bell');
      }
    },
    level(v) {
      Sound.volume = v;
      store('volume', v);
      if (out) out.gain.setTargetAtTime(v * v * LOUD, ctx.currentTime, 0.03);
    },
  });

  // ---- the shelf: takes that are made, being made, or wanted --------------------------------------------------------
  // Every voice has a few takes and the page keeps them all, so the same one is never heard twice running. A voice
  // that takes a number (the weight of a sign, the speed of a wheel) is kept in a few sizes.
  const SIZES = {
    flip: ['k', [0.4, 0.7, 1, 1.3]],
    drop: ['size', [0.5, 0.8, 1.2, 2]],
    panel: ['kind', [0, 1, 2, 3, 4, 5]],
    shut: ['kind', [0, 1, 2, 3, 4, 5]],
    joint: ['speed', [2.5, 4, 6, 8, 10, 13, 16, 20]],
  };
  // what the first press may ask for comes first; the rest is made when the page has a moment, or when it is asked for
  const FIRST = ['tick', 'bell', 'flip', 'panel', 'shut', 'drop', 'flip@0.4'],
    SOON = ['chime', 'door', 'brake', 'engine_idle', 'engine_load', 'roll', 'joint@10', 'joint@6', 'air'],
    BED = ['sea', 'breeze', 'birds'];
  const LEAN = /iP(hone|ad|od)|Android/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) || navigator.deviceMemory <= 4,
    WIDE = { sea: 1, breeze: 1 };
  const shelf = {}, // key -> { bufs: [AudioBuffer], made, last }
    waits = {}, // key -> [fn]
    urgent = [],
    later = [];
  let worker = null,
    list = null,
    busy = null,
    apart = null;
  const idle = window.requestIdleCallback ? (f) => requestIdleCallback(f, { timeout: 400 }) : (f) => setTimeout(f, 60);
  const nearest = (v, steps) => steps.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
  // the key a call is kept under, and the numbers the voice is given for it
  const keyOf = (name, o) => {
    const z = SIZES[name];
    if (!z) return [name, {}];
    const v = nearest(o && o[z[0]] !== undefined ? o[z[0]] : z[0] === 'kind' || z[0] === 'k' ? 1 : z[0] === 'speed' ? 10 : 1.2, z[1]);
    return [name + '@' + v, { [z[0]]: v }];
  };
  const parse = (key) => {
    const [name, v] = key.split('@'),
      z = SIZES[name];
    return [name, z ? { [z[0]]: v === undefined ? (z[0] === 'speed' ? 10 : 1) : +v } : {}];
  };
  const info = (name) => (list && list[name]) || { takes: 1, gain: 1 };
  const hire = () => {
    if (worker || apart) return;
    try {
      worker = new Worker(HERE, { type: 'module' });
      worker.onmessage = (e) => (e.data.list ? listed(e.data.list) : arrived(e.data.key, e.data.chs, e.data.rate));
      // a browser that cannot start it this way makes the takes on the page itself, a little at a time
      worker.onerror = () => {
        worker = null;
        bench();
      };
    } catch (e) {
      bench();
    }
  };
  const bench = () => {
    if (apart) return;
    apart = import(new URL('voices.js', HERE).href).then((m) => {
      const by = {};
      for (const v of m.VOICES) by[v.name] = v;
      listed(m.VOICES.map((v) => ({ name: v.name, takes: v.takes, loop: !!v.loop, gain: v.gain })));
      return by;
    });
    apart.catch(() => {});
    busy = null;
    next();
  };
  const listed = (l) => {
    list = {};
    for (const v of l) list[v.name] = v;
    next();
  };
  const want = (key, now) => {
    const s = shelf[key] || (shelf[key] = { bufs: [], made: 0, last: -1 }),
      [name] = parse(key),
      most = key.includes('@') || LEAN ? Math.min(3, info(name).takes) : info(name).takes;
    if (s.made >= most && list) return;
    const q = now ? urgent : later;
    if (!urgent.includes(key) && (now || !later.includes(key))) q.push(key);
    next();
  };
  const next = () => {
    if (busy || !list || (!worker && !apart)) return;
    const key = urgent.shift() || later.shift();
    if (!key) return;
    const [name, params] = parse(key),
      s = shelf[key] || (shelf[key] = { bufs: [], made: 0, last: -1 }),
      most = key.includes('@') || LEAN ? Math.min(3, info(name).takes) : info(name).takes;
    if (!list[name] || s.made >= most) return next();
    busy = key;
    // made at the rate the speaker runs at, once it is known, so nothing has to be converted on the way out
    const rate = ctx && (ctx.sampleRate === 44100 || ctx.sampleRate === 48000) ? ctx.sampleRate : 48000,
      job = { key, name, take: s.made++, params, rate };
    if (worker) worker.postMessage(job);
    else
      apart.then((by) =>
        idle(() => {
          arrived(key, by[name].render(rate, job.take, params), rate);
        }),
      );
    // the others of the same thing follow when nothing more pressing is asked for
    if (s.made < most && !later.includes(key)) later.push(key);
  };
  const arrived = (key, chs, rate) => {
    busy = null;
    if (chs) {
      // A phone has one small speaker and little room: there a take is kept in one channel, but for the sea and
      // the wind, which are nothing without their width.
      if (LEAN && chs.length > 1 && !WIDE[key]) {
        const a = chs[0],
          b = chs[1];
        for (let i = 0; i < a.length; i++) a[i] = (a[i] + b[i]) * 0.5;
        chs = [a];
      }
      const b = new AudioBuffer({ numberOfChannels: chs.length, length: chs[0].length, sampleRate: rate });
      chs.forEach((x, i) => b.copyToChannel(x, i));
      shelf[key].bufs.push(b);
      const who = waits[key] || [];
      delete waits[key];
      who.forEach((f) => f());
    }
    // A page that is never idle still gets its sounds: the making is in the worker, this only asks for the next one.
    if (urgent.length) next();
    else idle(next);
  };
  // one take of it, another than the last if there is another
  const pick = (key) => {
    const s = shelf[key];
    if (!s || !s.bufs.length) return null;
    let i = Math.floor(Math.random() * s.bufs.length);
    if (i === s.last && s.bufs.length > 1) i = (i + 1) % s.bufs.length;
    s.last = i;
    return s.bufs[i];
  };
  const stock = () => {
    if (Sound.mode === 'off') return;
    hire();
    FIRST.forEach((k) => want(k.includes('@') ? k : keyOf(k)[0], false));
    SOON.forEach((k) => want(k, false));
    if (Sound.mode === 'all') BED.forEach((k) => want(k, false));
  };

  // ---- the speaker ------------------------------------------------------------------------------------------------
  let ctx = null,
    out = null,
    due = 0;
  const held = []; // what was asked for while the speaker was still waking
  // An iPhone files what a page makes with Web Audio under ringer sounds, and its Silent Mode mutes those. While a
  // media element plays the page counts as media instead, so a second of silence goes round and round for as long as
  // the switch is on. `audioSession` asks for the same in one line where it exists.
  const PHONE = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const media = {
    el: null,
    src() {
      const hz = 8000,
        n = hz * 2,
        le = (v, k) => Array.from({ length: k }, (_, i) => String.fromCharCode((v >> (8 * i)) & 255)).join(''),
        w = 'RIFF' + le(36 + n, 4) + 'WAVEfmt ' + le(16, 4) + le(1, 2) + le(1, 2) + le(hz, 4) + le(hz * 2, 4) + le(2, 2) + le(16, 2) + 'data' + le(n, 4) + '\0'.repeat(n);
      return 'data:audio/wav;base64,' + btoa(w);
    },
    on() {
      if (!PHONE || document.hidden || Sound.mode === 'off') return;
      try {
        if (navigator.audioSession) navigator.audioSession.type = 'playback';
      } catch (e) {
        // an older phone has no such thing
      }
      let a = media.el;
      if (!a) {
        a = media.el = document.createElement('audio');
        a.loop = true;
        a.preload = 'auto';
        a.disableRemotePlayback = true;
        a.setAttribute('x-webkit-airplay', 'deny');
        a.src = media.src();
      }
      if (a.paused) {
        const p = a.play();
        if (p) p.catch(() => {});
      }
    },
    rest() {
      if (media.el) media.el.pause();
    },
    off() {
      media.rest();
      try {
        if (navigator.audioSession) navigator.audioSession.type = 'auto';
      } catch (e) {
        // as above
      }
    },
  };
  // The last thing before the speaker. Straight to half scale, then it leans over and never passes 0.9, so however
  // many sounds pile up nothing clips, and a single crack is not turned into a puff.
  const ceiling = () => {
    const c = new Float32Array(4097);
    for (let i = 0; i < c.length; i++) {
      const x = i / 2048 - 1,
        m = Math.abs(x);
      c[i] = m < 0.5 ? x : Math.sign(x) * (0.5 + 0.4 * Math.tanh((m - 0.5) / 0.4));
    }
    return c;
  };
  // A phone only believes a press that makes a sound there and then, so every waking plays one sample of nothing.
  const prime = () => {
    try {
      const s = ctx.createBufferSource();
      s.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      s.connect(ctx.destination);
      s.start(0);
    } catch (e) {
      // it only has to be tried
    }
  };
  const wake = () => {
    if (ctx) {
      // suspended by the page, or interrupted by a call or the lock screen: the next press brings it back
      if (ctx.state !== 'running') {
        due = performance.now() + 1000;
        const p = ctx.resume();
        if (p) p.catch(() => {});
        prime();
      }
      return;
    }
    ctx = new AudioContext({ latencyHint: 'interactive' });
    out = ctx.createGain();
    out.gain.value = Sound.volume * Sound.volume * LOUD;
    const top = ctx.createWaveShaper();
    top.curve = ceiling();
    top.oversample = '2x';
    out.connect(top).connect(ctx.destination);
    due = performance.now() + 1000;
    // made inside the press, and told to run inside it: a phone starts it suspended
    const p = ctx.resume();
    if (p) p.catch(() => {});
    prime();
    ctx.onstatechange = () => {
      if (ctx.state !== 'running') return;
      const now = performance.now();
      for (const h of held.splice(0)) if (now - h.t < 1000) window.__sfx(h.name, h.o);
      bed();
    };
    stock();
  };

  // ---- one sound --------------------------------------------------------------------------------------------------
  const start = (buf, pan, gain, at) => {
    const s = ctx.createBufferSource(),
      g = ctx.createGain(),
      p = ctx.createStereoPanner();
    s.buffer = buf;
    g.gain.value = gain;
    p.pan.value = Math.max(-0.8, Math.min(0.8, pan));
    s.connect(g).connect(p).connect(out);
    s.start(at || 0);
    return s;
  };
  // Sixteen boards can turn over in the same moment. Three of one kind within a tenth of a second is a crowd already.
  const recent = {};
  let trainAt = -1e9;
  window.__sfx = (name, o = {}) => {
    if (Sound.mode === 'off' || document.hidden) return;
    if (!ctx || ctx.state !== 'running') {
      // the speaker is still waking: it waits up to a second for it
      if (ctx && performance.now() < due && held.length < 12) held.push({ name, o, t: performance.now() });
      return;
    }
    // pulling out is heard from the loops when the scene drives them, and from one long take when it does not
    if (name === 'depart') {
      if (performance.now() - trainAt < 1500) return;
      name = 'pass';
    }
    const t = performance.now(),
      r = (recent[name] = (recent[name] || []).filter((q) => t - q < 110));
    if (r.length >= (name === 'tick' ? 1 : 3)) return;
    r.push(t);
    const [key] = keyOf(name, o),
      play = () => {
        const b = pick(key);
        if (b && ctx.state === 'running' && !document.hidden) start(b, (o.x || 0) / 6, o.gain === undefined ? 1 : o.gain);
      };
    if (shelf[key] && shelf[key].bufs.length) return play();
    // not made yet: ask for it before everything else, and let it be late by a second at most
    const asked = performance.now();
    (waits[key] = waits[key] || []).push(() => {
      if (performance.now() - asked < 1000) play();
    });
    hire();
    want(key, true);
  };
  // the scene may say what it is about to need
  window.__sfx.warm = (names) => names.forEach((n) => want(n.includes('@') ? n : keyOf(n)[0], false));

  // ---- loops ------------------------------------------------------------------------------------------------------
  // A loop runs from the moment it is first wanted and is turned up and down, never stopped and started: starting is
  // what a machine does.
  const loops = {};
  const loop = (key, to, name = key) => {
    let l = loops[key];
    if (!l) {
      const b = pick(name);
      if (!b) {
        want(name, false);
        return null;
      }
      const s = ctx.createBufferSource(),
        g = ctx.createGain();
      s.buffer = b;
      s.loop = true;
      g.gain.value = 0;
      s.connect(g).connect(to);
      s.start(0, Math.random() * b.duration);
      l = loops[key] = { s, g, level: info(name).gain };
    }
    return l;
  };
  const turn = (key, to, gain, rate, name) => {
    const l = loop(key, to, name);
    if (!l) return;
    l.g.gain.setTargetAtTime(gain * l.level, ctx.currentTime, 0.12);
    if (rate) l.s.playbackRate.setTargetAtTime(rate, ctx.currentTime, 0.12);
  };
  const hush = () => {
    if (!ctx) return;
    for (const k in loops) {
      const l = loops[k];
      delete loops[k];
      l.g.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
      setTimeout(() => l.s.stop(), 2500);
    }
  };

  // the bed: water against the wall, wind in the leaves, a far bird now and then; only when all of it is asked for
  // `through` is how much of it gets in: all of it on the platform, none in a carriage with its doors shut
  let wind = 0.5,
    clock = 0,
    through = 1;
  const bed = () => {
    if (!ctx || ctx.state !== 'running' || Sound.mode === 'off') return;
    const on = Sound.mode === 'all' ? 1 : 0;
    if (!on && !loops.sea && !loops.breeze && !loops.birds && !loops.clock) return;
    turn('sea', out, on * through);
    turn('breeze', out, on * through * (0.35 + 1.1 * wind), 0.92 + 0.2 * wind);
    turn('birds', out, on * through);
    if (clock > 0 || loops.clock) turn('clock', out, on * through * clock);
  };
  window.__bed = (o = {}) => {
    if (o.wind !== undefined) wind = Math.max(0, Math.min(1, o.wind));
    if (o.clock !== undefined) clock = Math.max(0, Math.min(1, o.clock));
    bed();
  };
  // a loop that was not made yet when the bed was laid joins it when it arrives
  setInterval(() => {
    if (ctx && ctx.state === 'running' && Sound.mode === 'all' && !(loops.sea && loops.breeze && loops.birds)) bed();
    // and a train that is no longer spoken of falls silent
    if (ctx && rail && performance.now() - trainAt > 600) quiet();
    // and a ride that is no longer spoken of is over; a slow machine may hold a frame for a second, though
    if (ride && performance.now() - ride.at > 2500) rideEnd();
  }, 200);

  // ---- the train --------------------------------------------------------------------------------------------------
  // Made from what the scene says on every frame, so it is always where the picture is.
  //   s       metres along the line          v       metres a second (either sign)
  //   dist    metres from the listener        pan     -1 left to 1 right
  //   inside  0 on the platform, 1 in a seat  doors   0 shut to 1 open
  //   engine  0 idling to 1 pulling; left out, it is read from how the speed changes
  const BOGIES = [2.1, 9.4, 13.85, 21.15],
    JOINT = 10;
  let rail = null,
    was = null,
    pull = 0;
  const quiet = () => {
    for (const k of ['engine_idle', 'engine_load', 'roll', 'air', 'wind_in']) if (loops[k]) loops[k].g.gain.setTargetAtTime(0, ctx.currentTime, 0.25);
    was = null;
  };
  window.__train_sound = (o = {}) => {
    trainAt = performance.now();
    if (Sound.mode === 'off' || !ctx || ctx.state !== 'running' || document.hidden) return;
    if (!rail) {
      // everything of the train goes through one place: duller with distance, to one side, quieter
      const dull = ctx.createBiquadFilter(),
        side = ctx.createStereoPanner(),
        g = ctx.createGain();
      dull.type = 'lowpass';
      dull.Q.value = 0.5;
      dull.connect(side).connect(g).connect(out);
      rail = { dull, side, g };
    }
    const now = ctx.currentTime,
      v = Math.abs(o.v || 0),
      inside = Math.max(0, Math.min(1, o.inside || 0)),
      doors = Math.max(0, Math.min(1, o.doors || 0)),
      dist = Math.max(0, o.dist || 0),
      // twice as far is half as loud, from six metres on; a seat is as near as it gets
      close = inside + (1 - inside) * Math.pow(6 / Math.max(6, dist), 1.15),
      // a carriage wall keeps the top out, an open door lets it in again
      top = inside ? 500 + 5000 * doors : 700 + 15000 * Math.pow(close, 1.5);
    rail.dull.frequency.setTargetAtTime(top, now, 0.1);
    rail.side.pan.setTargetAtTime(Math.max(-0.9, Math.min(0.9, (o.pan || 0) * (1 - inside))), now, 0.1);
    rail.g.gain.setTargetAtTime(close * (inside ? 0.7 : 1), now, 0.1);
    // pulling or not: said outright, or read from the speed gaining
    const t = performance.now() / 1000;
    if (o.engine !== undefined) pull = Math.max(0, Math.min(1, o.engine));
    else if (was && t > was.t) {
      const acc = (v - was.v) / (t - was.t),
        aim = Math.max(0, Math.min(1, acc / 1.2));
      pull += (aim - pull) * Math.min(1, (t - was.t) * 3);
    }
    turn('engine_idle', rail.dull, 1 - 0.8 * pull, 1 + 0.25 * pull);
    turn('engine_load', rail.dull, pull, Math.max(0.7, Math.min(1.5, 0.72 + 0.045 * v)));
    turn('roll', rail.dull, Math.min(1.3, Math.pow(v / 10, 1.3)), Math.max(0.3, Math.min(2.2, v / 10)));
    turn('air', rail.dull, v < 0.5 ? 1 : 0);
    if (inside > 0 || loops.wind_in) turn('wind_in', out, inside * Math.min(1, v / 8), 0.8 + 0.03 * v);
    // a joint every ten metres of rail, and four bogies to cross each
    if (was && o.s !== undefined && v > 1.2 && Math.abs(o.s - was.s) < 5) {
      for (const b of BOGIES) {
        if (Math.floor((o.s + b) / JOINT) === Math.floor((was.s + b) / JOINT)) continue;
        const [key] = keyOf('joint', { speed: v }),
          buf = pick(key);
        if (buf) {
          const s = ctx.createBufferSource(),
            g = ctx.createGain();
          s.buffer = buf;
          g.gain.value = Math.min(1, 0.45 + v / 18);
          s.connect(g).connect(rail.dull);
          s.start();
        } else want(key, false);
      }
    }
    was = { s: o.s === undefined ? 0 : o.s, v, t };
  };

  // ---- the ride in -----------------------------------------------------------------------------------------------
  // The page opens in a seat of the railcar as it comes in. Everything is read from what the picture says on each
  // frame, so the sound can join in the middle if the browser only lets it speak then.
  //   u     seconds since the brake began (below 0: still under way)      v    metres a second
  //   P     the second it stands still       open   the second the doors begin       out   0 in the seat to 1 outside
  const RIDE = ['roll', 'wind_in', 'engine_idle', 'strap', 'brake', 'chime', 'door', 'joint@16', 'joint@13', 'joint@10', 'joint@6', 'joint@4', 'joint@2.5'];
  let ride = null;
  const rideEnd = () => {
    if (!ride) return;
    const r = ride;
    ride = null;
    through = 1;
    if (r.g && ctx) {
      // the inside is gone within a third of a second, and the station is all there is
      r.g.gain.cancelScheduledValues(ctx.currentTime);
      r.g.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
      for (const k of ['ride:roll', 'ride:wind_in', 'ride:engine_idle']) {
        const l = loops[k];
        if (!l) continue;
        delete loops[k];
        setTimeout(() => l.s.stop(), 1200);
      }
      setTimeout(() => r.g.disconnect(), 1500);
    }
    bed();
  };
  window.__ride_sound = (o = {}) => {
    if (o.end) return rideEnd();
    const now = performance.now();
    if (!ride) {
      ride = { at: now, d: 0, did: {}, strap: 0, g: null, dull: null, warm: false };
      through = 0;
    }
    // the way gone is kept even while nothing can be heard, so the joints fall where the rails have them
    const dt = Math.min(0.1, (now - ride.at) / 1000),
      v = Math.max(0, o.v || 0),
      d0 = ride.d;
    ride.at = now;
    ride.d += v * dt;
    if (Sound.mode === 'off') return;
    if (!ride.warm) {
      ride.warm = true;
      hire();
      RIDE.forEach((k) => want(k, false));
      if (Sound.mode === 'all') BED.forEach((k) => want(k, false));
    }
    // A browser that knows the page, or has it installed, lets it speak without a press; the others leave the speaker
    // asleep, and the first press wakes it as usual.
    if (!ctx && !document.hidden) wake();
    if (!ctx || ctx.state !== 'running' || document.hidden) return;
    if (!ride.g) {
      // what comes through the floor and the walls is dull; what is in the carriage with you is not
      ride.dull = ctx.createBiquadFilter();
      ride.dull.type = 'lowpass';
      ride.dull.Q.value = 0.5;
      ride.dull.frequency.value = 900;
      ride.g = ctx.createGain();
      ride.dull.connect(ride.g).connect(out);
    }
    const t = ctx.currentTime,
      u = o.u === undefined ? -1 : o.u,
      P = o.P === undefined ? 3.2 : o.P,
      open = o.open === undefined ? 3.4 : o.open,
      away = Math.max(0, Math.min(1, o.out || 0)),
      // the leaves run from 0.42 to 1.42 s after they begin
      gap = Math.max(0, Math.min(1, (u - open - 0.35) / 1.05)),
      shot = (name, params, gain, to, pan) => {
        const [key] = keyOf(name, params),
          b = pick(key);
        if (!b) return want(key, true);
        const s = ctx.createBufferSource(),
          g = ctx.createGain();
        s.buffer = b;
        g.gain.value = gain;
        if (pan) {
          const p = ctx.createStereoPanner();
          p.pan.value = pan;
          s.connect(g).connect(p).connect(to);
        } else s.connect(g).connect(to);
        s.start();
      },
      once = (name, when, f) => {
        if (!when || ride.did[name]) return;
        ride.did[name] = 1;
        f();
      };
    ride.g.gain.setTargetAtTime(1 - away, t, 0.1);
    ride.dull.frequency.setTargetAtTime(900 + 5000 * gap, t, 0.15);
    turn('ride:roll', ride.dull, Math.min(1.2, Math.pow(v / 10, 1.3)) * 0.9, Math.max(0.3, Math.min(2.2, v / 10)), 'roll');
    turn('ride:wind_in', ride.dull, Math.min(1, v / 8), 0.8 + 0.03 * v, 'wind_in');
    turn('ride:engine_idle', ride.dull, 0.22 + 0.45 * Math.min(1, v / 15), 1 + 0.02 * v, 'engine_idle');
    // the two bogies under this carriage, and a joint every ten metres: the last ones come slowly
    if (v > 1) for (const b of [0, 7.3]) if (Math.floor((ride.d + b) / 10) !== Math.floor((d0 + b) / 10)) shot('joint', { speed: v }, 0.7, ride.dull);
    // the straps swing forward as it slows
    if (u >= 0 && u < P && v > 0.5 && now > ride.strap) {
      ride.strap = now + 350 + 700 * Math.random();
      shot('strap', {}, 0.5 + 0.4 * Math.random(), ride.g, Math.random() * 1.2 - 0.6);
    }
    // the discs sing for about 1.37 s in the take, and that has to end as it stands
    once('brake', u >= P - 1.4 && u < P - 0.8, () => shot('brake', {}, 0.5, ride.g));
    // a breath of nothing, then the chime and the doors
    once('chime', u >= open - 0.02 && u < open + 0.6, () => shot('chime', {}, 0.9, out));
    once('door', u >= open && u < open + 0.5, () => shot('door', {}, 1, out));
    // the station comes in through the doors, and is all there is once you are out
    if (u > open) {
      through = gap * (0.35 + 0.65 * away);
      bed();
    }
  };

  // ---- the first press, and a tab that is put away ----------------------------------------------------------------
  // On a phone a finger coming down is no leave to speak; its lifting is, and a click, and a key.
  const first = () => {
    if (Sound.mode === 'off') return;
    const u = navigator.userActivation;
    if (u && !u.isActive) return;
    media.on();
    wake();
  };
  for (const k of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) addEventListener(k, first, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      media.rest();
      if (ctx) ctx.suspend();
    } else if (ctx && Sound.mode !== 'off') {
      media.on();
      // after a call or the lock screen this may be refused until the next press; that press asks again
      const p = ctx.resume();
      if (p) p.catch(() => {});
    }
  });
  // a page brought back from the browser's store of visited pages finds its speaker asleep
  addEventListener('pageshow', () => {
    if (ctx && !document.hidden && Sound.mode !== 'off' && ctx.state !== 'running') {
      const p = ctx.resume();
      if (p) p.catch(() => {});
    }
  });
  // the takes for the first press are made before it, while the page is still settling
  if (Sound.mode !== 'off') idle(stock);
}
