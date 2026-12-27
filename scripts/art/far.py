"""The hills across the bay: land, forest and shore, lit by the station's own sun and sky and photographed once.

    python far.py <out.exr> [ahead|round] [scale] [samples]      (Blender as a Python module: pip install bpy)

What comes out is a strip like the ones static/station/far.js unrolls round the viewer: across it runs the angle, up it the
slope of the view, exactly what Blender calls a central cylindrical camera. The air between the viewer and the hills is
part of the picture; the numbers for it are the ones the station uses for everything nearer (AIR in static/station/air.js).
Space here is Blender's: x to the right, y ahead, z up, in metres, with the viewer over the origin.
"""
import math, sys
import numpy as np
import bpy

OUT, WHAT, SCALE, SPP = (sys.argv[1:] + [None] * 4)[:4]
WHAT, SCALE, SPP = WHAT or 'ahead', float(SCALE or 1), int(SPP or 96)
EYE, PI = 3.6, math.pi
SUN = np.array([-0.62, -0.27, 0.74]) / np.linalg.norm([0.62, 0.27, 0.74])
rng = np.random.default_rng(977)

# ---------------------------------------------------------------- noise, the same as the station's own
def h2(i, j, s):
    i, j = i.astype(np.int64), j.astype(np.int64)
    m = lambda a, b: (a.astype(np.uint64) & 0xffffffff) * np.uint64(b) & np.uint64(0xffffffff)
    h = m(i, 0x5f3759df) ^ m(j, 0x2545f491) ^ np.uint64(s * 0x27d4eb2d & 0xffffffff)
    h = m(h ^ (h >> np.uint64(15)), 0x85ebca6b)
    h = m(h ^ (h >> np.uint64(13)), 0xc2b2ae35)
    return (h ^ (h >> np.uint64(16))).astype(np.float64) / 4294967296

def gn(x, y, s):
    x, y = np.broadcast_arrays(np.asarray(x, float), np.asarray(y, float))
    i, j = np.floor(x), np.floor(y)
    f, g = x - i, y - j
    u, v = f**3 * (f * (f * 6 - 15) + 10), g**3 * (g * (g * 6 - 15) + 10)
    def d(a, b):
        q = h2(i + a, j + b, s) * 2 * PI
        return np.cos(q) * (f - a) + np.sin(q) * (g - b)
    p, q = d(0, 0), d(0, 1)
    p, q = p + (d(1, 0) - p) * u, q + (d(1, 1) - q) * u
    return 1.5 * (p + (q - p) * v)

def fb(x, y, s, o):
    r, a = 0, .5
    for i in range(o):
        r = r + a * gn(x, y, s + i)
        x, y, a = x * 2 + 3.1, y * 2 - 1.7, a * .5
    return r

def ss(a, b, x):
    x = np.clip((x - a) / (b - a), 0, 1)
    return x * x * (3 - 2 * x)

# ---------------------------------------------------------------- the land
# the skyline all the way round, as the slope it is seen at, and how much of it belongs to the near side of the bay
TOP = np.array([
    88, 81, 76, 64, 87, 93, 91, 85, 101, 108, 122, 141, 126, 137, 137, 119, 127, 131, 103, 82, 75, 71, 80, 80, 69, 92, 107, 97, 99, 121, 142, 158, 155, 138,
    108, 105, 109, 109, 95, 90, 103, 88, 90, 100, 110, 124, 133, 134, 135, 129, 133, 124, 121, 127, 161, 176, 178, 170, 176, 138, 118, 107, 68, 68, 79, 96,
    106, 117, 129, 160, 165, 169, 199, 212, 195, 160, 121, 116, 108, 96, 80, 90, 86, 96, 122, 104, 94, 87, 95, 104, 116, 112, 112, 99, 88, 94, 102, 106, 87,
    89, 103, 101, 97, 121, 139, 147, 155, 147, 143, 139, 137, 138, 135, 116, 112, 111, 119, 132, 134, 127, 114, 111, 86, 72, 55, 52, 67, 85]) / 1000
NEAR = np.array([[0, .45], [.03, .4], [.16, .32], [.3, .45], [.34, .9], [.4, .98], [.42, .72], [.465, .62], [.49, .62], [.52, .86], [.55, .98], [.6, .94],
    [.63, .55], [.68, .45], [.74, .5], [.78, .86], [.81, .98], [.94, .98], [.97, .6], [1, .45]])
turn = lambda a: (a / (2 * PI) + .5) % 1

