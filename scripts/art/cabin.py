# The carriage from inside, looking across it at the doors on the platform side.
#   x to the right along the train, y away from the viewer, z up. The floor is 0, the lining of the far wall stands at y = 0.
#   python cabin.py <pass> <width> <height> <units shown across> <samples> [out]
# Passes: day (sky, lamps and everything the sun throws about), sun (the sun alone, as if there were no wall behind the
# viewer: the page lets it in through its own moving windows and trees), depth, and the same with `leaf-` for the door leaves
# and `strap-` for the straps.
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
import bpy

what, W, H, UN, SPP = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), float(sys.argv[4]), int(sys.argv[5])
out = sys.argv[6] if len(sys.argv) > 6 else f'{what}.exr'
part, light = what.split('-')
T = f'{HERE}/tex/'
s = start(W, H, SPP)
random.seed(4)

# ---- what it is made of
lining = mat('lining', '#e9eaee', 0.34, coat=0.25, coat_rough=0.12, bump=(420, 0.00012), noise=(3, 0.27, 0.42), wear=(2.3, '#d6d7d9', 0.35))
cream = mat('cream', '#efece4', 0.36, coat=0.2, bump=(420, 0.00012), noise=(3, 0.3, 0.45))
leafm = mat('leaf', '#eceef2', 0.30, coat=0.3, coat_rough=0.08, bump=(500, 0.0001), noise=(4, 0.24, 0.4), wear=(3, '#cdd2d3', 0.3))
steel = mat('steel', '#c9cdd1', 0.28, metal=1, aniso=0.6, bump=(60, 0.00006, (1, 1, 40)), noise=(5, 0.2, 0.34))
hair = mat('hair', '#c3c7cb', 0.34, metal=1, bump=(30, 0.00010, (0.6, 1, 60)), noise=(5, 0.26, 0.42))
chrome = mat('chrome', '#dcdfe2', 0.12, metal=1, noise=(9, 0.07, 0.2))
alu = mat('alu', '#b9bec4', 0.38, metal=1, noise=(8, 0.3, 0.46))
rubber = mat('rubber', '#1b1d20', 0.55, bump=(300, 0.0001), noise=(12, 0.45, 0.68))
dark = mat('dark', '#23272d', 0.45)
black = mat('black', '#0b0d10', 0.12, coat=1)
white = mat('white', '#f1f1ec', 0.3, coat=0.4, sss=0.0, noise=(12, 0.22, 0.38))
blue = mat('blue', '#2f8fd8', 0.3, coat=0.5, noise=(6, 0.22, 0.38))
pink = mat('pink', '#f58bb0', 0.3, coat=0.5, noise=(6, 0.22, 0.38))
yellow = mat('yellow', '#f2b90f', 0.42, noise=(10, 0.35, 0.6), wear=(9, '#b98a10', 0.5))
red = mat('red', '#d02a34', 0.3, coat=0.5)
grey = mat('grey', '#8d959c', 0.42, noise=(6, 0.34, 0.5), wear=(5, '#7b8288', 0.6))
floor = mat('floor', '#b9bfc2', 0.24, image=T + 'floor.png', scale=1 / 0.62, noise=(2.2, 0.16, 0.42), wear=(1.7, '#7f8587', 0.45), coat=0.15)
cloth = height(mat('cloth', '#2f6fb0', 0.86, image=T + 'moquette.png', scale=1 / 0.46, sheen=0.55, spec=0.2), T + 'moquette-h.png', 1 / 0.46, 0.0011)
strapm = mat('strapm', '#ece7da', 0.5, bump=(900, 0.00012, (1, 1, 0.2)), noise=(20, 0.4, 0.6))
lamp = mat('lamp', '#ffffff', 0.5, emit=('#fff6ea', 2.6))
green = mat('green', '#1fae6a', 0.3, emit=('#28d884', 1.6))
frost = mat('frost', '#eaf2f4', 0.25, trans=0.75, ior=1.3, spec=0.4)
blind = mat('blind', '#9fc3de', 0.75, bump=(260, 0.0003, (1, 1, 0.15)), sheen=0.2)

