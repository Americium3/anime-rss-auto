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
