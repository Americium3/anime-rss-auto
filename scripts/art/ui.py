# The boards, frames, plates, buttons and papers that the panels are made of, each rendered once as a small picture whose
# corners stay and whose middle is drawn out (border-image).
#   python ui.py <out folder> [name ...]
# Lengths are in rem; one rem is 3 cm. x goes right, z down from the top left corner, heights come towards the viewer.
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
import bpy, numpy as np
from view import tone
from PIL import Image

OUT = sys.argv[1]
ONLY = sys.argv[2:]
U, PX, FINE = 0.03, 40, 3          # metres in a rem, pixels in a rem, points of the relief in a pixel (as a divisor below)
os.makedirs(OUT, exist_ok=True)
STATION = os.environ.get('STATION') or os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../static/station/tex/')


# ---- relief: a surface given by its height over every point
def sd(X, Z, x0, x1, z0, z1, r):
    """how far inside a rounded rectangle a point lies"""
    qx = np.abs(X - (x0 + x1) / 2) - (x1 - x0) / 2 + r
    qz = np.abs(Z - (z0 + z1) / 2) - (z1 - z0) / 2 + r
    return -(np.hypot(np.maximum(qx, 0), np.maximum(qz, 0)) + np.minimum(np.maximum(qx, qz), 0) - r)


def sc(X, Z, x, z, r):
    return r - np.hypot(X - x, Z - z)


def dome(d, e):
    k = np.clip(d / e, 0, 1)
    return np.sqrt(np.maximum(0, 1 - (1 - k) ** 2))


def soft(d, e):
    k = np.clip(d / e, 0, 1)
    return k * k * (3 - 2 * k)


def flower(X, Z, x, z, r, turn=0.0):
    """distance (roughly) inside the five-petalled mark"""
    a = np.arctan2(X - x, z - Z) - turn
    R = np.hypot(X - x, Z - z)
    t = np.mod(a / (math.tau / 5) + .5, 1) * 2 - 1
    w = 1 - 0.14 * np.maximum(0, 1 - np.abs(t) * 3.2) - 0.42 * np.abs(t) ** 3.2
    return r * w - R


# how far in from the edge the corners reach, in pixels: the same figures as in the page's border-image
NINE = {'case': (136, 136), 'board': (96, 96), 'cabinet': (80, 80), 'sheet': (96, 96), 'slip': (96, 96), 'key-': (68, 68), 'trough': (60, 60), 'tab-': (52, 52), 'field': (64, 64),
        'plate-blue': (40, 56), 'plate-pink': (40, 56), 'plate-white': (56, 56), 'plate-tag': (44, 44), 'plate-note': (72, 72), 'channel': (64, 64)}


def even(a, v, h):
    """What is drawn out between the corners has to be the same all along, or every grain in it becomes a stripe. So each
    line of an edge gets its own mean, the middle gets one colour, and the corners run into them over a few pixels."""
    H, W = a.shape[:2]
    e = 10
    for lo, hi in ((0, v), (H - v, H)):
        m = a[lo:hi, h:W - h].mean(1, keepdims=True)
        a[lo:hi, h:W - h] = m
        for i in range(e):
            k = (i + 1) / (e + 1)
            a[lo:hi, h - e + i] += (m[:, 0] - a[lo:hi, h - e + i]) * k
            a[lo:hi, W - h + e - 1 - i] += (m[:, 0] - a[lo:hi, W - h + e - 1 - i]) * k
    for lo, hi in ((0, h), (W - h, W)):
        m = a[v:H - v, lo:hi].mean(0, keepdims=True)
        a[v:H - v, lo:hi] = m
        for i in range(e):
            k = (i + 1) / (e + 1)
            a[v - e + i, lo:hi] += (m[0] - a[v - e + i, lo:hi]) * k
            a[H - v + e - 1 - i, lo:hi] += (m[0] - a[H - v + e - 1 - i, lo:hi]) * k
    a[v:H - v, h:W - h] = a[v:H - v, h:W - h].mean((0, 1))
    return a


