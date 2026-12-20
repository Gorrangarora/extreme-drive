from vkit import *
from models_cars import wheel_bronco

# ------------------------------------------------------------------ helpers
def carve(body, arches, boxes, y_in=0.2):
    """Subtract wheel arches + cockpit boxes. Returns (outer_paint, arch_liner, interior)."""
    cuts = []
    for x, z, R, hw in arches:
        for sg in (1, -1): cuts.append(cyl((x, sg * (hw - y_in + .25), z), R, .9, "y", 40))
    for c, e in boxes: cuts.append(box(c, e))
    res = trimesh.boolean.difference([body] + cuts, engine="manifold")
    fc = res.triangles_center; ma = np.zeros(len(fc), bool); mb = np.zeros(len(fc), bool)
    for x, z, R, hw in arches: ma |= np.hypot(fc[:, 0] - x, fc[:, 2] - z) < R + .012
    for c, e in boxes: mb |= np.all(np.abs(fc - np.array(c)) < np.array(e) / 2 + .012, axis=1)
    idx = np.arange(len(fc)); sub = lambda mk: res.submesh([idx[mk]], append=True) if mk.any() else None
    return sub(~(ma | mb)), sub(ma), sub(mb & ~ma)

def add_carved(m, body, arches, boxes, inner_key="dash"):
    p, l, i = carve(body, arches, boxes)
    m.add("paint", p)
    if l is not None: m.add("black", l)
    if i is not None: m.add(inner_key, i)

def wheel_sport(r, tw, spokes=10):
    parts = [(cyl((0, 0, 0), r, tw, sec=40), "tyre"), (cyl((0, 0, 0), r * .975, tw + .012, sec=40), "tyre")]
    zf = tw / 2 + .004
    parts.append((trimesh.creation.annulus(r * .60, r * .70, .03).apply_translation((0, 0, zf)), "alloy"))
    parts.append((cyl((0, 0, zf), r * .60, .014, sec=36), "brake"))
    for k in range(spokes):
        b = box((r * .34, 0, 0), (r * .50, r * .07, .022)); b.apply_transform(RM(k * 2 * math.pi / spokes, [0, 0, 1])); b.apply_translation((0, 0, zf + .004)); parts.append((b, "alloy"))
    parts.append((cyl((0, 0, zf + .01), r * .12, .03, sec=16), "alloy"))
    parts.append((box((r * .42, -r * .05, zf - .006), (r * .22, r * .26, .03)), "tail"))       # red caliper
    return parts

def wheel_knobby(r, tw, rim_key="rim", lugs=24, depth=.06, lw=.07, paddles=False):
    rt = r - depth * .7
    parts = [(cyl((0, 0, 0), rt, tw, sec=36), "tyre")]
    for k in range(lugs):
        a = k * 2 * math.pi / lugs
        b = box((rt + depth * .5, 0, 0), (depth, lw, tw * (1.0 if paddles else .94))); b.apply_transform(RM(a, [0, 0, 1])); parts.append((b, "tyre"))
    zf = tw / 2 + .004
    parts.append((trimesh.creation.annulus(r * .30, r * .50, .03).apply_translation((0, 0, zf)), rim_key))
    parts.append((cyl((0, 0, zf), r * .30, .02, sec=24), "brake"))
    parts.append((cyl((0, 0, zf + .01), r * .12, .04, sec=14), rim_key))
    return parts

def seat(m, x, y, z, k="seat", w=.46):
    m.add(k, box((x, y, z), (.48, w, .12))); m.add(k, box((x - .22, y, z + .30), (.11, w, .52)))
    m.add(k, box((x - .22, y, z + .62), (.10, w * .6, .14)))

def steering(m, x, y, z, tilt=-30, rad=.17):
    w = torus(rad, .014, 28, 8); w.apply_transform(RM(math.radians(tilt), [0, 1, 0])); w.apply_translation((x, y, z)); m.add("black", w)
    m.add("black", tube((x - .02, y, z - .02), (x - .22, y, z - .2), .017, 8))

