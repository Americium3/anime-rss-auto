// Lettering. Titles are brushed in Ma Shan Zheng, everything small is LXGW WenKai. A title never mixes the two: if one
// character of it is missing from the brush face, the whole title is set in WenKai.
//
// BRUSH is the coverage of mashan.woff2 over U+4E00..U+9FFF, one bit per character (the 6,763 hanzi of GB 2312).
const BRUSH = Uint8Array.from(
  atob(
    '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',
  ),
  (c) => c.charCodeAt(0),
);
const has = (c) => c >= 0x4e00 && c < 0xa000 && (BRUSH[(c - 0x4e00) >> 3] >> (c & 7)) & 1;
const MARKS = '、。〈〉《》「」『』【】！（），．：；？％＆－／～—―‘’“”…·×　';
const inBrush = (s) =>
  [...s].every((ch) => (ch >= ' ' && ch <= '~') || has(ch.codePointAt(0)) || (ch !== '·' && MARKS.includes(ch)));
// kana, punctuation and full-width forms are in the first WenKai file along with GB 2312; the rest is a second file
const plain = (c) =>
  c < 0x100 || has(c) || (c >= 0x2010 && c <= 0x2026) || (c >= 0x3000 && c <= 0x30ff) || (c >= 0xff00 && c <= 0xffe5);

// The page asks too: a heading in a panel follows the same rule as a sign.
window.Lettering = { brush: inBrush };

export const fonts = Promise.all([document.fonts.load('40px Mashan', '站'), document.fonts.load('40px Wenkai', '站')]);
export const lettersFor = (s) =>
  [...(s || '')].every((ch) => plain(ch.codePointAt(0)))
    ? null
    : document.fonts.load('40px WenkaiRest', s).catch(() => 0);
export const face = (s) => (inBrush(s) ? 'Mashan' : 'Wenkai, WenkaiRest');
export const HAND = 'Wenkai, WenkaiRest';

const set = (x, size, f) => {
  x.font = `${size}px ${f}, sans-serif`;
};
// One line, centred on b by the height of a full character rather than by the baseline.
export const text = (x, s, a, b, size, c, o = {}) => {
  set(x, size, o.f || face(s));
  x.textAlign = o.al || 'center';
  x.textBaseline = 'alphabetic';
  const m = x.measureText('国'),
    dy = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
  if (o.sp) x.letterSpacing = o.sp + 'px';
  const w = x.measureText(s).width;
  x.fillStyle = c;
  if (o.max && w > o.max) {
    x.save();
    x.translate(a, b);
    x.scale(o.max / w, 1);
    x.fillText(s, 0, dy);
    x.restore();
  } else x.fillText(s, a, b + dy);
  x.letterSpacing = '0px';
  return Math.min(w, o.max || 1e9);
};

const CLOSING = '、。，．：；！？）」』】》〉”’…～~,.!?:;)';
// the break that leaves two lines of the most even length, never inside a word or before a closing mark
const halves = (x, s) => {
  const ch = [...s];
  let best = null;
  for (let i = 1; i < ch.length; i++) {
    const p = ch[i - 1],
      q = ch[i];
    if (CLOSING.includes(q) || (/[\w'’-]/.test(p) && /[\w'’-]/.test(q))) continue;
    const a = ch.slice(0, i).join('').trim(),
      b = ch.slice(i).join('').trim();
    if (!a || !b) continue;
    const wa = x.measureText(a).width,
      wb = x.measureText(b).width,
      cost = Math.max(wa, wb) * (p === ' ' || CLOSING.includes(p) ? 0.86 : 1);
    if (!best || cost < best.cost) best = { cost, a, b, w: Math.max(wa, wb) };
  }
  return best;
};
const clip = (x, s, w) => {
  if (x.measureText(s).width <= w) return s;
  const ch = [...s];
  while (ch.length && x.measureText(ch.join('') + '…').width > w) ch.pop();
  return ch.join('').trimEnd() + '…';
};
// A title in a box: as large as `size` on one line, a little smaller if that saves the line, else on two.
export const title = (x, s, a, b, w, h, size, c, o = {}) => {
  const f = face(s),
    n = [...s].length;
  set(x, size, f);
  const sp = o.sp && n > 1 && n <= 4 ? o.sp : 0,
    full = x.measureText(s).width + sp * n;
  const k = w / full;
  // what hangs below the line (the tail of a j) or rises above it counts: the ink sits in the middle of the box, not the line
  const mid = (l1, l2, z, gap) => {
    set(x, z, f);
    const q = x.measureText('国'),
      dy = (q.actualBoundingBoxAscent - q.actualBoundingBoxDescent) / 2,
      up = x.measureText(l1).actualBoundingBoxAscent - dy + gap,
      down = x.measureText(l2).actualBoundingBoxDescent + dy + gap;
    return { tall: up + down, off: Math.max(-0.2 * z, Math.min(0.2 * z, (up - down) / 2)) };
  };
  if (k >= 0.7 || n < 3) {
    const z = size * Math.min(1, k);
    return text(x, s, a, b + mid(s, s, z, 0).off, z, c, { sp, f });
  }
  const two = halves(x, s),
    min = size * (o.min || 0.36);
  if (!two) return text(x, s, a, b, Math.max(min, size * k), c, { f, max: w });
  let z = Math.max(min, Math.min(size * 0.8, h * 0.485, (size * w) / two.w));
  const ink = mid(two.a, two.b, z, z * 0.53);
  if (ink.tall > h) z *= h / ink.tall;
  set(x, z, f);
  const la = clip(x, two.a, w),
    lb = clip(x, two.b, w),
    y = b + mid(la, lb, z, z * 0.53).off;
  text(x, la, a, y - z * 0.53, z, c, { f });
  text(x, lb, a, y + z * 0.53, z, c, { f });
};