class Board:
    def __init__(self, w, h, samples=300):
        self.w, self.h = w, h
        self.s = start(int(round(w * PX)), int(round(h * PX)), samples)
        k = PX * 2
        self.nx, self.nz = int(w * k) + 1, int(h * k) + 1
        self.X, self.Z = np.meshgrid(np.linspace(0, w, self.nx), np.linspace(0, h, self.nz))
        w_ = world('#9ccaf4', '#f1f6fb', '#c3c6c9', .44)
        # metal shows the bright station round it; only the light on dull things is held back, so that the sun keeps its say
        N, L = w_.node_tree.nodes, w_.node_tree.links
        lp, mr = N.new('ShaderNodeLightPath'), N.new('ShaderNodeMapRange')
        mr.inputs['To Min'].default_value, mr.inputs['To Max'].default_value = .44, 1.05
        L.new(lp.outputs['Is Glossy Ray'], mr.inputs['Value'])
        L.new(mr.outputs['Result'], N['Background'].inputs['Strength'])
        sunlight((.46, .66, -.60), 4.5, 5.5, '#fffaf2')
        c = bpy.data.cameras.new('cam')
        c.type = 'ORTHO'
        c.ortho_scale = max(w, h) * U
        c.clip_start = .01
        o = link(bpy.data.objects.new('cam', c))
        o.location = (w * U / 2, -2, -h * U / 2)
        o.rotation_euler = (math.pi / 2, 0, 0)
        self.s.camera = o

    def relief(self, H, mask, mats, which=None, name='relief'):
        X, Z = self.X, self.Z
        co = np.stack([X * U, -H * U, -Z * U], -1).reshape(-1, 3).astype(np.float32)
        n = self.nx
        c = (mask[:-1, :-1] & mask[1:, :-1] & mask[:-1, 1:] & mask[1:, 1:]) if mask is not None else np.ones((self.nz - 1, n - 1), bool)
        j, i = np.nonzero(c)
        a = j * n + i
        F = np.stack([a, a + n, a + n + 1, a + 1], -1).astype(np.int32)
        used = np.unique(F)
        back = np.zeros(len(co), np.int32)
        back[used] = np.arange(len(used))
        co, F = co[used], back[F]
        me = bpy.data.meshes.new(name)
        me.vertices.add(len(co))
        me.vertices.foreach_set('co', co.ravel())
        me.loops.add(F.size)
        me.loops.foreach_set('vertex_index', F.ravel())
        me.polygons.add(len(F))
        me.polygons.foreach_set('loop_start', np.arange(0, F.size, 4, dtype=np.int32))
        me.polygons.foreach_set('loop_total', np.full(len(F), 4, np.int32))
        for m in mats if isinstance(mats, (list, tuple)) else [mats]:
            me.materials.append(m)
        if which is not None:
            me.polygons.foreach_set('material_index', which[j, i].astype(np.int32))
        me.polygons.foreach_set('use_smooth', np.ones(len(F), bool))
        me.update()
        me.validate()
        return link(bpy.data.objects.new(name, me))

    def catcher(self, h=0.0, soft_=False):
        me = bpy.data.meshes.new('floor')
        y = -h * U
        a, b, c, d = -9 * U, (self.w + 9) * U, 9 * U, -(self.h + 9) * U
        me.from_pydata([(a, y, d), (b, y, d), (b, y, c), (a, y, c)], [], [(0, 1, 2, 3)])
        o = link(bpy.data.objects.new('floor', me))
        o.data.materials.append(mat('floor', '#e8eaec', .8))
        o.is_shadow_catcher = True
        return o

    def bolt(self, m, x, z, h, r=.3, slot=None):
        """a cross-head screw standing h over the ground"""
        return screw(m, x * U, -h * U, -z * U, r * U, slot)

    def save(self, name, q=92):
        p = f'{OUT}/_{name}.exr'
        render(p)
        im = bpy.data.images.load(p)
        w, h = im.size
        a = np.empty(w * h * 4, np.float32)
        im.pixels.foreach_get(a)
        a = a.reshape(h, w, 4)[::-1]
        bpy.data.images.remove(im)
        al = np.clip(a[..., 3:], 0, 1)
        c = np.where(al > .002, a[..., :3] / np.maximum(al, .002), 0)
        # shadows on what lies behind: not so black, a little blue, and nothing at all where there is next to nothing
        k = np.clip(1 - c.max(-1, keepdims=True) / .02, 0, 1) * (al < .985)
        c = c * (1 - k) + np.array([.012, .030, .075]) * k
        al = al * (1 - k) + np.clip(al - .03, 0, 1) * .62 * k
        o = np.concatenate([np.clip(tone(c), 0, 1), al], -1)
        nine = next((v for k_, v in NINE.items() if name.startswith(k_)), None)
        if nine:
            o = even(o, *nine)
        # a pale face shows every block a lossy file is made of, so the pieces that are drawn out are kept as they are
        how = dict(lossless=True, quality=90) if nine else dict(quality=q, alpha_quality=92)
        Image.fromarray(np.uint8(o * 255 + .5)).save(f'{OUT}/{name}.webp', method=6, exact=False, **how)
        os.remove(p)
        print('done', name, (w, h), os.path.getsize(f'{OUT}/{name}.webp'))


