# Turns the rendered layers of the carriage into the pictures the page loads.
#   day   = everything but the sun itself:  (value / DAY) ^ (1/2.2)
#   sun   = the sun alone, already cut out by the windows behind the viewer: (value / SUN) ^ (1/2.2)
#   cut   = how much of the outside each point hides (1 = wall, about .07 = glass)
#   deep  = how far away each point is: (y + 2.35) / 2.42
import sys, numpy as np
sys.path.insert(0, '.')
from view import load
from PIL import Image
A = sys.argv[1]
DAY, SUN = 2.0, 4.0
S = (.30 / .86, .34 / .86)
def enc(v, top): return np.uint8(np.clip(np.power(np.clip(v / top, 0, 1), 1 / 2.2) * 255 + .5, 0, 255))
def save(a, n, q): Image.fromarray(a).save(f'{A}/out/{n}.webp', quality=q, method=6)
import os; os.makedirs(A + '/out', exist_ok=True)
for k, W, UN, top in (('w', 4096, 2560, 0), ('t', 1408, 640, 60)):
    if not os.path.exists(f'{A}/{k}-strap-day.exr'): continue
    s = W / UN
    d, u, p = (load(f'{A}/{k}-room-{n}.exr') for n in ('day', 'sun', 'place'))
    print(k, 'day', np.percentile(d[..., :3], [50, 90, 99, 100]), 'sun', np.percentile(u[..., :3], [50, 90, 99, 100]))
    save(enc(np.maximum(d[..., :3] - u[..., :3], 0), DAY), k + '-day', 90)
    save(enc(u[..., :3], SUN), k + '-sun', 80)
    save(np.uint8(np.clip(d[..., 3], 0, 1) * 255 + .5), k + '-cut', 88)
    p = p[1::4, 1::4]
    save(np.uint8(np.clip(np.where(p[..., 3] > .5, (p[..., 1] + 2.35) / 2.42, 1), 0, 1) * 255 + .5), k + '-deep', 97)
    # the leaves: 410 units wide, from 185 down to 765
    c = (slice(int((185 + top) * s), int((765 + top) * s)), slice(int(W / 2 - 205 * s), int(W / 2 + 205 * s)))
    d, u, b = (load(f'{A}/{k}-leaf-{n}.exr')[c] for n in ('day', 'sun', 'bare'))
    save(np.concatenate([enc(np.maximum(d[..., :3] - u[..., :3], 0), DAY), enc(b[..., :3], SUN), np.repeat(np.uint8(np.clip(d[..., 3:], 0, 1) * 255 + .5), 3, 2)], 1), k + '-leaf', 90)
    # the straps: from 85 down to 245
    c = slice(int((85 + top) * s), int((245 + top) * s))
    d = load(f'{A}/{k}-strap-day.exr')[c]
    save(np.concatenate([enc(d[..., :3], DAY), np.repeat(np.uint8(np.clip(d[..., 3:], 0, 1) * 255 + .5), 3, 2)]), k + '-strap', 90)
if os.path.exists(f'{A}/n-room-place.exr'):  # the second set, seen from close to the doors
    d, u, p = (load(f'{A}/n-room-{n}.exr') for n in ('day', 'sun', 'place'))
    save(enc(np.maximum(d[..., :3] - u[..., :3], 0), DAY), 'n-day', 84)
    save(enc(u[..., :3], SUN), 'n-sun', 74)
    save(np.uint8(np.clip(d[..., 3], 0, 1) * 255 + .5), 'n-cut', 84)
    p = p[1::3, 1::3]
    save(np.uint8(np.clip(np.where(p[..., 3] > .5, (p[..., 1] + 2.35) / 2.42, 1), 0, 1) * 255 + .5), 'n-deep', 97)
for n in sorted(os.listdir(A + '/out')): print(n, os.path.getsize(f'{A}/out/{n}'), Image.open(f'{A}/out/{n}').size)