def wheels4(m, fx, rx, yf, yr, rf, rr, pf, pr):
    for lab, x, y, r, p in (("F", fx, yf, rf, pf), ("R", rx, yr, rr, pr)):
        m.wheel(f"Wheel_{lab}L", TM([x, y, r]) @ RM(-math.pi / 2, [1, 0, 0]), p)
        m.wheel(f"Wheel_{lab}R", TM([x, -y, r]) @ RM(math.pi / 2, [1, 0, 0]), p)

def wing(m, x, z, span, chord, key="paint"):
    m.add(key, box((x, 0, z), (chord, span, .03)))
    for sg in (1, -1):
        m.add(key, box((x, sg * span / 2, z + .04), (chord * 1.05, .02, .14)))
        m.add("black", box((x + .04, sg * span * .3, z - .09), (.07, .03, .18)))

# ===================================================================== OPEN JEEP (Willys-style)
def build_jeep(name, paint):
    M = base_mats(paint, seat=mat((58, 52, 38), 0, .9), dash=mat((44, 46, 40), 0, .85))
    m = Model(name, M); r, tw = .36, .20; fx, rx, hw = 1.0, -1.0, .76
    tub = sloft([(-1.72, .55, .95, .66), (-1.68, .38, .99, .74), (-1.0, .34, .99, hw), (.0, .34, .99, hw), (.30, .34, .97, hw), (.34, .40, .92, .5)], N=36, p=8)
    add_carved(m, tub, [(rx, r, r + .07, hw)], [((-.6, 0, 1.0), (1.6, 1.24, .76))])
    m.add("paint", sloft([(.30, .62, 1.02, .50), (1.0, .62, 1.00, .50), (1.55, .58, .96, .50), (1.64, .55, .80, .46)], N=24, p=5))
    m.add("black", box((1.655, 0, .72), (.03, .80, .34)))
    for k in range(7): m.add("paint", box((1.672, -.27 + k * .09, .72), (.02, .05, .30)))
    for sg in (1, -1):
        m.add("paint", box((1.08, sg * .66, .84), (1.15, .36, .05)))
        m.add("paint", arc(fx, r, r + .02, r + .07, 0, 180, .48, .84, 18) if sg == 1 else mir(arc(fx, r, r + .02, r + .07, 0, 180, .48, .84, 18)))
        m.add("paint", box((1.66, sg * .66, .70), (.04, .36, .26)))
        m.add("black", box((1.60, sg * .60, .94), (.10, .20, .20))); m.add("head", cyl((1.665, sg * .60, .94), .085, .03, "x", 22))
        m.add("chrome", torus(.088, .009, 22, 8).apply_transform(RM(math.pi / 2, [0, 1, 0])).apply_translation((1.68, sg * .60, .94)))
        m.add("tail", box((-1.725, sg * .58, .82), (.03, .10, .12)))
        m.add("black", bar((.30, sg * .70, .99), (.18, sg * .70, 1.58), .035, .035))
        m.add("black", tube((-.98, sg * .66, .98), (-.98, sg * .66, 1.60), .022, 10))
        m.add("black", tube((-.98, sg * .66, 1.60), (-1.55, sg * .60, 1.0), .018, 10))
        m.add("black", bar((.19, sg * .78, 1.52), (.19, sg * .86, 1.56), .02, .02))
        m.add("paint", box((-1.45, sg * .79, .80), (.20, .08, .34)))   # jerry can
        m.add("black", box((.15, sg * .45, 1.36), (.02, .02, .02))) if False else None
    m.add("black", bar((.18, -.70, 1.58), (.18, .70, 1.58), .035, .035))
    m.add("glass", bar((.30, 0, .99), (.19, 0, 1.57), 1.36, .008))
    m.add("black", tube((-.98, -.66, 1.60), (-.98, .66, 1.60), .022, 10))
    m.add("black", bar((.25, -.45, 1.35), (.22, .05, 1.0), .02, .01))
    m.add("chrome", box((1.75, 0, .44), (.10, 1.56, .10))); m.add("plate", box((1.80, 0, .44), (.01, .40, .13)))
    m.add("black", box((-1.78, 0, .44), (.10, 1.50, .10))); m.add("plate", box((-1.835, 0, .46), (.01, .40, .13)))
    m.add("dash", box((.14, 0, 1.06), (.30, 1.28, .14)))
    for sg in (1, -1): seat(m, -.32, sg * .30, .68)
    m.add("seat", box((-1.12, 0, .68), (.40, 1.12, .12))); m.add("seat", box((-1.32, 0, .98), (.10, 1.12, .46)))
    steering(m, -.02, .30, 1.10, -35)
    m.add("black", tube((.05, 0, .70), (.0, 0, 1.02), .012, 6))
    wp = wheel_bronco(r, tw, "rim", 26)
    wheels4(m, fx, rx, .745, .745, r, r, wp, wp)
    m.wheel("Spare", TM([-1.72 - tw / 2 - .01, 0, .75]) @ RM(-math.pi / 2, [0, 1, 0]), wp)
    return m

