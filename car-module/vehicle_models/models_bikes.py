from vkit import *

def tyre_torus(R, a):
    return torus(R - a, a, 40, 12)

def wheel_alloy_bike(R, a, key="alloy"):
    """5-spoke alloy wheel with disc brakes (axle = local z)."""
    ri = R - 2 * a
    parts = [(tyre_torus(R, a), "tyre"),
             (trimesh.creation.annulus(ri - .006, ri + .02, .04), key)]
    for k in range(5):
        b = box((ri * .5 + .02, 0, 0), (ri * .86, .06, .02)); b.apply_transform(RM(k * 2 * math.pi / 5, [0, 0, 1])); parts.append((b, key))
    parts.append((cyl((0, 0, 0), .05, .11, sec=16), key))
    for sg in (1, -1):
        d = cyl((0, 0, sg * (a * .8 + .0)), ri * .8, .006, sec=36); parts.append((d, "brake"))
    return parts

def wheel_spoked(R, a, hub_r, hub_w, spokes=36):
    ri = R - 2 * a
    parts = [(tyre_torus(R, a), "tyre"),
             (trimesh.creation.annulus(ri - .004, ri + .026, .03), "chrome"),
             (cyl((0, 0, 0), hub_r, hub_w, sec=24), "chrome"),
             (cyl((0, 0, 0), hub_r * .45, hub_w + .035, sec=14), "chrome")]
    for sg in (1, -1):
        parts.append((cyl((0, 0, sg * hub_w / 2), hub_r * 1.15, .008, sec=24), "chrome"))
    for k in range(spokes):
        ang = k * 2 * math.pi / spokes; side = 1 if k % 2 else -1
        p0 = (hub_r * 1.1 * math.cos(ang), hub_r * 1.1 * math.sin(ang), side * hub_w / 2)
        a1 = ang + (.32 if side > 0 else -.32)
        p1 = ((ri - .004) * math.cos(a1), (ri - .004) * math.sin(a1), 0)
        parts.append((tube(p0, p1, .0028, 5), "chrome"))
    return parts

def place_wheel(m, node, x, z, parts):
    m.wheel(node, TM([x, 0, z]) @ RM(-math.pi / 2, [1, 0, 0]), parts)

def fork_dir(deg):
    a = math.radians(deg); return np.array([-math.sin(a), math.cos(a)])

