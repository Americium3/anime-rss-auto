// Helpers for the test page: load with  await import('/__bench.js')
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const ready = async () => {
  const t0 = performance.now();
  while (!document.body.dataset.ready && performance.now() - t0 < 25000) await nap(200);
};
// one more round of a still picture, and a wait until the card has really finished it
const round = async (t) => {
  window.__one = 1;
  __draw(t);
  window.__one = 0;
  const g = document.querySelector('canvas').getContext('webgl2'),
    s = g.fenceSync(g.SYNC_GPU_COMMANDS_COMPLETE, 0);
  g.flush();
  while (g.clientWaitSync(s, 0, 0) === g.TIMEOUT_EXPIRED) await nap(4);
  g.deleteSync(s);
};
// the canvas as a file in SHOTS. With &rounds=1 in the address the picture is gathered here, `n` rounds, each on its own
window.__shot = async (n, t = 14, k = /rounds=1\b/.test(location.search) ? 16 : 0) => {
  await ready();
  await nap(900);
  __draw(t);
  for (let i = 0; i < k; i++) await round(t);
  window.__one = 1;
  __draw(t);
  window.__one = 0;
  const b = await new Promise((r) => document.querySelector('canvas').toBlob(r, 'image/jpeg', 0.92));
  await fetch('/__shot/' + n + '.jpg', { method: 'POST', body: b });
  return [innerWidth, innerHeight, b.size, document.body.dataset.ready].join();
};
// milliseconds on the graphics card, pass by pass (mean of 60 frames), and on the main thread
window.__ms = async (t = 14, n = 60) => {
  await ready();
  window.__one = 1;
  for (let i = 0; i < 30; i++) __draw(t);
  __lens.ms = {};
  const c = [];
  for (let i = 0; i < n; i++) {
    const a = performance.now();
    __draw(t);
    c.push(performance.now() - a);
    if (i % 6 === 5) await nap(0);
  }
  await nap(120);
  __draw(t);
  window.__one = 0;
  const mid = (a) => {
      // the mean without the worst twentieth, which is other programs
      a = a.sort((x, y) => x - y).slice(0, Math.ceil(a.length * 0.95));
      return a.reduce((x, y) => x + y, 0) / a.length;
    },
    o = {};
  let s = 0;
  // a pass that had to wait for the main thread looks slow, so the fastest tenth is told as well
  const low = {};
  for (const k in __lens.ms) {
    s += o[k] = mid(__lens.ms[k]);
    low[k] = +__lens.ms[k].sort((x, y) => x - y)[Math.floor(__lens.ms[k].length * 0.1)].toFixed(2);
  }
  for (const k in o) o[k] = +o[k].toFixed(2);
  return JSON.stringify({ ...o, gpu: +s.toFixed(2), cpu: +mid(c).toFixed(2), low });
};
// look at the station from anywhere: the eye, what it looks at, and the lens in degrees
window.__from = async (x, y, z, a, b, c, fov = 40) => {
  await ready();
  const { cam } = await import('/static/station/main.js');
  window.__view ||=
    window.__tick.push(() => {
      const [p, q, f] = window.__eye;
      cam.clearViewOffset();
      cam.aspect = innerWidth / innerHeight;
      cam.fov = f;
      cam.position.set(...p);
      cam.up.set(0, 1, 0);
      cam.lookAt(...q);
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
    });
  window.__eye = [[x, y, z], [a, b, c], fov];
};
// draw calls and triangles: the mean and the worst of twelve frames
window.__draws = async (t = 14) => {
  await ready();
  const { renderer } = await import('/static/station/main.js'),
    i = renderer.info,
    c = [],
    k = [];
  window.__one = 1;
  i.autoReset = false;
  for (let n = 0; n < 12; n++) {
    i.reset();
    __draw(t);
    c.push(i.render.calls);
    k.push(i.render.triangles / 1e6);
  }
  i.autoReset = true;
  window.__one = 0;
  const m = (a) => a.reduce((x, y) => x + y) / a.length;
  return JSON.stringify({ calls: Math.round(m(c)), worst: Math.max(...c), mtri: +m(k).toFixed(2), worstM: +Math.max(...k).toFixed(2), programs: i.programs.length, textures: i.memory.textures });
};
// the ride at a moment: ?t=0&intro&ride=full, then u seconds after the brake (below 0: still under way). Both canvases.
window.__ride_at = async (name, u) => {
  await ready();
  while (!document.querySelector('#ride.up')) {
    await new Promise((r) => {
      const f = (e) => {
        removeEventListener('ride', f);
        r();
      };
      addEventListener('ride', f);
      setTimeout(f, 1500);
    });
    if (performance.now() > 20000) break;
  }
  window.__one = 1;
  const got = new Promise((r) => {
    const f = ({ detail }) => {
      if (!('walked' in detail)) return;
      if (Math.abs(detail.walked - u) > 0.02 && u >= 0) return;
      removeEventListener('ride', f);
      createImageBitmap(detail.blob).then(r);
    };
    addEventListener('ride', f);
    setTimeout(r, 9000);
  });
  if (u < 0) __ride.send({ walk: [2.4 - u, -1, 0] });
  else for (let i = 0; i < 3; i++) __draw(u);
  const b = await got;
  await nap(200);
  const a = document.querySelector('#stage canvas'),
    c = document.createElement('canvas');
  __draw(Math.max(0, u));
  c.width = a.width;
  c.height = a.height;
  const x = c.getContext('2d');
  x.drawImage(a, 0, 0, c.width, c.height);
  if (b && !document.querySelector('#ride.gone')) x.drawImage(b, 0, 0, c.width, c.height);
  if (!name) return c;
  const bl = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
  await fetch('/__shot/' + name + '.jpg', { method: 'POST', body: bl });
  return [name, u, c.width, c.height, bl.size].join();
};
// moments u0..u1 of the ride in one sheet, `cols` wide
window.__ride_sheet = async (name, us, cols, w) => {
  const pics = [];
  const h = Math.round((w * innerHeight) / innerWidth),
    c = document.createElement('canvas');
  c.width = cols * w;
  c.height = Math.ceil(us.length / cols) * h;
  const x = c.getContext('2d');
  for (let i = 0; i < us.length; i++) {
    const p = await __ride_at(null, us[i]);
    x.drawImage(p, (i % cols) * w, ((i / cols) | 0) * h, w, h);
  }
  const bl = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
  await fetch('/__shot/' + name + '.jpg', { method: 'POST', body: bl });
  return [c.width, c.height];
};