# ---- what things are made of. Made anew for every picture, because each begins with an empty file
def enamel(c, name='enamel', rough=.16):
    return mat(name, c, rough, coat=.6, coat_rough=.06, bump=(210, 0.00006), noise=(9, rough * .8, rough * 1.5))


def steel():
    return mat('steel', '#d3d7db', .3, metal=1, bump=(420, 0.00003), noise=(200, .26, .36))


def alu():
    return mat('alu', '#c9ced4', .42, metal=1, bump=(700, 0.00002), noise=(240, .38, .46))


def chrome():
    return mat('chrome', '#dfe2e5', .1, metal=1, noise=(40, .07, .16))


def dark():
    return mat('dark', '#20242b', .6)


def rubber():
    return mat('rubber', '#24272c', .55, noise=(200, .45, .65))


def painted(c='#eef1f5'):
    return mat('painted', c, .34, coat=.25, coat_rough=.15, bump=(300, 0.00009), noise=(20, .28, .42), wear=(30, '#dfe4ea', .35))


def paper(c='#fbfaf6'):
    return mat('paper', c, .82, spec=.25, bump=(900, 0.00006), wear=(60, '#f1efe8', .5))


SKY, DEEP, PINK, RED, WHITE = '#1583d8', '#1470b8', '#ee5587', '#bd2534', '#eff3f8'
# what carries small white letters is a shade deeper than what is only a band of colour
KEY, ROSE = '#0a5ca6', '#c9275f'
P = {}


def part(f):
    P[f.__name__.rstrip('_').replace('_', '-')] = f
    return f


# ================================================================ the big boards
@part
def case(n):
    """the poster case, open: a drawn aluminium frame with cast corners round a white sheet"""
    b = Board(12, 12)
    X, Z = b.X, b.Z
    d = sd(X, Z, .05, 11.95, .05, 11.95, 1.15)
    # the profile, from outside in: a rounded lip, a groove, a flat, a step down with the seal in it, the sheet
    H = 1.25 * dome(d, .30)
    H -= .22 * soft(d - .52, .07) - .22 * soft(d - .66, .07)
    H = np.where(d > 1.12, 1.25 - .55 * soft(d - 1.12, .16), H)
    H = np.where(d > 1.36, .70 - .70 * soft(d - 1.42, .10) + .10 * dome(np.minimum(d - 1.36, 1.56 - d), .10), H)
    # castings over the corners
    q = np.minimum(np.minimum(X, 12 - X), 99) + np.minimum(np.minimum(Z, 12 - Z), 99)
    c = np.minimum(3.1 - q, 1.12 - d)
    H = np.where(c > 0, np.maximum(H, 1.25 * dome(d, .30) + .14 * dome(c, .10)), H)
    w = np.where(d > 1.52, 2, np.where(d > 1.34, 1, 0))
    b.relief(H, d > 0, [alu(), rubber(), mat('sheet', '#f6f7f8', .5, coat=.15, coat_rough=.3, bump=(500, 0.00003))], w)
    s, k = steel(), dark()
    for x in (.92, 11.08):
        for z in (.92, 11.08):
            b.bolt(s, x, z, 1.38, .25, k)
    b.save('case')


