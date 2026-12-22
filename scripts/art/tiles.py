# the grounds that go on for ever: cork, and the fibres of paper. Seamless, lit from the upper left like everything else.
import numpy as np, sys
from PIL import Image, ImageFilter
from scipy.spatial import cKDTree
OUT = sys.argv[1]
rng = np.random.default_rng(11)
n = 720                      # 18 rem
def blur(a, s):              # round the edges, in frequency space
    f = np.fft.fftfreq(n)[:, None] ** 2 + np.fft.fftfreq(n)[None] ** 2
    return np.real(np.fft.ifft2(np.fft.fft2(a, axes=(0, 1)) * np.exp(-2 * np.pi ** 2 * s * s * f), axes=(0, 1)))
yy, xx = np.mgrid[0:n, 0:n]
P = np.stack([xx, yy], -1).reshape(-1, 2).astype(float)
wob = np.stack([blur(rng.standard_normal((n, n)), 3) * 60, blur(rng.standard_normal((n, n)), 3) * 60], -1).reshape(-1, 2) * .35
def grains(k, seed):
    r = np.random.default_rng(seed)
    pts = r.random((k, 2)) * n
    t = cKDTree(pts, boxsize=n)
    d, i = t.query((P + wob) % n, 2)
    return (d[:, 1] - d[:, 0]).reshape(n, n), i[:, 0].reshape(n, n), r
e, i, r = grains(5200, 1)
tone_ = np.array([[214, 164, 112], [201, 148, 96], [224, 178, 128], [188, 134, 84], [232, 190, 142]], float) / 255
col = tone_[r.integers(0, 5, 5200)] * r.normal(1, .055, (5200, 1))
dark = r.random(5200) < .045
col[dark] *= np.array([.58, .50, .46])
c = col[i]
h = np.clip(e / 3.2, 0, 1) ** .6 + r.normal(0, .22, 5200)[i] + blur(rng.standard_normal((n, n)), 1.2) * .9
h = blur(h, .8)
gx, gy = np.roll(h, -1, 1) - np.roll(h, 1, 1), np.roll(h, -1, 0) - np.roll(h, 1, 0)
l = 1 + .20 * np.clip(gx * 1.0 + gy * 1.3, -1.6, 1.6)
gap = .74 + .26 * np.clip(e / 2.2, 0, 1)
o = c * (l * gap)[..., None] * (1 + .05 * blur(rng.standard_normal((n, n)), 40) * 80)[..., None]
Image.fromarray(np.uint8(np.clip(o, 0, 1) * 255)).save(OUT + '/cork.webp', quality=72, method=6)
# paper: a white so nearly even that only the eye close by finds the fibres
g = np.zeros((n, n))
for _ in range(2600):
    x, y, a = r.random() * n, r.random() * n, r.random() * np.pi
    L, b, s = r.uniform(12, 46), r.normal(0, .03), r.choice([-1, 1])
    for t in np.arange(0, L, .7):
        a += b
        x += np.cos(a) * .7; y += np.sin(a) * .7
        g[int(y) % n, int(x) % n] += s * .5
g = blur(g, .7) * .9 + blur(rng.standard_normal((n, n)), 1) * .35 + blur(rng.standard_normal((n, n)), 9) * 2
g = np.clip(.5 + g * .16, 0, 1)
Image.fromarray(np.uint8(np.stack([np.full_like(g, 90), np.full_like(g, 96), np.full_like(g, 112), np.clip((.46 - g) * 230, 0, 52)], -1))).save(OUT + '/fibre.webp', quality=50, alpha_quality=45, method=6)

# enamel is never quite flat: the glaze has the skin of an orange, seen only where the light grazes it
m = 240
def ring(a, lo, hi):
    f = np.hypot(np.fft.fftfreq(m)[:, None], np.fft.fftfreq(m)[None])
    return np.real(np.fft.ifft2(np.fft.fft2(a) * np.exp(-((np.log(np.maximum(f, 1e-6)) - np.log(1 / np.sqrt(lo * hi))) / np.log(np.sqrt(hi / lo))) ** 2)))
h = ring(r.standard_normal((m, m)), 9, 22)
h /= h.std()
l = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) + 1.2 * (np.roll(h, -1, 0) - np.roll(h, 1, 0))
l = np.clip(l / l.std(), -2.6, 2.6)
o = np.zeros((m, m, 4))
o[..., :3] = np.where(l[..., None] > 0, np.array([255, 255, 255]), np.array([52, 92, 148]))
o[..., 3] = np.where(l > 0, l * 11, -l * 3.8)
Image.fromarray(np.uint8(o)).save(OUT + '/peel.webp', quality=60, alpha_quality=55, method=6)