# ===================================================================== SPORTS CAR A  (wedge supercar)
def build_supercar(name, paint):
    M = base_mats(paint); m = Model(name, M); fx, rx = 1.50, -1.15; r = .34
    body = sloft([(-2.25, .30, .78, .88), (-2.15, .18, .92, .97), (-1.4, .14, .96, 1.0), (-.5, .14, .92, 1.0), (.6, .14, .82, .98),
                  (1.4, .14, .62, .95), (2.0, .16, .50, .9), (2.25, .22, .44, .82)], N=32, p=3.4)
    p, l, _ = carve(body, [(fx, r, r + .06, .97), (rx, r, r + .06, 1.0)], [])
    m.add("paint", p); m.add("black", l)
    m.add("glass", sloft([(-1.1, .86, .94, .70), (-.65, .86, 1.12, .66), (.05, .86, 1.12, .64), (1.15, .66, .74, .80)], N=26, p=3.5, tumble=.18))
    m.add("paint", sloft([(-.75, 1.10, 1.15, .52), (.0, 1.10, 1.15, .52)], N=16, p=3))
    for xs in (-.62, .98): m.add("black", box((xs, 0, .5), (.012, 2.02, .38)))
    for sg in (1, -1):
        m.add("black", box((-.9, sg * 1.0, .46), (.55, .05, .24))); m.add("black", box((.5, sg * .985, .30), (1.8, .05, .06)))
        m.add("head", box((2.05, sg * .56, .50), (.26, .26, .03))); m.add("black", box((2.2, sg * .45, .33), (.05, .3, .1)))
        m.add("paint", box((.92, sg * .90, .86), (.14, .17, .08)))
        m.add("chrome", tube((-2.30, sg * .32, .30), (-2.14, sg * .32, .30), .042, 12))
    m.add("tail", box((-2.245, 0, .74), (.03, 1.5, .06))); m.add("black", box((-2.18, 0, .20), (.30, 1.4, .05)))
    m.add("black", box((2.27, 0, .22), (.22, 1.64, .035))); m.add("plate", box((-2.26, 0, .47), (.012, .48, .12)))
    wing(m, -2.12, 1.16, 1.7, .36)
    m.add("dash", box((.75, 0, .84), (.35, 1.2, .1)))
    for sg in (1, -1): seat(m, -.15, sg * .32, .50)
    steering(m, .55, .32, .92, -35, .15)
    wheels4(m, fx, rx, .84, .84, r, r, wheel_sport(r, .26), wheel_sport(r, .32))
    return m