# ===================================================================== HONDA HORNET-STYLE NAKED
def build_hornet(name, paint):
    M = base_mats(paint)
    m = Model(name, M)
    Rf, Rr = .31, .325
    fx, rx = .72, -.72
    # wheels
    place_wheel(m, "Wheel_F", fx, Rf, wheel_alloy_bike(Rf, .055))
    place_wheel(m, "Wheel_R", rx, Rr, wheel_alloy_bike(Rr, .09))
    # forks (USD gold)
    u = fork_dir(25)
    A = np.array([fx, Rf]); top = A + .66 * u; mid = A + .27 * u
    for sg in (1, -1):
        y = sg * .095
        m.add("silver", tube((A[0], y, A[1]), (mid[0], y, mid[1]), .026, 12))
        m.add("gold", tube((mid[0], y, mid[1]), (top[0], y, top[1] + .02), .022, 12))
        m.add("black", box((A[0] - .02, sg * .122, A[1] + .1), (.07, .028, .1)))                      # caliper
    m.add("black", box((top[0], 0, top[1]), (.07, .26, .04)))
    m.add("black", tube((top[0], 0, top[1] - .02), (top[0] - .05, 0, top[1] + .1), .022, 10))
    fender = arc(fx, Rf, Rf + .02, Rf + .032, 20, 120, -.07, .07, 14)
    m.add("paint", fender)
    # bars / mirrors / dash
    bx, bz = top[0] - .05, top[1] + .1
    m.add("black", tube((bx, -.36, bz), (bx, .36, bz), .012, 10))
    for sg in (1, -1):
        m.add("black", tube((bx, sg * .27, bz), (bx - .01, sg * .37, bz), .017, 10))
        m.add("black", tube((bx - .01, sg * .30, bz + .02), (bx - .1, sg * .38, bz - .02), .006, 6))
        m.add("black", tube((bx, sg * .30, bz), (bx - .05, sg * .40, bz + .12), .008, 6))
        m.add("mirror", cyl((bx - .06, sg * .41, bz + .14), .06, .014, "x", 20))
        m.add("black", cyl((bx - .065, sg * .41, bz + .14), .055, .006, "x", 20))
    m.add("dial", box((bx + .02, 0, bz + .04), (.05, .12, .06)))
    # headlight / cowl / flyscreen
    m.add("black", sloft([(bx + .04, bz - .22, bz + .12, .12), (bx + .22, bz - .20, bz + .10, .11), (bx + .30, bz - .13, bz + .03, .07)], N=20, p=2.8))
    m.add("head", cyl((bx + .27, 0, bz - .08), .075, .02, "x", 24))
    m.add("glass", bar((bx + .05, 0, bz + .06), (bx - .02, 0, bz + .22), .005, .20))
    m.add("paint", sloft([(bx + .04, bz - .20, bz - .05, .15), (bx + .22, bz - .19, bz - .06, .13)], N=16, p=2.5)) if False else None
    for sg in (1, -1):
        m.add("paint", box((bx + .13, sg * .15, bz - .17), (.2, .035, .13)))   # side face panels
    # tank
    m.add("paint", sloft([(.43, .80, .99, .12), (.30, .77, 1.04, .185), (.05, .76, 1.03, .205), (-.18, .78, .97, .175), (-.34, .81, .90, .12)], N=24, p=2.4))
    # seat / tail
    m.add("seat", sloft([(-.10, .75, .81, .12), (-.40, .74, .83, .15), (-.75, .78, .85, .13)], N=20, p=2.5))
    m.add("seat", sloft([(-.70, .80, .88, .115), (-.95, .83, .90, .08)], N=16, p=2.5))
    m.add("paint", sloft([(-.64, .74, .88, .135), (-.90, .76, .95, .12), (-1.12, .84, .97, .06)], N=20, p=2.4))
    m.add("tail", box((-1.13, 0, .91), (.03, .12, .045)))
    for sg in (1, -1): m.add("amber", box((-1.08, sg * .12, .80), (.05, .045, .04)))
    m.add("black", bar((-.78, 0, .62), (-1.12, 0, .50), .03, .17))
    m.add("plate", box((-1.14, 0, .53), (.01, .17, .11)))
    # engine / radiator / exhaust
    m.add("engine", box((.14, 0, .44), (.34, .30, .34)))
    m.add("engine", box((.15, 0, .65), (.28, .27, .14)))
    m.add("engine", box((-.17, 0, .40), (.26, .27, .27)))
    m.add("black", box((.47, 0, .54), (.06, .30, .34)))
    for sg in (-1, 1, -.4, .4):
        m.add("black", tube((.30, sg * .05, .62), (.31, sg * .05, .30), .016, 8))
    m.add("silver", tube((.31, 0, .28), (-.10, 0, .26), .045, 12))
    m.add("silver", tube((-.10, .13, .27), (-.62, .15, .36), .062, 16)); m.add("black", cyl((-.63, .15, .365), .05, .02, "x", 14))
    # frame, swingarm, shock, chain, pegs
    for sg in (1, -1):
        m.add("silver", bar((.42, sg * .09, .88), (-.30, sg * .115, .56), .03, .03))
        m.add("silver", bar((-.30, sg * .12, .70), (-.95, sg * .08, .78), .025, .025))
        m.add("silver", bar((-.30, sg * .125, .56), (-.30, sg * .13, .45), .03, .03))
        m.add("silver", bar((-.30, sg * .13, .45), (rx, sg * .12, Rr), .04, .075))
        m.add("black", bar((.38, sg * .09, .78), (.30, sg * .10, .34), .025, .025))
        m.add("black", tube((-.01, sg * .22, .31), (-.01, sg * .31, .31), .012, 8))
        m.add("black", tube((-.58, sg * .12, .62), (-.58, sg * .26, .62), .012, 8))
    m.add("black", tube((-.35, 0, .70), (-.52, 0, .40), .025, 10)); m.add("gold", tube((-.38, 0, .66), (-.48, 0, .46), .034, 10))
    m.add("black", tube((-.30, .09, .385), (rx, .09, Rr + .085), .006, 4)); m.add("black", tube((-.30, .09, .335), (rx, .09, Rr - .085), .006, 4))
    m.add("silver", cyl((rx, .09, Rr), .085, .01, "y", 20)); m.add("silver", cyl((-.30, .09, .36), .04, .01, "y", 14))
    return m

