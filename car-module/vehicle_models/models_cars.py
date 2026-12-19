from vkit import *

# ===================================================================== wheels
def wheel_sierra(r, tw):
    parts = [(cyl((0, 0, 0), r, tw, sec=36), "tyre"),
             (cyl((0, 0, 0), r * 0.965, tw + 0.01, sec=36), "tyre")]
    zf = tw / 2 + 0.003
    parts.append((cyl((0, 0, zf + .008), r * .70, .02, sec=36), "wwhite"))
    parts.append((trimesh.creation.annulus(r * .70, r * .76, .026), "chrome")) if False else None
    for k in range(8):
        a = k * math.pi / 4
        h = cyl((r * .42 * math.cos(a), r * .42 * math.sin(a), zf + .019), r * .085, .012, sec=12)
        parts.append((h, "black"))
    parts.append((cyl((0, 0, zf + .02), r * .12, .02, sec=14), "chrome"))
    parts.append((cyl((0, 0, tw / 2 + .002), r * .74, .004, sec=30), "brake"))
    return [p for p in parts if p]

def wheel_bronco(r, tw, rim_key="rim", lugs=30):
    rt = r * 0.955
    parts = [(cyl((0, 0, 0), rt, tw, sec=40), "tyre")]
    for k in range(lugs):
        a = k * 2 * math.pi / lugs
        b = box((rt + .018, 0, 0), (.05, .075, tw * .97)); b.apply_transform(RM(a, [0, 0, 1])); parts.append((b, "tyre"))
        for sg in (1, -1):  # shoulder lugs
            b = box((rt * .84, 0, sg * tw * .47), (r * .22, .05, .04)); b.apply_transform(RM(a + .1, [0, 0, 1])); parts.append((b, "tyre"))
    zf = tw / 2 + .004
    parts.append((trimesh.creation.annulus(r * .40, r * .56, .03).apply_translation((0, 0, zf)), rim_key))
    parts.append((cyl((0, 0, zf), r * .40, .02, sec=30), "brake"))
    parts.append((cyl((0, 0, zf + .01), r * .15, .04, sec=16), rim_key))
    for k in range(8):
        a = k * math.pi / 4 + .2
        parts.append((cyl((r * .48 * math.cos(a), r * .48 * math.sin(a), zf + .02), r * .022, .02, sec=8), "chrome"))
    return parts

def seat_block(m, x, y, base_z, k="seat"):
    m.add(k, box((x, y, base_z), (.5, .48, .14)))
    m.add(k, box((x - .22, y, base_z + .3), (.12, .46, .52)))
    m.add(k, box((x - .22, y, base_z + .62), (.1, .3, .12)))