@part
def board(n):
    """an enamelled plate with a rolled edge, a printed line round it and a bolt in every corner"""
    b = Board(12, 12)
    X, Z = b.X, b.Z
    d = sd(X, Z, .05, 11.95, .05, 11.95, .8)
    H = .55 * dome(d, .42) - .16 * soft(d - .42, .28)
    for x in (1.25, 10.75):
        for z in (1.25, 10.75):
            r = np.hypot(X - x, Z - z)
            H += .10 * np.exp(-(r / .62) ** 4)
    line = (d > .82) & (d < 1.0)
    b.relief(H, d > 0, [enamel(WHITE), enamel(SKY, 'blue')], line.astype(int))
    s, k = chrome(), dark()
    for x in (1.25, 10.75):
        for z in (1.25, 10.75):
            lathe(steel(), [(0, .05 * U), (.40 * U, .05 * U), (.44 * U, 0), (.44 * U, -.1 * U)], (x * U, -.50 * U, -z * U))
            b.bolt(s, x, z, .55, .28, k)
    b.save('board')


@part
def cabinet(n):
    """the door of a steel cabinet in its frame: pressed sheet, painted, with a seal round it and quarter-turn locks"""
    b = Board(10, 10)
    X, Z = b.X, b.Z
    d = sd(X, Z, .05, 9.95, .05, 9.95, .7)
    H = .9 * dome(d, .22)
    H = np.where(d > .50, .9 - .75 * soft(d - .50, .05), H)
    H = np.where(d > .64, .15 + .80 * dome(d - .64, .16), H)
    # the door is pressed in once more, so that it does not rattle
    H -= .10 * soft(d - 1.32, .22)
    w = np.where((d > .53) & (d < .66), 1, 0)
    b.relief(H, d > 0, [painted(), rubber()], w)
    s, k = steel(), dark()
    for x in (1.02, 8.98):
        for z in (1.02, 8.98):
            b.bolt(s, x, z, .95, .22, k)
    b.save('cabinet')


def woodm(vertical):
    m = bpy.data.materials.new('wood')
    m.use_nodes = True
    N, L = m.node_tree.nodes, m.node_tree.links
    p = N['Principled BSDF']
    co = N.new('ShaderNodeTexCoord')
    mp = N.new('ShaderNodeMapping')
    if vertical:
        mp.inputs['Rotation'].default_value = (math.pi / 2, math.pi / 2, 0)
    else:
        mp.inputs['Rotation'].default_value = (math.pi / 2, 0, 0)
    mp.inputs['Location'].default_value = (.37, .21 if vertical else .055, 0)
    mp.inputs['Scale'].default_value = (1.5, 1.5, 1.5)
    t = N.new('ShaderNodeTexImage')
    t.image = bpy.data.images.load(STATION + 'boards.jpg', check_existing=True)
    h = N.new('ShaderNodeHueSaturation')
    h.inputs['Saturation'].default_value, h.inputs['Value'].default_value = .95, .92
    mx = N.new('ShaderNodeMix')
    mx.data_type, mx.blend_type = 'RGBA', 'MULTIPLY'
    mx.inputs['Factor'].default_value = 1
    mx.inputs['B'].default_value = hexc('#e9b27a')
    L.new(co.outputs['Object'], mp.inputs['Vector'])
    L.new(mp.outputs['Vector'], t.inputs['Vector'])
    L.new(t.outputs['Color'], h.inputs['Color'])
    L.new(h.outputs['Color'], mx.inputs['A'])
    L.new(mx.outputs['Result'], p.inputs['Base Color'])
    u = N.new('ShaderNodeBump')
    u.inputs['Distance'].default_value = .0006
    L.new(t.outputs['Color'], u.inputs['Height'])
    L.new(u.outputs['Normal'], p.inputs['Normal'])
    p.inputs['Roughness'].default_value = .42
    p.inputs['Coat Weight'].default_value = .25
    p.inputs['Coat Roughness'].default_value = .2
    return m


@part
def wood(n):
    """a mitred wooden frame; inside it nothing but its shadow, so that cork can lie there"""
    b = Board(12, 12)
    X, Z = b.X, b.Z
    d = sd(X, Z, .05, 11.95, .05, 11.95, .16)
    H = .9 * dome(d, .22) - .12 * soft(d - 1.25, .06)
    H = np.where(d > 1.42, .78 * dome(1.62 - d, .16), H)
    ex, ez = np.minimum(X, 12 - X), np.minimum(Z, 12 - Z)
    H -= .05 * np.exp(-((ex - ez) / .025) ** 2)
    b.relief(H, (d > 0) & (d < 1.62), [woodm(True), woodm(False)], (ex < ez).astype(int))
    b.catcher()
    s, k = mat('brass', '#c9a052', .3, metal=1, noise=(50, .2, .4)), dark()
    for x in (.72, 11.28):
        for z in (.72, 11.28):
            b.bolt(s, x, z, .88, .2, k)
    b.save('wood')


