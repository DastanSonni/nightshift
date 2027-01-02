"""The ten wheels of the garage as solid castings, for a tyre of radius 0.33 and width 0.26; the game scales them. The outside faces +x."""
import bpy, math, os, sys
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *

glb, blend = sys.argv[sys.argv.index('--') + 1:]
reset()
R, HW = 0.33, 0.13
RR = R * 0.745
alloy, black = material('alloy', (0.6, 0.62, 0.65), 1, 0.25), material('black', (0.01, 0.01, 0.012), 0.3, 0.5)
mix = lambda a, b, t: a + (b - a) * t
step = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(min(1, max(0, (x - a) / (b - a))))

def polar(x, r, a): return v((x, math.cos(a) * r, math.sin(a) * r))

def lathe(prof, seg=60):
    """Closed profile of (radius, x) turned about the axle."""
    return loft('turn', [[polar(x, r, i / seg * math.tau) for r, x in prof] for i in range(seg)], True)

def spoke(a0, r0, r1, face, width, deep, bend=lambda t: 0, groove=0.0, seg=16):
    """A solid arm: crowned face, drafted sides, flat back. `groove` sinks a channel along its middle."""
    rings = []
    for i in range(seg + 1):
        t = i / seg; r = mix(r0, r1, t); a = a0 + bend(t); w = width(t) / 2; x = face(t); d = deep(t); k = groove * step(0.12, 0.3, t) * step(0.95, 0.75, t)
        prof = [(-1.12, -d), (-1.08, -d * 0.35), (-1.0, -0.0045), (-0.9, -0.0012), (-0.78, 0), (-0.42, 0), (-0.34, -k), (0, -k * 1.1), (0.34, -k), (0.42, 0), (0.78, 0), (0.9, -0.0012), (1.0, -0.0045), (1.08, -d * 0.35), (1.12, -d)]
        c, s = math.cos(a), math.sin(a)
        rings.append([v((x + h, c * r - s * u * w, s * r + c * u * w)) for u, h in prof])
    return loft('spoke', rings)

def face(dish, edge=0.77): return lambda t: HW * mix(0.66 - dish, edge, t ** 1.7)
def thick(a, b): return lambda t: mix(a, b, t)