# ===================================================================== SPORTS CAR B  (classic fastback GT with stripes)
def build_gt(name, paint, stripe=(240, 240, 240)):
    M = base_mats(paint, paint2=mat(stripe, .2, .4)); m = Model(name, M); fx, rx = 1.45, -1.35; r = .34
    st = [(-2.35, .40, .98, .80), (-2.25, .28, 1.02, .90), (-1.4, .20, 1.04, .92), (-.2, .20, 1.02, .93), (1.0, .20, 1.02, .92), (2.1, .22, .90, .88), (2.35, .32, .76, .82)]
    body = sloft(st, N=30, p=4.0)
    p, l, _ = carve(body, [(fx, r, r + .06, .92), (rx, r, r + .06, .93)], []); m.add("paint", p); m.add("black", l)
    m.add("glass", sloft([(-1.9, .95, 1.04, .70), (-.7, .95, 1.36, .66), (.2, .95, 1.36, .64), (.95, .95, 1.03, .74)], N=24, p=4, tumble=.18))
    m.add("paint", sloft([(-.72, 1.33, 1.38, .54), (.22, 1.33, 1.38, .54)], N=16, p=3))
    for xs in (.45, -.60): m.add("black", box((xs, 0, .55), (.012, 1.86, .4)))
    m.add("paint2", sloft([(1.05, 1.0, 1.04, .17), (2.1, .88, .915, .17), (2.30, .74, .78, .15)], N=14, p=3))
    m.add("paint2", sloft([(-2.3, .96, 1.0, .17), (-1.4, 1.02, 1.06, .17)], N=14, p=3))
    m.add("black", box((1.6, 0, 1.065), (.55, .42, .07)))
    for sg in (1, -1):
        for yy in (.30, .56):
            m.add("black", cyl((2.30, sg * yy, .66), .095, .05, "x", 22)); m.add("head", cyl((2.325, sg * yy, .66), .075, .02, "x", 22))
        m.add("tail", box((-2.34, sg * .5, .84), (.03, .24, .10))); m.add("tail", box((-2.34, sg * .75, .84), (.03, .16, .10)))
        m.add("chrome", tube((-2.40, sg * .32, .28), (-2.20, sg * .32, .28), .04, 12))
        m.add("chrome", bar((-1.7, sg * .915, .55), (1.9, sg * .915, .55), .012, .014))
        m.add("black", box((.95, sg * 1.0, 1.0), (.12, .15, .09))); m.add("chrome", box((.1, sg * .93, .88), (.12, .02, .025)))
    m.add("black", box((2.36, 0, .62), (.03, 1.0, .20))); m.add("chrome", box((2.37, 0, .62), (.012, 1.04, .02)))
    m.add("chrome", box((2.40, 0, .36), (.07, 1.7, .07))); m.add("chrome", box((-2.40, 0, .36), (.07, 1.7, .07)))
    m.add("plate", box((2.44, 0, .36), (.01, .46, .11))); m.add("plate", box((-2.44, 0, .50), (.01, .46, .11)))
    m.add("dash", box((.6, 0, .96), (.5, 1.3, .13)))
    for sg in (1, -1): seat(m, -.1, sg * .32, .52)
    m.add("seat", box((-.95, 0, .52), (.4, 1.2, .12)))
    steering(m, .38, .32, .98)
    wheels4(m, fx, rx, .80, .80, r, r, wheel_sport(r, .26, 8), wheel_sport(r, .30, 8))
    return m

# ===================================================================== SPORTS CAR C  (modern rounded coupe)
def build_coupe(name, paint):
    M = base_mats(paint); m = Model(name, M); fx, rx = 1.35, -1.10; r = .33
    body = sloft([(-2.15, .30, .82, .80), (-2.05, .20, .92, .90), (-1.4, .16, 1.00, .93), (-.3, .16, .98, .94), (.8, .16, .92, .92), (1.7, .16, .72, .88), (2.15, .24, .55, .78)], N=32, p=3.0)
    p, l, _ = carve(body, [(fx, r, r + .055, .92), (rx, r, r + .055, .93)], []); m.add("paint", p); m.add("black", l)
    m.add("glass", sloft([(-1.55, .90, .98, .68), (-.9, .90, 1.28, .64), (.0, .90, 1.30, .62), (.95, .70, .86, .74)], N=26, p=3, tumble=.22))
    m.add("paint", sloft([(-.95, 1.25, 1.31, .50), (.02, 1.26, 1.32, .50)], N=16, p=2.5))
    for xs in (.28,): m.add("black", box((xs, 0, .55), (.012, 1.86, .42)))
    for sg in (1, -1):
        for part, k, rad in (("b", "black", .115), ("l", "head", .09)):
            s = trimesh.creation.icosphere(subdivisions=2, radius=rad); s.apply_scale((.6, 1, 1)); s.apply_translation((1.62 if part == "b" else 1.64, sg * .60, .78)); m.add(k, s)
        m.add("amber", box((2.12, sg * .62, .48), (.06, .14, .05)))
        m.add("tail", box((-2.14, sg * .52, .86), (.03, .34, .07)))
        m.add("chrome", tube((-2.20, sg * .30, .28), (-2.04, sg * .30, .28), .04, 12))
        m.add("paint", sloft([(.55, .96, 1.02, .08), (.65, .96, 1.02, .08)], N=8, p=2)) if False else None
        m.add("paint", box((.78, sg * .90, .94), (.12, .16, .08)))
        m.add("chrome", box((-.1, sg * .935, .62), (.12, .02, .025)))
    m.add("black", box((2.16, 0, .36), (.03, .9, .10))); m.add("plate", box((2.17, 0, .30), (.012, .46, .11)))
    m.add("tail", box((-2.145, 0, .80), (.02, .9, .03))); m.add("plate", box((-2.16, 0, .55), (.012, .46, .11)))
    m.add("paint", box((-2.0, 0, 1.0), (.34, 1.1, .04))); m.add("black", box((2.12, 0, .16), (.2, 1.3, .03)))
    m.add("dash", box((.65, 0, .95), (.4, 1.2, .1)))
    for sg in (1, -1): seat(m, -.15, sg * .32, .50)
    steering(m, .45, .32, .96, -30, .15)
    wheels4(m, fx, rx, .80, .80, r, r, wheel_sport(r, .25, 5), wheel_sport(r, .28, 5))
    return m

