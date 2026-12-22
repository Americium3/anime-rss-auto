// Helpers for walking the page with a real mouse: where every sign is, what it did, and what went wrong.
const M = await import('/static/station/main.js');
const { THREE, cam } = M;
const V = () => new THREE.Vector3();
window.__acts = [];
window.__errs = [];
const a0 = window.__act;
window.__act = (...a) => {
  __acts.push(a.join(':'));
  return a0(...a);
};
window.open = (u) => (__acts.push('open ' + u), null);
addEventListener('error', (e) => __errs.push(e.message));
addEventListener('unhandledrejection', (e) => __errs.push('rejected ' + e.reason));
const ce = console.error;
console.error = (...a) => {
  __errs.push(a.map(String).join(' ').slice(0, 300));
  ce(...a);
};
const f0 = window.fetch;
window.fetch = (u, o) => {
  if (o?.method && o.method !== 'GET') __acts.push(o.method + ' ' + u);
  return f0(u, o);
};
// the picture the mouse is aimed in is never wider than 1280
const F = () => (innerWidth > 1280 ? 1280 / innerWidth : 1);
window.__signs = () => {
  const out = {};
  for (const h of window.__hot) {
    let vis = true;
    for (let q = h; q; q = q.parent) if (!q.visible) vis = false;
    if (!vis) continue;
    const g = h.face;
    g.updateWorldMatrix(true, false);
    if (!g.geometry.boundingBox) g.geometry.computeBoundingBox();
    const b = g.geometry.boundingBox,
      P = (x, y) => {
        const p = V().set(x, y, 0).applyMatrix4(g.matrixWorld).project(cam);
        return [((p.x + 1) / 2) * innerWidth, ((1 - p.y) / 2) * innerHeight];
      },
      l = P(b.min.x, b.min.y),
      r = P(b.max.x, b.max.y);
    out[h.key + (h.key === 'show' ? h.show : (h.arg ?? ''))] = [(l[0] + r[0]) / 2, (l[1] + r[1]) / 2, Math.abs(r[0] - l[0]), Math.abs(r[1] - l[1])].map(Math.round);
  }
  return out;
};
// where to press, in the frame of the mouse: a sign by name (side -1 or 1 for the left or right half), or an element
window.__aim = (k, side = 0) => {
  let c;
  if (typeof k === 'string' && __signs()[k]) {
    const s = __signs()[k];
    c = [s[0] + side * s[2] * 0.36, s[1]];
  } else {
    const e = typeof k === 'string' ? [...document.querySelectorAll(k)].find((q) => q.getClientRects().length) : k;
    if (!e) return null;
    const b = e.getBoundingClientRect();
    c = [(b.left + b.right) / 2, (b.top + b.bottom) / 2];
  }
  return c.map((v) => Math.round(v * F()));
};
const seen = (e) => {
  const b = e.getBoundingClientRect();
  return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== 'hidden';
};
window.__open = () => [...document.querySelectorAll('.drawer.on, dialog[open], .panel.on, [data-open="1"]')].map((e) => e.id || e.className);
// text that does not fit its box, and Latin words where Chinese is expected (names excepted)
window.__cut = (root) => {
  const bad = [];
  for (const e of root.querySelectorAll('*')) {
    if (!seen(e) || !e.childNodes.length) continue;
    const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
    if (!own) continue;
    const s = getComputedStyle(e),
      over = e.scrollWidth - e.clientWidth;
    if (over > 1 && e.clientWidth && s.overflowX !== 'visible') bad.push(['cut', e.className || e.tagName, e.textContent.trim().slice(0, 40), over, s.textOverflow]);
    const b = e.getBoundingClientRect(),
      p = root.getBoundingClientRect();
    if (b.right > p.right + 2 || b.left < p.left - 2) bad.push(['out', e.className || e.tagName, e.textContent.trim().slice(0, 40), Math.round(b.right - p.right), Math.round(p.left - b.left)]);
  }
  return bad;
};
window.__latin = (root) => {
  const out = new Set();
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) {
    const e = w.currentNode.parentElement;
    if (!e || !seen(e) || e.closest('script,style')) continue;
    const t = w.currentNode.data.trim();
    if (/[A-Za-z]{3,}/.test(t)) out.add(t.slice(0, 60));
  }
  return [...out];
};
window.__han = (root) => {
  const out = new Set();
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) {
    const e = w.currentNode.parentElement;
    if (!e || !seen(e) || e.closest('script,style')) continue;
    const t = w.currentNode.data.trim();
    if (/[\u4e00-\u9fff\u3040-\u30ff]/.test(t)) out.add(t.slice(0, 60));
  }
  return [...out];
};
window.__say = () => JSON.stringify({ acts: __acts.splice(0), errs: __errs.splice(0) });
window.__up = () => (typeof panelUp === 'undefined' ? '?' : panelUp);
window.__root = () => document.getElementById(__up());
window.__state = () => {
  const r = __root();
  return JSON.stringify({ up: __up(), acts: __acts.splice(0), errs: __errs.splice(0), picked: typeof picked === 'undefined' ? '?' : picked, view: typeof activeType === 'undefined' ? '?' : activeType, cut: r ? __cut(r) : [], ...(r ? (document.documentElement.lang.startsWith('en') ? { han: __han(r) } : { latin: __latin(r) }) : {}) });
};
// the page draws only every `gap` ms, or not at all while a picture is taken
{
  const real = window.requestAnimationFrame.bind(window),
    kept = [];
  let still = 0;
  window.__gap = 0;
  window.requestAnimationFrame = (f) => {
    if (still) return kept.push(f), 0;
    return __gap ? setTimeout(() => (still ? kept.push(f) : real(f)), __gap) : real(f);
  };
  window.__still = (on) => {
    still = on;
    if (!on) for (const f of kept.splice(0)) real(f);
    return on;
  };
}
window.__pt = [];
addEventListener('pointerdown', (e) => __pt.push([Math.round(e.clientX), Math.round(e.clientY)]), true);
// n more frames, then still again; the last one stays on the canvas for the picture
window.__step = async (n = 1) => {
  for (let i = 0; i < n; i++) {
    __still(0);
    await new Promise((r) => setTimeout(r, 40));
    __still(1);
    await new Promise((r) => setTimeout(r, 10));
  }
  return 'still';
};
window.__pic = async (name) => {
  __draw(M.time.value);
  const b = await new Promise((r) => document.querySelector('#stage canvas').toBlob(r, 'image/jpeg', 0.9));
  await fetch('/__shot/' + name + '.jpg', { method: 'POST', body: b });
  return name;
};

