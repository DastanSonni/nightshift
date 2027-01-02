"""Cut real panel gaps into a body and model its door handles, street wing and body kit."""
import bmesh, bpy, json, math, os, sys
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.interpolate import poly_3d_calc
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
import kit

src, glb, blend = sys.argv[sys.argv.index('--') + 1:]
car = json.load(open(src))
reset()
PAINT, LIP, DEEP, CUP = 0, 1, 2, 3
GAP, ROUND, DEPTH = 0.0042, 0.0032, 0.016

trio = lambda a: [a[i:i + 3] for i in range(0, len(a), 3)]
verts, norms, tris = [v(p) for p in trio(car['p'])], [v(p) for p in trio(car['n'])], trio(car['idx'])
body = mesh('skin', verts, tris)

mats = [material('paint', (0.02, 0.08, 0.68), 0.2, 0.3), material('lip', (0.02, 0.08, 0.68), 0.2, 0.3), material('gap', (0.004, 0.004, 0.005)), material('cup', (0.02, 0.08, 0.68), 0.2, 0.35)]
for m in mats: body.data.materials.append(m)
tree = BVHTree.FromPolygons(verts, tris)
# Flat panels need few triangles, creases and corners many. Shading still comes from the fine mesh.
# One half is thinned and mirrored: thinning both at once folds triangles over the middle line.
bm = bmesh.new(); bm.from_mesh(body.data)
bmesh.ops.bisect_plane(bm, geom=[*bm.verts, *bm.edges, *bm.faces], dist=1e-5, plane_co=(0, 0, 0), plane_no=(1, 0, 0), clear_inner=True)
bmesh.ops.triangulate(bm, faces=bm.faces)
bm.to_mesh(body.data); bm.free()
modifier(body, 'DECIMATE', ratio=min(1, 15000 / len(body.data.polygons)))
apply(body)
bm = bmesh.new(); bm.from_mesh(body.data)
for p in {p for e in bm.edges if e.is_boundary for p in e.verts}: p.co.x = 0
bm.to_mesh(body.data); bm.free()
modifier(body, 'MIRROR', use_clip=True, merge_threshold=1e-5)
apply(body)
seat = BVHTree.FromPolygons([p.co for p in body.data.vertices], [tuple(f.vertices) for f in body.data.polygons])

def true_normal(p):
    at, _, i, _ = tree.find_nearest(p)
    t = tris[i]; w = poly_3d_calc([verts[k] for k in t], at)
    return sum((norms[k] * x for k, x in zip(t, w)), Vector()).normalized()

def cutter(c):
    at, up, n = [v(p) for p in c['at']], [v(p) for p in c['up']], len(c['at'])
    # Sit on the facets, not on the ideal surface: the lip then keeps its width.
    for i in range(n):
        hit = seat.ray_cast(at[i] + up[i] * 0.03, -up[i], 0.06)[0]
        if hit: at[i] = hit
    g, r = GAP / 2, ROUND
    prof = [(g + r + 0.008, 0.008), (g + 0.0004, -r), (g, -r - 0.001), (g, -DEPTH)]
    sect = [(-x, y) for x, y in prof] + [(x, y) for x, y in reversed(prof)]
    kinds = [LIP, LIP, DEEP, DEEP, DEEP, LIP, LIP, LIP]
    rings = []
    for i in range(n):
        a, b = at[(i - 1) % n] if c['closed'] or i else at[0], at[(i + 1) % n] if c['closed'] or i < n - 1 else at[-1]
        side = up[i].cross(b - a).normalized()
        # An open line tapers out instead of ending in a square notch.
        thin = 0.3 if not c['closed'] and i in (0, n - 1) else 1
        rings.append([at[i] + side * x * thin + up[i] * (y if y > 0 else y * thin) for x, y in sect])
    return loft('cut', rings, c['closed'], kinds)

def cut(tool):
    for m in mats: tool.data.materials.append(m)
    modifier(body, 'BOOLEAN', operation='DIFFERENCE', object=tool, solver='MANIFOLD')
    before = len(body.data.polygons)
    apply(body)
    assert len(body.data.polygons) > before * 0.5, 'the cut lost the body'
    bpy.data.objects.remove(tool)

for c in car['shuts']:
    for side in ([c] if c['closed'] or min(p[0] for p in c['at']) < -0.05 else [c, {**c, 'at': [[-p[0], *p[1:]] for p in c['at']], 'up': [[-p[0], *p[1:]] for p in c['up']]}]):
        cut(cutter(side))

# Door handles: a hollow for the fingers and a bar across it.
bars = []
for h in car['handles']:
    for s in (1, -1):
        at, up = v([h['at'][0] * s, *h['at'][1:]]), v([h['up'][0] * s, *h['up'][1:]])
        along = Vector((0, 1, 0)); along = (along - up * along.dot(up)).normalized(); high = up.cross(along)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=1)
        cup = bpy.context.object
        for p in cup.data.vertices: p.co = at + along * p.co.x * 0.062 + high * p.co.y * 0.027 + up * (p.co.z * 0.02 + 0.003)
        cup.data.polygons.foreach_set('material_index', [CUP] * len(cup.data.polygons))
        outward(cup); cut(cup)
        rings = []
        for i in range(25):
            t = -1 + i / 12; lift = 0.013 * (1 - abs(t) ** 3.5) - 0.002; wide = 0.0095 * (1 - 0.3 * t * t)
            rings.append([at + along * t * 0.088 + up * (lift + 0.0048 * math.sin(a)) + high * (wide * math.copysign(abs(math.cos(a)) ** 0.7, math.cos(a)) + 0.004) for a in (k / 14 * math.tau for k in range(14))])
        bars.append(loft('bar', rings))