# ===================================================================== SIERRA
def build_sierra(name, paint):
    M = base_mats(paint)
    m = Model(name, M)
    r, tw = .29, .19
    fx, rx = 1.38, -1.23
    st = [(-2.225, .40, .90, .78), (-2.15, .30, .96, .83), (-1.7, .2, .98, .85), (-1.0, .2, .96, .85),
          (.7, .2, .94, .85), (1.9, .22, .80, .83), (2.225, .34, .66, .76)]
    body = sloft(st, N=28, p=4.2)
    paint_m, liner = cut_arches(body, [(fx, r, r + .06, .85), (rx, r, r + .06, .85)])
    m.add("paint", paint_m)
    if liner is not None: m.add("black", liner)
    # greenhouse
    cab = sloft([(-1.45, .88, .95, .70), (-.95, .88, 1.38, .70), (.35, .88, 1.38, .70), (.88, .88, .95, .70)], N=24, p=4.0, tumble=.17)
    m.add("glass", cab)
    m.add("paint", sloft([(-.97, 1.35, 1.40, .58), (.38, 1.35, 1.40, .58)], N=16, p=3.0))
    m.add("black", box((-.3, 0, 1.403), (.6, .62, .008)))  # sunroof
    cy = lambda z: .70 * (1 - .17 * (z - .88) / .50) + .004
    for sg in (1, -1):
        for p0, p1 in (((.88, .95), (.35, 1.38)), ((-1.45, .95), (-.95, 1.38)), ((-.30, .93), (-.30, 1.38)),
                       ((-.95, 1.38), (.35, 1.38))):
            m.add("black", bar((p0[0], sg * cy(p0[1]), p0[1]), (p1[0], sg * cy(p1[1]), p1[1]), .045, .03))
    # bumpers / lights / details
    for sx in (1, -1):
        m.add("bumper", sloft([(sx * 1.93, .20, .50, .83), (sx * 2.2, .21, .50, .79), (sx * 2.245, .23, .47, .74)][::sx], N=20, p=3))
    for sg in (1, -1):
        m.add("black", box((2.10, sg * .55, .64), (.10, .50, .21)))
        m.add("head", box((2.16, sg * .55, .64), (.09, .44, .16)))
        m.add("amber", box((2.17, sg * .76, .55), (.06, .09, .06)))
        m.add("tail", box((-2.22, sg * .54, .76), (.04, .50, .14)))
        m.add("black", box((.72 - .0, sg * .865, .6), (.012, .01, .5))) if False else None
    m.add("black", box((2.225, 0, .61), (.05, .36, .075)))
    m.add("chrome", cyl((2.255, 0, .61), .032, .012, "x", 16))
    m.add("plate", box((2.255, 0, .33), (.012, .46, .11)))
    m.add("plate", box((-2.255, 0, .56), (.012, .46, .12)))
    m.add("black", box((-2.23, 0, .76), (.04, .06, .15)))
    for sg in (1, -1):
        m.add("chrome", tube((-2.30, sg * .5, .27), (-2.18, sg * .5, .27), .03, 10)) if sg == 1 else None
    # side details: seams, trim, handles, mirrors, skirts
    for xs in (.72, -.30, -1.25):
        m.add("black", box((xs, 0, .52), (.012, 1.72, .44)))
    for sg in (1, -1):
        m.add("chrome", bar((-1.85, sg * .852, .56), (1.8, sg * .852, .56), .012, .016))
        for xh in (.55, -.45):
            m.add("black", box((xh, sg * .86, .80), (.12, .02, .025)))
        m.add("black", box((.62, sg * .93, .98), (.12, .17, .10)))
        m.add("black", box((.64, sg * .87, .96), (.04, .10, .04)))
        m.add("black", box((-.2, sg * .83, .22), (2.6, .05, .08)))
        m.add("black", bar((.88, sg * .15, .96), (.55, sg * .60, 1.06), .018, .01)) if False else None
    for sg in (1, -1):  # wipers
        pass
    m.add("black", bar((.80, -.62, .95), (.62, -.08, 1.12), .018, .008))
    m.add("black", bar((.82, .05, .95), (.65, .55, 1.10), .018, .008))
    # interior
    m.add("dash", box((.55, 0, .93), (.5, 1.3, .14)))
    for sg in (1, -1): seat_block(m, .05, sg * .30, .52)
    m.add("seat", box((-.85, 0, .52), (.5, 1.2, .14))); m.add("seat", box((-1.08, 0, .82), (.12, 1.2, .5)))
    st_w = torus(.17, .014, 28, 8); st_w.apply_transform(RM(math.radians(-20), [0, 1, 0])); st_w.apply_translation((.42, .30, .98))
    m.add("black", st_w)
    # wheels
    wp = wheel_sierra(r, tw)
    y = .79 - tw / 2
    for lab, x in (("F", fx), ("R", rx)):
        m.wheel(f"Wheel_{lab}L", TM([x, y, r]) @ RM(-math.pi / 2, [1, 0, 0]), wp)
        m.wheel(f"Wheel_{lab}R", TM([x, -y, r]) @ RM(math.pi / 2, [1, 0, 0]), wp)
    return m

