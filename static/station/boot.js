// The station is put together one module after the other, in the order in which they lean on each other, with a breath
// after each: the page stays awake meanwhile, and what the first ones have asked the graphics card for gets under way.
const NAMES =
  'type kit air light bounce far main lens rig seen wind water quay land line trees bough petals meadow nature stop coach train walk case enamel signs arrive touch frame';
const names = NAMES.split(' ');
// After the next picture, or soon anyway: behind a locked screen there are no pictures, and nobody tells the page.
const turn = () =>
  new Promise((r) => {
    if (document.hidden) return setTimeout(r);
    const t = setTimeout(r, 60);
    requestAnimationFrame(() => setTimeout(() => (clearTimeout(t), r())));
  });
export const begun = (async () => {
  // fetched all at once, run one by one
  for (const n of names) {
    const l = document.createElement('link');
    l.rel = 'modulepreload';
    l.href = new URL(`./${n}.js`, import.meta.url);
    document.head.append(l);
  }
  let i = 0;
  for (const n of names) {
    await import(`./${n}.js`);
    __load.made = (0.2 * ++i) / names.length;
    await turn();
  }
})();
