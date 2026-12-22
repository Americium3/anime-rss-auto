# Our own station textures, worked up from public-domain scans.
# usage: python -I texmake.py <scan folder> <out folder> [name ...]
# Every result is a tile without seams: NAME.jpg is colour (mean moved to a neutral level, the shader gives the final
# tint), NAME-n.jpg is slope x, slope y and height.
import sys, site, os
sys.path.append(site.getusersitepackages())
import numpy as np
from PIL import Image
from scipy import ndimage as nd

SRC, OUT = sys.argv[1:3]
only = sys.argv[3:]
N = 2048
rng = np.random.default_rng(7)


def img(n, m, mode='RGB'):
    return np.asarray(Image.open(f'{SRC}/{n}/{m}.jpg').convert(mode), np.float32) / 255


def lin(c):
    return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)


def srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)


# a scan as four things that turn together: linear colour, slope (x right, y up), height, roughness
class T:
    def __init__(s, c, g, h, r):
        s.c, s.g, s.h, s.r = c, g, h, r

    def map(s, f):
        return T(f(s.c), f(s.g), f(s.h), f(s.r))

    def roll(s, dy, dx):
        return s.map(lambda a: np.roll(a, (dy, dx), (0, 1)))

    def rot(s, k):
        t = s.map(lambda a: np.rot90(a, k, (0, 1)).copy())
        for _ in range(k % 4):  # a quarter turn to the left takes x to y and y to -x
            t.g = np.stack([-t.g[..., 1], t.g[..., 0]], -1)
        return t

    def flip(s):
        t = s.map(lambda a: a[:, ::-1].copy())
        t.g[..., 0] *= -1
        return t

    # n by n smaller copies of itself
    def small(s, n):
        return s.map(lambda a: np.tile(nd.zoom(blurwrap(a, n * .45), (1 / n, 1 / n) + (1,) * (a.ndim - 2), order=1, grid_mode=True, mode='grid-wrap'), (n, n) + (1,) * (a.ndim - 2))[:N, :N])


def blurwrap(a, s):
    return nd.gaussian_filter(a, (s, s) + (0,) * (a.ndim - 2), mode='wrap')


def scan(n):
    nm = img(n, 'nor_gl') * 2 - 1
    g = -nm[..., :2] / np.maximum(nm[..., 2:], .15)
    return T(lin(img(n, 'Diffuse')), g, img(n, 'Displacement', 'L'), img(n, 'arm')[..., 1])


# seamless noise with features of about `px` pixels, mean 0, spread 1
def noise(px, seed, aspect=1.0):
    r = np.random.default_rng(seed).standard_normal((N, N)).astype(np.float32)
    a = nd.gaussian_filter(r, (px * aspect, px), mode='wrap')
    return (a - a.mean()) / a.std()


def sm(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, k):
    e = lambda q: k if q.ndim == 2 else k[..., None]
    return T(*[getattr(a, f) * (1 - e(getattr(a, f))) + getattr(b, f) * e(getattr(a, f)) for f in ('c', 'g', 'h', 'r')])


# whichever lies higher is seen; w is how soft the change is
def over(a, b, w=.02):
    return mix(a, b, sm(-w, w, b.h - a.h))


# take the slow changes out, so that no landmark repeats across a wall
def level(a, s, k=.8):
    m = a.mean((0, 1), keepdims=True)
    return a * ((1 - k) + k * m / np.maximum(blurwrap(a, s), 1e-3))


def tint(c, dark, light, keep=.35):
    y = c @ np.array([.3, .5, .2], np.float32)
    lo, hi = np.percentile(y, 2), np.percentile(y, 98)
    t = np.clip((y - lo) / (hi - lo), 0, 1)[..., None]
    ramp = np.array(dark, np.float32) * (1 - t) + np.array(light, np.float32) * t
    return ramp * (1 - keep) + keep * c * (ramp.mean() / c.mean())