glass = bpy.data.materials.new('glass')
glass.use_nodes = True
N, L = glass.node_tree.nodes, glass.node_tree.links
g, tr, mx, fr, ou = N.new('ShaderNodeBsdfGlossy'), N.new('ShaderNodeBsdfTransparent'), N.new('ShaderNodeMixShader'), N.new('ShaderNodeFresnel'), N['Material Output']
g.inputs['Roughness'].default_value = 0.0
tr.inputs['Color'].default_value = (0.93, 0.965, 0.955, 1)
fr.inputs['IOR'].default_value = 1.75
L.new(fr.outputs[0], mx.inputs[0]); L.new(tr.outputs[0], mx.inputs[1]); L.new(g.outputs[0], mx.inputs[2]); L.new(mx.outputs[0], ou.inputs['Surface'])

HALF, DH = 0.65, 1.90   # half the door opening, its height
CEIL = 2.27
LONG = 5.2
WIN = [(1.17, 2.55), (2.79, 4.17)]  # windows to the right of the doors; the left side is the mirror picture
SILL, HEAD = 0.98, 1.80
mirror = lambda f: [f(1), f(-1)]


def holes(k):
    return [rr(*sorted((k * a, k * b)), SILL, HEAD, 0.075) for a, b in WIN]


def room():
    # ---- the far wall: one skin with the doorway and the windows cut out of it, in panels with a fine joint between them
    for k in (1, -1):
        e = [k * (HALF + 0.045), k * 2.67, k * LONG]
        for a, b in zip(e, e[1:]):
            a, b = sorted((a + 0.0012 * (1 if a < b else -1), b - 0.0012 * (1 if a < b else -1)))
            H_ = [h for h in holes(k) if min(p[0] for p in h) > a and max(p[0] for p in h) < b]
            plate(lining, rr(a, b, 0.0, 2.02, 0.002, 2), H_, 0.0, 0.03, 0.0012, name='wall')
        for x in e[1:2]:
            box(dark, x - 0.004, x + 0.004, 0.006, 0.03, 0.0, 2.02, 0)
    plate(lining, rr(-HALF - 0.045, HALF + 0.045, DH + 0.045, 2.30, 0.002, 2), [], 0.0, 0.03, 0.001)
    box(dark, -LONG, LONG, 0.16, 0.2, -0.1, 0.0, 0)
    # the pocket the leaves slide into, seen as a dark slot all round
    for k in (1, -1):
        box(alu, k * (HALF + 0.05), k * (HALF + 0.0), 0.0, 0.028, 0.0, DH + 0.05, 0.003)
        box(rubber, k * (HALF + 0.004), k * (HALF - 0.006), 0.006, 0.034, 0.0, DH, 0.003)
        tube(chrome, [(k * (HALF + 0.047), -0.001, 0.0), (k * (HALF + 0.047), -0.001, DH + 0.047), (0, -0.001, DH + 0.047)], 0.0035)
    box(alu, -HALF - 0.05, HALF + 0.05, 0.0, 0.028, DH, DH + 0.05, 0.003)
    box(rubber, -HALF, HALF, 0.006, 0.034, DH - 0.006, DH + 0.004, 0.003)
    # threshold: ribbed steel, a yellow edge, and the rail the leaves run in
    box(steel, -HALF - 0.05, HALF + 0.05, -0.075, 0.12, -0.02, 0.006, 0.002)
    for i in range(5):
        box(steel, -HALF, HALF, -0.066 + i * 0.013, -0.060 + i * 0.013, 0.004, 0.0085, 0.0015)
    box(yellow, -HALF - 0.05, HALF + 0.05, -0.16, -0.083, -0.02, 0.0045, 0.002)
    for i in range(4):
        box(yellow, -HALF, HALF, -0.150 + i * 0.017, -0.143 + i * 0.017, 0.003, 0.0068, 0.0018)
    box(rubber, -HALF, HALF, 0.03, 0.034, 0.004, 0.0085, 0.001)
    # ---- windows: rubber, a bright frame, the pane, a sill to put a drink on, a blind in its box
    for k in (1, -1):
        for j, (a, b) in enumerate(WIN):
            a, b = sorted((k * a, k * b))
            frame(alu, rr(a - 0.034, b + 0.034, SILL - 0.034, HEAD + 0.034, 0.10), rr(a - 0.004, b + 0.004, SILL - 0.004, HEAD + 0.004, 0.077), -0.013, 0.03, 0.005, 4)
            frame(rubber, rr(a - 0.006, b + 0.006, SILL - 0.006, HEAD + 0.006, 0.079), rr(a + 0.013, b - 0.013, SILL + 0.013, HEAD - 0.013, 0.064), -0.006, 0.05, 0.005, 4)
            for x in (a + 0.05, b - 0.05, (a + b) / 2):
                for z in (SILL - 0.019, HEAD + 0.019):
                    screw(chrome, x, -0.0135, z, 0.0045, dark)
            pane(a, b, SILL, HEAD, 0.026)
            box(cream, a - 0.02, b + 0.02, -0.055, 0.0, SILL - 0.058, SILL - 0.036, 0.008, 4)
            # the blind: rolled up in its box, one of them drawn a little
            box(alu, a - 0.01, b + 0.01, -0.046, 0.0, HEAD + 0.036, HEAD + 0.084, 0.012, 4)
            low = HEAD - (0.17 if (k, j) in ((1, 1), (-1, 0)) else 0.012)
            box(blind, a + 0.012, b - 0.012, -0.021, -0.0195, low, HEAD + 0.04, 0)
            box(alu, a + 0.006, b - 0.006, -0.027, -0.012, low - 0.016, low, 0.004)
            box(white, (a + b) / 2 - 0.03, (a + b) / 2 + 0.03, -0.034, -0.02, low - 0.026, low - 0.006, 0.004)
            for x in (a + 0.004, b - 0.004):
                tube(alu, [(x, -0.019, SILL + 0.01), (x, -0.019, HEAD)], 0.004)
    # ---- over the windows: the cove, the rail with the cards, the ceiling with its lamps
    R = 0.24
    prof = [(0.0, 2.02)] + [(-R + math.cos(t) * R, CEIL - R + math.sin(t) * R) for t in [math.radians(90 * i / 24) for i in range(25)]] + [(-3.1, CEIL)]
    for k in (1, -1):
        a, b = (HALF + 0.047, LONG) if k > 0 else (-LONG, -HALF - 0.047)
        v, f = [], []
        for y, z in prof:
            v += [(a, y, z), (b, y, z)]
        f = [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(len(prof) - 1)]
        me = bpy.data.meshes.new('cove'); me.from_pydata(v, [], f)
        finish(link(bpy.data.objects.new('cove', me)), cream)
    v = [(x, y, z) for y, z in prof[8:] for x in (-HALF - 0.05, HALF + 0.05)]
    me = bpy.data.meshes.new('cove'); me.from_pydata(v, [], [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(len(v) // 2 - 1)])
    finish(link(bpy.data.objects.new('cove', me)), cream)
    for x in (-2.67, 2.67, -HALF - 0.05, HALF + 0.05):
        box(alu, x - 0.007, x + 0.007, -3.0, -R + 0.02, CEIL - 0.004, CEIL + 0.01, 0.002)
    # the cards sit in a rail, bent a little by its curve
    for k in (1, -1):
        for j, c in enumerate(('card-sea', 'card-line', 'card-blossom')):
            c = c if k > 0 else ('card-blossom', 'card-sea', 'card-line')[j]
            x = k * (1.31 + j * 1.0)
            o = picture('c%d%d' % (k, j), f'{T}{c}.png', x - 0.42, x + 0.42, 2.035 - 0.10, 2.035 + 0.16, -0.0025, 0.32, coat=0.3)
            o.rotation_euler = (math.radians(-11), 0, 0)
            o.location = (0, -0.045 - 2.035 * math.sin(math.radians(11)) * 0 - 0.0, 0)
            o.location.y = -0.4 * 0 + (2.0 * math.sin(math.radians(-11))) * -1 - 0.012 - 0.40 * 0
            o.location.y = 0
            o.location.z = 0
            # turned about its own lower edge
            piv = Matrix.Translation((0, -0.02, 1.95))
            o.matrix_world = piv @ Matrix.Rotation(math.radians(16), 4, 'X') @ Matrix.Translation((0, 0, -1.935))
        a, b = sorted((k * 0.86, k * LONG))
        tube(alu, [(a, -0.021, 1.948), (b, -0.021, 1.948)], 0.006)
        tube(alu, [(a, -0.098, 2.206), (b, -0.098, 2.206)], 0.006)
    # lamps: one long light over each row of seats, a grille beside it
    for x0, x1 in ((-LONG, -0.98), (0.98, LONG), (-0.94, 0.94)):
        n = max(1, round((x1 - x0) / 1.2))
        for i in range(n):
            u, w_ = x0 + (x1 - x0) * i / n, x0 + (x1 - x0) * (i + 1) / n
            box(lamp, u + 0.018, w_ - 0.018, -0.795, -0.625, CEIL - 0.022, CEIL + 0.01, 0.012, 4)
            box(white, u, u + 0.017, -0.80, -0.62, CEIL - 0.024, CEIL + 0.01, 0.004)
            box(white, w_ - 0.017, w_, -0.80, -0.62, CEIL - 0.024, CEIL + 0.01, 0.004)
        frame_ = [(-0.815, -0.80), (-0.62, -0.605)]
        for y0, y1 in frame_:
            box(alu, x0, x1, y0, y1, CEIL - 0.02, CEIL + 0.01, 0.003)
        box(lamp, x0 + 0.01, x1 - 0.01, -2.35, -2.17, CEIL - 0.016, CEIL + 0.01, 0.006)
        for i in range(int((x1 - x0) / 0.022)):
            box(dark, x0 + i * 0.022, x0 + i * 0.022 + 0.010, -0.545, -0.455, CEIL - 0.0015, CEIL + 0.01, 0)
        box(alu, x0, x1, -0.555, -0.545, CEIL - 0.006, CEIL + 0.01, 0.002)
        box(alu, x0, x1, -0.455, -0.445, CEIL - 0.006, CEIL + 0.01, 0.002)
    # ---- the case of the display over the doors
    Z0, Z1 = 1.985, 2.225
    box(white, -0.70, 0.70, -0.135, 0.0, Z0, Z1, 0.018, 5)
    frame(alu, rr(-0.668, 0.668, Z0 + 0.022, Z1 - 0.022, 0.014), rr(-0.652, 0.652, Z0 + 0.036, Z1 - 0.036, 0.008), -0.139, 0.02, 0.003)
    box(black, -0.656, 0.656, -0.1355, -0.12, Z0 + 0.03, Z1 - 0.03, 0)
    for x in (-0.684, 0.684):
        for z in (Z0 + 0.03, Z1 - 0.03):
            screw(chrome, x, -0.1352, z, 0.005, dark)
    for i in range(11):  # the slits of its loudspeaker, below
        box(dark, -0.11 + i * 0.022, -0.097 + i * 0.022, -0.10, -0.05, Z0 - 0.002, Z0 + 0.004, 0)
    # ---- seats, their ends, poles
    for k in (1, -1):
        for i in range(8):
            a = 0.93 + i * 0.475
            x0, x1 = sorted((k * a, k * (a + 0.468)))
            seat(x0, x1)
        a, b = sorted((k * 0.92, k * LONG))
        box(cream, a, b, -0.10, 0.0, 0.0, 0.43, 0.004)
        box(hair, a, b, -0.385, -0.33, 0.27, 0.345, 0.006)
        # the heater under the seats
        for i in range(int((b - a) / 0.03)):
            box(dark, a + i * 0.03 + 0.006, a + i * 0.03 + 0.022, -0.1015, -0.09, 0.07, 0.25, 0)
        tube(alu, [(a, -0.104, 0.262), (b, -0.104, 0.262)], 0.005)
        tube(alu, [(a, -0.104, 0.058), (b, -0.104, 0.058)], 0.005)
        # the end of the bench: a panel to lean on, frosted glass above it, a rail bent round both
        x = k * 0.885
        box(cream, x - 0.017, x + 0.017, -0.50, -0.005, 0.10, 0.99, 0.014, 5)
        o = box(frost, x - 0.005, x + 0.005, -0.46, -0.03, 1.0, 1.42, 0.003)
        P = bend([(x, -0.0, 0.62), (x, -0.545, 0.62), (x, -0.545, 1.46), (x, -0.0, 1.46)], 0.09)
        tube(chrome, P, 0.0155, 8)
        for z in (0.62, 1.46):
            cyl(chrome, (x, -0.008, z), 0.032, 0.016, 'y')
            screw(chrome, x + 0.02, -0.016, z, 0.004, dark); screw(chrome, x - 0.02, -0.016, z, 0.004, dark)
        # the pole goes on up to the ceiling
        tube(chrome, bend([(x, -0.545, 1.10), (x, -0.545, 1.98), (x + k * 0.05, -0.56, 2.1), (x + k * 0.05, -0.56, CEIL)], 0.12), 0.0155, 8)
        cyl(chrome, (x + k * 0.05, -0.56, CEIL - 0.006), 0.036, 0.012)
        # the luggage rack: brackets, four tubes, a lip
        a, b = sorted((k * 0.93, k * LONG))
        for i, (y, z) in enumerate(((-0.10, 1.872), (-0.17, 1.876), (-0.24, 1.880), (-0.31, 1.884))):
            tube(steel, [(a, y, z), (b, y, z)], 0.0075, 6)
        tube(chrome, [(a, -0.355, 1.905), (b, -0.355, 1.905)], 0.0125, 8)
        for x in (0.96, 2.67, 4.4):
            box(cream, k * x - 0.012, k * x + 0.012, -0.362, 0.0, 1.846, 1.868, 0.008, 4)
            box(cream, k * x - 0.012, k * x + 0.012, -0.05, 0.0, 1.80, 1.868, 0.008, 4)
    # ---- by the doors: the button that opens them, the cock behind its little window, a notice
    x = HALF + 0.135
    plate(hair, rr(x - 0.055, x + 0.055, 1.02, 1.24, 0.012), [], -0.005, 0.005, 0.0015)
    for z, m in ((1.175, green), (1.085, dark)):
        lathe(chrome, [(0.031, 0), (0.031, 0.006), (0.028, 0.009), (0.024, 0.009), (0.0235, 0.002)], (x, -0.005, z))
        lathe(m, [(0.0232, 0.002), (0.0232, 0.0045), (0.019, 0.0045)], (x, -0.005, z))
        lathe(white, [(0.0188, 0.001), (0.0188, 0.010), (0.015, 0.0125), (0, 0.0132)], (x, -0.005, z))
        for t in (1, -1):
            d = 0.0045 if z > 1.1 else -0.0045
            me = bpy.data.meshes.new('arrow'); me.from_pydata([(x + t * (0.0035 + 0.0075 * (d > 0)), -0.0187, z), (x + t * (0.0035 + 0.0075 * (d < 0)), -0.0187, z + 0.006), (x + t * (0.0035 + 0.0075 * (d < 0)), -0.0187, z - 0.006)], [], [(0, 1, 2)])
            link(bpy.data.objects.new('arrow', me)).data.materials.append(dark)
    for a in (-0.045, 0.045):
        for z in (1.03, 1.23):
            screw(chrome, x + a, -0.0052, z, 0.0035, dark)
    x = -HALF - 0.135
    box(red, x - 0.055, x + 0.055, -0.026, 0.0, 1.10, 1.24, 0.010, 4)
    plate(frost, rr(x - 0.040, x + 0.040, 1.115, 1.225, 0.006), [], -0.0285, 0.003, 0.001)
    tube(white, bend([(x - 0.022, -0.0255, 1.15), (x - 0.022, -0.0255, 1.19), (x + 0.022, -0.0255, 1.19), (x + 0.022, -0.0255, 1.15)], 0.008), 0.004, 5)
    picture('lean', T + 'lean.png', HALF + 0.08, HALF + 0.19, 1.33, 1.44, -0.0012, 0.3, alpha=True)
    picture('pinch2', T + 'pinch.png', -HALF - 0.19, -HALF - 0.08, 1.33, 1.44, -0.0012, 0.3, alpha=True)
    # ---- floor, with a darker border along the seats and a seam
    box(floor, -LONG, LONG, -3.2, 0.0, -0.02, 0.0, 0)
    for k in (1, -1):
        a, b = sorted((k * 0.90, k * LONG))
        box(grey, a, b, -0.56, 0.0, -0.01, 0.0025, 0.001)
    box(alu, -LONG, LONG, -0.565, -0.560, -0.01, 0.0032, 0.001)


def pane(x0, x1, z0, z1, y):
    me = bpy.data.meshes.new('pane')
    me.from_pydata([(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)], [], [(0, 1, 2, 3)])
    link(bpy.data.objects.new('pane', me)).data.materials.append(glass)


def seat(x0, x1):
    c = (x0 + x1) / 2
    # the cushion: a low hollow in the middle, soft edges, welted along the front
    def pad(m, w, d, t, at, rot, bowl, edge):
        nu, nv = 28, 24
        v, f = [], []
        for j in range(nv + 1):
            for i in range(nu + 1):
                u, q = i / nu * 2 - 1, j / nv * 2 - 1
                e = (1 - abs(u) ** 7) * (1 - abs(q) ** 9)
                e = max(0, e) ** 0.42
                z = t * e - bowl * math.exp(-(u * u * 1.8 + q * q * 1.5)) * e
                # pulled in towards the edge, as stuffed cloth is
                v.append((u * w / 2 * (0.985 + 0.015 * e), q * d / 2 * (0.985 + 0.015 * e), z))
        n = nu + 1
        f = [(j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i) for j in range(nv) for i in range(nu)]
        me = bpy.data.meshes.new('pad'); me.from_pydata(v, [], f)
        o = link(bpy.data.objects.new('pad', me))
        me.materials.append(m)
        for p in me.polygons: p.use_smooth = True
        k = o.modifiers.new('s', 'SUBSURF'); k.levels = k.render_levels = 1
        o.location, o.rotation_euler = at, rot
        return o
    w = x1 - x0
    pad(cloth, w, 0.46, 0.085, (c, -0.315, 0.365), (math.radians(3.5), 0, 0), 0.022, 0)
    pad(cloth, w, 0.50, 0.085, (c, -0.055, 0.70), (math.radians(90 - 9), 0, 0), 0.026, 0)
    box(cream, x0 + 0.001, x1 - 0.001, -0.548, -0.09, 0.335, 0.372, 0.012, 4)
    box(cream, x0 + 0.001, x1 - 0.001, -0.075, 0.0, 0.43, 0.945, 0.006)


def leaves():
    y, t = 0.045, 0.034
    for k in (1, -1):
        a, b = sorted((k * 0.012, k * (HALF + 0.03)))
        hole = rr(*sorted((k * 0.115, k * 0.535)), 0.80, 1.70, 0.07)
        plate(leafm, rr(a, b, 0.012, DH + 0.02, 0.004, 3), [hole], y, t, 0.002)
        p, q = sorted((k * 0.115, k * 0.535))
        frame(alu, rr(p - 0.030, q + 0.030, 0.770, 1.730, 0.096), rr(p - 0.004, q + 0.004, 0.796, 1.704, 0.072), y - 0.008, 0.02, 0.004, 4)
        frame(rubber, rr(p - 0.006, q + 0.006, 0.794, 1.706, 0.074), rr(p + 0.013, q - 0.013, 0.813, 1.687, 0.058), y - 0.0025, 0.035, 0.005, 4)
        pane(p, q, 0.80, 1.70, y + 0.016)
        for z in (0.783, 1.717):
            for x in (p + 0.05, q - 0.05):
                screw(chrome, x, y - 0.0085, z, 0.004, dark)
        for z in (1.0, 1.25, 1.5):
            for x in (p - 0.017, q + 0.017):
                screw(chrome, x, y - 0.0085, z, 0.004, dark)
        # the soft edge where the leaves meet, a yellow strip beside it
        box(rubber, k * 0.0008, k * 0.017, y - 0.004, y + t + 0.004, 0.01, DH + 0.02, 0.0078, 5)
        plate(yellow, rr(*sorted((k * 0.022, k * 0.040)), 0.02, DH + 0.01, 0.001, 2), [], y - 0.0006, 0.0006, 0.0002)
        # kicking plate of brushed steel, the band of the line, a grip let into the leaf
        plate(hair, rr(*sorted((k * 0.044, k * (HALF + 0.028))), 0.02, 0.30, 0.004), [], y - 0.0016, 0.0016, 0.0006)
        for x in (0.07, 0.34, 0.62):
            for z in (0.04, 0.28):
                screw(chrome, k * x, y - 0.0018, z, 0.0042, dark)
        plate(blue, rr(*sorted((k * 0.042, k * (HALF + 0.03))), 0.555, 0.655, 0.001, 2), [], y - 0.0005, 0.0005, 0.0002)
        plate(pink, rr(*sorted((k * 0.042, k * (HALF + 0.03))), 0.525, 0.547, 0.001, 2), [], y - 0.0005, 0.0005, 0.0002)
        x = k * 0.075
        frame(chrome, rr(x - 0.021, x + 0.021, 0.93, 1.13, 0.018), rr(x - 0.014, x + 0.014, 0.937, 1.123, 0.012), y - 0.004, 0.006, 0.0018)
        box(dark, x - 0.0145, x + 0.0145, y - 0.0006, y + 0.012, 0.935, 1.125, 0.004)
        a, b = sorted((k * 0.225, k * 0.335))
        picture('pinch', T + 'pinch.png', a, b, 0.90, 1.01, y + 0.0132, 0.25, alpha=True)
        a, b = sorted((k * 0.43, k * 0.53))
        picture('mark', T + 'mark.png', a, b, 0.665, 0.765, y - 0.0009, 0.25, alpha=True)


def rails():
    y, z = -0.60, 1.985
    for k in (1, -1):
        a, b = sorted((k * 0.94, k * LONG))
        tube(chrome, [(a, y, z), (b, y, z)], 0.0135, 8)
        for x in (0.96, 2.67, 4.4):
            tube(chrome, [(k * x, y, z), (k * x, y, CEIL)], 0.0115, 8)
            cyl(chrome, (k * x, y, CEIL - 0.005), 0.028, 0.01)
            cyl(chrome, (k * x, y, z), 0.019, 0.05, 'x')


def straps():
    for k in (1, -1):
        for i in range(9):
            strap(k * (1.16 + i * 0.36), -0.60, 1.985)


def strap(x, y, z):
    w = 0.019
    # the loop over the rail, the buckle, the band and the ring
    P = [(x, y + math.cos(t) * 0.0165, z + math.sin(t) * 0.0165) for t in [math.radians(-60 + 300 * i / 20) for i in range(21)]]
    v, f = [], []
    for p in P:
        v += [(p[0] - w, p[1], p[2]), (p[0] + w, p[1], p[2])]
    f = [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(len(P) - 1)]
    me = bpy.data.meshes.new('loop'); me.from_pydata(v, [], f)
    o = finish(link(bpy.data.objects.new('loop', me)), strapm)
    q = o.modifiers.new('t', 'SOLIDIFY'); q.thickness = 0.0032; q.offset = 1
    box(strapm, x - w, x + w, y - 0.0045, y + 0.0045, z - 0.205, z - 0.010, 0.0016)
    box(white, x - w - 0.004, x + w + 0.004, y - 0.009, y + 0.009, z - 0.062, z - 0.030, 0.004, 4)
    box(white, x - w - 0.003, x + w + 0.003, y - 0.010, y + 0.010, z - 0.222, z - 0.188, 0.006, 4)
    # the grip: a rounded triangle, thick enough for a hand
    zz = z - 0.215
    R = bend([(x, y, zz), (x + 0.052, y, zz - 0.098), (x - 0.052, y, zz - 0.098), (x, y, zz)], 0.024)
    R = bend([(x + 0.0, y, zz), (x + 0.026, y, zz - 0.049), (x + 0.054, y, zz - 0.102), (x, y, zz - 0.102), (x - 0.054, y, zz - 0.102), (x - 0.026, y, zz - 0.049), (x, y, zz)], 0.026)
    tube(white, R[:-1], 0.0078, 7, cyclic=True)


# ---- the rest of the carriage: never looked at, but it holds the light together and shows in the panes
GOBO = (0.80, 2.02)


def behind():
    for o in [
        plate(lining, rr(-LONG, LONG, 0, CEIL, 0.002, 2), [rr(*sorted((k * a, k * b)), GOBO[0], GOBO[1], 0.075) for k in (1, -1) for a, b in WIN] + [rr(-0.54, -0.1, *GOBO, 0.06), rr(0.1, 0.54, *GOBO, 0.06)], -3.15, 0.03, 0.001),
        box(cloth, 0.95, LONG, -3.1, -2.95, 0.4, 0.95, 0.02), box(cloth, -LONG, -0.95, -3.1, -2.95, 0.4, 0.95, 0.02),
        box(cloth, 0.95, LONG, -3.1, -2.62, 0.35, 0.45, 0.02), box(cloth, -LONG, -0.95, -3.1, -2.62, 0.35, 0.45, 0.02),
        box(cream, -LONG - 0.03, -LONG, -3.2, 0, 0, CEIL, 0), box(cream, LONG, LONG + 0.03, -3.2, 0, 0, CEIL, 0),
    ]:
        o.visible_camera = False
        o['near'] = 1
    if light == 'bare':
        for o in list(bpy.data.objects):
            if o.get('near'):
                o.visible_shadow = False


def tag(f):
    before = set(bpy.data.objects)
    f()
    return set(bpy.data.objects) - before


tag(behind)
RAIL = tag(rails)
GROUP = {'room': tag(room) | RAIL, 'leaf': tag(leaves), 'strap': tag(straps)}
# only one part is looked at; the others still throw their shadows and their light
for k, L_ in GROUP.items():
    for o in L_:
        if k != part and part != 'all':
            o.visible_camera = False
if part == 'strap':  # the rail cuts its place out of the loops round it
    for o in RAIL:
        o.visible_camera = o.is_holdout = True
DIRECT = (0.30, 0.86, -0.34)   # where the sun goes in the ride: over the viewer's shoulder, low enough to reach the doors
if light == 'day':
    world('#8cc2f4', '#f2f6fc', '#a9b7b4', 1.75)
    sunlight(DIRECT, 9.0, 0.7)
    # sky that comes in through the panes behind the viewer
elif light in ('sun', 'bare'):
    w = world(power=0)
    s.cycles.max_bounces = 0
    s.cycles.diffuse_bounces = 0
    sunlight(DIRECT, 9.0, 0.7)
    for m in (lamp, green):
        m.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = 0
bpy.context.view_layer.update()

f = 864.44 * W / UN
# the upright picture shows 60 units more above and below than the wide one
# STAND: how far the viewer has already walked towards the doors
camera(f, W, H, W / 2, (450 if H > W else 390) * W / UN, (0, -2.9 + float(os.environ.get('STAND', 0)), 1.25))
if light == 'place':  # where every point is, as three numbers
    m = bpy.data.materials.new('place'); m.use_nodes = True
    N, L = m.node_tree.nodes, m.node_tree.links
    N.clear()
    g_, e_, o_ = N.new('ShaderNodeNewGeometry'), N.new('ShaderNodeEmission'), N.new('ShaderNodeOutputMaterial')
    L.new(g_.outputs['Position'], e_.inputs['Color']); L.new(e_.outputs[0], o_.inputs['Surface'])
    bpy.context.view_layer.material_override = m
    world(power=0)
    s.cycles.use_denoising = False
    s.cycles.samples = 1
    s.cycles.filter_width = 0.01
    s.cycles.pixel_filter_type = 'BOX'
render(out)
print('done', out)
