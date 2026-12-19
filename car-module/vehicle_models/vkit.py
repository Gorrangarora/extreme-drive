"""Shared toolkit: mesh helpers, Model container (GLB export) and a tiny software renderer for previews."""
import math, numpy as np, trimesh
from collections import defaultdict
from trimesh.visual.material import PBRMaterial
from trimesh.transformations import rotation_matrix as RM, translation_matrix as TM
from shapely.geometry import Polygon

# model space: x forward, y left, z up  ->  glTF: X left, Y up, Z forward
TO_GLTF = np.array([[0, 1, 0, 0], [0, 0, 1, 0], [1, 0, 0, 0], [0, 0, 0, 1]], float)

def mat(rgb, m=0.0, r=0.6, emis=None, alpha=1.0):
    kw = dict(baseColorFactor=[v / 255 for v in rgb] + [alpha], metallicFactor=m, roughnessFactor=r, doubleSided=True)
    if emis: kw["emissiveFactor"] = emis
    if alpha < 1: kw["alphaMode"] = "BLEND"
    return PBRMaterial(**kw)

def base_mats(paint, **ov):
    M = {
        "paint": mat(paint, 0.35, 0.32), "glass": mat((22, 34, 42), 0.0, 0.05, alpha=0.55),
        "black": mat((22, 22, 25), 0.0, 0.7), "bumper": mat((58, 58, 62), 0.0, 0.6),
        "chrome": mat((214, 216, 220), 1.0, 0.12), "tyre": mat((16, 16, 16), 0.0, 0.95),
        "alloy": mat((172, 174, 182), 0.9, 0.3), "rim": mat((40, 40, 44), 0.6, 0.4),
        "wwhite": mat((238, 238, 236), 0.2, 0.4), "brake": mat((70, 70, 76), 0.7, 0.45),
        "head": mat((255, 252, 235), 0.0, 0.1, (0.7, 0.7, 0.6)), "tail": mat((180, 12, 12), 0.0, 0.2, (0.55, 0, 0)),
        "amber": mat((255, 150, 20), 0.0, 0.2, (0.8, 0.4, 0)), "plate": mat((236, 236, 226), 0.0, 0.5),
        "seat": mat((30, 30, 32), 0.0, 0.85), "yellow": mat((245, 200, 20), 0.0, 0.5),
        "engine": mat((44, 44, 48), 0.5, 0.5), "silver": mat((190, 192, 198), 0.85, 0.3),
        "gold": mat((200, 150, 40), 0.9, 0.3), "mirror": mat((205, 207, 212), 0.8, 0.1),
        "dash": mat((60, 60, 64), 0.0, 0.8), "dial": mat((90, 150, 230), 0, 0.3, (0.1, 0.25, 0.5)),
        "letter": mat((215, 215, 210), 0.3, 0.5),
    }
    for k, v in ov.items(): M[k] = v
    return M

# ------------------------------------------------------------------ primitives
def box(c, e):
    m = trimesh.creation.box(extents=e); m.apply_translation(c); return m

def cyl(c, rad, h, axis="z", sec=24):
    m = trimesh.creation.cylinder(radius=rad, height=h, sections=sec)
    if axis == "x": m.apply_transform(RM(math.pi / 2, [0, 1, 0]))
    elif axis == "y": m.apply_transform(RM(-math.pi / 2, [1, 0, 0]))
    m.apply_translation(c); return m

def tube(p0, p1, rad, sec=10):
    return trimesh.creation.cylinder(radius=rad, segment=[list(p0), list(p1)], sections=sec)

def bar(p0, p1, t=0.02, t2=None):
    p0, p1 = np.array(p0, float), np.array(p1, float); d = p1 - p0; n = np.linalg.norm(d)
    m = trimesh.creation.box(extents=(n, t, t2 or t))
    T = trimesh.geometry.align_vectors([1, 0, 0], d / n); T[:3, 3] = (p0 + p1) / 2
    m.apply_transform(T); return m

def torus(R, a, ms=36, ns=12):
    return trimesh.creation.torus(R, a, major_sections=ms, minor_sections=ns)

def mir(m):
    m2 = m.copy(); m2.vertices = m2.vertices * np.array([1, -1, 1]); m2.invert(); return m2

def arc(cx, cz, r0, r1, a0, a1, y0, y1, n=16):
    """Band (arc segment) in the XZ plane, extruded along Y from y0..y1. Angles measured from +x toward +z."""
    th = np.radians(np.linspace(a0, a1, n))
    outer = [(cx + r1 * np.cos(t), cz + r1 * np.sin(t)) for t in th]
    inner = [(cx + r0 * np.cos(t), cz + r0 * np.sin(t)) for t in th[::-1]]
    m = trimesh.creation.extrude_polygon(Polygon(outer + inner), y1 - y0)
    m.vertices = m.vertices[:, [0, 2, 1]]; m.invert(); m.apply_translation((0, y0, 0)); return m