# ===================================================================== ROYAL ENFIELD BULLET-STYLE
def build_bullet(name, paint):
    M = base_mats(paint)
    m = Model(name, M)
    Rf, Rr = .34, .325
    fx, rx = .68, -.68
    place_wheel(m, "Wheel_F", fx, Rf, wheel_spoked(Rf, .045, .075, .09))
    place_wheel(m, "Wheel_R", rx, Rr, wheel_spoked(Rr, .052, .08, .09))
    # fenders (deep, painted)
    m.add("paint", arc(fx, Rf, Rf + .014, Rf + .026, 12, 150, -.075, .075, 16))
    for sg in (1, -1): m.add("paint", arc(fx, Rf, Rf + .014, Rf + .12 - .0, 55, 100, sg * .072, sg * .078 if sg > 0 else sg * .072 - .006, 6)) if False else None
    m.add("paint", arc(rx, Rr, Rr + .018, Rr + .03, 8, 168, -.085, .085, 18))
    m.add("paint", arc(rx, Rr, Rr + .018, Rr + .03, 168, 200, -.085, .085, 6))
    # forks
    u = fork_dir(27); A = np.array([fx, Rf]); top = A + .70 * u; mid = A + .30 * u
    for sg in (1, -1):
        y = sg * .10
        m.add("chrome", tube((A[0], y, A[1]), (mid[0], y, mid[1]), .02, 12))
        m.add("chrome", tube((mid[0], y, mid[1]), (top[0], y, top[1] - .02), .03, 14))
        m.add("black", tube((mid[0] - .02, y, mid[1] + .02), (mid[0] - .07, y, mid[1] + .16), .033, 12))
    m.add("chrome", box((top[0], 0, top[1] - .03), (.07, .26, .035)))
    # headlamp nacelle
    hx, hz = top[0] + .12, top[1] + .0
    m.add("chrome", cyl((hx, 0, hz), .097, .14, "x", 28)); m.add("head", cyl((hx + .072, 0, hz), .083, .012, "x", 28))
    m.add("chrome", torus(.09, .011, 28, 8).apply_transform(RM(math.pi / 2, [0, 1, 0])).apply_translation((hx + .075, 0, hz)))
    m.add("chrome", cyl((hx - .05, 0, hz + .105), .052, .045, "z", 20)); m.add("dial", cyl((hx - .05, 0, hz + .13), .043, .006, "z", 20))
    # bars
    bx, bz = top[0] - .02, top[1] + .08
    m.add("chrome", tube((bx, -.13, bz), (bx, .13, bz), .012, 10))
    for sg in (1, -1):
        m.add("chrome", tube((bx, sg * .13, bz), (bx - .04, sg * .38, bz + .05), .011, 10))
        m.add("black", tube((bx - .04, sg * .38, bz + .05), (bx - .085, sg * .48, bz + .07), .016, 10))
        m.add("chrome", tube((bx - .04, sg * .36, bz + .045), (bx + .04, sg * .36, bz + .02), .006, 6))
        m.add("chrome", tube((bx - .05, sg * .42, bz + .06), (bx - .12, sg * .47, bz + .22), .007, 6))
        m.add("mirror", cyl((bx - .13, sg * .48, bz + .24), .062, .016, "x", 20)); m.add("chrome", cyl((bx - .12, sg * .48, bz + .24), .066, .01, "x", 20))
    # tank + badges
    m.add("paint", sloft([(.38, .80, .96, .085), (.22, .75, 1.02, .17), (0, .74, 1.03, .185), (-.22, .76, .98, .16), (-.36, .79, .90, .10)], N=26, p=2.3))
    for sg in (1, -1): m.add("chrome", cyl((.14, sg * .172, .93), .038, .012, "y", 18))
    m.add("chrome", cyl((.05, 0, 1.045), .032, .014, "z", 18))
    # seat, rear lamp, plate
    m.add("seat", sloft([(-.28, .77, .85, .075), (-.50, .75, .86, .12), (-.78, .76, .86, .14), (-.97, .78, .85, .12)], N=22, p=2.5))
    for sg in (1, -1):
        m.add("chrome", tube((-.30, sg * .04, .78), (-.30, sg * .04, .70), .008, 6))
        m.add("black", tube((-.20, sg * .1, .76), (-.9, sg * .10, .78), .014, 8))
    m.add("tail", cyl((-1.0, 0, .60), .032, .03, "x", 14)); m.add("black", bar((-.95, 0, .62), (-1.05, 0, .48), .03, .09))
    m.add("plate", box((-1.055, 0, .47), (.01, .17, .10)))
    # engine
    m.add("silver", box((.02, 0, .37), (.38, .26, .30)))
    m.add("engine", box((-.24, 0, .37), (.26, .22, .28)))
    m.add("silver", tube((.12, 0, .50), (.14, 0, .72), .085, 20))
    for z in np.arange(.52, .73, .03): m.add("silver", cyl((.12 + (z - .5) * .1, 0, z), .105, .01, "z", 20))
    m.add("black", cyl((.14, 0, .79), .10, .09, "z", 20)); m.add("chrome", box((.14, 0, .85), (.14, .17, .05)))
    m.add("chrome", tube((.06, .08, .50), (.09, .08, .84), .009, 6))
    for sg in (1, -1): m.add("chrome", cyl((.03, sg * .14, .37), .105, .03, "y", 24))
    m.add("chrome", cyl((-.10, .14, .55), .035, .09, "y", 16))
    # frame
    m.add("black", tube((.36, 0, .90), (.27, 0, .30), .021, 10)); 
    m.add("black", tube((.36, 0, .90), (-.30, 0, .84), .02, 10))
    for sg in (1, -1):
        m.add("black", tube((.27, sg * .01, .28), (-.34, sg * .12, .32), .02, 10))
        m.add("black", tube((-.30, sg * .08, .84), (-.34, sg * .12, .34), .02, 10))
        m.add("black", tube((-.30, sg * .09, .80), (-.92, sg * .10, .79), .018, 10))
        m.add("black", bar((-.34, sg * .14, .38), (rx, sg * .13, Rr), .035, .04))
        # shocks
        m.add("chrome", tube((-.50, sg * .17, .76), (-.64, sg * .17, .40), .011, 8))
        m.add("black", tube((-.52, sg * .17, .72), (-.60, sg * .17, .50), .024, 10))
        # pegs & side covers
        m.add("black", tube((.0, sg * .13, .29), (.0, sg * .26, .29), .012, 8)); m.add("black", cyl((.0, sg * .27, .29), .017, .05, "y", 8))
        m.add("paint", box((-.26, sg * .125, .54), (.24, .03, .22)))
    # exhaust
    m.add("chrome", tube((.20, .09, .42), (.16, .14, .30), .023, 10)); m.add("chrome", tube((.16, .14, .30), (.10, .18, .27), .023, 10))
    m.add("chrome", tube((.10, .18, .27), (-.76, .20, .32), .056, 18)); m.add("chrome", tube((-.76, .20, .32), (-.86, .20, .335), .032, 14))
    m.add("black", bar((-.20, -.12, .41), (rx + .1, -.12, Rr + .06), .03, .014))
    m.add("black", tube((-.10, -.12, .29), (-.02, -.22, .05), .01, 6))
    return m