def top(a):
    x = turn(a) * 128 - .5
    i = np.floor(x).astype(int)
    f = x - i
    u = f * f * (3 - 2 * f)
    return TOP[(i + 128) % 128] * (1 - u) + TOP[(i + 1) % 128] * u

def near(a):
    u = turn(a)
    i = np.clip(np.searchsorted(NEAR[:, 0], u), 1, len(NEAR) - 1)
    p, q = NEAR[i - 1], NEAR[i]
    return p[..., 1] + (q[..., 1] - p[..., 1]) * ss(p[..., 0], q[..., 0], u)

class Land:
    """a band of land: rows from the shore up to its crest"""
    def __init__(self, na, ns, r0, rc, crest, rough, spur, s, over=.35):
        self.na, self.ns = na, ns
        a = np.linspace(-PI, PI, na + 1)[None, :]
        # past the crest it falls away again, or its back would be seen as an edge
        u = np.linspace(0, 1 + over, ns + 1)[:, None]
        sn, cs = np.sin(a), np.cos(a)
        rim = rc * (1 + .16 * gn(sn * 3, cs * 3, s))
        H = crest(a) * rim + EYE
        r = r0 * (1 + .06 * gn(sn * 9, cs * 9, s + 3)) * (1 - u) + rim * u
        x, z, w = sn * r, cs * r, spur * .6
        X = x / spur + gn(x / w, z / w, s + 11) * .35
        Z = z / spur + gn(x / w, z / w, s + 12) * .35
        rid = 1 - 2 * np.abs(gn(X, Z, s + 5)) - np.abs(gn(X * 2.1, Z * 2.1, s + 6)) * .7
        c = np.minimum(u, 1)
        rise = .12 * c + .88 * ss(-.04, 1.12, c)**.92
        Y = -.6 + H * rise + H * .42 * rid * c**.8 * (1 - c) * 1.9 + H * rough * fb(x / 90, z / 90, s + 20, 5) * (.25 + .75 * np.sqrt(c)) * ss(.02, .2, c)
        Y = Y - H * 1.6 * np.maximum(0, u - 1)**1.3
        self.P = np.stack([x, z, Y], -1)
        self.u = u
        gx = np.gradient(self.P, axis=1); gy = np.gradient(self.P, axis=0)
        n = np.cross(gx, gy); n /= np.linalg.norm(n, axis=-1, keepdims=True) + 1e-9
        self.N = np.where(n[..., 2:] < 0, -n, n)

    def at(self, a, u):
        """bilinear: position and normal at angle a, u rows up"""
        x = np.clip((a + PI) / (2 * PI) * self.na, 0, self.na - .001)
        y = np.clip(u / self.u[-1, 0] * self.ns, 0, self.ns - .001)
        i, j = x.astype(int), y.astype(int)
        f, g = (x - i)[:, None], (y - j)[:, None]
        q = lambda A: (A[j, i] * (1 - f) + A[j, i + 1] * f) * (1 - g) + (A[j + 1, i] * (1 - f) + A[j + 1, i + 1] * f) * g
        return q(self.P), q(self.N)

    def mesh(self, name, keep):
        V = self.P.reshape(-1, 3)
        i, j = np.meshgrid(np.arange(self.na), np.arange(self.ns))
        k = (i + j * (self.na + 1)).ravel()
        F = np.stack([k, k + self.na + 1, k + self.na + 2, k + 1], 1)
        F = F[keep(V[F].mean(1))]
        return mesh(name, V, F, smooth=True)

def mesh(name, V, F, smooth=False, tint=None):
    m = bpy.data.meshes.new(name)
    n = F.shape[1]
    m.vertices.add(len(V)); m.vertices.foreach_set('co', V.astype(np.float32).ravel())
    m.loops.add(F.size); m.loops.foreach_set('vertex_index', F.astype(np.int32).ravel())
    m.polygons.add(len(F)); m.polygons.foreach_set('loop_start', np.arange(0, F.size, n, dtype=np.int32))
    if smooth: m.polygons.foreach_set('use_smooth', np.ones(len(F), bool))
    if tint is not None:
        t = m.attributes.new('tint', 'FLOAT', 'POINT'); t.data.foreach_set('value', tint.astype(np.float32))
    m.update(calc_edges=True)
    return m