def sheet_(name, colour, lift, w=8, h=8, m=1.0, r=.10):
    b = Board(w, h)
    X, Z = b.X, b.Z
    d = sd(X, Z, m, w - m, m, h - m, r)
    # held in the middle of its upper edge, it lies flat; only the corners have come up a little, each by its own amount
    H = np.full_like(X, .05)
    for (x, z), k in zip(((m, m), (w - m, m), (m, h - m), (w - m, h - m)), lift):
        H += k * np.clip(1 - np.hypot(X - x, Z - z) / 1.35, 0, 1) ** 2
    b.relief(H, d > 0, paper(colour))
    b.catcher()
    b.save(name)


@part
def sheet(n):
    sheet_('sheet', '#fcfbf8', (.16, .30, .55, .95))


@part
def slip(n):
    """the paper of a slip: a coloured edge is printed on by the page"""
    sheet_('slip', '#fdfcf9', (.10, .40, .34, .70))


# ================================================================ keys and plates
def key(name, colour, up, w=5, h=4.4, m=.55):
    """an enamelled key in a steel surround"""
    b = Board(w, h)
    X, Z = b.X, b.Z
    d = sd(X, Z, m, w - m, m, h - m, .62)
    H = .20 * dome(d, .09)
    H = np.where(d > .15, .20 - .19 * soft(d - .15, .04), H)
    b.relief(H, d > 0, [steel(), dark()], (d > .17).astype(int))
    e = d - .22
    top = .56 if up else .10
    K = top * (.35 + .65 * dome(e, .30)) + .035 * dome(e, 1.3)
    b.relief(K, e > 0, enamel(colour, rough=.13))
    b.catcher()
    b.save(name)


for c_, h_ in (('blue', KEY), ('white', '#f1f4f8'), ('pink', ROSE), ('red', '#a51c2a')):
    P['key-' + c_] = lambda n, c_=c_, h_=h_: key('key-' + c_, h_, True)
    P['key-' + c_ + '-down'] = lambda n, c_=c_, h_=h_: key('key-' + c_ + '-down', h_, False)


@part
def trough(n):
    """the well a row of keys sits in"""
    b = Board(5, 4)
    X, Z = b.X, b.Z
    d = sd(X, Z, .25, 4.75, .25, 3.75, .7)
    H = .34 * dome(d, .10)
    H = np.where(d > .2, .34 - .32 * soft(d - .2, .07), H)
    b.relief(H, d > 0, [steel(), mat('well', '#9fb0c4', .55, noise=(60, .45, .65))], (d > .23).astype(int))
    # the walls keep the sun out of the well
    b.catcher()
    b.save('trough')


def tab(name, colour, up):
    b = Board(4, 3.4)
    X, Z = b.X, b.Z
    d = sd(X, Z, .22, 3.78, .22, 3.18, .46)
    top = .44 if up else .10
    b.relief(top * (.3 + .7 * dome(d, .22)) + .02 * dome(d, 1), d > 0, enamel(colour, rough=.14))
    b.catcher(-.1)
    b.save(name)


P['tab-off'] = lambda n: tab('tab-off', '#f1f4f8', True)
P['tab-on'] = lambda n: tab('tab-on', KEY, False)


@part
def field(n):
    """a paper slip in a steel holder"""
    b = Board(6, 4.4)
    X, Z = b.X, b.Z
    d = sd(X, Z, .35, 5.65, .35, 4.05, .42)
    H = .30 * dome(d, .13)
    H = np.where(d > .22, .30 - .27 * soft(d - .22, .05), H)
    b.relief(H, d > 0, [steel(), paper('#fdfdfb')], (d > .25).astype(int))
    b.catcher()
    b.save('field')