// A picture of the page with a panel up: the scene from its canvas, blurred as the page blurs it, and over it the page's own
// markup and style, drawn through an SVG. Everything it names is carried inside, because an SVG picture may load nothing.
const kept = new Map(),
  data = async (u) => {
    if (!kept.has(u)) {
      const b = await (await fetch(u)).blob();
      kept.set(u, await new Promise((ok) => Object.assign(new FileReader(), { onload: (e) => ok(e.target.result) }).readAsDataURL(b)));
    }
    return kept.get(u);
  },
  inline = async (s) => {
    for (const u of new Set([...s.matchAll(/url\("(\/static[^"]+)"\)/g)].map((m) => m[1]))) if (!/still|ride/.test(u)) s = s.replaceAll(`url("${u}")`, `url("${await data(u)}")`);
    return s;
  };
window.__panel = async (name, more = '') => {
  const w = innerWidth, h = innerHeight,
    k = Math.min(3, window.__pdpr || devicePixelRatio),
    css = await inline(document.querySelector('style').textContent),
    rem = getComputedStyle(document.documentElement).fontSize,
    top = document.createElement('div');
  for (const o of document.querySelectorAll('.panel[data-open="1"], #toast.show, .stale:not([hidden]), .gpick-list:not([hidden])')) top.append(o.cloneNode(true));
  const real = [...document.querySelectorAll('.panel[data-open="1"] input')];
  top.querySelectorAll('input').forEach((o, i) => o.setAttribute('value', real[i].value));
  for (const o of top.querySelectorAll('img')) (o.src = await data(o.src)), o.removeAttribute('loading');
  for (const o of top.querySelectorAll('*')) for (const t of [...o.attributes]) if (!/^[\w:-]+$/.test(t.name)) o.removeAttribute(t.name);
  const x = new XMLSerializer().serializeToString(top),
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" style="font-size:${rem}"><style>${css.replace(/&/g, '&amp;').replace(/</g, '&lt;')} *,*::before,*::after{animation:none!important;transition:none!important} html,body{background:none!important}</style><foreignObject width="${w}" height="${h}"><body xmlns="http://www.w3.org/1999/xhtml" class="${document.body.className} drawer-open" style="width:${w}px;height:${h}px;position:relative">${x}</body></foreignObject></svg>`,
    im = new Image();
  im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await im.decode();
  await new Promise((r) => setTimeout(r, 400));
  const c = Object.assign(document.createElement('canvas'), { width: w * k, height: h * k }),
    g = c.getContext('2d'),
    bg = (window.__bg ??= await (window.__one = 1, __draw(14), createImageBitmap(document.querySelector('canvas'))));
  g.filter = panelUp ? `blur(${6 * k}px)` : 'none';
  g.drawImage(bg, -20, -20, w * k + 40, h * k + 40);
  g.filter = 'none';
  if (panelUp) (g.fillStyle = 'rgb(24 66 120 / .16)'), g.fillRect(0, 0, w * k, h * k);
  g.drawImage(im, 0, 0, w * k, h * k);
  const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.93));
  await fetch('/__shot/' + name + '.jpg', { method: 'POST', body: b });
  return [name, c.width, c.height, b.size].join();
};