# ---------------------------------------------------------------- trees
# A tree is a few hundred to a few thousand sprays of leaves on the outside of a crown that is a heap of rounded masses,
# with twigs, limbs and shade inside. One pixel out there is a hand's breadth at best, so a spray is the smallest thing.
def sprays(P, N, size, k=3, flat=.55):
    """k pointed leaves round every point, facing more or less along N"""
    n = len(P) * k
    P, N = np.repeat(P, k, 0), np.repeat(N, k, 0)
    d = N + rng.normal(size=(n, 3)) * flat
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    t = np.cross(d, rng.normal(size=(n, 3))); t /= np.linalg.norm(t, axis=1, keepdims=True)
    b = np.cross(d, t)
    s = (size * rng.uniform(.6, 1.35, len(P)))[:, None] if np.isscalar(size) else (np.repeat(size, k) * rng.uniform(.6, 1.35, n))[:, None]
    c = P + rng.normal(size=(n, 3)) * s * .55
    V = np.stack([c - t * s, c + b * s * .48 - t * s * .1 + d * s * .1, c + t * s * 1.05, c - b * s * .48 - t * s * .1 + d * s * .1], 1).reshape(-1, 3)
    return V, np.arange(len(V)).reshape(-1, 4)

def tube(a, b, r0, r1, n=6):
    d = b - a; d = d / np.linalg.norm(d)
    t = np.cross(d, [.3, .9, .1]); t /= np.linalg.norm(t); q = np.cross(d, t)
    w = np.linspace(0, 2 * PI, n, endpoint=False)
    o = np.cos(w)[:, None] * t + np.sin(w)[:, None] * q
    V = np.concatenate([a + o * r0, b + o * r1])
    i = np.arange(n); j = (i + 1) % n
    return V, np.stack([i, j, j + n, i + n], 1)

def join(parts):
    V, F, T, o = [], [], [], 0
    for v, f, t in parts:
        V.append(v); F.append(f + o); T.append(np.full(len(v), t) if np.isscalar(t) else t); o += len(v)
    return np.concatenate(V), np.concatenate(F), np.concatenate(T)

# `tint` below 0 is wood; from 0 to 1 it is how far outside in the crown a leaf sits
def broad(seed, wide=1., tall=1., lobes=9, leaves=11000, size=.026, umbrella=0.):
    global rng
    keep, rng = rng, np.random.default_rng(seed)
    L = []
    for i in range(lobes):
        a, k = i * 2.39996 + rng.uniform(-.4, .4), math.sqrt((i + .3) / lobes)
        r = rng.uniform(.24, .36) * (1 - .25 * k)
        z = .60 + .30 * (1 - k * k) * tall * rng.uniform(.8, 1.15) - .10 * k + umbrella * .1 * k
        L.append((np.array([math.cos(a) * k * .40 * wide, math.sin(a) * k * .40 * wide, z]), np.array([r * wide, r * wide, r * .78 * tall])))
    parts = []
    base = np.array([rng.uniform(-.02, .02), rng.uniform(-.02, .02), -.08])
    fork = np.array([rng.uniform(-.05, .05), rng.uniform(-.05, .05), .30])
    parts.append((*tube(base, fork, .040, .028), -1.))
    for c, r in L: parts.append((*tube(fork, c - [0, 0, r[2] * .3], .020, .007, 5), -1.))
    n = 0
    P, N, D = [], [], []
    while n < leaves:
        i = rng.integers(len(L), size=leaves)
        d = rng.normal(size=(leaves, 3)); d /= np.linalg.norm(d, axis=1, keepdims=True)
        d[:, 2] = np.where((d[:, 2] < -.35) & (rng.random(leaves) < .7), -d[:, 2], d[:, 2])
        c, r = np.array([l[0] for l in L])[i], np.array([l[1] for l in L])[i]
        # bumps on bumps: a crown is lumpy at every size
        b = 1 + .20 * gn(d[:, 0] * 2.6 + i * 7, d[:, 1] * 2.6 + d[:, 2] * 3.1, seed) + .12 * gn(d[:, 0] * 6 + i * 3, d[:, 1] * 6 + d[:, 2] * 7, seed + 1)
        p = c + d * r * (b * rng.uniform(.72, 1.0, leaves)**.6)[:, None]
        # nothing grows where another mass is in the way
        q = np.min([np.linalg.norm((p - l[0]) / l[1], axis=1) for l in L], axis=0)
        ok = q > .70
        P.append(p[ok]); N.append(d[ok]); D.append(np.clip((q[ok] - .70) / .4, 0, 1)); n += ok.sum()
    P, N, D = np.concatenate(P)[:leaves], np.concatenate(N)[:leaves], np.concatenate(D)[:leaves]
    v, f = sprays(P, N, size)
    parts.append((v, f, np.repeat(np.repeat(D, 3), 4)))
    rng = keep
    return join(parts)