def plate_(name, colour, w=6, h=4, m=.45, r=.32, rivets=True, t=.16, line=None):
    b = Board(w, h)
    X, Z = b.X, b.Z
    d = sd(X, Z, m, w - m, m, h - m, r)
    H = .05 + t * dome(d, .16)
    ms, which = [enamel(colour)], None
    if line:
        ms, which = [enamel(colour), enamel(line, 'line')], ((d > .26) & (d < .37)).astype(int)
    b.relief(H, d > 0, ms, which)
    if rivets:
        s = chrome()
        for x in (m + .42, w - m - .42):
            lathe(s, [(0, .11 * U), (.06 * U, .10 * U), (.10 * U, .06 * U), (.125 * U, 0), (.125 * U, -.05 * U)], (x * U, -(.05 + t) * U, -h / 2 * U), k=32)
    b.catcher()
    b.save(name)


P['plate-blue'] = lambda n: plate_('plate-blue', KEY)
P['plate-pink'] = lambda n: plate_('plate-pink', ROSE)
P['plate-white'] = lambda n: plate_('plate-white', WHITE, 6, 6, rivets=False)
P['plate-tag'] = lambda n: plate_('plate-tag', ROSE, 5, 3, .4, .28, rivets=False, t=.2)
P['plate-note'] = lambda n: plate_('plate-note', WHITE, 8, 5, .6, .55, rivets=False, t=.3, line=SKY)


@part
def channel(n):
    """two rails of drawn aluminium with a grey back between them: the plates of a day slide into it"""
    b = Board(6, 6)
    X, Z = b.X, b.Z
    d = sd(X, Z, .12, 5.88, .12, 5.88, .22)
    H = .34 * dome(d, .10)
    H = np.where(d > .20, .34 - .34 * soft(d - .20, .05), H)
    b.relief(H, d > 0, [alu(), mat('back', '#d3dbe4', .5, coat=.1, bump=(200, 0.00004), noise=(30, .4, .6))], (d > .23).astype(int))
    b.catcher()
    b.save('channel')


@part
def rail(n):
    """the bar along the foot of the timetable; the days run out under it"""
    b = Board(6, 2)
    X, Z = b.X, b.Z
    d = sd(X, Z, -5, 11, .3, 1.1, .1)
    b.relief(.34 + .22 * dome(d, .16) - .07 * soft(d - .27, .04), d > 0, alu())
    b.catcher()
    b.save('rail')


# ================================================================ single pieces
def shutter(name, up):
    b = Board(4, 4)
    X, Z = b.X, b.Z
    d = sc(X, Z, 2, 2, 1.42)
    H = .34 * dome(d, .16)
    H = np.where(d > .20, .34 - .30 * soft(d - .20, .05), H)
    b.relief(H, d > 0, [chrome(), dark()], (d > .22).astype(int))
    e = d - .28
    K = (.62 if up else .24) * (.3 + .7 * dome(e, .5)) + .05 * dome(e, 1.1)
    # the cross, cut in and filled with white
    u, v = (X - Z) / math.sqrt(2), (X + Z - 4) / math.sqrt(2)
    c = np.maximum(np.minimum(.095 - np.abs(u), .52 - np.abs(v)), np.minimum(.095 - np.abs(v), .52 - np.abs(u)))
    K -= .05 * soft(c, .05)
    b.relief(K, e > 0, [enamel(PINK, rough=.12), mat('fill', '#ffffff', .4)], (c > .015).astype(int))
    b.catcher()
    b.save(name)


P['shut'] = lambda n: shutter('shut', True)
P['shut-down'] = lambda n: shutter('shut-down', False)


def pin(name, colour):
    b = Board(3, 3)
    e = mat('pin', colour, .22, coat=.8, coat_rough=.05, sss=.0)
    lathe(e, [(0, 1.06 * U), (.30 * U, 1.05 * U), (.42 * U, 1.00 * U), (.46 * U, .92 * U), (.43 * U, .84 * U), (.30 * U, .78 * U), (.235 * U, .62 * U), (.235 * U, .40 * U),
              (.30 * U, .26 * U), (.46 * U, .20 * U), (.50 * U, .14 * U), (.46 * U, .08 * U), (0, .06 * U)], (1.2 * U, 0, -1.2 * U))
    b.catcher()
    # turned a little out of the straight, as a hand leaves it
    for o in bpy.data.objects:
        if o.name.startswith('lathe'):
            o.rotation_euler = (math.radians(-10), 0, math.radians(8))
    b.save(name)