# ===================================================================== AMMO (1:1 scale in metres)
def revolve_profile(pts, sections=28):
    return trimesh.creation.revolve(np.array(pts, float), angle=2 * math.pi, sections=sections)

def build_ammo():
    out = {}
    # 9mm cartridge  (case + projectile)
    case = revolve_profile([(0, 0), (.0049, 0), (.0049, .0006), (.0048, .0006), (.0048, .0192), (.0047, .0197), (.0045, .0197), (.0045, .0194), (0, .0194)][:-1] + [(0, .0194)])
    m = Model("ammo_9mm", {"brass": mat((205, 160, 60), 1, .3), "copper": mat((170, 90, 50), 1, .35), "steel": mat((90, 90, 95), 1, .4)})
    m.add("brass", case)
    m.add("copper", revolve_profile([(0, .0192), (.0045, .0192), (.0045, .0230), (.0042, .0262), (.0034, .0288), (.0018, .0300), (0, .0302)]))
    m.add("steel", revolve_profile([(0, 0), (.0028, 0), (.0028, .0003), (0, .0003)]))
    out["ammo_9mm_cartridge"] = m
    # rifle 5.56
    m = Model("ammo_556", {"brass": mat((205, 160, 60), 1, .3), "copper": mat((170, 90, 50), 1, .35), "tip": mat((40, 90, 40), .3, .5)})
    m.add("brass", revolve_profile([(0, 0), (.0096, 0), (.0096, .0010), (.0090, .0010), (.0090, .0140), (.0062, .0200), (.0062, .0436), (.0060, .0446), (0, .0446)]))
    m.add("copper", revolve_profile([(0, .0430), (.0056, .0430), (.0056, .0510), (.0046, .0560), (.0030, .0590), (0, .0595)]))
    m.add("tip", revolve_profile([(0, .0575), (.0032, .0575), (.0020, .0595), (0, .0600)]))
    out["ammo_556_cartridge"] = m
    # shotgun shell
    m = Model("ammo_shell", {"red": mat((190, 30, 30), 0, .5), "brass": mat((205, 160, 60), 1, .3)})
    m.add("red", revolve_profile([(0, .02), (.0095, .02), (.0095, .0700), (.0090, .0705), (0, .0705)]))
    m.add("brass", revolve_profile([(0, 0), (.0105, 0), (.0105, .0030), (.0098, .0030), (.0098, .0200), (0, .0200)]))
    out["ammo_shotgun_shell"] = m
    # projectile only (for tracers / bullets in flight)
    m = Model("bullet_projectile", {"copper": mat((190, 105, 55), 1, .3), "tracer": mat((255, 180, 60), 0, .3, (1, .55, .1))})
    m.add("copper", revolve_profile([(0, 0), (.0045, 0), (.0045, .0120), (.0040, .0170), (.0030, .0215), (.0014, .0240), (0, .0245)]))
    m.add("tracer", revolve_profile([(0, -.0001), (.0030, -.0001), (.0030, .0), (0, .0)]))
    out["bullet_projectile"] = m
    return out