# ===================================================================== BRONCO
def build_bronco(name, paint, big=False, gold=False, tan=False):
    r = .43 if big else .37
    tw = .32 if big else .29
    rim_key = "gold" if gold else "rim"
    M = base_mats(paint, seat=mat((196, 138, 74) if tan else (46, 46, 50), 0, .8))
    m = Model(name, M)
    gc = .30 + (.04 if big else 0)
    fx, rx, hw = 1.48, -1.47, .90
    st = [(-2.40, .55, 1.22, .83), (-2.36, gc + .08, 1.30, .88), (-2.0, gc, 1.30, hw), (-.3, gc, 1.30, hw), (1.05, gc, 1.26, hw),
          (1.18, gc, 1.19, hw), (2.20, gc + .04, 1.16, .89), (2.40, .52, 1.08, .84)]
    body = sloft(st, N=40, p=9)
    Ra = r + .08
    paint_m, liner = cut_arches(body, [(fx, r, Ra, hw), (rx, r, Ra, hw)])
    m.add("paint", paint_m)
    if liner is not None: m.add("black", liner)
    m.add("paint", sloft([(1.2, 1.17, 1.21, .30), (2.1, 1.14, 1.195, .30)], N=16, p=3))   # hood bulge
    # greenhouse + black roof
    m.add("glass", sloft([(-2.25, 1.22, 1.32, .80), (-2.20, 1.22, 1.86, .80), (.62, 1.22, 1.86, .80), (1.18, 1.22, 1.32, .80)], N=32, p=7, tumble=.05))
    m.add("black", sloft([(-2.28, 1.82, 1.91, .86), (.66, 1.82, 1.91, .86)], N=24, p=6))
    for sg in (1, -1):
        for p0, p1 in (((1.20, 1.30), (.64, 1.86)), ((-2.23, 1.30), (-2.2, 1.86)), ((.0, 1.30), (.0, 1.86)), ((-1.12, 1.30), (-1.12, 1.86)),
                       ((.64, 1.86), (-2.2, 1.86))):
            m.add("black", bar((p0[0], sg * .775, p0[1]), (p1[0], sg * .775, p1[1]), .06, .04))
    # bumpers, grille, lights
    m.add("black", sloft([(2.08, gc + .02, .66, .88), (2.43, gc + .06, .62, .86)], N=24, p=5))
    m.add("black", sloft([(-2.43, gc + .06, .62, .86), (-2.08, gc + .02, .66, .88)], N=24, p=5))
    m.add("black", box((2.405, 0, .90), (.05, .86, .30)))
    for k in range(6): m.add("letter", box((2.432, -.20 + k * .08, .905), (.012, .055, .06)))
    for sg in (1, -1):
        c = (2.41, sg * .64, .90)
        m.add("black", cyl(c, .125, .06, "x", 28)); m.add("head", cyl((c[0] + .02, c[1], c[2]), .085, .03, "x", 28))
        m.add("chrome", trimesh.creation.annulus(.088, .104, .025).apply_transform(RM(math.pi / 2, [0, 1, 0])).apply_translation((c[0] + .035, c[1], c[2])))
        m.add("amber", box((2.40, sg * .80, .76), (.05, .08, .05)))
        m.add("tail", box((-2.40, sg * .77, .98), (.04, .15, .32)))
        m.add("yellow", box((2.43, sg * .58, .44), (.05, .05, .12))) if tan else None
        m.add("black", box((1.12, sg * 1.04, 1.46), (.13, .12, .22)))
        m.add("black", bar((1.12, sg * .90, 1.36), (1.12, sg * 1.0, 1.46), .035, .035))
        # side details
        m.add("black", box((-.7, sg * .91, .42), (2.4, .05, .13)))
        for xh in (.80, -.30): m.add("black", box((xh, sg * .915, 1.18), (.13, .02, .03)))
    for xs in (.98, -.05, -1.12):
        m.add("black", box((xs, 0, .85), (.012, 1.82, .72)))
    m.add("plate", box((2.435, 0, .47), (.012, .47, .22)))
    m.add("plate", box((-2.435, -.35, .50), (.012, .47, .22)))
    # fender flares
    for x in (fx, rx):
        for sg in (1, -1):
            f = arc(x, r, Ra - .005, Ra + .07, 2, 178, 0, .13, 20)
            f.apply_translation((0, hw - .035, 0)); m.add("black", f if sg == 1 else mir(f))
    # interior
    m.add("dash", box((1.0, 0, 1.05), (.5, 1.6, .26)))
    for sg in (1, -1): seat_block(m, .55, sg * .36, .70)
    m.add("seat", box((-.7, 0, .70), (.6, 1.5, .16))); m.add("seat", box((-1.02, 0, 1.02), (.12, 1.5, .55)))
    m.add("black", box((-.9, 0, .56), (3.0, 1.6, .04)))
    sw = torus(.18, .015, 28, 8); sw.apply_transform(RM(math.radians(-25), [0, 1, 0])); sw.apply_translation((.85, .36, 1.12)); m.add("black", sw)
    # wheels
    wp = wheel_bronco(r, tw, rim_key)
    y = hw + .045 - tw / 2
    for lab, x in (("F", fx), ("R", rx)):
        m.wheel(f"Wheel_{lab}L", TM([x, y, r]) @ RM(-math.pi / 2, [1, 0, 0]), wp)
        m.wheel(f"Wheel_{lab}R", TM([x, -y, r]) @ RM(math.pi / 2, [1, 0, 0]), wp)
    m.wheel("Spare", TM([-2.40 - tw / 2 - .02, 0, .98]) @ RM(-math.pi / 2, [0, 1, 0]), wp)
    return m