handles = join(bars, 'handles')
handles.data.materials.clear(); handles.data.materials.append(material('chrome', (0.6, 0.62, 0.65), 1, 0.2))

# Keep the normals of the smooth original, so that the cuts leave no trace in the reflections.
me = body.data
onskin = set()
for f in me.polygons:
    if f.material_index == PAINT: onskin.update(f.vertices)
smooth = {i: true_normal(me.vertices[i].co) for i in onskin}
split = []
me.update()
for f in me.polygons:
    for i in f.vertices: split.append(smooth[i] if i in smooth and f.material_index in (PAINT, LIP) else f.normal.copy() if f.material_index != CUP else me.vertices[i].normal.copy())
me.normals_split_custom_set(split)
bpy.ops.object.select_all(action='DESELECT')
body.select_set(True); bpy.context.view_layer.objects.active = body
# The floor of the car is never seen, and nor is a sliver a millimetre or two across.
over = []
for f in me.polygons:
    if f.material_index == PAINT and f.area > 1e-6:
        facing = tree.find_nearest(f.center)[1]
        if facing.z > -0.7 and f.normal.dot(facing) < 0: over.append((*(round(x, 2) for x in f.center), f'{f.area * 1e6:.1f} mm2'))
assert not over, f'facets turned inside out at {over}'
# The dark inside of the gaps is drawn with another material.
gaps = body.copy(); gaps.data = body.data.copy(); gaps.name = gaps.data.name = 'gaps'
bpy.context.scene.collection.objects.link(gaps)
for ob, keep in ((body, lambda k: k != DEEP), (gaps, lambda k: k == DEEP)):
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep(f.material_index)], context='FACES')
    bm.to_mesh(ob.data); bm.free()

# Street wing: one section swept from foot to foot, on a slim middle post.
w = car['wing']
def foot_y(rows, z):
    for (z0, y0), (z1, y1) in zip(rows, rows[1:]):
        if z0 <= z <= z1: return y0 + (y1 - y0) * (z - z0) / (z1 - z0)
    return rows[0][1] if z < rows[0][0] else rows[-1][1]
def section(chord, thick, m=28):
    out = []
    for i in range(m):
        a = i / m * math.tau; c, s = math.cos(a), math.sin(a)
        out.append((c * chord / 2, math.copysign(abs(s) ** 0.85, s) * thick * (0.62 - 0.3 * c) * (1 if s > 0 else 0.7) + 0.05 * chord * c * c * (1 if c > 0 else -0.3)))
    return out
rings, R, steps = [], 0.085, 10
span, base = w['foot'], min(y for _, y in w['feet'])
pts = []
for k in range(6): pts.append((-span - 0.012 * (1 - k / 5), None, k / 5, 0))
for k in range(1, steps + 1): a = k / steps * math.pi / 2; pts.append((-span + R * (1 - math.cos(a)), w['y'] - R + R * math.sin(a), 1, a))
for k in range(1, 16): x = (-span + R) * (1 - 2 * k / 16); pts.append((x, w['y'] + 0.012 * (1 - (x / span) ** 2), 1, math.pi / 2))
pts += [(-x, y, t, math.pi - a) for x, y, t, a in reversed(pts[:6 + steps])]
for x, y, t, a in pts:
    rake = 0.035 * (1 - min(1, abs(x) / span) ** 2)
    chord = 0.17 + 0.035 * (1 - t); ring = []
    for dz, h in section(chord, 0.019):
        z = w['z'] + dz + rake
        if y is None:
            ground = foot_y(w['feet'], z) - 0.012; top = w['y'] - R
            yy = ground + (top - ground) * t; xx = x - h if x < 0 else x + h
            ring.append(v((xx, yy, z)))
        else: ring.append(v((x - math.cos(a) * h, y + math.sin(a) * h, z)))
    rings.append(ring)
wing = loft('wing', rings)
post = []
for k in range(7):
    t = k / 6
    post.append([v((math.sin(a) * 0.011, (foot_y(w['middle'], w['z'] + 0.03 + math.cos(a) * 0.055) - 0.01) * (1 - t) + (w['y'] + 0.01) * t, w['z'] + 0.03 + math.cos(a) * (0.055 + 0.012 * (1 - t) ** 2))) for a in (j / 20 * math.tau for j in range(20))])
wing = join([wing, loft('post', post)], 'wing')
wing.data.materials.clear(); wing.data.materials.append(mats[0])
for ob in (handles, wing): 
    m = modifier(ob, 'WEIGHTED_NORMAL'); m.keep_sharp = True; apply(ob)
kit.build(car['fit'], tree, true_normal)
print('BUILT', car['id'], {o.name: len(o.data.polygons) for o in bpy.data.objects})
save(glb, blend)
