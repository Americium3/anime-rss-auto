# The printed and woven things inside the carriage, drawn here: seat cloth, floor, cards over the windows, stickers.
import numpy as np, math, os
from PIL import Image, ImageDraw, ImageFilter
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'tex')
os.makedirs(D, exist_ok=True)
rng = np.random.default_rng(7)


def flower(d, x, y, r, c, turn=0.0, heart=None):
    P = []
    for i in range(5):
        a0 = turn + i * math.tau / 5
        for j in range(17):
            u = -1 + 2 * j / 16
            w = 1 - 0.15 * max(0, 1 - abs(u) * 3.2) - 0.45 * abs(u) ** 3
            a = a0 + u * math.pi / 5
            P.append((x + math.sin(a) * r * w, y - math.cos(a) * r * w))
    d.polygon(P, fill=c)
    if heart:
        d.ellipse([x - r * .17, y - r * .17, x + r * .17, y + r * .17], fill=heart)


def tile(im, f):
    """draw something nine times, so that it goes on over the edges"""
    w, h = im.size
    for dx in (-w, 0, w):
        for dy in (-h, 0, h):
            f(dx, dy)


# ---- moquette: a deep blue pile with small blossoms woven in, every loop of the yarn visible
n = 1536
im = Image.new('RGB', (n, n), '#1f63ad')
d = ImageDraw.Draw(im)
spots = []
r = np.random.default_rng(3)
while len(spots) < 30:
    p = r.random(2) * n
    if all(min(abs(p[0] - q[0]), n - abs(p[0] - q[0])) ** 2 + min(abs(p[1] - q[1]), n - abs(p[1] - q[1])) ** 2 > 235 ** 2 for q in spots):
        spots.append((*p, r.random()))
for i, (x, y, u) in enumerate(spots):
    big = i % 3 == 0
    c = '#f3a8c6' if i % 5 == 0 else '#8cc6f2' if big else '#5d9fdc'
    tile(im, lambda a, b: flower(d, x + a, y + b, (74 if big else 46) * (0.9 + u * .2), c, u * 6, '#dff0ff' if i % 5 else '#fff2f6'))