def save(name, t, size=1024, amp=1.0, q=88, mean=.25):
    c = t.c * (mean / t.c.mean())
    f = N // size
    down = lambda a: a.reshape(size, f, size, f, -1).mean((1, 3)) if f > 1 else a.reshape(size, size, -1)
    c = srgb(down(c))
    g = down(t.g) * amp
    n = np.concatenate([-g, np.ones_like(g[..., :1])], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    h = down(t.h)[..., 0]
    h = (h - np.percentile(h, .5)) / (np.percentile(h, 99.5) - np.percentile(h, .5))
    d = np.stack([n[..., 0] * .5 + .5, n[..., 1] * .5 + .5, np.clip(h, 0, 1)], -1)
    to = lambda a: Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8))
    to(c).save(f'{OUT}/{name}.jpg', quality=q, subsampling=1, optimize=True)
    to(d).save(f'{OUT}/{name}-n.jpg', quality=q, subsampling=0, optimize=True)
    print(name, [round(os.path.getsize(f'{OUT}/{name}{e}.jpg') / 1e3) for e in ('', '-n')], 'kB, mean', np.round(lin(c).mean((0, 1)), 3), flush=True)


def shingle():
    # three layings of river stones, one of them small, dropped over each other: the higher stone wins, so this is a
    # beach of its own; what lies deepest is filled with our sand
    a = scan('ganges_river_pebbles')
    b = a.rot(1).roll(700, 310)
    c = a.flip().roll(1240, 890)
    c.h = c.h - .10
    s = a.rot(3).small(2).roll(150, 900)
    s.h = s.h * .5 + .02
    t = over(over(over(a.roll(333, 90), b), c), s)
    grain = noise(1.1, 3) * .5 + noise(2.6, 4) * .4
    sand = np.array([.46, .40, .33], np.float32) * (1 + .13 * grain[..., None] + .10 * noise(60, 5)[..., None])
    bed = .30 + .035 * noise(90, 6) + .012 * noise(16, 7)
    k = sm(.03, -.03, t.h - bed)
    gy, gx = np.gradient(bed * 60 + grain * .35)
    t = mix(t, T(sand, np.stack([gx, -gy], -1), bed, np.full_like(bed, .9)), k)
    # sea-washed: cooler and paler than a river bank
    t.c = tint(t.c, [.10, .105, .12], [.74, .72, .69], .55) * (1 - .25 * sm(.02, .20, bed + .14 - t.h)[..., None])
    save('shingle', t)


def stone():
    # one rock face laid over itself in three positions, with the seams led through slow noise; then our own work: the
    # hollows a hammer leaves
    a = scan('rock_boulder_dry')
    t = mix(a, a.rot(1).roll(640, 200), sm(-.25, .25, noise(120, 11)))
    t = mix(t, a.flip().rot(2).roll(100, 1100), sm(.35, .75, noise(90, 12)))
    # shallow scoops that meet in blunt ridges: the nearest of many scattered blows decides how deep it is
    q = np.random.default_rng(13).random((420, 2)) * N
    q = np.concatenate([q + np.array([a, b]) * N for a in (-1, 0, 1) for b in (-1, 0, 1)])
    from scipy.spatial import cKDTree
    yy, xx = np.mgrid[0:N, 0:N]
    wob = np.stack([yy + 9 * noise(22, 15), xx + 9 * noise(22, 16)], -1)
    d = cKDTree(q).query(wob, k=2, workers=-1)[0].astype(np.float32)
    dent = blurwrap(np.minimum(d[..., 0] / 95, 1) ** 2, 4)
    gy, gx = np.gradient(dent * 16)
    t.g = t.g * 1.15 + np.stack([gx, -gy], -1) * .55
    t.h = t.h * .6 + dent * .4
    t.c = level(t.c, 260, .75)
    t.c = tint(t.c, [.15, .145, .15], [.62, .60, .57], .42) * (.86 + .14 * dent[..., None] + .05 * noise(1.2, 14)[..., None])
    save('stone', t)