def sloft(st, N=24, p=3.0, tumble=0.0):
    """Smooth loft of superellipse sections. st = [(x, z_bot, z_top, half_width[, p]), ...] (rear->front)."""
    th = np.linspace(0, 2 * np.pi, N, endpoint=False); c, s = np.cos(th), np.sin(th)
    V = []
    for x, zb, zt, hw, *o in st:
        pp = o[0] if o else p
        yy = np.sign(c) * np.abs(c) ** (2 / pp); zz = np.sign(s) * np.abs(s) ** (2 / pp)
        yy = yy * hw * (1 - tumble * (zz + 1) / 2)
        V.append(np.c_[np.full(N, x), yy, (zb + zt) / 2 + (zt - zb) / 2 * zz])
    F = []
    for i in range(len(st) - 1):
        for j in range(N):
            a, b = i * N + j, i * N + (j + 1) % N; cc, d = (i + 1) * N + (j + 1) % N, (i + 1) * N + j
            F += [[a, b, cc], [a, cc, d]]
    V = [v for r in V for v in r]
    for i, fl in ((0, True), (len(st) - 1, False)):
        ci = len(V); V.append(np.mean(V[i * N:(i + 1) * N], axis=0))
        for j in range(N):
            a, b = i * N + j, i * N + (j + 1) % N
            F.append([ci, b, a] if fl else [ci, a, b])
    m = trimesh.Trimesh(np.array(V, float), F, process=False); m.fix_normals(); return m

def cut_arches(body, wheels, y_in=0.2):
    """wheels = [(x, z, R, hw)] ; subtract arch cylinders, return (paint_mesh, arch_liner_mesh)"""
    cuts = []
    for x, z, R, hw in wheels:
        for sg in (1, -1):
            cuts.append(cyl((x, sg * (hw - y_in + 0.25), z), R, 0.9, "y", 40))
    try:
        res = trimesh.boolean.difference([body] + cuts, engine="manifold")
    except Exception as e:
        print("boolean failed", e); return body, None
    fc = res.triangles_center; mask = np.zeros(len(fc), bool)
    for x, z, R, hw in wheels:
        mask |= np.hypot(fc[:, 0] - x, fc[:, 2] - z) < R + 0.012
    idx = np.arange(len(fc))
    paint = res.submesh([idx[~mask]], append=True); liner = res.submesh([idx[mask]], append=True)
    return paint, liner

# ------------------------------------------------------------------ Model container / export
class Model:
    def __init__(s, name, mats):
        s.name, s.M, s.P, s.W = name, mats, defaultdict(list), []
    def add(s, k, m, sym=False):
        s.P[k].append(m)
        if sym: s.P[k].append(mir(m))
    def wheel(s, node, T, parts):
        s.W.append((node, T, parts))
    def scene(s):
        sc = trimesh.Scene()
        for k, ms in s.P.items():
            if not ms: continue
            m = trimesh.util.concatenate(ms)
            try: m = trimesh.graph.smooth_shade(m, angle=np.radians(38))
            except Exception: m.unmerge_vertices()
            m.visual = trimesh.visual.TextureVisuals(material=s.M[k])
            sc.add_geometry(m, node_name=f"Body_{k}", geom_name=f"{s.name}_{k}")
        for node, T, parts in s.W:
            sc.graph.update(frame_to=node, frame_from=sc.graph.base_frame, matrix=T)
            by = defaultdict(list)
            for m, k in parts: by[k].append(m)
            for k, ms in by.items():
                m = trimesh.util.concatenate(ms)
                try: m = trimesh.graph.smooth_shade(m, angle=np.radians(38))
                except Exception: m.unmerge_vertices()
                m.visual = trimesh.visual.TextureVisuals(material=s.M[k])
                sc.add_geometry(m, node_name=f"{node}_{k}", geom_name=f"{node}_{k}", parent_node_name=node)
        return sc

def export(sc, path):
    sc = sc.copy(); sc.apply_transform(TO_GLTF); sc.export(path)

