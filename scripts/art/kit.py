# Small building kit for the pictures that are rendered ahead of time: rounded boxes, plates with holes, tubes, materials.
import bpy, math, os
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))


def start(w, h, samples=96, transparent=True):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    p = bpy.context.preferences.addons['cycles'].preferences
    p.compute_device_type = 'OPTIX'
    p.get_devices()
    for d in p.devices:
        d.use = d.type == 'OPTIX'
    s.cycles.device = 'GPU'
    s.cycles.samples = samples
    s.cycles.use_adaptive_sampling = True
    s.cycles.adaptive_threshold = 0.012
    s.cycles.use_denoising = True
    s.cycles.denoiser = 'OPENIMAGEDENOISE'
    s.cycles.max_bounces = 10
    s.cycles.diffuse_bounces = 5
    s.cycles.sample_clamp_indirect = 6
    s.cycles.blur_glossy = 0.6
    s.render.resolution_x, s.render.resolution_y = w, h
    s.render.resolution_percentage = 100
    s.cycles.use_auto_tile = False
    s.render.film_transparent = transparent
    s.cycles.film_transparent_glass = transparent
    s.view_settings.view_transform = 'Raw'
    s.render.image_settings.file_format = 'OPEN_EXR'
    s.render.image_settings.color_depth = '32'
    s.render.image_settings.color_mode = 'RGBA'
    return s


def render(path):
    s = bpy.context.scene
    s.render.filepath = path
    bpy.ops.render.render(write_still=True)


def link(o):
    bpy.context.scene.collection.objects.link(o)
    return o


def hexc(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c) + (1,)