# ===================================================================== CONVERTIBLE ROADSTER
def build_convertible(name, paint, seat_rgb=(200, 150, 90)):
    M = base_mats(paint, seat=mat(seat_rgb, 0, .75), dash=mat((50, 50, 54), 0, .8)); m = Model(name, M); fx, rx = 1.32, -1.10; r = .31
    body = sloft([(-2.15, .34, .92, .78), (-2.05, .24, .98, .86), (-1.2, .2, .98, .88), (.0, .2, .94, .88), (.5, .2, .94, .88), (1.0, .2, .90, .86), (1.9, .22, .76, .84), (2.15, .30, .62, .78)], N=32, p=4)
    add_carved(m, body, [(fx, r, r + .06, .87), (rx, r, r + .06, .88)], [((-.25, 0, 1.0), (1.55, 1.2, .8))])
    m.add("glass", bar((.64, 0, .95), (.40, 0, 1.24), 1.34, .01))
    m.add("chrome", bar((.64, 0, .95), (.64, 0, .95), .01, .01)) if False else None
    m.add("chrome", bar((.40, -.67, 1.24), (.40, .67, 1.24), .03, .03))
    for sg in (1, -1):
        m.add("chrome", bar((.64, sg * .67, .95), (.40, sg * .67, 1.24), .03, .03))
        m.add("paint", sloft([(-1.05, .94, 1.20, .17), (-.9, .94, 1.22, .17), (-.75, .94, 1.1, .17)], N=14, p=2.5).apply_translation((0, sg * .33, 0)))
        m.add("head", box((2.07, sg * .56, .66), (.1, .36, .13))); m.add("black", box((2.04, sg * .56, .66), (.08, .40, .17)))
        m.add("tail", box((-2.14, sg * .55, .80), (.03, .32, .12)))
        m.add("chrome", tube((-2.20, sg * .30, .30), (-2.05, sg * .30, .30), .038, 12))
        m.add("black", box((.5, sg * .93, 1.0), (.1, .13, .09)))
        m.add("chrome", box((.1, sg * .885, .84), (.11, .02, .025)))
        m.add("black", box((-.2, sg * .86, .24), (2.3, .05, .07)))
    m.add("black", box((2.15, 0, .62), (.03, .8, .16))); m.add("chrome", box((2.16, 0, .62), (.012, .84, .02)))
    m.add("bumper", box((2.16, 0, .30), (.12, 1.55, .15))); m.add("bumper", box((-2.12, 0, .30), (.12, 1.55, .15)))
    m.add("plate", box((2.23, 0, .30), (.01, .44, .11))); m.add("plate", box((-2.19, 0, .38), (.01, .44, .11)))
    m.add("paint", sloft([(-1.0, .90, 1.0, .74), (-1.95, .90, .99, .72)][::-1], N=20, p=3)) if False else None
    m.add("dash", box((.35, 0, .93), (.4, 1.2, .13)))
    for sg in (1, -1): seat(m, -.25, sg * .30, .56)
    steering(m, .22, .30, .97)
    m.add("black", box((-.35, 0, .6), (1.5, 1.1, .03)))
    wheels4(m, fx, rx, .79, .79, r, r, wheel_sport(r, .22, 5), wheel_sport(r, .24, 5))
    return m