def spire(seed, leaves=9000):
    """a cedar: branches in rings that droop and grow shorter towards the top"""
    global rng
    keep, rng = rng, np.random.default_rng(seed)
    parts = [(*tube(np.array([0, 0, -.1]), np.array([0, 0, 1.62]), .032, .004), -1.)]
    z = np.sort(rng.uniform(0, 1, 74))**.92
    P, N, D, S = [], [], [], []
    for q in z:
        h, r = .16 + 1.42 * q, (.31 * (1 - q)**.80 + .012) * rng.uniform(.74, 1.12)
        a = rng.uniform(0, 2 * PI)
        k = max(6, int(leaves / 74 * (1.7 - 1.35 * q)))
        t = rng.uniform(.12, 1, k)**.62
        w = a + rng.normal(size=k) * .32
        p = np.stack([np.cos(w) * r * t, np.sin(w) * r * t, h - .30 * r * t**1.7 + .10 * r + rng.normal(size=k) * .012], 1)
        P.append(p); N.append(np.stack([np.cos(w) * .5, np.sin(w) * .5, np.full(k, .8)], 1)); D.append(t); S.append(np.full(k, .021 * (1 - .45 * q)))
    P, N, D, S = map(np.concatenate, (P, N, D, S))
    v, f = sprays(P, N, S, 3, .45)
    parts.append((v, f, np.repeat(np.repeat(D, 3), 4)))
    rng = keep
    return join(parts)

def stone(seed):
    r = np.random.default_rng(seed)
    import bmesh
    b = bmesh.new(); bmesh.ops.create_icosphere(b, subdivisions=3, radius=.5)
    m = bpy.data.meshes.new('q'); b.to_mesh(m); b.free()
    V = np.array([v.co for v in m.vertices]); F = np.array([p.vertices for p in m.polygons])
    V = V * (1 + .5 * gn(V[:, 0] * 2.1 + seed, V[:, 1] * 2.1 + V[:, 2], seed)[:, None]) * [1, r.uniform(.6, .9), r.uniform(.4, .7)]
    return V, F, np.full(len(V), .5)

# ---------------------------------------------------------------- what the picture is made of
def nodes(m):
    m.use_nodes = True
    t = m.node_tree; t.nodes.clear()
    # (the light of the air is for the eye only: nothing out there is a lamp)
    if isinstance(m, bpy.types.Material): m.cycles.emission_sampling = 'NONE'
    def N(kind, **k):
        n = t.nodes.new(kind)
        for a, v in k.items():
            if a.startswith('_'): n.inputs[int(a[1:])].default_value = v
            else: setattr(n, a, v)
        return n
    return t, N, t.links.new

# how much of each colour gets lost on a metre of air, and what the air adds instead
LOSS, SKYLIGHT = np.array([.000165, .000220, .000295]), (.48, .71, .93)
def through_air(t, N, link, colour, build):
    """colour: a socket. build(colour) -> shader socket. Dimmed by the air for the camera only, and the air's own light on top."""
    path, cam = N('ShaderNodeLightPath'), N('ShaderNodeCameraData')
    comb = N('ShaderNodeCombineColor')
    for i in range(3):
        m = N('ShaderNodeMath', operation='MULTIPLY', _1=-float(LOSS[i])); link(cam.outputs['View Distance'], m.inputs[0])
        e = N('ShaderNodeMath', operation='EXPONENT'); link(m.outputs[0], e.inputs[0]); link(e.outputs[0], comb.inputs[i])
    only = N('ShaderNodeMix', data_type='RGBA'); only.inputs[6].default_value = (1, 1, 1, 1)
    link(path.outputs['Is Camera Ray'], only.inputs[0]); link(comb.outputs[0], only.inputs[7])
    mul = N('ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY'); mul.inputs[0].default_value = 1
    link(colour, mul.inputs[6]); link(only.outputs[2], mul.inputs[7])
    inv = N('ShaderNodeMix', data_type='RGBA', blend_type='SUBTRACT'); inv.inputs[0].default_value = 1; inv.inputs[6].default_value = (1, 1, 1, 1)
    link(only.outputs[2], inv.inputs[7])
    glow = N('ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY'); glow.inputs[0].default_value = 1; glow.inputs[7].default_value = (*SKYLIGHT, 1)
    link(inv.outputs[2], glow.inputs[6])
    em = N('ShaderNodeEmission'); link(glow.outputs[2], em.inputs[0])
    add = N('ShaderNodeAddShader'); link(build(mul.outputs[2], only.outputs[2]), add.inputs[0]); link(em.outputs[0], add.inputs[1])
    link(add.outputs[0], N('ShaderNodeOutputMaterial').inputs[0])