a = np.asarray(im).astype(np.float32) / 255
# the weave: rows of tufts, each with its own shade
k = 256
cell = np.asarray(Image.fromarray(np.uint8(a * 255)).resize((k, k), Image.BOX)).astype(np.float32) / 255
cell *= rng.normal(1, .075, (k, k, 1))
yy, xx = np.mgrid[0:n, 0:n]
odd = (yy * k // n) % 2
cx = ((xx * k / n + odd * .5) % 1) - .5
cy = ((yy * k / n) % 1) - .5
tuft = np.clip(1.15 - 2.2 * (cx ** 2 + cy ** 2) ** .5, 0, 1)
ix = ((xx * k / n + odd * .5).astype(int)) % k
iy = (yy * k // n) % k
c = cell[iy, ix]
h = tuft * (0.8 + .4 * rng.random((k, k))[iy, ix])
c = c * (.62 + .46 * h[..., None])
Image.fromarray(np.uint8(np.clip(c, 0, 1) * 255)).save(D + '/moquette.png')
Image.fromarray(np.uint8(np.clip(h, 0, 1) * 255)).save(D + '/moquette-h.png')

# ---- floor: a pale vinyl with chips of three colours pressed into it
n = 2048
im = Image.new('RGB', (n, n), '#b9bfc2')
d = ImageDraw.Draw(im)
for i in range(26000):
    x, y = rng.random(2) * n
    s = rng.gamma(2.2, 1.5) + 1
    a = rng.random() * 3.1
    P = [(x + math.cos(a + t) * s * q, y + math.sin(a + t) * s * q * .7) for t, q in zip((0, 1.4, 2.9, 4.4), rng.uniform(.6, 1.2, 4))]
    d.polygon(P, fill=['#8f989e', '#d6dadb', '#7c96ac', '#cfc4ae', '#a4abb0'][rng.integers(5)])
im = im.filter(ImageFilter.GaussianBlur(.6))
im.save(D + '/floor.png')


# ---- cards in the rail over the windows
def card(name, w, h, f):
    im = Image.new('RGB', (w * 2, h * 2), '#fbfaf4')
    f(im, ImageDraw.Draw(im), w * 2, h * 2)
    im.resize((w, h), Image.LANCZOS).save(f'{D}/{name}.png')


def sea(im, d, w, h):
    for y in range(h):
        t = y / h
        c = [int(a + (b - a) * min(1, t / .55)) for a, b in zip((40, 130, 224), (196, 234, 252))] if t < .55 else [int(a + (b - a) * (t - .55) / .45) for a, b in zip((70, 186, 200), (24, 120, 160))]
        d.line([(0, y), (w, y)], fill=tuple(c))
    q = np.random.default_rng(2)
    for i in range(240):
        x = w * .68 + q.normal(0, w * .11)
        r = q.uniform(.04, .12) * h
        y = h * .42 - abs(q.normal(0, h * .13)) + abs(x - w * .68) * .15
        d.ellipse([x - r, y - r, x + r, y + r], fill=(255, 255, 255) if q.random() > .35 else (222, 236, 250))
    d.rectangle([0, h * .53, w, h * .56], fill=(74, 150, 96))
    for x in range(0, w, 6):
        y = h * (.53 - .05 * abs(math.sin(x * .004)) - .02 * abs(math.sin(x * .021)))
        d.rectangle([x, y, x + 6, h * .55], fill=(84, 160, 100))
    for i in range(300):
        x, y = q.random() * w, h * (.58 + .42 * q.random() ** 1.3)
        d.line([(x, y), (x + 40 * (y / h), y)], fill=(170, 230, 236), width=2)
    for i in range(420):
        x, y = q.random() ** 1.7 * w * .5, q.random() ** 1.6 * h * .55
        flower(d, x, y, q.uniform(12, 24), ['#ffd3e2', '#ffb6d0', '#f893bb'][i % 3], q.random() * 6)
    d.rectangle([0, h * .86, w, h * .955], fill='#fbfaf4')
    d.rectangle([0, h * .955, w, h], fill='#2f9fe6')


def lines(im, d, w, h):
    d.rectangle([0, 0, w, h * .2], fill='#2f9fe6')
    d.line([(w * .06, h * .58), (w * .94, h * .58)], fill='#2f9fe6', width=int(h * .07))
    for i in range(9):
        x = w * (.06 + .88 * i / 8)
        if i == 6:
            flower(d, x, h * .58, h * .15, '#ff7fab', 0, '#fff')
        else:
            d.ellipse([x - h * .065, h * .515, x + h * .065, h * .645], fill='#fff', outline='#2f9fe6', width=int(h * .022))
        for j in range(3):
            d.rectangle([x - h * .045 + j * h * .035, h * .72, x - h * .025 + j * h * .035, h * (.8 + .05 * ((i * 7 + j * 3) % 3))], fill='#29406e')


def blossoms(im, d, w, h):
    q = np.random.default_rng(5)
    d.rectangle([0, 0, w, h], fill='#ffe3ec')
    for i in range(300):
        flower(d, q.random() * w, q.random() * h, q.uniform(20, 60), ['#ffc2d8', '#ffd6e4', '#fdaac8', '#fff1f6'][i % 4], q.random() * 6, '#f48fb6' if i % 3 == 0 else None)
    d.rectangle([w * .3, h * .3, w * .7, h * .7], fill='#fbfaf4')
    d.rectangle([w * .315, h * .34, w * .685, h * .66], outline='#2f9fe6', width=int(h * .02))
    flower(d, w * .5, h * .5, h * .13, '#ff7fab', 0, '#fff')


card('card-sea', 900, 300, sea)
card('card-line', 900, 300, lines)
card('card-blossom', 900, 300, blossoms)


# ---- stickers
def sticker(name, w, h, f):
    im = Image.new('RGBA', (w * 4, h * 4), (0, 0, 0, 0))
    f(im, ImageDraw.Draw(im), w * 4, h * 4)
    im.resize((w, h), Image.LANCZOS).save(f'{D}/{name}.png')


def pinch(im, d, w, h):
    """mind your fingers: a hand at the edge of a sliding door"""
    d.ellipse([w * .02, h * .02, w * .98, h * .98], fill='#fff')
    d.ellipse([w * .05, h * .05, w * .95, h * .95], fill='#f6c21c')
    d.rectangle([w * .56, h * .17, w * .66, h * .83], fill='#22304e')
    d.rectangle([w * .70, h * .20, w * .76, h * .80], fill='#22304e')
    d.rounded_rectangle([w * .16, h * .40, w * .42, h * .66], w * .06, fill='#22304e')
    for i in range(4):
        y = h * (.40 + i * .066)
        d.rounded_rectangle([w * .36, y, w * (.60 - .02 * abs(i - 1)), y + h * .055], h * .026, fill='#22304e')
    d.polygon([(w * .22, h * .42), (w * .34, h * .29), (w * .40, h * .33), (w * .32, h * .46)], fill='#22304e')
    for i in range(3):
        a = -.5 + i * .5
        d.line([(w * .60 + math.cos(a + 3.9) * w * .17, h * .30 + math.sin(a + 3.9) * h * .17), (w * .60 + math.cos(a + 3.9) * w * .24, h * .30 + math.sin(a + 3.9) * h * .24)], fill='#d8344a', width=int(w * .025))


def lean(im, d, w, h):
    """do not lean on the door"""
    d.ellipse([w * .02, h * .02, w * .98, h * .98], fill='#fff')
    d.ellipse([w * .30, h * .20, w * .44, h * .34], fill='#22304e')
    d.line([(w * .37, h * .38), (w * .52, h * .60), (w * .46, h * .82)], fill='#22304e', width=int(w * .10), joint='curve')
    d.line([(w * .42, h * .44), (w * .64, h * .42)], fill='#22304e', width=int(w * .06))
    d.rectangle([w * .66, h * .18, w * .72, h * .84], fill='#22304e')
    d.ellipse([w * .06, h * .06, w * .94, h * .94], outline='#d8344a', width=int(w * .085))
    d.line([(w * .20, h * .20), (w * .80, h * .80)], fill='#d8344a', width=int(w * .085))


def mark(im, d, w, h):
    flower(d, w / 2, h / 2, w * .48, '#ffffff')
    flower(d, w / 2, h / 2, w * .44, '#ff86b0', 0, '#ffffff')


sticker('pinch', 256, 256, pinch)
sticker('lean', 256, 256, lean)
sticker('mark', 256, 256, mark)
print('ok')