# ---- materials
def mat(name, color='#ffffff', rough=0.5, metal=0.0, coat=0.0, spec=0.5, bump=None, noise=None, sheen=0.0, emit=None, aniso=0.0, image=None, scale=1.0,
        normal=None, trans=0.0, ior=1.45, coat_rough=0.05, wear=None, sss=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    N, L = m.node_tree.nodes, m.node_tree.links
    b = N['Principled BSDF']
    b.inputs['Base Color'].default_value = hexc(color)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Coat Roughness'].default_value = coat_rough
    b.inputs['Specular IOR Level'].default_value = spec
    b.inputs['Sheen Weight'].default_value = sheen
    b.inputs['Sheen Roughness'].default_value = 0.35
    b.inputs['Anisotropic'].default_value = aniso
    b.inputs['Transmission Weight'].default_value = trans
    b.inputs['IOR'].default_value = ior
    b.inputs['Subsurface Weight'].default_value = sss
    if emit:
        b.inputs['Emission Color'].default_value = hexc(emit[0])
        b.inputs['Emission Strength'].default_value = emit[1]
    co = N.new('ShaderNodeTexCoord')
    col = None
    if image:
        t = N.new('ShaderNodeTexImage')
        t.image = bpy.data.images.load(image, check_existing=True)
        t.projection = 'BOX'
        t.projection_blend = 0.15
        mp = N.new('ShaderNodeMapping')
        mp.inputs['Scale'].default_value = (scale,) * 3
        L.new(co.outputs['Object'], mp.inputs['Vector'])
        L.new(mp.outputs['Vector'], t.inputs['Vector'])
        col = t.outputs['Color']
        L.new(col, b.inputs['Base Color'])
        m['image'] = t.name
    if noise:  # (scale, low, high): roughness that is never quite even
        n = N.new('ShaderNodeTexNoise')
        n.inputs['Scale'].default_value = noise[0]
        n.inputs['Detail'].default_value = 6
        r = N.new('ShaderNodeMapRange')
        r.inputs['From Min'].default_value, r.inputs['From Max'].default_value = 0.35, 0.65
        r.inputs['To Min'].default_value, r.inputs['To Max'].default_value = noise[1], noise[2]
        L.new(co.outputs['Object'], n.inputs['Vector'])
        L.new(n.outputs['Fac'], r.inputs['Value'])
        L.new(r.outputs['Result'], b.inputs['Roughness'])
    if wear:  # (scale, colour, amount): grime and rubbed places
        n = N.new('ShaderNodeTexNoise')
        n.inputs['Scale'].default_value = wear[0]
        n.inputs['Detail'].default_value = 9
        n.inputs['Roughness'].default_value = 0.62
        r = N.new('ShaderNodeMapRange')
        r.inputs['From Min'].default_value, r.inputs['From Max'].default_value = 0.5, 0.72
        r.inputs['To Max'].default_value = wear[2]
        mx = N.new('ShaderNodeMix')
        mx.data_type = 'RGBA'
        mx.inputs['A'].default_value = hexc(color)
        mx.inputs['B'].default_value = hexc(wear[1])
        if col:
            L.new(col, mx.inputs['A'])
        L.new(co.outputs['Object'], n.inputs['Vector'])
        L.new(n.outputs['Fac'], r.inputs['Value'])
        L.new(r.outputs['Result'], mx.inputs['Factor'])
        L.new(mx.outputs['Result'], b.inputs['Base Color'])
    if bump:  # (scale, strength in metres, (stretch))
        n = N.new('ShaderNodeTexNoise')
        n.inputs['Scale'].default_value = bump[0]
        n.inputs['Detail'].default_value = 4
        mp = N.new('ShaderNodeMapping')
        mp.inputs['Scale'].default_value = bump[2] if len(bump) > 2 else (1, 1, 1)
        u = N.new('ShaderNodeBump')
        u.inputs['Distance'].default_value = bump[1]
        u.inputs['Strength'].default_value = 1
        L.new(co.outputs['Object'], mp.inputs['Vector'])
        L.new(mp.outputs['Vector'], n.inputs['Vector'])
        L.new(n.outputs['Fac'], u.inputs['Height'])
        L.new(u.outputs['Normal'], b.inputs['Normal'])
    return m


def height(m, image, scale, dist, rough=None):
    """relief from a picture, laid on the same way as the colour"""
    N, L = m.node_tree.nodes, m.node_tree.links
    b = N['Principled BSDF']
    co = N.new('ShaderNodeTexCoord')
    t = N.new('ShaderNodeTexImage')
    t.image = bpy.data.images.load(image, check_existing=True)
    t.image.colorspace_settings.name = 'Non-Color'
    t.projection = 'BOX'
    t.projection_blend = 0.15
    mp = N.new('ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (scale,) * 3
    u = N.new('ShaderNodeBump')
    u.inputs['Distance'].default_value = dist
    L.new(co.outputs['Object'], mp.inputs['Vector'])
    L.new(mp.outputs['Vector'], t.inputs['Vector'])
    L.new(t.outputs['Color'], u.inputs['Height'])
    L.new(u.outputs['Normal'], b.inputs['Normal'])
    return m


# ---- shapes
def finish(o, m, bevel=0.0, seg=3, smooth=True):
    if m:
        o.data.materials.clear()
        o.data.materials.append(m)
    if bevel:
        k = o.modifiers.new('b', 'BEVEL')
        k.width = bevel
        k.segments = seg
        k.limit_method = 'ANGLE'
        k.angle_limit = math.radians(35)
        k.harden_normals = False
    if smooth and o.type == 'MESH':
        for p in o.data.polygons:
            p.use_smooth = True
        k = o.modifiers.new('w', 'WEIGHTED_NORMAL')
        k.keep_sharp = True
        o.data.set_sharp_from_angle(angle=math.radians(40))
    return o


def box(m, x0, x1, y0, y1, z0, z1, bevel=0.004, seg=3, name='box'):
    me = bpy.data.meshes.new(name)
    cx, cy, cz = (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2
    a, b, c = abs(x1 - x0) / 2, abs(y1 - y0) / 2, abs(z1 - z0) / 2
    v = [(sx * a, sy * b, sz * c) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
    f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    me.from_pydata(v, [], f)
    o = link(bpy.data.objects.new(name, me))
    o.location = (cx, cy, cz)
    return finish(o, m, min(bevel, a * 0.98, b * 0.98, c * 0.98), seg)


def rr(x0, x1, z0, z1, r, k=10):
    """outline of a rounded rectangle, anticlockwise; r may be four radii (bl, br, tr, tl)"""
    R = r if isinstance(r, (list, tuple)) else (r,) * 4
    out = []
    for (cx, cz, a), q in zip(((x0 + R[0], z0 + R[0], 180), (x1 - R[1], z0 + R[1], 270), (x1 - R[2], z1 - R[2], 0), (x0 + R[3], z1 - R[3], 90)), R):
        for i in range(k + 1):
            t = math.radians(a + 90 * i / k)
            out.append((cx + math.cos(t) * q, cz + math.sin(t) * q))
    return out


def circ(x, z, r, k=40):
    return [(x + math.cos(i / k * math.tau) * r, z + math.sin(i / k * math.tau) * r) for i in range(k)]


def plate(m, outer, holes=(), y=0.0, t=0.004, bevel=0.001, seg=2, name='plate'):
    """a sheet standing in the xz plane, its front (towards -y) at y, its thickness going back"""
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '2D'
    cu.fill_mode = 'BOTH'
    for ring in [outer, *holes]:
        sp = cu.splines.new('POLY')
        sp.points.add(len(ring) - 1)
        for p, (x, z) in zip(sp.points, ring):
            p.co = (x, z, 0, 1)
        sp.use_cyclic_u = True
    cu.extrude = max(1e-5, t / 2 - bevel)
    cu.bevel_depth = bevel
    cu.bevel_resolution = seg
    cu.offset = -bevel
    o = link(bpy.data.objects.new(name, cu))
    o.rotation_euler = (math.pi / 2, 0, 0)
    o.location = (0, y + t / 2, 0)
    o.data.materials.append(m)
    # as a mesh, so that everything else works on it the same way
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    q = link(bpy.data.objects.new(name, me))
    q.matrix_world = o.matrix_world.copy()
    q.rotation_euler, q.location = o.rotation_euler, o.location
    bpy.data.objects.remove(o)
    for p in q.data.polygons:
        p.use_smooth = True
    q.data.set_sharp_from_angle(angle=math.radians(40))
    return q


def frame(m, ring_out, ring_in, y, t, bevel=0.003, seg=3, name='frame'):
    return plate(m, ring_out, [ring_in], y, t, bevel, seg, name)


def tube(m, pts, r, seg=10, smooth=False, name='tube', cyclic=False):
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = r
    cu.bevel_resolution = seg
    cu.use_fill_caps = True
    if smooth:
        sp = cu.splines.new('NURBS')
        sp.points.add(len(pts) - 1)
        for p, q in zip(sp.points, pts):
            p.co = (*q, 1)
        sp.order_u = 3
        sp.use_endpoint_u = True
        sp.resolution_u = 16
    else:
        sp = cu.splines.new('POLY')
        sp.points.add(len(pts) - 1)
        for p, q in zip(sp.points, pts):
            p.co = (*q, 1)
    sp.use_cyclic_u = cyclic
    sp.use_smooth = True
    o = link(bpy.data.objects.new(name, cu))
    o.data.materials.append(m)
    return o


def bend(pts, r, k=8):
    """round the corners of a path in space"""
    P = [Vector(p) for p in pts]
    out = [P[0]]
    for a, b, c in zip(P, P[1:], P[2:]):
        u, v = (a - b).normalized(), (c - b).normalized()
        ang = u.angle(v)
        d = min(r / math.tan(ang / 2), (a - b).length * 0.49, (c - b).length * 0.49)
        s, e = b + u * d, b + v * d
        for i in range(k + 1):
            t = i / k
            out.append(s * (1 - t) ** 2 + b * 2 * t * (1 - t) + e * t * t)
    out.append(P[-1])
    return [tuple(p) for p in out]


def cyl(m, c, r, h, axis='z', k=48, bevel=0.002, name='cyl', seg=3):
    import bmesh
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=k, radius1=r, radius2=r, depth=h)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = link(bpy.data.objects.new(name, me))
    o.location = c
    if axis == 'y':
        o.rotation_euler = (math.pi / 2, 0, 0)
    if axis == 'x':
        o.rotation_euler = (0, math.pi / 2, 0)
    return finish(o, m, min(bevel, h * 0.45, r * 0.45), seg)


def lathe(m, rows, c, axis='y', k=64, name='lathe'):
    """rows of (radius, height); turned round the axis, height going towards the viewer for 'y'"""
    v, f = [], []
    for r, h in rows:
        for i in range(k):
            a = i / k * math.tau
            v.append((math.cos(a) * r, -h, math.sin(a) * r) if axis == 'y' else (math.cos(a) * r, math.sin(a) * r, h))
    n = len(rows)
    for j in range(n - 1):
        for i in range(k):
            a, b = j * k + i, j * k + (i + 1) % k
            q = (a, b, b + k, a + k)
            f.append(q if axis == 'z' else q)
    me = bpy.data.meshes.new(name)
    me.from_pydata(v, [], f)
    me.validate()
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    o = link(bpy.data.objects.new(name, me))
    o.location = c
    return finish(o, m, 0)


def screw(m, x, y, z, r=0.004, slot=None):
    o = lathe(m, [(0, r * 0.45), (r * 0.5, r * 0.42), (r * 0.85, r * 0.25), (r, 0), (r, -r * 0.4)], (x, y, z), k=24, name='screw')
    if slot:
        import random
        a = random.random() * 3.1
        for t in (a, a + math.pi / 2):
            b = box(slot, -r * 0.55, r * 0.55, -r * 0.5, -r * 0.3, -r * 0.09, r * 0.09, 0, name='slot')
            b.rotation_euler = (0, t, 0)
            b.location = (x, y - r * 0.12, z)
    return o


def picture(m_name, path, x0, x1, z0, z1, y, rough=0.35, alpha=False, emit=0.0, coat=0.0, curve=None):
    """a printed picture on a flat piece"""
    me = bpy.data.meshes.new('pic')
    me.from_pydata([(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)], [], [(0, 1, 2, 3)])
    uv = me.uv_layers.new()
    for i, c in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)]):
        uv.data[i].uv = c
    o = link(bpy.data.objects.new('pic', me))
    m = bpy.data.materials.new(m_name)
    m.use_nodes = True
    N, L = m.node_tree.nodes, m.node_tree.links
    b = N['Principled BSDF']
    t = N.new('ShaderNodeTexImage')
    t.image = bpy.data.images.load(path, check_existing=True)
    L.new(t.outputs['Color'], b.inputs['Base Color'])
    if alpha:
        L.new(t.outputs['Alpha'], b.inputs['Alpha'])
    if emit:
        L.new(t.outputs['Color'], b.inputs['Emission Color'])
        b.inputs['Emission Strength'].default_value = emit
    b.inputs['Roughness'].default_value = rough
    b.inputs['Coat Weight'].default_value = coat
    me.materials.append(m)
    return o