def ramp(N, *stops):
    r = N('ShaderNodeValToRGB'); e = r.color_ramp.elements
    while len(e) < len(stops): e.new(.5)
    for q, (p, c) in zip(e, stops): q.position = p; q.color = (*c, 1)
    return r

def foliage(name, stops, thru, shine=.03):
    m = bpy.data.materials.new(name); t, N, link = nodes(m)
    # every tree has its own shade of green, and the leaves deep inside are older and darker
    own = N('ShaderNodeAttribute', attribute_type='INSTANCER', attribute_name='own')
    r = ramp(N, *stops); link(own.outputs['Fac'], r.inputs[0])
    tint = N('ShaderNodeAttribute', attribute_name='tint')
    deep = N('ShaderNodeMapRange', _1=0., _2=1., _3=.62, _4=1.08); link(tint.outputs['Fac'], deep.inputs[0])
    mul = N('ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY'); mul.inputs[0].default_value = 1
    link(r.outputs[0], mul.inputs[6]); link(deep.outputs[0], mul.inputs[7])
    wood = N('ShaderNodeMath', operation='LESS_THAN', _1=-.5); link(tint.outputs['Fac'], wood.inputs[0])
    pick = N('ShaderNodeMix', data_type='RGBA'); link(wood.outputs[0], pick.inputs[0]); link(mul.outputs[2], pick.inputs[6]); pick.inputs[7].default_value = (.045, .034, .027, 1)
    def build(c, air):
        d, l = N('ShaderNodeBsdfDiffuse'), N('ShaderNodeBsdfTranslucent')
        warm = N('ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY'); warm.inputs[0].default_value = 1; warm.inputs[7].default_value = (*thru, 1)
        link(c, warm.inputs[6]); link(c, d.inputs[0]); link(warm.outputs[2], l.inputs[0])
        a = N('ShaderNodeAddShader'); link(d.outputs[0], a.inputs[0]); link(l.outputs[0], a.inputs[1])
        g = N('ShaderNodeBsdfGlossy'); g.inputs['Roughness'].default_value = .42; link(air, g.inputs[0])
        x = N('ShaderNodeMixShader', _0=shine); link(a.outputs[0], x.inputs[1]); link(g.outputs[0], x.inputs[2])
        return x.outputs[0]
    through_air(t, N, link, pick.outputs[2], build)
    return m