# the shadow of a branch in blossom, out of focus because the branch is high up. The page moves it a little.
from PIL import ImageDraw
W, H, Z = 1400, 1000, 2
b = Image.new('L', (W * Z, H * Z), 0)
d = ImageDraw.Draw(b)
def twig(x, y, a, L, w, deep):
    n_ = int(L / 14)
    for q in range(n_):
        a += r.normal(0, .07) + .004
        X, Y = x + np.cos(a) * 14, y + np.sin(a) * 14
        ww = w * (1 - .75 * q / n_)
        d.line([(x * Z, y * Z), (X * Z, Y * Z)], fill=255, width=max(1, int(ww * Z)))
        d.ellipse([(X - ww / 2) * Z, (Y - ww / 2) * Z, (X + ww / 2) * Z, (Y + ww / 2) * Z], fill=255)
        x, y = X, Y
        if deep and q > 2 and r.random() < .15:
            twig(x, y, a + r.choice([-1, 1]) * r.uniform(.45, .95), L * r.uniform(.22, .4), ww * .6, deep - 1)
        if r.random() < (.07 if deep == 2 else .20):
            cluster(x + r.normal(0, 16), y + r.normal(0, 16))
def cluster(x, y):
    for _ in range(r.integers(1, 5)):
        cx, cy, s, t = x + r.normal(0, 24), y + r.normal(0, 24), r.uniform(9, 16), r.random() * 6.3
        if r.random() < .30:                       # a young leaf
            p = [(cx + np.cos(t) * k * s * 2.2 - np.sin(t) * j * s * .5, cy + np.sin(t) * k * s * 2.2 + np.cos(t) * j * s * .5) for k, j in ((-1, 0), (-.3, 1), (.4, .8), (1, 0), (.4, -.8), (-.3, -1))]
            d.polygon([(u * Z, v * Z) for u, v in p], fill=235)
            continue
        for k in range(5):
            u, v = cx + np.cos(t + k * 1.2566) * s * .62, cy + np.sin(t + k * 1.2566) * s * .62
            d.ellipse([(u - s * .5) * Z, (v - s * .5) * Z, (u + s * .5) * Z, (v + s * .5) * Z], fill=205)
twig(-60, 40, .42, 1250, 26, 2)
twig(120, -60, .16, 1200, 18, 2)
twig(-40, 330, .22, 640, 13, 2)
b = b.resize((W, H), Image.LANCZOS)
near, far = np.asarray(b.filter(ImageFilter.GaussianBlur(5)), float), np.asarray(b.filter(ImageFilter.GaussianBlur(17)), float)
g = np.linspace(0, 1, W)[None] * .7 + np.linspace(0, 1, H)[:, None] * .5
al = near * np.clip(1 - g, .25, 1) + far * np.clip(g, 0, .75)
fx, fy = np.arange(W)[None], np.arange(H)[:, None]
al = al * np.clip((W - fx) / 220, 0, 1) * np.clip((H - fy) / 200, 0, 1)
o = np.zeros((H, W, 4)); o[..., :3] = (22, 40, 92); o[..., 3] = np.clip(al, 0, 255)
Image.fromarray(np.uint8(o)).resize((700, 500), Image.LANCZOS).save(OUT + '/bough.webp', quality=60, alpha_quality=70, method=6)

# what a pane of glass gives back: sky and blossom, soft, and only where the pane is not in its own shade
if len(sys.argv) > 2:
    p = Image.open(sys.argv[2]).convert('RGB').crop((2240, 20, 3180, 330)).transpose(Image.FLIP_LEFT_RIGHT).resize((900, 297), Image.LANCZOS).filter(ImageFilter.GaussianBlur(5))
    c = np.asarray(p, float)
    H, W = c.shape[:2]
    y, x = np.mgrid[0:H, 0:W]
    u = (x + y * .46) / W                          # the edges of the panes opposite lean
    st = lambda a, e=.012: 1 / (1 + np.exp(-(u - a) / e))
    k = .05 + .075 * (st(.10) - st(.36)) + .065 * (st(.41) - st(.50)) + .06 * (st(.86) - st(1.16))
    k = k * np.clip(1.15 - .5 * y / H, 0, 1)
    c = np.clip((c - c.mean(-1, keepdims=True)) * 1.5 + c.mean(-1, keepdims=True) * .82, 0, 255)
    Image.fromarray(np.uint8(np.concatenate([c, (k * 255)[..., None] + np.random.default_rng(3).random((H, W, 1))], -1))).save(OUT + '/glass.webp', quality=74, alpha_quality=100, method=6)
import os
print([(f, os.path.getsize(OUT + '/' + f)) for f in ('cork.webp', 'fibre.webp', 'peel.webp', 'bough.webp', 'glass.webp') if os.path.exists(OUT + '/' + f)])