for c_, h_ in (('pink', PINK), ('blue', SKY), ('green', '#2c9d74'), ('yellow', '#eeb12f'), ('red', RED)):
    P['pin-' + c_] = lambda n, c_=c_, h_=h_: pin('pin-' + c_, h_)


@part
def post(n):
    """a painted steel pipe with its cap"""
    b = Board(2.6, 6)
    m = painted('#f4f6f8')
    tube(m, [(1.3 * U, .7 * U, -.9 * U), (1.3 * U, .7 * U, -9 * U)], .58 * U, 16)
    lathe(m, [(0, .52 * U), (.3 * U, .47 * U), (.52 * U, .34 * U), (.66 * U, .12 * U), (.68 * U, 0), (.66 * U, -.24 * U), (.55 * U, -.26 * U)], (1.3 * U, .7 * U, -.72 * U), 'z')
    b.save('post')


@part
def pipe(n):
    """a pipe lying down, with a clamp at either end"""
    b = Board(8, 2.6)
    m, s, k = painted('#f4f6f8'), steel(), dark()
    tube(m, [(-3 * U, .5 * U, -1.3 * U), (11 * U, .5 * U, -1.3 * U)], .42 * U, 16)
    for x in (1.1, 6.9):
        cyl(s, (x * U, .5 * U, -1.3 * U), .53 * U, .9 * U, 'x', bevel=.04 * U)
        box(s, (x - .45) * U, (x + .45) * U, .2 * U, .7 * U, -.84 * U, -.42 * U, .05 * U)
        b.bolt(chrome(), x, .64, -.15, .2, k)
    b.save('pipe')


@part
def clamp(n):
    """what holds a board to a rod: a cast shoe with two bolts"""
    b = Board(3.8, 3.6)
    X, Z = b.X, b.Z
    d = sd(X, Z, .4, 3, .4, 2.6, .5)
    H = .5 * dome(d, .2) + .5 * np.sqrt(np.maximum(0, 1 - ((X - 1.7) / .72) ** 2))
    b.relief(H, d > 0, steel())
    for z in (.95, 2.05):
        for x in (.76, 2.64):
            b.bolt(chrome(), x, z, .5, .2, dark())
    b.catcher()
    b.save('clamp')


@part
def clip(n):
    """a bulldog clip"""
    b = Board(6, 3.4)
    X, Z = b.X, b.Z
    s = steel()
    d = sd(X, Z, .8, 5.2, 1.1, 2.7, .18)
    H = .14 + .42 * np.sqrt(np.maximum(0, 1 - np.clip((Z - 1.55) / 1.25, -1, 1) ** 2)) * dome(d, .08)
    b.relief(H, d > 0, enamel('#2b3f66', rough=.25))
    d = np.minimum(sd(X, Z, 2.0, 4.0, .3, 1.5, .5), 99)
    ring = np.minimum(d, .17 - d)
    b.relief(.30 + .14 * dome(ring, .085), ring > 0, chrome())
    b.catcher()
    b.save('clip')


@part
def clock(n):
    """a station clock without its hands"""
    b = Board(11, 11)
    X, Z = b.X, b.Z
    d = sc(X, Z, 5, 5, 4.4)
    H = 1.3 * dome(d, .42) - .55 * soft(d - .50, .10)
    H = np.where(d > .74, .75 - .55 * soft(d - .74, .05), H)
    w = np.where(d > .76, 2, np.where(d > .58, 1, 0))
    b.relief(H, d > 0, [enamel(SKY), chrome(), mat('face', '#fafbfb', .45, coat=.2)], w)
    b.catcher()
    b.save('clock')


@part
def groove(n):
    """the slot a slider runs in"""
    b = Board(6, 2)
    X, Z = b.X, b.Z
    d = sd(X, Z, .3, 5.7, .55, 1.45, .45)
    H = .28 * dome(d, .08)
    H = np.where(d > .15, .28 - .26 * soft(d - .15, .06), H)
    b.relief(H, d > 0, [steel(), mat('slot', '#5a6a80', .6)], (d > .18).astype(int))
    b.catcher()
    b.save('groove')


