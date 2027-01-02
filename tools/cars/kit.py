"""The tuning parts that exist only as models: bumpers, side skirts and wings, shaped on the body they are bolted to.
Points here are in game space: y up, nose at -z."""
import math
from mathutils import Vector
from common import *

mix = lambda a, b, t: a + (b - a) * t
step = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(min(1, max(0, (x - a) / (b - a))))

def build(f, tree, true_normal):
    W, L, arch, half, front, rear = f['W'], f['L'], f['arch'], f['half'], f['front'], f['rear']
    mats = {'paint': material('kit paint', (0.02, 0.08, 0.68), 0.2, 0.3), 'dark': material('kit dark', (0.012, 0.012, 0.014), 0.2, 0.45)}
    made = {}
    def part(name, mat, *obs): made.setdefault(f'{name}_{mat}', []).extend(obs)
    def both(ob_of): return [ob_of(1), ob_of(-1)]

    def hit(o, d):
        p = tree.ray_cast(v(o), v(d).normalized())[0]
        return (p.x, p.z, -p.y) if p else None
    def deck(x, z):
        p = hit((x, 1.7, z), (0, -1, 0))
        return p[1] if p else f['deck']
    def flank(y, z):
        p = hit((W + 0.3, y, z), (-1, 0, 0))
        assert p, f'no flank at {y:.2f} {z:.2f}'
        return p[0]
    def sill(z):
        rows = f['sill']
        for (a, p), (b, q) in zip(rows, rows[1:]):
            if z <= b: return mix(p, q, max(0, (z - a) / (b - a)))
        return rows[-1][1]

    def wrap(end, y, n=72):
        """Walk round one end of the body at a height, from wheel arch to wheel arch: (place, way out) at even steps."""
        z0, d, raw = (f['zf'] - arch - 0.03, -1, []) if end == 'front' else (f['zr'] + arch + 0.03, 1, [])
        for i in range(181):
            a = (i / 180 - 0.5) * math.pi
            p = hit((0, y, z0), (math.sin(a), 0, d * math.cos(a)))
            assert p, f'no {end} bumper at {y:.2f}'
            raw.append(Vector((p[0], p[2])))
        far = [0]
        for a, b in zip(raw, raw[1:]): far.append(far[-1] + (b - a).length)
        out, k = [], 0
        for i in range(n + 1):
            s = far[-1] * i / n
            while k < len(raw) - 2 and far[k + 1] < s: k += 1
            p = raw[k].lerp(raw[k + 1], (s - far[k]) / max(far[k + 1] - far[k], 1e-6))
            u = true_normal(v((p.x, y, p.y)))
            out.append((p, Vector((u.x, -u.y)).normalized()))
        # Even out the directions, so that a part standing off the body has no ripples.
        for _ in range(3): out = [(p, (out[max(0, i - 1)][1] + u * 2 + out[min(n, i + 1)][1]).normalized()) for i, (p, u) in enumerate(out)]
        return out
    def band(path, section, a=-1, b=1):
        """Sweep a section of (distance out, height) along part of a walk round the body."""
        n = len(path) - 1
        return loft('band', [[v((p.x + u.x * k, y, p.y + u.y * k)) for k, y in section(-1 + 2 * i / n)] for i, (p, u) in enumerate(path) if a - 1e-6 <= -1 + 2 * i / n <= b + 1e-6])
    def canard(path, y, a, b, out):
        """Small wing on a corner: it rises to the rear and sinks into the body at both ends."""
        def section(s):
            t = (abs(s) - a) / (b - a); e = out * math.sin(math.pi * min(1, max(0, t)) ** 0.7) ** 0.7 - 0.012; h = y + 0.045 * t * t
            return [(-0.05, h + 0.006), (e, h + 0.006 + 0.1 * max(0, e)), (e + 0.003, h + 0.1 * max(0, e)), (e, h - 0.005 + 0.1 * max(0, e)), (-0.05, h - 0.006)]
        return [band(path, section, a, b), band(path, section, -b, -a)]
    def plate(x, side, thick=0.01):
        """Upright sheet with an outline of (z, y)."""
        return loft('plate', [[v((x + e * thick / 2, y, z)) for z, y in side] for e in (-1, 1)])
    def rod(a, b, r=0.006, m=12):
        a, b = v(a), v(b); d = (b - a).normalized(); p = d.orthogonal().normalized(); q = d.cross(p)
        return loft('rod', [[c + (p * math.cos(k / m * math.tau) + q * math.sin(k / m * math.tau)) * r for k in range(m)] for c in (a, b)])
    def foil(chord, thick, pitch, m=26):
        out = []
        for i in range(m):
            a = i / m * math.tau; c, s = math.cos(a), math.sin(a)
            out.append((c * chord / 2, s * thick * (0.75 if s > 0 else 0.4) * (0.65 - 0.35 * c) + c * abs(c) * chord * pitch / 2))
        return out
    def blade(span, at, chord, thick, pitch, n=32):
        """Aerofoil across the car; `at` gives its height and place for u = -1..1."""
        return loft('blade', [[v((u * span, at(u)[0] + h, at(u)[1] + z)) for z, h in foil(chord, thick, pitch)] for u in (-1 + 2 * i / n for i in range(n + 1))])

    # --- Front bumpers ---
    path = wrap('front', front + 0.09)
    def lip(s):
        c, tail = step(0.4, 0.75, abs(s)), 1 - 0.45 * step(0.9, 1, abs(s)); out, low, top = (0.034 + 0.03 * c) * tail, front - 0.026 - 0.028 * c, front + 0.09
        return [(-0.07, top), (0.002, top), (0.012, top - 0.012), (out * 0.55, low + 0.066), (out * 0.95, low + 0.034), (out, low + 0.014), (out - 0.006, low), (-0.07, low)]
    def tray(s):
        k, y = lip(s)[5]; return [(-0.07, y - 0.013), (k + 0.014, y - 0.013), (k + 0.018, y - 0.018), (k + 0.014, y - 0.024), (-0.07, y - 0.024)]
    part('front3', 'paint', band(path, lip))
    part('front3', 'dark', band(path, tray, -0.94, 0.94), *canard(path, front + 0.19, 0.7, 0.95, 0.05))

    edge = lambda s: 0.1 - 0.02 * step(0.5, 0.9, abs(s))
    low = front - 0.032
    dam = lambda s: [(-0.07, front + 0.07), (0.002, front + 0.07), (0.01, front + 0.06), (0.018, low + 0.005), (-0.07, low + 0.005)]
    sheet = lambda s: [(-0.07, low + 0.012), (edge(s) - 0.004, low + 0.012), (edge(s), low + 0.008), (edge(s), low + 0.004), (edge(s) - 0.004, low), (-0.07, low)]
    part('front4', 'dark', band(path, dam), band(path, sheet, -0.95, 0.95), *canard(path, front + 0.16, 0.7, 0.96, 0.085), *canard(path, front + 0.26, 0.74, 0.96, 0.07))
    # Fences standing on the ends of the sheet, and the two stays that hold it up.
    fence = lambda s: [(edge(s) - 0.012, low + 0.01), (edge(s) - 0.004, low + 0.01), (edge(s) - 0.004, low + 0.01 + 0.075 * step(0.6, 0.78, abs(s))), (edge(s) - 0.012, low + 0.01 + 0.075 * step(0.6, 0.78, abs(s)))]
    part('front4', 'dark', band(path, fence, 0.64, 0.95), band(path, fence, -0.95, -0.64))
    for s in (-0.24, 0.24):
        p, u = path[round((s + 1) / 2 * (len(path) - 1))]; top = hit((p.x, front + 0.2, -L / 2 - 0.3), (0, 0, 1))
        foot = (p.x + u.x * 0.072, low + 0.01, p.y + u.y * 0.072)
        part('front4', 'dark', rod(foot, (top[0], top[1], top[2] + 0.01)), rod((foot[0], low + 0.008, foot[2]), (foot[0], low + 0.018, foot[2]), 0.012))

    # --- Rear bumpers. They stay under the bays of the tailpipes. ---
    high = min(rear + 0.085, f['bay']['y'] - f['bay']['h'] / 2 - 0.014)
    rear = min(rear, high - 0.03)
    path = wrap('rear', high)
    def skirt(s):
        c, tail = math.exp(-((abs(s) - 0.62) / 0.13) ** 2), 1 - 0.45 * step(0.9, 1, abs(s)); out, low = (0.03 + 0.034 * c) * tail, rear - 0.02 - 0.05 * c
        return [(-0.07, high), (0.002, high), (0.011, high - 0.008), (out * 0.7, mix(low, high, 0.55)), (out, low + 0.02), (out, low + 0.01), (out - 0.006, low), (-0.07, low)]
    part('rear3', 'paint', band(path, skirt))
    def under(x, foot):
        z = hit((x, high, L / 2 + 0.3), (0, 0, -1))[2]
        return plate(x, [(z - 0.3, rear + 0.02), (z - 0.3, foot + 0.045), (z - 0.18, foot), (z + 0.02, foot + 0.008), (z + 0.034, foot + 0.022), (z + 0.01, rear + 0.01)])
    part('rear3', 'dark', *(under(x * W, rear - 0.06) for x in (-0.16, 0, 0.16)))

    wide, foot = W * 0.58, max(0.085, rear - 0.095)
    back = lambda x: hit((x, high, L / 2 + 0.3), (0, 0, -1))[2]
    def ramp(x):
        z = back(x); return [(z - 0.5, rear - 0.045), (z - 0.3, rear - 0.04), (z - 0.05, rear - 0.008), (z + 0.066, rear + 0.016), (z + 0.07, rear + 0.01), (z + 0.066, rear + 0.004), (z - 0.05, rear - 0.02), (z - 0.3, rear - 0.052), (z - 0.5, rear - 0.055)]
    part('rear4', 'dark', loft('ramp', [[v((x, y, z)) for z, y in ramp(x)] for x in (wide * (-1 + i / 12) for i in range(25))]))
    part('rear4', 'dark', band(path, lambda s: [(-0.07, high), (0.002, high), (0.016, high - 0.012), (0.018, rear - 0.006), (0.012, rear - 0.014), (-0.07, rear - 0.014)]))
    for i in range(7):
        x = wide * (-1 + i / 3); z = back(x); tall = 0.03 if i in (0, 6) else 0.006
        part('rear4', 'dark', plate(x, [(z - 0.44, rear - 0.045), (z - 0.36, foot + 0.02), (z - 0.3, foot), (z + 0.06, foot + 0.012), (z + 0.084, foot + 0.034), (z + 0.084, rear + 0.01 + tall), (z + 0.02, rear + 0.01 + tall), (z - 0.05, rear - 0.01)]))

    # --- Side skirts ---
    z0, z1 = f['zf'] + arch + 0.025, f['zr'] - arch - 0.025
    N = 56
    rows = []
    for i in range(N + 1):
        t = i / N; z = mix(z0, z1, t); y = sill(z); rows.append((t, z, y))
    def rail(side, section, a=0, b=1): return loft('rail', [[v((side * x, h, z)) for x, h in section(t, z, y)] for t, z, y in rows if a - 1e-6 <= t <= b + 1e-6])
    def street(t, z, y):
        top, low = y + 0.085, y - 0.016; x, xt = flank(y + 0.07, z), flank(top, z); out = 0.022 * step(0, 0.1, t) * step(1, 0.9, t) + 0.006
        return [(xt - 0.05, top), (xt + 0.002, top), (xt + 0.007, top - 0.008), (x + out * 0.8, low + 0.045), (x + out, low + 0.02), (x + out - 0.001, low + 0.007), (x + out - 0.01, low), (x - 0.09, low)]
    def drift(t, z, y):
        # It swells and climbs ahead of the rear wheel.
        kick = step(0.72, 0.97, t); top, low = y + 0.085 + 0.06 * kick, y - 0.034; x, xt = flank(y + 0.07, z), flank(top, z); out = 0.014 + 0.026 * step(0, 0.14, t) + 0.018 * kick
        return [(xt - 0.05, top), (xt + 0.002, top), (xt + 0.01, top - 0.01), (x + out * 0.62, mix(low, top, 0.56)), (x + out * 0.72, mix(low, top, 0.44)), (x + out, low + 0.028), (x + out, low + 0.01), (x + out - 0.01, low), (x - 0.09, low)]
    def shelf(out, drop):
        def section(t, z, y):
            x = flank(y + 0.07, z); e = out * (0.45 + 0.55 * step(0, 0.16, t)); h = y - drop
            return [(x - 0.09, h + 0.011), (x + e - 0.004, h + 0.011), (x + e, h + 0.007), (x + e, h + 0.004), (x + e - 0.004, h), (x - 0.09, h)]
        return section
    wall = lambda t, z, y: [(flank(y + 0.055, z) - 0.05, y + 0.055), (flank(y + 0.055, z) + 0.002, y + 0.055), (flank(y + 0.07, z) + 0.01, y - 0.02), (flank(y + 0.07, z) - 0.09, y - 0.02)]
    for side in (1, -1):
        part('skirts1', 'paint', rail(side, street))
        part('skirts2', 'paint', rail(side, drift))
        part('skirts2', 'dark', rail(side, shelf(0.056, 0.044), 0.03, 0.97))
        part('skirts3', 'dark', rail(side, wall), rail(side, shelf(0.085, 0.03)))
        for t in (0.74, 0.84, 0.94):
            z = mix(z0, z1, t); y = sill(z) - 0.021; x = side * (flank(sill(z) + 0.07, z) + 0.072)
            part('skirts3', 'dark', plate(x, [(z - 0.1, y), (z + 0.035, y), (z + 0.05, y + 0.085), (z + 0.02, y + 0.088), (z - 0.03, y + 0.05)], 0.007))

    # --- Wings ---
    tail = hit((0, f['deck'] - 0.03, L / 2 + 0.3), (0, 0, -1))[2]
    ze = min(L / 2 - 0.115 - f['sweep'] * 0.1, tail - 0.055)
    rings = []
    for i in range(49):
        u = -1 + i / 24; x = u * half * 0.96; z = ze - f['sweep'] * 0.8 * u ** 4; a, b = z - 0.17, z + 0.075
        y0, y1 = deck(x, a), deck(x, z - 0.02); base = lambda q: mix(y0, y1, (q - a) / (z - 0.02 - a)) if q < z - 0.02 else y1
        rise = 0.092 * (1 - abs(u) ** 5) - 0.03 * abs(u) ** 20
        ring = [(mix(a, b, t), base(mix(a, b, t)) - 0.004 + rise * t ** 2.1) for t in (k / 11 for k in range(12))]
        ring += [(b + 0.004, ring[-1][1] - 0.005), (b - 0.006, ring[-1][1] - 0.014), (b - 0.045, y1 + rise * 0.3 - 0.01), (b - 0.055, y1 - 0.03), (a + 0.02, min(y0, y1) - 0.03)]
        rings.append([v((x, y, q)) for q, y in ring])
    part('spoiler4', 'paint', loft('duck', rings))

    z = L / 2 - 0.15; base = deck(0, z); span = W * 0.88
    part('spoiler5', 'paint', blade(span, lambda u: (base + 0.2 - 0.014 * u * u, z + 0.02 * u * u), 0.25, 0.032, 0.1), blade(span, lambda u: (base + 0.335 - 0.01 * u * u, z + 0.05 + 0.02 * u * u), 0.17, 0.026, 0.24))
    ends = lambda y, q: [(q - 0.15, y + 0.15), (q - 0.14, y + 0.165), (q + 0.0, y + 0.395), (q + 0.02, y + 0.405), (q + 0.145, y + 0.405), (q + 0.155, y + 0.395), (q + 0.155, y + 0.16), (q + 0.13, y + 0.135), (q - 0.13, y + 0.135)]
    for s in (-1, 1):
        x = s * 0.4; y = min(deck(x, z - 0.06), deck(x, z + 0.06))
        part('spoiler5', 'dark', plate(s * span, ends(base, z + 0.01), 0.012), plate(x, [(z - 0.085, y - 0.015), (z + 0.06, y - 0.015), (z + 0.045, base + 0.192), (z - 0.05, base + 0.192)], 0.014), plate(s * 0.5 * span, [(z - 0.035, base + 0.2), (z + 0.05, base + 0.2), (z + 0.075, base + 0.33), (z + 0.01, base + 0.33)], 0.008))

    z, y, span = L / 2 - 0.12, base + 0.28, W * 0.95
    drop = lambda u: (y + 0.03 * step(0.35, 0.95, abs(u)), z + 0.015 * u * u)
    part('spoiler6', 'paint', blade(span, drop, 0.28, 0.036, 0.13, 40))
    for s in (-1, 1):
        part('spoiler6', 'dark', plate(s * span, [(z - 0.15, y - 0.02), (z - 0.135, y + 0.055), (z + 0.15, y + 0.095), (z + 0.172, y + 0.08), (z + 0.172, y - 0.05), (z + 0.13, y - 0.11), (z - 0.02, y - 0.1)], 0.012))
        # The neck leaves the boot ahead of the wing, goes over it and holds it from above.
        x = s * 0.4; zb = z - 0.24; a, b, c, d = (zb, deck(x, zb) - 0.02), (zb - 0.02, y - 0.02), (z - 0.16, y + 0.125), (z + 0.01, y + 0.02); rings = []
        for i in range(21):
            t = i / 20; k = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3]; e = [-3 * (1 - t) ** 2, 3 * (1 - t) ** 2 - 6 * t * (1 - t), 6 * t * (1 - t) - 3 * t * t, 3 * t * t]
            p = Vector([sum(w * q[j] for w, q in zip(k, (a, b, c, d))) for j in (0, 1)]); g = Vector([sum(w * q[j] for w, q in zip(e, (a, b, c, d))) for j in (0, 1)]).normalized(); w = mix(0.045, 0.022, math.sin(math.pi * min(1, t * 1.15) * 0.5)) + 0.014 * step(0.85, 1, t)
            rings.append([v((x + ex * 0.007, p.y + g.x * ew * w, p.x - g.y * ew * w)) for ex, ew in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
        part('spoiler6', 'dark', loft('neck', rings))

    for name, obs in made.items():
        ob = join(obs, name)
        ob.data.materials.clear(); ob.data.materials.append(mats[name.split('_')[1]])
        ob.data.polygons.foreach_set('material_index', [0] * len(ob.data.polygons))
        # Round every hard edge a little, so that it catches the light.
        modifier(ob, 'BEVEL', width=0.0016, segments=1, limit_method='ANGLE', angle_limit=math.radians(35), use_clamp_overlap=True)
        modifier(ob, 'WEIGHTED_NORMAL', keep_sharp=True)
        apply(ob)
        ob.data.polygons.foreach_set('use_smooth', [True] * len(ob.data.polygons))