def area(x, y, z, w, h, power, color='#ffffff', rot=(0, 0, 0), cam=False):
    l = bpy.data.lights.new('area', 'AREA')
    l.shape = 'RECTANGLE'
    l.size, l.size_y = w, h
    l.energy = power
    l.color = hexc(color)[:3]
    o = link(bpy.data.objects.new('area', l))
    o.location = (x, y, z)
    o.rotation_euler = rot
    o.visible_camera = cam
    return o


def sunlight(direction, power, angle=1.2, color='#fff3e0'):
    """direction: where the light goes"""
    l = bpy.data.lights.new('sun', 'SUN')
    l.energy = power
    l.angle = math.radians(angle)
    l.color = hexc(color)[:3]
    o = link(bpy.data.objects.new('sun', l))
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = Vector(direction).to_track_quat('-Z', 'Y')
    return o


def world(top='#8fc4f5', low='#e9f4fb', ground='#8fae8a', power=1.0):
    w = bpy.data.worlds.new('w')
    bpy.context.scene.world = w
    w.use_nodes = True
    N, L = w.node_tree.nodes, w.node_tree.links
    co = N.new('ShaderNodeTexCoord')
    sx = N.new('ShaderNodeSeparateXYZ')
    r = N.new('ShaderNodeValToRGB')
    mr = N.new('ShaderNodeMapRange')
    mr.inputs['From Min'].default_value = -1
    L.new(co.outputs['Generated'], sx.inputs['Vector'])
    L.new(sx.outputs['Z'], mr.inputs['Value'])
    L.new(mr.outputs['Result'], r.inputs['Fac'])
    e = r.color_ramp.elements
    e[0].position, e[0].color = 0.0, hexc(ground)
    e[1].position, e[1].color = 1.0, hexc(top)
    for p, c in ((0.46, ground), (0.5, low), (0.62, low)):
        q = e.new(p)
        q.color = hexc(c)
    L.new(r.outputs['Color'], N['Background'].inputs['Color'])
    N['Background'].inputs['Strength'].default_value = power
    return w