@part
def knob(n):
    """a turned knob with the mark let into it"""
    b = Board(3.2, 3.2)
    X, Z = b.X, b.Z
    d = sc(X, Z, 1.5, 1.5, 1.02)
    a = np.arctan2(Z - 1.5, X - 1.5)
    H = .75 * dome(d, .16) + .035 * np.cos(a * 40) * np.clip(1 - np.abs(d - .06) / .09, 0, 1)
    H -= .10 * soft(d - .24, .05)
    f = flower(X, Z, 1.5, 1.5, .62)
    H += .08 * soft(f, .05)
    b.relief(H, d > 0, [steel(), enamel(PINK)], (f > .02).astype(int))
    b.catcher()
    b.save('knob')


@part
def switch(n):
    b = Board(4.4, 2.8)
    X, Z = b.X, b.Z
    d = sd(X, Z, .4, 4.0, .4, 2.4, .98)
    H = .34 * dome(d, .12)
    H = np.where(d > .18, .34 - .32 * soft(d - .18, .06), H)
    b.relief(H, d > 0, [steel(), mat('slot', '#8b9bb0', .5)], (d > .21).astype(int))
    b.catcher()
    b.save('switch')


@part
def switch_on(n):
    b = Board(4.4, 2.8)
    X, Z = b.X, b.Z
    d = sd(X, Z, .4, 4.0, .4, 2.4, .98)
    H = .34 * dome(d, .12)
    H = np.where(d > .18, .34 - .32 * soft(d - .18, .06), H)
    b.relief(H, d > 0, [steel(), enamel(PINK)], (d > .21).astype(int))
    b.catcher()
    b.save('switch-on')


@part
def ball(n):
    """the thumb of a switch"""
    b = Board(2.4, 2.4)
    d = sc(b.X, b.Z, 1.1, 1.1, .74)
    b.relief(.62 * (.2 + .8 * dome(d, .5)), d > 0, chrome())
    b.catcher(-.2)
    b.save('ball')


# ================================================================ the season as a line
@part
def track(n):
    b = Board(6, 1.4)
    X, Z = b.X, b.Z
    d = sd(X, Z, -5, 11, .45, .95, .08)
    b.relief(.05 + .14 * dome(d, .12), d > 0, enamel('#c3d0df'))
    b.catcher()
    b.save('track')


@part
def track_done(n):
    b = Board(6, 1.4)
    X, Z = b.X, b.Z
    d = sd(X, Z, -5, 11, .45, .95, .08)
    b.relief(.05 + .14 * dome(d, .12), d > 0, enamel(SKY))
    b.catcher()
    b.save('track-done')


def stud(name, rim, face, r=.8):
    b = Board(2.4, 2.4)
    d = sc(b.X, b.Z, 1.15, 1.15, r)
    H = .34 * dome(d, .2) - .07 * soft(d - .26, .05)
    b.relief(H, d > 0, [enamel(rim), enamel(face, 'face')], (d > .28).astype(int))
    b.catcher()
    b.save(name)


P['stud'] = lambda n: stud('stud', '#a9bccf', '#f5f7fa')
P['stud-watched'] = lambda n: stud('stud-watched', SKY, '#1579c4')
P['stud-aired'] = lambda n: stud('stud-aired', PINK, '#fff5f8')
P['stud-coming'] = lambda n: stud('stud-coming', SKY, '#e9f5ff')


@part
def stud_here(n):
    """an episode that is on the disk: the blossom, with a yellow heart"""
    b = Board(3, 3)
    X, Z = b.X, b.Z
    d = flower(X, Z, 1.42, 1.42, 1.12)
    h = sc(X, Z, 1.42, 1.42, .30)
    H = .34 * dome(d, .24) - .06 * np.exp(-((np.mod(np.arctan2(X - 1.42, 1.42 - Z) / (math.tau / 5) + .0, 1) - .5) / .035) ** 2) * soft(d, .2)
    H += .10 * dome(h, .16)
    b.relief(H, d > 0, [enamel(PINK), enamel('#ffd95e', 'heart')], (h > .01).astype(int))
    b.catcher()
    b.save('stud-here')


for k_ in P:
    if not ONLY or any(k_ == o or (o.endswith('*') and k_.startswith(o[:-1])) for o in ONLY):
        P[k_](k_)