def wheel(style):
    parts, dark = [], []
    # Rim: a stepped lip with a rolled edge in front of a deep barrel.
    parts.append(lathe([(RR * 1.03, HW * 0.86), (RR * 1.035, HW * 0.93), (RR * 1.02, HW * 0.975), (RR * 0.995, HW * 0.985), (RR * 0.975, HW * 0.965), (RR * 0.965, HW * 0.9), (RR * 0.958, HW * 0.84), (RR * 0.935, HW * 0.8), (RR * 0.925, HW * 0.6), (RR * 0.9, HW * 0.3), (RR * 0.9, -HW * 0.7), (RR * 0.94, -HW * 0.88), (RR * 1.0, -HW * 0.9), (RR * 0.97, -HW * 0.6), (RR * 0.97, HW * 0.6)]))
    end, r0, hub = RR * 0.955, R * 0.1, HW * 0.5
    if style == 0:
        for i in range(6): parts.append(spoke(i / 6 * math.tau, r0, end, face(0.16), lambda t: mix(0.066, 0.046, step(0, 0.55, t)) + 0.034 * step(0.72, 1, t) ** 1.5, thick(0.042, 0.03), groove=0.0075))
    if style == 1:
        for i in range(12):
            for s in (-1, 1): parts.append(spoke(i / 12 * math.tau, r0 * 1.1, end, face(0.05), thick(0.014, 0.016), thick(0.028, 0.024), lambda t, s=s: s * 0.262 * step(0.05, 1, t), seg=12))
    if style == 2:
        for i in range(5):
            for s in (-1, 1): parts.append(spoke(i / 5 * math.tau + s * 0.09, r0 * 0.9, end, face(0.24), thick(0.04, 0.03), thick(0.046, 0.032), lambda t, s=s: s * 0.12 * t, seg=14))
    if style == 3:
        hub = HW * 0.84
        parts.append(lathe([(R * 0.07, HW * 0.82), (RR * 0.3, HW * 0.92), (RR * 0.55, HW * 0.935), (RR * 0.66, HW * 0.915), (RR * 0.7, HW * 0.88), (RR * 0.7, HW * 0.8), (RR * 0.5, HW * 0.84), (R * 0.07, HW * 0.74)]))
        for i in range(20): parts.append(spoke(i / 20 * math.tau, RR * 0.66, end, lambda t: HW * mix(0.89, 0.77, t), thick(0.02, 0.03), thick(0.014, 0.018), lambda t: 0.13 * t, seg=6))
    if style == 4:
        for i in range(9): parts.append(spoke(i / 9 * math.tau, r0 * 0.9, end, face(0.14), thick(0.034, 0.05), thick(0.04, 0.026), lambda t: 0.42 * t * t + 0.08 * t, seg=18))
    if style == 5:
        for i in range(10): parts.append(spoke(i / 10 * math.tau, r0, end, face(0.1), lambda t: mix(0.034, 0.024, step(0, 0.5, t)) + 0.022 * step(0.78, 1, t) ** 1.5, thick(0.036, 0.026), groove=0.005))
    if style == 6:
        # A stem that parts in two; the arms start inside it, so that the fork is solid.
        fork = 0.42; full = face(0.18)
        for i in range(7):
            a = i / 7 * math.tau
            parts.append(spoke(a, r0 * 0.9, mix(r0, end, fork + 0.08), lambda t: full(t * (fork + 0.08)), thick(0.046, 0.04), thick(0.042, 0.034), seg=8))
            for s in (-1, 1): parts.append(spoke(a, mix(r0, end, fork - 0.06), end, lambda t: full(mix(fork - 0.06, 1, t)) - 0.0006, thick(0.021, 0.024), thick(0.032, 0.026), lambda t, s=s: s * (0.035 + 0.2 * t), seg=12))
    if style == 7:
        # A small face bolted into a deep polished lip.
        hub = HW * 0.58
        parts.append(lathe([(RR * 0.965, HW * 0.9), (RR * 0.93, HW * 0.86), (RR * 0.885, HW * 0.74), (RR * 0.855, HW * 0.62), (RR * 0.8, HW * 0.6), (RR * 0.72, HW * 0.6), (RR * 0.72, HW * 0.54), (RR * 0.86, HW * 0.54), (RR * 0.95, HW * 0.7)]))
        for i in range(5): parts.append(spoke(i / 5 * math.tau, r0 * 0.9, RR * 0.77, lambda t: HW * mix(0.6, 0.65, t), lambda t: mix(0.07, 0.05, step(0, 0.5, t)) + 0.04 * step(0.6, 1, t), thick(0.03, 0.014), groove=0.006))
        for i in range(30):
            a = (i + 0.5) / 30 * math.tau; cy, cz = math.cos(a) * RR * 0.825, math.sin(a) * RR * 0.825
            parts.append(loft('rivet', [[v((HW * 0.6 + x, cy + math.cos(k / 6 * math.tau) * r, cz + math.sin(k / 6 * math.tau) * r)) for k in range(6)] for x, r in ((-0.003, 0.0042), (0.0035, 0.0042), (0.005, 0.0028))]))
    if style == 8:
        for i in range(5): parts.append(spoke(i / 5 * math.tau, r0 * 0.8, end, face(0.12), lambda t: mix(0.088, 0.05, step(0, 0.9, t)) + 0.012 * step(0.85, 1, t), thick(0.044, 0.03), groove=0.016, seg=18))
    if style == 9:
        # Blades laid flat to the wind between an inner ring and the lip.
        parts.append(lathe([(R * 0.16, HW * 0.6), (RR * 0.38, HW * 0.64), (RR * 0.42, HW * 0.62), (RR * 0.42, HW * 0.5), (R * 0.16, HW * 0.5)]))
        for i in range(16): parts.append(spoke(i / 16 * math.tau, RR * 0.38, end, lambda t: HW * mix(0.6, 0.78, t ** 1.4), thick(0.018, 0.034), thick(0.026, 0.02), lambda t: 0.5 * t + 0.14 * t * t, seg=14))
    # Hub with a raised ring, sunk bolts and a domed cap.
    parts.append(lathe([(R * 0.06, hub + 0.012), (R * 0.1, hub + 0.014), (R * 0.108, hub + 0.011), (R * 0.112, hub + 0.005), (R * 0.19, hub + 0.003), (R * 0.2, hub - 0.002), (R * 0.205, hub - 0.03), (R * 0.06, hub - 0.03)], 48))
    dark.append(lathe([(0.0005, hub + 0.019), (R * 0.05, hub + 0.0175), (R * 0.078, hub + 0.013), (R * 0.082, hub + 0.008), (0.0005, hub)], 36))
    parts.append(lathe([(R * 0.03, hub + 0.0195), (R * 0.036, hub + 0.0205), (R * 0.042, hub + 0.0195), (R * 0.036, hub + 0.012)], 30))
    for i in range(5):
        a = (i + 0.5) / 5 * math.tau; cy, cz = math.cos(a) * R * 0.15, math.sin(a) * R * 0.15
        ring = lambda r, x, n: [v((x, cy + math.cos(k / n * math.tau) * r, cz + math.sin(k / n * math.tau) * r)) for k in range(n)]
        dark.append(loft('seat', [ring(0.0125, hub + 0.0, 18), ring(0.0125, hub + 0.0042, 18), ring(0.0115, hub + 0.0052, 18)]))
        parts.append(loft('bolt', [ring(0.0082, hub, 6), ring(0.0082, hub + 0.011, 6), ring(0.0066, hub + 0.0135, 6)]))
    rim, blk = join(parts, f'rim{style}'), join(dark, f'dark{style}')
    for ob, m in ((rim, alloy), (blk, black)):
        ob.data.materials.clear(); ob.data.materials.append(m)
        # Round every hard edge a little: this is what catches the light on a casting.
        modifier(ob, 'BEVEL', width=0.0011, segments=1, limit_method='ANGLE', angle_limit=math.radians(38), use_clamp_overlap=True, harden_normals=False)
        modifier(ob, 'WEIGHTED_NORMAL', keep_sharp=True)
        apply(ob)
    return rim, blk

for s in range(10):
    for ob in wheel(s): ob.data.polygons.foreach_set('use_smooth', [True] * len(ob.data.polygons))
print('WHEELS', {o.name: sum(len(f.vertices) - 2 for f in o.data.polygons) for o in bpy.data.objects})
save(glb, blend)
# Side by side in the file that is kept for editing.
for o in bpy.data.objects: o.location.y = int(o.name[-1]) * 0.8
bpy.ops.wm.save_mainfile(compress=True)