def cast():
    a = scan('concrete_layers_02')
    t = mix(a, a.flip().roll(410, 700), sm(-.3, .3, noise(150, 21, .5)))
    t = mix(t, a.rot(2).roll(900, 300), sm(.3, .8, noise(110, 22, .5)))
    t.c = level(t.c, 300, .6)
    # damp has crept up in places and lime has come out in others
    damp = sm(.4, 1.5, noise(80, 23, 1.6) + .3 * noise(12, 24))
    lime = sm(1.1, 2.0, noise(40, 25, 2.4) + .35 * noise(7, 26, 3))
    t.c = tint(t.c, [.17, .172, .18], [.50, .50, .50], .5)
    t.c = t.c * (1 - .20 * damp[..., None]) * (1 + .22 * lime[..., None])
    save('cast', t, amp=1.2)


def granite():
    a = scan('granite_tile_03')
    # the scan is of tiles: over every joint goes a piece from the middle of another tile
    b = a.roll(512, 341).rot(2)
    row = a.h.mean(1)
    col = a.h.mean(0)
    joint = np.maximum(sm(.012, .03, np.median(row) - row)[:, None], sm(.012, .03, np.median(col) - col)[None, :])
    joint = np.clip(nd.gaussian_filter(nd.maximum_filter(joint, 45, mode='wrap'), 9, mode='wrap') * 1.6, 0, 1)
    print('joint', joint.mean())
    jb = np.rot90(np.roll(joint, (512, 341), (0, 1)), 2)
    print('both', (joint * jb).max(), (joint * jb).mean())
    c = a.rot(1).roll(200, 90)
    jc = np.roll(np.rot90(joint), (200, 90), (0, 1))
    t = mix(a, b, joint)
    t = mix(t, c, joint * jb * (1 - jc))
    t = mix(t, a.rot(3).roll(400, 777), joint * jb * jc)
    t.c = level(t.c, 200, .9)
    y = t.c.mean(-1)
    y = (y - np.percentile(y, 1)) / (np.percentile(y, 99) - np.percentile(y, 1))
    # flamed, not polished: feldspar pale and a little pink, quartz grey, mica black
    pink = sm(-.2, 1.0, noise(5, 31))[..., None]
    c = np.array([.09, .09, .10]) * (1 - sm(.10, .38, y))[..., None] + sm(.10, .38, y)[..., None] * (np.array([.40, .39, .40]) * (1 - pink) + pink * np.array([.60, .51, .47]))
    t.c = (c * (.72 + .5 * np.clip(y, 0, 1)[..., None]) * (1 + .06 * noise(1.3, 32)[..., None])).astype(np.float32)
    bump = noise(3.2, 33) * .5 + noise(9, 34) * .7
    gy, gx = np.gradient(bump * .35)
    t.g = t.g + np.stack([gx, -gy], -1)
    t.h = t.h * .3 + bump * .06 + .5
    save('granite', t)