// notes every press by itself: where, what it did, which panel is up
window.__watch = () => {
  window.__log = [];
  const k = () => Math.min(1, 1280 / innerWidth);
  addEventListener(
    'click',
    (e, el = e.composedPath()[0]) =>
      setTimeout(() => {
        const s = JSON.parse(__state());
        __log.push(
          [
            Math.round(e.clientX * k()) + ',' + Math.round(e.clientY * k()),
            el.tagName === 'CANVAS' ? 'canvas' : (el.textContent || el.className || el.tagName).toString().trim().slice(0, 14),
            s.acts.join('+') || '-',
            s.up || '-',
            s.picked,
            s.view,
            ...(s.errs.length ? ['ERR ' + s.errs.join(';')] : []),
          ].join(' | '),
        );
      }, 60),
    true,
  );
};
window.__read = () => {
  const o = __log.join('\n');
  __log.length = 0;
  const s = JSON.parse(__state());
  return o + '\nup=' + s.up + ' cut=' + JSON.stringify(s.cut.filter((c) => c[1] !== 'sr-only' && c[1] !== 'shut')) + ' latin=' + JSON.stringify(s.latin || s.han);
};
// every control in the open panel, with where to press it
window.__ctl = (n = 60, from = 0) =>
  [...__root().querySelectorAll('button,[role=button],a[href],input,select,summary,[role=switch],[role=tab],[role=option]')]
    .filter((e) => e.getClientRects().length)
    .slice(from, from + n)
    .map((e) => [(e.className || e.tagName).toString().split(' ')[0], (e.textContent || e.value || e.ariaLabel || '').trim().slice(0, 10), ...__aim(e)].join('|'))
    .join('  ');
// everything at once: K is the pane's press frame over CSS px (1.7164 at 402x874)
window.__setup = async (K, stop) => {
  __watch();
  window.confirm = (m) => (__acts.push('confirm:' + m.slice(0, 30)), true);
  window.__settle = async (ms = 2600) => {
    __still(0);
    await new Promise((r) => setTimeout(r, ms));
    __still(1);
    await new Promise((r) => setTimeout(r, 60));
    return __read();
  };
  const f = (v) => Math.round(v * K);
  window.__at = () =>
    Object.entries(__signs())
      .filter(([, b]) => b[0] > 0 && b[0] < innerWidth)
      .map(([k, b]) => k + ' ' + f(b[0]) + ',' + f(b[1]))
      .join('  ');
  window.__c = (n, from) =>
    __root() ? __ctl(n, from).replace(/(-?\d+)\|(-?\d+)(?=  |$)/g, (m, a, b) => f(a) + '|' + f(b)) : 'none';
  if (stop) Station.walk(stop);
  return (await __settle(2500)) + __at();
};