# ===================================================================== ATV QUAD
def build_atv(name, paint):
    M = base_mats(paint); m = Model(name, M); r, tw = .29, .22; fx, rx = .62, -.62; wy = .47
    m.add("paint", sloft([(.98, .46, .62, .27), (.62, .44, .84, .36), (.25, .48, .90, .30)], N=22, p=2.8))
    m.add("paint", sloft([(-.30, .48, .76, .30), (-.78, .48, .82, .32), (-1.02, .52, .80, .22)], N=22, p=2.8))
    m.add("seat", sloft([(.22, .72, .82, .13), (-.22, .73, .86, .16), (-.70, .74, .87, .17)], N=20, p=2.5))
    m.add("paint", sloft([(.50, .74, .92, .13), (.22, .74, .93, .15)], N=16, p=2.5))
    for sg in (1, -1):
        for x in (fx, rx):
            f = arc(x, r, r + .025, r + .065, 5, 175, .32, .66, 18); m.add("paint", f if sg == 1 else mir(f))
        m.add("head", box((.99, sg * .16, .64), (.05, .16, .09))); m.add("black", box((.97, sg * .16, .64), (.05, .20, .13)))
        m.add("black", box((0, sg * .40, .30), (.95, .20, .03)))
        for k in range(6): m.add("black", box((-.35 + k * .15, sg * .40, .32), (.04, .20, .02)))
        # suspension
        m.add("black", bar((fx, sg * .16, .36), (fx, sg * .42, .33), .03, .03)); m.add("black", bar((fx, sg * .16, .50), (fx, sg * .42, .40), .03, .03))
        m.add("gold", tube((fx, sg * .26, .74), (fx, sg * .40, .38), .028, 8)); m.add("black", bar((rx, sg * .12, .32), (rx, sg * .42, .31), .035, .035))
        m.add("gold", tube((rx, sg * .22, .78), (rx, sg * .40, .36), .028, 8))
        # bars
        m.add("black", tube((.40, sg * .36, 1.03), (.43, sg * .30, 1.00), .018, 8)); m.add("black", tube((.40, sg * .36, 1.03), (.37, sg * .46, 1.04), .02, 8))
        m.add("black", tube((.40, sg * .35, 1.03), (.46, sg * .34, 1.0), .006, 4))
        m.add("chrome", tube((.98, sg * .26, .52), (.98, sg * .26, .70), .016, 8)); m.add("black", tube((-.88, sg * .22, .80), (-1.02, sg * .22, .86), .014, 8))
        m.add("tail", box((-1.03, sg * .15, .70), (.03, .10, .06)))
    m.add("black", tube((.42, -.35, 1.03), (.42, .35, 1.03), .017, 10)); m.add("black", tube((.50, 0, .74), (.41, 0, 1.03), .025, 10))
    m.add("dial", box((.44, 0, 1.06), (.05, .12, .05)))
    m.add("chrome", tube((1.02, -.30, .48), (1.02, .30, .48), .02, 8)); m.add("chrome", tube((1.02, -.30, .48), (.90, -.30, .48), .02, 8)); m.add("chrome", tube((1.02, .30, .48), (.90, .30, .48), .02, 8))
    for yy in (-.22, 0, .22): m.add("black", tube((.82, yy, .93), (.45, yy, .93), .008, 4))
    m.add("black", tube((.82, -.22, .93), (.82, .22, .93), .008, 4))
    for xx in (-.80, -.95): m.add("black", tube((xx, -.25, .86), (xx, .25, .86), .008, 4))
    for yy in (-.25, .25): m.add("black", tube((-.70, yy, .86), (-1.00, yy, .86), .008, 4))
    m.add("engine", box((.0, 0, .40), (.5, .30, .30))); m.add("silver", tube((.1, .20, .42), (-.95, .22, .56), .05, 14)); m.add("black", cyl((-.96, .22, .565), .04, .03, "x", 12))
    m.add("black", tube((rx, -.4, .31), (rx, .4, .31), .035, 8)); m.add("black", tube((-.7, 0, .30), (.7, 0, .30), .02, 6))
    m.add("plate", box((-1.045, 0, .62), (.01, .20, .12)))
    wp = wheel_knobby(r, tw, "rim", 24, .05, .06)
    wheels4(m, fx, rx, wy, wy, r, r, wp, wp)
    return m

