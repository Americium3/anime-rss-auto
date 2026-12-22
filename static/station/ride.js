// The way in: you are on the train. This side of it sets the carriage going (carriage.js, in a worker of its own), writes
// the display over its door, and hands the picture over to the station when arrive.js says so.
{
  const $ = document.getElementById('ride'),
    L = window.__load,
    here = document.currentScript.src.replace(/ride\.js.*$/, ''),
    calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let cv = $.querySelector('canvas'),
    send = () => {},
    kill = () => {};
  const hear = (m) => {
      if (m.got) L.got(m.got);
      if (m.up) {
        $.classList.add('up');
        // the small picture behind it has done its work, and the station has to be seen through the panes later on
        setTimeout(() => ($.style.background = 'none'), 320);
      }
      if (m.error) console.warn('ride:', m.error);
      dispatchEvent(new CustomEvent('ride', { detail: m }));
    },
    size = () => ({ size: [innerWidth, innerHeight, Math.min(2.5, devicePixelRatio || 1), L.fit(innerWidth, innerHeight)] });
  const inPage = () =>
    new Promise((ok) => {
      const s = document.createElement('script');
      s.src = here + 'carriage.js';
      s.onload = () => {
        send = window.Carriage.run(cv, hear, here + 'art/') || send;
        ok();
      };
      document.head.append(s);
    });
  // ---- the display: small lamps, 272 by 35 of them
  const LW = 272,
    LH = 35,
    board = document.createElement('canvas'),
    x = board.getContext('2d');
  board.width = LW;
  board.height = LH;
  const blossom = (cx, cy, r, c) => {
    x.fillStyle = c;
    for (let i = 0; i < 5; i++) {
      x.save();
      x.translate(cx, cy);
      x.rotate(i * 1.25664);
      x.beginPath();
      x.moveTo(0, 0);
      x.bezierCurveTo(-r * 0.75, -r * 0.3, -r * 0.65, -r * 0.95, -r * 0.14, -r);
      x.lineTo(0, -r * 0.8);
      x.lineTo(r * 0.14, -r);
      x.bezierCurveTo(r * 0.65, -r * 0.95, r * 0.75, -r * 0.3, 0, 0);
      x.fill();
      x.restore();
    }
  };
  const FACE = 'Lcd, Wenkai, sans-serif';
  // the largest size at which the words fit
  const words = (s, max, wide) => {
    let k = max;
    do x.font = `${k}px ${FACE}`;
    while (x.measureText(s).width > wide && --k > 9);
    return x.measureText(s).width;
  };
  let told = '';
  L.board = ({ label, text, name, at }) => {
    const col = Math.round(at * 78),
      now = [label, text, name, col].join('|');
    if (now === told) return;
    told = now;
    x.fillStyle = '#000';
    x.fillRect(0, 0, LW, LH);
    x.textBaseline = 'middle';
    if (!name) {
      const w = words(text, 24, LW - 12);
      x.fillStyle = '#ffc24a';
      x.fillText(text, (LW - w) / 2, 18.5);
    } else {
      const a = words(label, 15, 60);
      x.fillStyle = '#58f0a0';
      x.fillText(label, 6, 19);
      words(text, 28, 160 - a);
      x.fillStyle = '#ffc24a';
      x.fillText(text, 14 + a, 18.5);
      // the line, how much of it is behind you, and you
      x.fillStyle = '#1d3f58';
      x.fillRect(176, 22, 78, 3);
      x.fillStyle = '#39b4ff';
      x.fillRect(176, 22, col, 3);
      for (const k of [0, 26, 52]) {
        x.fillStyle = k <= col ? '#d9f1ff' : '#3c6079';
        x.fillRect(175 + k, 21, 5, 5);
      }
      blossom(258, 23, 9, '#ff7fae');
      x.fillStyle = '#f4fbff';
      x.fillRect(168 + col, 9, 17, 8);
      x.fillStyle = '#39b4ff';
      x.fillRect(168 + col, 14, 17, 2);
      x.fillStyle = '#18303f';
      for (const k of [2, 7, 12]) x.fillRect(168 + col + k, 10, 3, 3);
    }
    createImageBitmap(board).then((led) => send({ led }, [led]));
  };
  if (!document.body.classList.contains('plain')) {
    const base = here + 'art/',
      onPage = () => inPage().then(() => (send({ calm, ...size() }), (told = ''), L.show?.()));
    if (cv.transferControlToOffscreen && window.Worker && !L.inPage) {
      const w = new Worker(here + 'carriage.js'),
        off = cv.transferControlToOffscreen();
      let given = false;
      w.onmessage = ({ data }) => {
        if (!data.none) return hear(data);
        // a browser that lends a worker a canvas but no way to draw on it: the page takes a new one and draws by itself
        if (given) return;
        given = true;
        w.terminate();
        kill = () => {};
        cv.replaceWith((cv = cv.cloneNode()));
        onPage();
      };
      w.onerror = (e) => console.warn('ride:', e.message);
      send = (m, t) => w.postMessage(m, t || []);
      kill = () => setTimeout(() => w.terminate(), 400);
      send({ canvas: off, base, calm, ...size() }, [off]);
    } else onPage();
    const fit = () => send(size());
    addEventListener('resize', fit);
    window.__ride = {
      send: (m) => send(m),
      end() {
        removeEventListener('resize', fit);
        send({ end: 1 });
        kill();
        send = () => {};
      },
    };
    document.fonts.load('20px Lcd', '站').then(() => ((told = ''), L.show?.()));
  }
}
