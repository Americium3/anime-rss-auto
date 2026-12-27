"""Cut the pictures of the far hills and the clouds into the pieces that static/station/far.js loads.

    python far_tiles.py <ahead.exr> <round.exr> <bank.f32> <fair.f32> <out folder>

The first two come from far.py (Blender), the other two from clouds.cpp. Colour is stored as sRGB beside an alpha that is
not multiplied in; behind the edge of a thing its colour goes on for a while, so that no dark rim appears when the picture is
made smaller."""
import sys
from pathlib import Path
import bpy
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter

ahead, round_, bank, fair, out = sys.argv[1:6]
out = Path(out)
# light of the sun and of the sky on a cloud, and by how much the picture is darker than that, so that white still fits in
SUN, SKY, CLOUD = np.array([1.0, .955, .89]) * .92, np.array([.42, .62, .95]) * .56, 1.25


def exr(p):
    im = bpy.data.images.load(p)
    a = np.empty(len(im.pixels), np.float32)
    im.pixels.foreach_get(a)
    w, h = im.size
    return a.reshape(h, w, 4)[::-1]


def fresh(c, a):
    """The woods as they are in spring under this sun, a little lighter and yellower than they come out of the calculation;
    what is mostly air already stays as it is."""
    c = c / np.maximum(a, 1e-4)[..., None]
    air = np.clip((c[..., 2:3] - .06) / .40, 0, 1)
    k = 1.62 * (1 - air) + 1.22 * air
    l = c @ np.array([.2126, .7152, .0722], np.float32)
    d = (l[..., None] + (c - l[..., None]) * 1.12) * k * np.array([1.06, 1.02, .90])**(1 - air)
    return np.maximum(d, 0) * a[..., None]


def tiles(name, n, rgb, al, quality):
    """rgb: colour times cover"""
    al = np.clip(al, 0, 1)
    c = rgb / np.maximum(al, 1e-4)[..., None]
    far, near = distance_transform_edt(al < .35, return_indices=True)
    c = np.where((al < .35)[..., None], c[near[0], near[1]], c)
    c = np.clip(c, 0, 1)
    c = np.where(c < .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9)**(1 / 2.4) - .055)
    im = np.dstack([c, al])
    im = Image.fromarray((im * 255 + .5).astype(np.uint8), 'RGBA')
    w = im.width // n
    size = 0
    for i in range(n):
        f = out / f'{name}-{i}.webp'
        im.crop((i * w, 0, (i + 1) * w, im.height)).save(f, quality=quality, alpha_quality=95, method=6, exact=True)
        size += f.stat().st_size
    print(name, im.size, n, f'{size / 1e6:.2f} MB')


def print_(c, al, wide):
    """The sunny side of a cloud is twice as bright as paper, and cut off there it would be a white patch. As in a darkroom the
    bright parts are held back as a whole while the forms within them keep their contrast, and gain a little."""
    l = np.maximum(c @ np.array([.2126, .7152, .0722]), 1e-5)
    k = np.log(np.maximum(l / np.maximum(al, 1e-3), 1e-3))
    base = gaussian_filter(k * al, wide) / np.maximum(gaussian_filter(al, wide), 1e-3)
    held = np.exp(base)
    held = np.where(held > .72, .72 + .46 * (1 - np.exp(-(held - .72) / .85)), held)
    return c * (held * np.exp((k - base) * 1.35) / np.exp(k))[..., None]


def cloud(p, name, n, lo, hi, quality):
    a = np.fromfile(p, np.float32).reshape(-1, 3)
    # width and height follow from the size and the slopes
    w = int(round((len(a) * 2 * np.pi / (hi - lo))**.5 / 1024)) * 1024
    a = a.reshape(-1, w, 3)[::-1]
    tiles(name, n, print_(a[..., :1] * SUN + a[..., 1:2] * SKY, a[..., 2], w / 300) / CLOUD, a[..., 2], quality)


if __name__ == '__main__':
    out.mkdir(exist_ok=True, parents=True)
    for p, name, n in ((ahead, 'hills', 4), (round_, 'behind', 2)):
        a = exr(p)
        tiles(name, n, fresh(a[..., :3], a[..., 3]), a[..., 3], 93)
    cloud(bank, 'bank', 6, -.02, .62, 92)
    cloud(fair, 'fair', 4, .20, .84, 92)