# ===================================================================== BEACH BUGGY (Manx style)
def build_beach_buggy(name, paint, seat_rgb=(235, 235, 230)):
    M = base_mats(paint, seat=mat(seat_rgb, 0, .8), dash=mat((40, 40, 44), 0, .8)); m = Model(name, M)
    rf, rr = .27, .34; fx, rx, hw = .98, -.80, .62
    tub = sloft([(-1.52, .34, .70, .52), (-1.45, .26, .78, .60), (-1.0, .24, .80, hw), (-.2, .24, .72, hw), (.45, .24, .74, hw), (.8, .26, .62, .56), (1.40, .30, .50, .50), (1.58, .32, .44, .44)], N=28, p=3.8)
    add_carved(m, tub, [], [((-.2, 0, .85), (1.0, .92, .8))])
    for sg in (1, -1):
        for x, R, wd in ((fx, rf, .20), (rx, rr, .30)):
            f = arc(x, R, R + .03, R + .075, 0, 180, .28, .66 + (.08 if x < 0 else 0), 18); m.add("paint", f if sg == 1 else mir(f))
        m.add("black", cyl((1.30, sg * .52, .66), .10, .12, "x", 20)); m.add("head", cyl((1.37, sg * .52, .66), .085, .02, "x", 20))
        m.add("chrome", tube((1.0, sg * .66, .86), (1.0, sg * .66, 1.12), .014, 8)); m.add("tail", box((-1.50, sg * .45, .62), (.03, .12, .10)))
    m.add("chrome", bar((1.60, -.55, .44), (1.60, .55, .44), .035, .035)); m.add("chrome", bar((-1.58, -.55, .48), (-1.58, .55, .48), .035, .035))
    m.add("glass", bar((.50, 0, .72), (.40, 0, 1.02), 1.0, .008)); m.add("chrome", bar((.40, -.5, 1.02), (.40, .5, 1.02), .026, .026))
    for sg in (1, -1): m.add("chrome", tube((.50, sg * .5, .72), (.40, sg * .5, 1.02), .014, 8)); m.add("chrome", tube((-.78, sg * .50, .80), (-.78, sg * .50, 1.22), .02, 10)); m.add("chrome", tube((-.78, sg * .50, 1.22), (-.78 - .0, 0, 1.28), .02, 10))
    m.add("dash", box((.30, 0, .78), (.2, .9, .10)))
    for sg in (1, -1): seat(m, -.25, sg * .26, .50, w=.40)
    m.add("seat", box((-.75, 0, .50), (.3, .9, .10)))
    steering(m, .14, .26, .86, -30, .15)
    # rear air-cooled engine
    m.add("black", box((-1.25, 0, .52), (.5, .6, .26))); m.add("silver", cyl((-1.25, 0, .72), .15, .08, "z", 20))
    for sg in (1, -1):
        for dx in (-.12, .12): m.add("silver", cyl((-1.25 + dx, sg * .40, .52), .085, .22, "y", 16))
    m.add("chrome", tube((-1.42, -.3, .36), (-1.42, .3, .36), .035, 10)); m.add("chrome", tube((-1.42, .3, .36), (-1.55, .3, .36), .045, 12))
    m.add("plate", box((-1.595, 0, .34), (.01, .40, .11)))
    wheels4(m, fx, rx, .52, .56, rf, rr, wheel_knobby(rf, .18, "alloy", 20, .03, .05), wheel_knobby(rr, .28, "alloy", 22, .045, .08))
    return m