def ground():
    m = bpy.data.materials.new('ground'); t, N, link = nodes(m)
    geo = N('ShaderNodeNewGeometry')
    def noise(scale, detail=4):
        n = N('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = detail; link(geo.outputs['Position'], n.inputs['Vector']); return n.outputs[0]
    g = ramp(N, (.30, (.050, .072, .020)), (.52, (.105, .135, .036)), (.72, (.185, .185, .070))); link(noise(.045, 8), g.inputs[0])
    z = N('ShaderNodeSeparateXYZ'); link(geo.outputs['Position'], z.inputs[0])
    w = N('ShaderNodeMath', operation='MULTIPLY_ADD', _1=3.4, _2=-1.7); link(noise(.10, 6), w.inputs[0])
    h = N('ShaderNodeMath', operation='ADD'); link(z.outputs[2], h.inputs[0]); link(w.outputs[0], h.inputs[1])
    # under the turf a bank of rock and sand, darker where the tide keeps it wet
    b = ramp(N, (.0, (.050, .047, .040)), (.12, (.10, .092, .078)), (.30, (.31, .27, .21)), (.62, (.26, .23, .17)))
    k = N('ShaderNodeMapRange', _1=-1., _2=5., _3=0., _4=1.); link(h.outputs[0], k.inputs[0]); link(k.outputs[0], b.inputs[0])
    f = N('ShaderNodeMapRange', _1=2.1, _2=3.0); link(h.outputs[0], f.inputs[0])
    mix = N('ShaderNodeMix', data_type='RGBA'); link(f.outputs[0], mix.inputs[0]); link(b.outputs[0], mix.inputs[6]); link(g.outputs[0], mix.inputs[7])
    fine = N('ShaderNodeMapRange', _1=.3, _2=.7, _3=.66, _4=1.25); link(noise(.9, 6), fine.inputs[0])
    mul = N('ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY'); mul.inputs[0].default_value = 1; link(mix.outputs[2], mul.inputs[6]); link(fine.outputs[0], mul.inputs[7])
    bump = N('ShaderNodeBump'); bump.inputs['Strength'].default_value = .9; bump.inputs['Distance'].default_value = 1.2; link(noise(.55, 8), bump.inputs['Height'])
    def build(c, air):
        d = N('ShaderNodeBsdfDiffuse'); link(c, d.inputs[0]); link(bump.outputs[0], d.inputs['Normal']); return d.outputs[0]
    through_air(t, N, link, mul.outputs[2], build)
    return m

# ---------------------------------------------------------------- planting
def scatter(name, P, own, scale, spin, kinds, tilt=None):
    """one point for every plant, and one of `kinds` standing on it"""
    c = bpy.data.collections.new(name + ' kinds')
    for k in kinds: c.objects.link(k)
    m = bpy.data.meshes.new(name); m.vertices.add(len(P)); m.vertices.foreach_set('co', P.astype(np.float32).ravel())
    def put(n, kind, v, d='FLOAT'):
        a = m.attributes.new(n, kind, 'POINT'); a.data.foreach_set('vector' if kind == 'FLOAT_VECTOR' else 'value', v.ravel())
    put('own', 'FLOAT', own.astype(np.float32))
    put('size', 'FLOAT_VECTOR', scale.astype(np.float32))
    R = np.zeros((len(P), 3), np.float32); R[:, 2] = spin
    if tilt is not None: R[:, :2] = tilt
    put('spin', 'FLOAT_VECTOR', R)
    put('which', 'INT', rng.integers(len(kinds), size=len(P)).astype(np.int32))
    o = bpy.data.objects.new(name, m); bpy.context.scene.collection.objects.link(o)
    g = bpy.data.node_groups.new(name, 'GeometryNodeTree')
    g.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry'); g.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    A = lambda n, t: (lambda q: (setattr(q, 'data_type', t), q.inputs[0].__setattr__('default_value', n), q)[-1])(g.nodes.new('GeometryNodeInputNamedAttribute'))
    i, out = g.nodes.new('NodeGroupInput'), g.nodes.new('NodeGroupOutput')
    q, col = g.nodes.new('GeometryNodeInstanceOnPoints'), g.nodes.new('GeometryNodeCollectionInfo')
    col.inputs[0].default_value = c; col.inputs[1].default_value = True; col.inputs[2].default_value = True
    q.inputs['Pick Instance'].default_value = True
    sp, sz, wh = A('spin', 'FLOAT_VECTOR'), A('size', 'FLOAT_VECTOR'), A('which', 'INT')
    e = g.nodes.new('FunctionNodeEulerToRotation')
    L = g.links.new
    L(i.outputs[0], q.inputs['Points']); L(col.outputs[0], q.inputs['Instance']); L(wh.outputs[0], q.inputs['Instance Index'])
    L(sp.outputs[0], e.inputs[0]); L(e.outputs[0], q.inputs['Rotation']); L(sz.outputs[0], q.inputs['Scale']); L(q.outputs[0], out.inputs[0])
    o.modifiers.new('plant', 'NODES').node_group = g
    return o

def kinds(name, made, mat):
    r = []
    for i, (V, F, T) in enumerate(made):
        m = mesh(f'{name}{i}', V, F, tint=T); m.materials.append(mat)
        r.append(bpy.data.objects.new(f'{name}{i}', m))
    return r

def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    S = bpy.context.scene
    ahead = WHAT == 'ahead'
    reach = 1.16 if ahead else PI
    back = Land(1500, 60, 2300, 3300, lambda a: top(a) * (1 + .05 * gn(np.sin(a) * 40, np.cos(a) * 40, 5)), .10, 620, 300)
    front = Land(4800, 240, 340, 980, lambda a: top(a) * near(a) * (1 + .05 * gn(np.sin(a) * 30, np.cos(a) * 30, 6)), .12, 210, 100)
    soil = ground()
    ang = lambda P: np.arctan2(P[:, 0], P[:, 1])
    seen = lambda P, m=.08: np.abs(ang(P)) < reach + m
    for L, n in ((back, 'back'), (front, 'front')):
        # (the station counts angles from straight ahead, clockwise; so does arctan2(x, y))
        me = L.mesh(n, seen); me.materials.append(soil)
        S.collection.objects.link(bpy.data.objects.new(n, me))

    green = foliage('green', ((.0, (.042, .080, .014)), (.35, (.082, .138, .020)), (.62, (.135, .192, .025)), (.84, (.200, .240, .032)), (1., (.250, .245, .048))), (.95, 1.25, .55))
    dark = foliage('dark', ((.0, (.022, .050, .020)), (.6, (.036, .074, .024)), (1., (.056, .094, .028))), (.7, .9, .5), .04)
    bloom = foliage('bloom', ((.0, (.56, .285, .375)), (.5, (.68, .42, .50)), (1., (.78, .60, .64))), (.55, .42, .47), .02)
    B = kinds('broad', [broad(20 + i, wide=[1, 1.12, .9, 1.05, .82, 1.2, 1, .95][i], tall=[1, .9, 1.15, 1, 1.25, .85, 1.05, 1][i], lobes=7 + i % 5) for i in range(8)], green)
    C = kinds('cedar', [spire(60 + i) for i in range(5)], dark)
    K = kinds('cherry', [broad(90 + i, wide=1.22, tall=.72, lobes=11, leaves=11000, size=.023, umbrella=.45) for i in range(5)], bloom)
    U = kinds('bush', [broad(120 + i, wide=1.5, tall=.8, lobes=5, leaves=2600, size=.055) for i in range(4)], green)

    def forest(L, n, size, dense):
        a, u = rng.uniform(-reach - .03, reach + .03, n), .03 + 1.10 * rng.random(n)**dense
        P, _ = L.at(a, u)
        x, z = P[:, 0], -P[:, 1]
        o = gn(x / 210, z / 210, 71) + .35 * gn(x / 60, z / 60, 72)
        ced = gn(x / 170, z / 170, 81) + .25 * gn(x / 40, z / 40, 82)
        blo = gn(x / 130, z / 130, 91) + .30 * gn(x / 45, z / 45, 92)
        q = rng.random(n), rng.random(n), rng.random(n)
        keep = (P[:, 2] > 2.4) & ~((o > .5) & (q[0] < .93))
        kind = np.where(blo > .46, np.where(q[1] < .72, 1, 0), np.where(q[1] < .018, 1, np.where(ced > .22, np.where(q[1] < .85, 2, 0), 0)))
        kind = np.where((kind == 1) & (blo <= .46) & (o > .1), 0, kind)
        # the edge of a wood is lower than its middle
        s = size * rng.uniform(.66, 1.3, n) * np.where(kind == 1, .86, np.where(kind == 2, 1.12, 1)) * (1 - .28 * ss(.25, 0, u)) * (1 - .30 * ss(.25, .5, o))
        for i, (name, set_) in enumerate((('broad', B), ('cherry', K), ('cedar', C))):
            w = keep & (kind == i); m = int(w.sum())
            if not m: continue
            k = s[w][:, None] * np.stack([rng.uniform(.88, 1.12, m), rng.uniform(.88, 1.12, m), rng.uniform(.88, 1.15, m)], 1)
            own = np.clip(.5 + .42 * gn(x[w] / 95, z[w] / 95, 33) + rng.normal(size=m) * .19, 0, 1)
            scatter(f'{name} {size}', P[w] - [0, 0, .25], own, k, rng.uniform(0, 2 * PI, m), set_, rng.normal(size=(m, 2)) * .05)
        return
    forest(back, 70000, 15, .75)
    forest(front, 78000, 7.4, .62)
    # bushes where wood turns into meadow and along the bank, and boulders in the wash
    n = 60000
    a, u = rng.uniform(-reach - .03, reach + .03, n), .02 + .9 * rng.random(n)**1.3
    P, _ = front.at(a, u)
    o = gn(P[:, 0] / 210, -P[:, 1] / 210, 71) + .35 * gn(P[:, 0] / 60, -P[:, 1] / 60, 72)
    w = (P[:, 2] > 2.2) & (((o > .40) & (rng.random(n) < .55 * np.exp(-((o - .5) / .16)**2) + .10)) | ((P[:, 2] < 5) & (rng.random(n) < .5)))
    m = int(w.sum())
    scatter('bush', P[w] - [0, 0, .1], np.clip(rng.normal(.45, .22, m), 0, 1), (rng.uniform(1.0, 2.8, m))[:, None] * np.ones(3), rng.uniform(0, 2 * PI, m), U)
    n = 26000
    a, u = rng.uniform(-reach - .03, reach + .03, n), rng.uniform(0, .10, n)
    P, _ = front.at(a, u)
    w = (P[:, 2] > -.5) & (P[:, 2] < 1.6 + 1.2 * gn(P[:, 0] / 16, P[:, 1] / 16, 7)); m = int(w.sum())
    rock = bpy.data.materials.new('rock'); t, N, link = nodes(rock)
    own = N('ShaderNodeAttribute', attribute_type='INSTANCER', attribute_name='own'); r = ramp(N, (0, (.055, .052, .048)), (1, (.27, .25, .22))); link(own.outputs['Fac'], r.inputs[0])
    through_air(t, N, link, r.outputs[0], lambda c, air: (lambda d: (link(c, d.inputs[0]), d.outputs[0])[1])(N('ShaderNodeBsdfDiffuse')))
    scatter('rock', P[w], np.clip(.25 + P[w][:, 2] * .3 + rng.normal(size=m) * .15, 0, 1), (.4 + 1.8 * rng.random(m)**3)[:, None] * np.ones(3), rng.uniform(0, 2 * PI, m), kinds('rock', [stone(i) for i in range(6)], rock))
    # the bay itself throws light up at the shore
    sea = mesh('sea', np.array([[-5e3, -5e3, 0], [5e3, -5e3, 0], [5e3, 5e3, 0], [-5e3, 5e3, 0]], float), np.array([[0, 1, 2, 3]]))
    wm = bpy.data.materials.new('sea'); t, N, link = nodes(wm)
    p = N('ShaderNodeBsdfPrincipled'); p.inputs['Base Color'].default_value = (.020, .075, .085, 1); p.inputs['Roughness'].default_value = .18; link(p.outputs[0], N('ShaderNodeOutputMaterial').inputs[0])
    sea.materials.append(wm); so = bpy.data.objects.new('sea', sea); S.collection.objects.link(so)
    # to the camera it is a hole: what lies behind and below its surface is not the shore's
    so.is_holdout = True

    # ---- the light: the station's sun, and the sky over it
    l = bpy.data.lights.new('sun', 'SUN'); l.energy = 7.6; l.color = (1., .871, .672); l.angle = .0093
    o = bpy.data.objects.new('sun', l); S.collection.objects.link(o)
    from mathutils import Vector
    o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = Vector(SUN).to_track_quat('Z', 'Y')
    W = bpy.data.worlds.new('sky'); S.world = W; t, N, link = nodes(W)
    co, sep = N('ShaderNodeTexCoord'), N('ShaderNodeSeparateXYZ'); link(co.outputs['Generated'], sep.inputs[0])
    up = N('ShaderNodeMapRange', _1=-1., _2=1.); link(sep.outputs[2], up.inputs[0])
    r = ramp(N, (.0, (.08, .16, .17)), (.497, (.10, .20, .22)), (.505, (.72, .92, 1.0)), (.58, (.42, .74, 1.)), (.72, (.22, .52, .98)), (1., (.10, .34, .82))); link(up.outputs[0], r.inputs[0])
    bg = N('ShaderNodeBackground'); bg.inputs[1].default_value = .80; link(r.outputs[0], bg.inputs[0]); link(bg.outputs[0], N('ShaderNodeOutputWorld').inputs[0])

    # ---- the camera
    c = bpy.data.cameras.new('eye'); c.type = 'PANO'; c.panorama_type = 'CENTRAL_CYLINDRICAL'; c.clip_end = 1e4
    wide = 1.15 if ahead else PI
    c.central_cylindrical_range_u_min, c.central_cylindrical_range_u_max = -wide, wide
    c.central_cylindrical_range_v_min, c.central_cylindrical_range_v_max, c.central_cylindrical_radius = -.02, .30, 1
    eye = bpy.data.objects.new('eye', c); S.collection.objects.link(eye); eye.location = (0, 0, EYE); eye.rotation_euler = (PI / 2, 0, 0); S.camera = eye
    R = S.render; R.engine = 'CYCLES'
    w = (8192 if ahead else 4096) * SCALE
    R.resolution_x, R.resolution_y = round(w), round(w * .32 / (2 * wide)); R.film_transparent = True
    y = S.cycles; y.device = 'CPU'; y.samples = SPP; y.use_adaptive_sampling = True; y.adaptive_threshold = .02; y.max_bounces = 6; y.diffuse_bounces = 4; y.transmission_bounces = 5
    y.use_denoising = True; y.denoiser = 'OPENIMAGEDENOISE'; y.denoising_input_passes = 'RGB_ALBEDO_NORMAL'; y.denoising_prefilter = 'ACCURATE'
    y.pixel_filter_type = 'BLACKMAN_HARRIS'; y.filter_width = 1.3; y.caustics_reflective = y.caustics_refractive = False; y.sample_clamp_indirect = 6
    R.use_persistent_data = False
    R.image_settings.file_format = 'OPEN_EXR'; R.image_settings.color_mode = 'RGBA'; R.image_settings.color_depth = '16'; R.filepath = OUT
    S.view_settings.view_transform = 'Raw'
    if len(sys.argv) > 5:  # x0,x1 as parts of the width, to look at a piece
        a, b = map(float, sys.argv[5].split(','))
        R.use_border = R.use_crop_to_border = True; R.border_min_x, R.border_max_x, R.border_min_y, R.border_max_y = a, b, 0, 1
    bpy.ops.render.render(write_still=True)

main()