def boards():
    # grain runs up and down here. Boards of one wall, some of them turned round, are laid edge to edge with their joints healed, so that any
    # piece cut from the tile is one board
    B = scan('weathered_brown_planks').rot(1)

    def strips(t, w):
        # the joints are the dark lines of the height
        p = nd.gaussian_filter1d(t.h.mean(0), 2, mode='wrap')
        lows = nd.minimum_filter1d(p, int(w * .7), mode='wrap')
        at = np.where(p == lows)[0]
        at = at[np.r_[True, np.diff(at) > w * .4]]
        return [(i + int(w * .12), j - int(w * .12)) for i, j in zip(at[:-1], at[1:]) if w * .6 < j - i < w * 1.5]

    sb = strips(B, 157)
    # its old red paint goes; what is left is how light and dark the wood itself is
    B.c = (B.c @ np.array([.45, .45, .10], np.float32))[..., None] * np.array([1.12, .98, .80], np.float32)
    W, F = 118, 26
    out = [np.zeros((N, N, 3), np.float32), np.zeros((N, N, 2), np.float32), np.zeros((N, N), np.float32), np.zeros((N, N), np.float32)]
    wt = np.zeros(N, np.float32)
    n = round(N / W)
    for i in range(n):
        src, S = (B, sb)
        a, b = S[rng.integers(len(S))]
        up = src.rot(2) if rng.random() < .5 else src
        if up is not src:
            a, b = N - b, N - a
        t = up.map(lambda q: np.roll(q, int(rng.integers(N)), 0)[:, a:b])
        w = N // n + F
        x0 = i * N // n - F // 2
        z = w / (b - a)
        xs = (np.arange(w) / z).clip(0, b - a - 1.001)
        k0 = xs.astype(int)
        f = (xs - k0).astype(np.float32)
        win = np.minimum(1, np.minimum(np.arange(w) + 1, w - np.arange(w)) / F).astype(np.float32)
        ix = (x0 + np.arange(w)) % N
        for o, q in zip(out, (t.c, t.g, t.h, t.r)):
            e = (slice(None), slice(None)) + (None,) * (q.ndim - 2)
            v = q[:, k0] * (1 - f)[None, :][e] + q[:, np.minimum(k0 + 1, b - a - 1)] * f[None, :][e]
            m = v.mean((0, 1), keepdims=True)
            v = v * (.28 / m.mean()) if q.ndim == 3 and q.shape[-1] == 3 else v - (m if q is t.h else 0)
            o[:, ix] += v * win[None, :][e]
        wt[ix] += win
    for o in out:
        o /= wt.reshape((1, N) + (1,) * (o.ndim - 2))
    t = T(*out)
    t.c = level(t.c, 220, .5)
    save('boards', t, amp=1.3)


def drift():
    # wood that has stood outside for years: checks, silver, brown where the rain does not reach
    a = scan('rough_wood')
    t = mix(a, a.flip().roll(900, 1000), sm(-.2, .2, noise(110, 41, 4)))
    t = mix(t, a.roll(300, 520), sm(.5, .9, noise(80, 42, 5)))
    t.c = level(t.c, 200, .7)
    save('drift', t, amp=1.2)


def rust():
    a = scan('rusty_metal_04')
    red = lambda t: nd.gaussian_filter((t.c[..., 0] - t.c[..., 2]) / (t.c.sum(-1) + .02), 3, mode='wrap')
    t = a
    # the scan is half paint: wherever there is any, a rusty place from elsewhere is laid over it
    for q in (a.rot(1).roll(511, 100), a.flip().roll(1300, 640), a.rot(3).roll(80, 1500), a.rot(2).roll(700, 700)):
        t = mix(t, q, sm(-.05, .05, red(q) - red(t)))
    # what is still bright is paint as well: every spot is given the brown that its place among its neighbours calls for
    y = t.c @ np.array([.3, .5, .2], np.float32)
    y = y / np.maximum(blurwrap(y, 60), 1e-3)
    q = np.clip((y - np.percentile(y, 1)) / (np.percentile(y, 90) - np.percentile(y, 1)), 0, 1)[..., None]
    dark, mid, high = (np.array(v, np.float32) for v in ([.050, .026, .020], [.155, .070, .038], [.300, .150, .078]))
    c = np.where(q < .5, dark + (mid - dark) * q * 2, mid + (high - mid) * (q * 2 - 1))
    # loose powder in the hollows, and a bluish skin where the steel has only just begun to go
    f = sm(-.2, 1.6, noise(11, 51) + .6 * noise(2.4, 52))[..., None]
    g = sm(.3, 1.6, noise(38, 53) + .3 * noise(5, 54))[..., None]
    c = c * (1 - .45 * f) + .45 * f * np.array([.26, .125, .055])
    c = c * (1 - .5 * g) + .5 * g * np.array([.085, .066, .064])
    t.c = c.astype(np.float32)
    save('rust', t, amp=1.3)


os.makedirs(OUT, exist_ok=True)
for f in (shingle, stone, cast, granite, boards, drift, rust):
    if not only or f.__name__ in only:
        f()