# ===================================================================== DUNE / TUBE-FRAME BUGGY
def build_dune_buggy(name, paint):
    M = base_mats(paint, seat=mat((30, 30, 34), 0, .85)); m = Model(name, M)
    rf, rr = .36, .47; fx, rx = 1.15, -1.0
    T = lambda a, b, rad=.024: m.add("paint", tube(a, b, rad, 10))
    for sg in (1, -1):
        T((1.45, sg * .30, .35), (-1.20, sg * .42, .35)); T((1.45, sg * .30, .62), (-.10, sg * .46, .62), .02)
        T((.35, sg * .46, .35), (.35, sg * .46, 1.35)); T((.35, sg * .46, 1.35), (-.45, sg * .46, 1.45)); T((-.45, sg * .46, 1.45), (-1.0, sg * .42, .55))   # cage side
        T((-.45, sg * .46, 1.45), (-.45, sg * .46, .35)); T((.35, sg * .46, .62), (-.45, sg * .46, .90), .02)
        T((.35, sg * .46, 1.35), (.70, sg * .38, .62), .022); T((1.45, sg * .30, .35), (.70, sg * .38, .62), .02)
        T((fx, sg * .28, .45), (fx, sg * .62, .38), .022); T((fx, sg * .28, .65), (fx, sg * .62, .40), .02)
        m.add("gold", tube((fx, sg * .40, .95), (fx, sg * .60, .42), .03, 10)); m.add("black", tube((fx, sg * .40, .95), (fx, sg * .60, .42), .012, 6))
        T((rx, sg * .42, .40), (rx, sg * .60, .44), .026); T((-.90, sg * .30, .78), (rx, sg * .60, .50), .02)
        m.add("gold", tube((rx - .1, sg * .35, 1.0), (rx - .05, sg * .60, .5), .032, 10))
        m.add("tail", box((-1.22, sg * .40, .72), (.03, .10, .08))); m.add("head", cyl((1.50, sg * .24, .66), .08, .04, "x", 18))
        T((.7, sg * .38, .62), (.7, sg * .38, 1.0), .02) if False else None
        T((.20, sg * .46, .35), (.20, sg * .46, .62), .02)
        m.add("black", tube((-.10, sg * .50, .30), (.70, sg * .50, .30), .03, 10))      # nerf
    T((.35, -.46, 1.35), (.35, .46, 1.35)); T((-.45, -.46, 1.45), (-.45, .46, 1.45)); T((-1.0, -.42, .55), (-1.0, .42, .55)); T((1.45, -.30, .35), (1.45, .30, .35)); T((1.45, -.30, .62), (1.45, .30, .62), .02)
    T((.35, -.46, .62), (.35, .46, .62), .02); T((-.45, -.46, .35), (-.45, .46, .35)); T((-1.2, -.42, .35), (-1.2, .42, .35)); T((.0, -.46, 1.40), (.0, .46, 1.40), .02)
    m.add("paint", sloft([(1.55, .40, .62, .26), (1.25, .38, .72, .30), (.85, .40, .70, .28)], N=18, p=3))   # nose cowl
    m.add("black", sloft([(.40, .35, .40, .45), (-.40, .35, .40, .45)], N=10, p=3)) if False else None
    m.add("black", box((-.3, 0, .33), (1.4, .8, .03)))
    for sg in (1, -1): seat(m, -.05, sg * .24, .45, w=.40)
    steering(m, .40, .24, .90, -45, .15)
    m.add("black", box((.55, 0, .75), (.12, .7, .10)))
    m.add("engine", box((-.95, 0, .55), (.5, .6, .35))); m.add("silver", cyl((-.95, 0, .78), .17, .06, "z", 20))
    for sg in (1, -1):
        for dx in (-.14, .14): m.add("silver", cyl((-.95 + dx, sg * .36, .56), .09, .2, "y", 16))
    m.add("chrome", tube((-1.1, -.25, .40), (-1.1, .25, .40), .04, 10)); m.add("chrome", tube((-1.1, .25, .40), (-1.45, .25, .45), .05, 12))
    m.add("black", box((-1.3, 0, .52), (.1, .5, .3)))
    m.add("black", cyl((-1.18, 0, .82), .16, .05, "z", 18))
    m.add("plate", box((-1.40, 0, .70), (.01, .38, .12)))
    wheels4(m, fx, rx, .58, .64, rf, rr, wheel_knobby(rf, .20, "alloy", 20, .05, .06), wheel_knobby(rr, .40, "alloy", 20, .09, .10, True))
    return m