def camera(f_px, w, h, cx, cy, loc, rot=(math.pi / 2, 0, 0)):
    """a camera with its focal length in pixels and the point it looks at anywhere in the frame"""
    c = bpy.data.cameras.new('cam')
    c.sensor_fit = 'HORIZONTAL'
    c.sensor_width = 36
    c.lens = f_px / w * 36
    c.shift_x = -(cx - w / 2) / w
    c.shift_y = (cy - h / 2) / w
    c.clip_start = 0.01
    o = link(bpy.data.objects.new('cam', c))
    o.location = loc
    o.rotation_euler = rot
    bpy.context.scene.camera = o
    return o


def blossom(m, x, y, z, r, turn=0.0, t=0.003, m2=None):
    """the five-petalled flower that marks the line, as a thin plate"""
    P = []
    for i in range(5):
        a0 = turn + i * math.tau / 5
        for j in range(13):
            u = -1 + 2 * j / 12
            w = 1 - 0.13 * max(0, 1 - abs(u) * 3.2) - 0.42 * abs(u) ** 3.2
            a = a0 + u * math.pi / 5 * 0.985
            P.append((x + math.sin(a) * r * w, z + math.cos(a) * r * w))
    return plate(m, P[::-1], (), y, t, min(t * 0.4, r * 0.05), 3, 'blossom')
