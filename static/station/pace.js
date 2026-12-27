// How often the station is drawn. The screen may ask for a picture 174 times a second, but the graphics card also has
// other people's work to do. Three rules: never let pictures pile up in front of it; if it cannot keep the pace, take every
// second or third turn, evenly, rather than some turns and not others; and while nobody touches anything or another window
// has the keyboard, half or a third of the turns are plenty for petals and water.
export const pace = (R, { quick, sharp, calm }) => {
  const gl = R.getContext(),
    DEEPEST = 34, // milliseconds between two pictures; rather fewer pixels than fewer pictures than this
    gaps = new Float32Array(48);
  let period = 1000 / 60,
    g = 0,
    last = 0,
    turns = 0, // since the last picture
    waited = false,
    touched = performance.now();
  // over the last second or so
  let from = 0,
    drawn = 0,
    late = 0;
  // The pictures the card still has in hand. On a fast screen the next is due while the last one is still on its way from
  // here to the card and through it, and that is no sign of trouble. One that takes longer than this is.
  const LONG = 14, // milliseconds
    hand = [],
    behind = () => {
      while (hand.length && gl.getSyncParameter(hand[0].f, gl.SYNC_STATUS) !== gl.UNSIGNALED) gl.deleteSync(hand.shift().f);
      return hand.length > 0 && performance.now() - hand[0].t > LONG;
    };
  let load = 1, // every how many turns the card manages
    hold = 0, // seconds until it may try to be quicker
    patience = 4,
    rich = 0,
    poor = 0,
    limp = 0;
  for (const e of ['pointermove', 'pointerdown', 'wheel', 'keydown', 'touchmove']) addEventListener(e, () => (touched = performance.now()), { passive: true, capture: true });
  const floor = (now) => {
    if (!window.__settled) return 1;
    if (calm()) return Math.max(1, Math.floor(1000 / period / 42));
    if (!document.hasFocus()) return Math.max(1, Math.floor(1000 / period / 56));
    return now - touched > 7000 ? Math.max(1, Math.floor(1000 / period / 72)) : 1;
  };
  const judge = (n) => {
    const s = (n - from) / 1000,
      bad = late / Math.max(1, drawn),
      most = Math.max(1, Math.floor(DEEPEST / period));
    from = n;
    late = 0;
    const few = drawn;
    drawn = 0;
    // hardly any turns at all: the browser has put the page to sleep, and that says nothing about the machine
    if (s > 2.5 || few < 4) return;
    hold -= s;
    // one late picture in twenty is nothing once, but second after second it is a limp
    limp = bad > 0.04 ? limp + 1 : 0;
    if (bad > 0.15 || limp > 2) {
      limp = 0;
      rich = 0;
      if (load < most && (quick || load * period < 18)) {
        load++;
        hold = patience;
        patience = Math.min(60, patience * 1.6);
      } else if (++poor > 1 && sharp(0.8)) poor = 0;
      return;
    }
    poor = 0;
    if (bad > 0.02 || hold > 0) return;
    if (load > 1) {
      load--;
      hold = 2;
    } else {
      patience = Math.max(4, patience * 0.9);
      if (++rich > 12) {
        rich = 0;
        sharp(1.25);
      }
    }
  };
  return {
    // is it time for a picture?
    turn(n) {
      gaps[g++ % gaps.length] = n - last;
      last = n;
      if (g % gaps.length === 0) period = Math.max(2, Float32Array.from(gaps).sort()[gaps.length >> 2]);
      if (++turns < Math.max(load, floor(n))) return false;
      if (behind()) {
        if (turns < 60) {
          if (!waited) late++;
          waited = true;
          return false;
        }
        while (hand.length) gl.deleteSync(hand.shift().f);
      }
      return true;
    },
    drawn(n) {
      if (performance.now() - n > period * load * 0.95 && !waited) late++;
      hand.push({ f: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), t: performance.now() });
      gl.flush();
      waited = false;
      turns = 0;
      drawn++;
      if (n - from > 1000) judge(n);
    },
    get state() {
      return { period, load, floor: floor(performance.now()), patience };
    },
  };
};