# ------------------------------------------------------------------ software renderer (preview only)
def render(sc, az=38, el=14, W=760, H=500, ss=2, fov_scale=1.0, target=None, dist=None, bg=(150, 150, 152)):
    from PIL import Image, ImageDraw, ImageFilter
    ms = sc.dump()
    T, C, A, Nn = [], [], [], []
    for g in ms:
        bc = np.array(g.visual.material.baseColorFactor, float); bc = bc / 255 if bc.max() > 1 else bc
        t = g.triangles; T.append(t); Nn.append(g.face_normals)
        C.append(np.tile(bc[:3], (len(t), 1))); A.append(np.full(len(t), bc[3]))
    T, C, A, Nn = map(np.concatenate, (T, C, A, Nn))
    lo, hi = T.reshape(-1, 3).min(0), T.reshape(-1, 3).max(0)
    tg = np.array(target if target is not None else (lo + hi) / 2, float)
    d = dist or np.linalg.norm(hi - lo) * 1.55 / fov_scale
    a, e = math.radians(az), math.radians(el)
    cam = tg + d * np.array([math.cos(e) * math.cos(a), math.cos(e) * math.sin(a), math.sin(e)])
    f = (tg - cam) / np.linalg.norm(tg - cam); r = np.cross(f, [0, 0, 1]); r /= np.linalg.norm(r); u = np.cross(r, f)
    w, h = W * ss, H * ss; foc = h * 1.25
    P = T - cam; X, Y, Z = P @ r, P @ u, P @ f
    SX = w / 2 + foc * X / Z; SY = h / 2 - foc * Y / Z
    # shading
    face_c = T.mean(1) - cam; flip = (Nn * face_c).sum(1) > 0; n2 = Nn.copy(); n2[flip] *= -1
    L1 = np.array([0.5, 0.35, 0.85]); L1 /= np.linalg.norm(L1); L2 = np.array([-0.6, -0.2, 0.3]); L2 /= np.linalg.norm(L2)
    sh = 0.38 + 0.62 * np.clip(n2 @ L1, 0, 1) + 0.18 * np.clip(n2 @ L2, 0, 1)
    col = np.clip(C * sh[:, None], 0, 1)
    # background + shadow
    bgim = Image.new("RGB", (w, h)); px = np.zeros((h, w, 3)); g = np.linspace(1.12, 0.78, h)[:, None]
    px[:] = np.array(bg)[None, None] * g[:, :, None]
    bgim = Image.fromarray(px.clip(0, 255).astype(np.uint8))
    sh_img = Image.new("L", (w, h), 0); dr = ImageDraw.Draw(sh_img)
    pts = []
    for ang in np.linspace(0, 2 * math.pi, 40):
        q = np.array([(lo[0] + hi[0]) / 2 + (hi[0] - lo[0]) * 0.55 * math.cos(ang), (lo[1] + hi[1]) / 2 + (hi[1] - lo[1]) * 0.6 * math.sin(ang), 0.0]) - cam
        pts.append((w / 2 + foc * (q @ r) / (q @ f), h / 2 - foc * (q @ u) / (q @ f)))
    dr.polygon(pts, fill=150); sh_img = sh_img.filter(ImageFilter.GaussianBlur(14 * ss))
    base = np.array(bgim, float); base *= (1 - np.array(sh_img, float) / 255 * 0.55)[:, :, None]
    img = base.copy(); zb = np.full((h, w), np.inf)
    def raster(ids, blend):
        for i in ids:
            if Z[i].min() < 0.05: continue
            p = np.c_[SX[i], SY[i]]
            x0, y0 = np.floor(p.min(0)).astype(int); x1, y1 = np.ceil(p.max(0)).astype(int)
            x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, w - 1), min(y1, h - 1)
            if x1 < x0 or y1 < y0: continue
            gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + .5, np.arange(y0, y1 + 1) + .5)
            (ax, ay), (bx, by), (cx, cy) = p
            den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
            if abs(den) < 1e-9: continue
            l0 = ((by - cy) * (gx - cx) + (cx - bx) * (gy - cy)) / den
            l1 = ((cy - ay) * (gx - cx) + (ax - cx) * (gy - cy)) / den; l2 = 1 - l0 - l1
            m = (l0 >= -1e-6) & (l1 >= -1e-6) & (l2 >= -1e-6)
            dep = l0 * Z[i, 0] + l1 * Z[i, 1] + l2 * Z[i, 2]
            sub = zb[y0:y1 + 1, x0:x1 + 1]; ok = m & (dep < sub)
            if not ok.any(): continue
            reg = img[y0:y1 + 1, x0:x1 + 1]
            if blend is None: sub[ok] = dep[ok]; reg[ok] = col[i] * 255
            else: reg[ok] = reg[ok] * (1 - blend) + col[i] * 255 * blend
    solid = np.where(A >= 0.99)[0]; glass = np.where(A < 0.99)[0]
    raster(solid, None)
    for i in glass: raster([i], A[i])
    return Image.fromarray(img.clip(0, 255).astype(np.uint8)).resize((W, H), Image.LANCZOS)
