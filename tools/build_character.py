# -*- coding: utf-8 -*-
"""Сборка игровой 3D-модели персонажа: SDF -> меш -> UV/текстуры -> скин -> GLB.

Запуск:
    ./.venv/bin/python tools/build_character.py            # всё
    ./.venv/bin/python tools/build_character.py --stage tex # с кэша мешей
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sdfkit as S                                    # noqa: E402
import character_parts as CP                          # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "katana-agent")
CACHE = os.path.join(ROOT, ".cache_build")
os.makedirs(OUT, exist_ok=True)
os.makedirs(CACHE, exist_ok=True)
os.makedirs(os.path.join(ROOT, "previews"), exist_ok=True)

# бюджет треугольников на деталь
TRI_BUDGET = {
    "skin_head": 6000, "skin_body": 6200, "skin_legs.R": 3000, "skin_legs.L": 3000,
    "hair": 6000, "shirt_body": 3400, "sleeveR": 2400, "sleeveL": 2400,
    "collar": 1000, "placket": 900, "cuffR": 700, "cuffL": 700,
    "shorts": 3000, "belt": 1200, "harness": 1300,
    "stockingR": 2800, "stockingL": 2800, "garterR": 900, "garterL": 900,
    "shoeR": 1500, "shoeL": 1500,
    "tsuka": 1600, "tsuba": 900, "saya": 1400, "sword_sling": 700,
}


#权重: мягкие детали (кожа) — список допустимых костей
SKIN_BONES = {
    "skin_head": ["neck", "head", "hair_bun", "chest"],
    "skin_body": ["hips", "spine", "chest", "neck", "head",
                  "shoulder.R", "upperarm.R", "forearm.R", "hand.R",
                  "shoulder.L", "upperarm.L", "forearm.L", "hand.L"],
    "skin_legs.R": ["hips", "thigh.R", "calf.R", "foot.R"],
    "skin_legs.L": ["hips", "thigh.L", "calf.L", "foot.L"],
}

BONE_TAIL = {
    "hand.R": (0.300, 0.075, 0.690), "hand.L": (-0.300, 0.075, 0.690),
    "foot.R": (0.150, 0.150, 0.032), "foot.L": (-0.150, 0.150, 0.032),
    "head": (0.0, -0.010, 1.720), "hair_bun": (0.0, -0.060, 1.800),
    "neck": (0.0, 0.006, 1.502),
    "sword": (-0.178, -0.146, 1.562),
}

DEBUG_HUE = False

PRIORITY_TEX = {"skin_head": 2.7, "hair": 1.15, "skin_body": 0.85, "placket": 1.4,
                "collar": 1.4, "cuffR": 1.4, "cuffL": 1.4, "belt": 1.25, "harness": 1.15,
                "garterR": 1.3, "garterL": 1.3, "tsuba": 1.3, "tsuka": 1.3,
                "skin_legs.R": 0.62, "skin_legs.L": 0.62, "stockingR": 0.85, "stockingL": 0.85,
                "shorts": 0.8, "shirt_body": 0.95, "sleeveR": 0.85, "sleeveL": 0.85,
                "saya": 0.9, "shoeR": 0.9, "shoeL": 0.9}


# ============================================================== геометрия
def stage_geometry(force=False):
    parts = CP.build()
    store = {}
    total_t = 0.0
    for p in parts:
        key = p["name"]
        npz = os.path.join(CACHE, key + ".npz")
        if os.path.exists(npz) and not force:
            z = np.load(npz)
            store[key] = {k: z[k] for k in z.files}
            print(f"[geo] {key:14s} из кэша  v={len(store[key]['v'])} f={len(store[key]['f'])}")
            continue
        t0 = time.time()
        m, tm = S.make_mesh(p["fn"], p["lo"], p["hi"], p["voxel"])
        area = float(tm.area)
        dt = time.time() - t0
        total_t += dt
        m["area"] = np.array([area])
        m["mat"] = np.array([0])
        store[key] = m
        np.savez_compressed(npz, **{k: v for k, v in m.items()})
        print(f"[geo] {key:14s} v={len(m['v']):7d} f={len(m['f']):7d} area={area:.3f}m2 t={dt:.1f}s")
    print(f"[geo] суммарно огридовано за {total_t:.1f}s, треугольников до упрощения: "
          f"{sum(len(s['f']) for s in store.values()):,}")
    return parts, store


def stage_decimate(parts, store):
    out = {}
    for p in parts:
        key = p["name"]
        m = dict(store[key])
        area = float(m["area"][0]) if "area" in m else 0.0
        target = TRI_BUDGET.get(key, 3000)
        if len(m["f"]) > target:
            t0 = time.time()
            m = S.decimate(m, target)
            print(f"[dec] {key:14s} -> f={len(m['f']):6d} ({time.time()-t0:.1f}s)")
        m["area"] = np.array([area])
        out[key] = m
    print(f"[dec] итого треугольников: {sum(len(m['f']) for m in out.values()):,}, "
          f"вершин: {sum(len(m['v']) for m in out.values()):,}")
    return out


# ============================================================== UV
def project_uv(p, m):
    v, n = m["v"], m["n"]
    if p["uv"] == "spherical":
        c = CP.HEAD_C
        ang = np.arctan2(v[:, 0] - c[0], v[:, 1] - c[1])
        # дуга в метрах -> изометрическая проекция (равный масштаб по обеим осям)
        return np.stack([ang * 0.1075, v[:, 2] - p["lo"][2]], 1)
    if p["uv"] == "front":
        return np.stack([-(v[:, 0] - p["lo"][0]), v[:, 2] - p["lo"][2]], 1)
    return S.uv_triplanar(v, n)


def pack_atlas(parts, store, res=3072, density=None):
    """UV-раскладка: ячейки пропорциональны площади детали и её пропорциям.

    Плотность текселей подбирается автоматически под ~84% заполнения атласа.
    """
    raws, areas = {}, {}
    wsum = 0.0
    for p in parts:
        m = store[p["name"]]
        raw = project_uv(p, m)
        raws[p["name"]] = raw
        a = float(m["area"][0]) * PRIORITY_TEX.get(p["name"], 1.0) ** 2
        areas[p["name"]] = a
        wsum += a
    if density is None:
        density = float(np.sqrt(0.84 * res * res / max(wsum, 1e-6)))
    for attempt in range(10):
        need = []
        for p in parts:
            n = p["name"]
            A = areas[n] * density * density
            du, dv = np.ptp(raws[n], axis=0) + 1e-9
            ar = float(du / dv)
            w = int(np.clip(np.ceil(np.sqrt(A * ar) / 8) * 8, 88, int(res * 0.75)))
            h = int(np.clip(np.ceil(np.sqrt(A / ar) / 8) * 8, 88, int(res * 0.75)))
            need.append((n, w, h))
        need.sort(key=lambda x: -x[2])
        shelf_x, shelf_y, shelf_h, max_x = 0, 0, 0, 0
        cells = {}
        ok = True
        for name, w, h in need:
            if shelf_x + w > res:
                shelf_x = 0
                shelf_y += shelf_h
                shelf_h = 0
            if shelf_y + h > res:
                ok = False
                break
            cells[name] = (shelf_x, shelf_y, w, h)
            shelf_x += w
            shelf_h = max(shelf_h, h)
            max_x = max(max_x, shelf_x)
        if ok:
            break
        density *= 0.90
    else:
        raise RuntimeError("не удалось упаковать атлас")
    print(f"[uv] плотность {density:.0f} px/м, атлас {res}²")
    used = shelf_y + shelf_h
    print(f"[uv] заполнение: ширина {max_x}px, высота {used}px из {res}")
    maps = {}
    for p in parts:
        m = store[p["name"]]
        raw = raws[p["name"]]
        x0, y0, w, h = cells[p["name"]]
        u0, v0 = raw.min(0)
        du, dv = np.ptp(raw, axis=0) + 1e-9
        sc = min(w / du, h / dv)
        ox = x0 + (w - du * sc) * 0.5
        oy = y0 + (h - dv * sc) * 0.5
        U = ox + (raw[:, 0] - u0) * sc
        V = oy + (raw[:, 1] - v0) * sc
        m["uv"] = np.stack([U / res, V / res], 1)
        maps[p["name"]] = dict(x0=x0, y0=y0, w=w, h=h, u0=float(u0), v0=float(v0), sc=float(sc),
                               ox=float(ox), oy=float(oy), res=res, _lo=p["lo"])
    return maps


# ============================================================== атрибуты
def noise3(x, y, z, f):
    return (np.sin(x * f) * np.cos(y * f * 1.7) + np.sin((x + y + z) * f * 0.6)) * 0.5 + 0.5


def part_color(p, v, n, idx):
    mt = CP.MATS[p["mat"]]
    base = np.asarray(mt["color"], float)
    c = np.tile(base, (len(v), 1))
    kind = p["mat"]
    if kind == "skin":
        # чуть тёплее в тенях, холоднее на лбу; лёгкая виньетка по высоте
        c *= (0.965 + 0.055 * (n[:, 2] * 0.5 + 0.5))[:, None]
    elif kind == "hair":
        streak = noise3(v[:, 0] * 90 + v[:, 1] * 12, v[:, 2] * 95, v[:, 0] * 30, 1.0)
        root = np.clip((1.560 - v[:, 2]) / 0.16, 0, 1)
        c *= (0.86 + 0.20 * streak)[:, None]
        c *= (1.0 - 0.16 * root)[:, None]
        c += np.array([0.02, 0.02, 0.045]) * (v[:, 2] > 1.68)[:, None]
    elif kind in ("cloth", "cloth2"):
        weave = noise3(v[:, 0], v[:, 1], v[:, 2], 240.0)
        fold = noise3(v[:, 0], v[:, 1], v[:, 2], 26.0)
        c *= (0.90 + 0.22 * weave)[:, None] * (0.88 + 0.24 * fold)[:, None]
    elif kind == "sheer":
        top = np.clip((v[:, 2] - 0.42) / 0.46, 0, 1)
        sheen = 0.5 + 0.5 * np.abs(n[:, 1])
        c *= (0.80 + 0.55 * top)[:, None] * (0.75 + 0.5 * sheen)[:, None]
    elif kind in ("leather", "patent", "lacquer"):
        grain = noise3(v[:, 0], v[:, 1], v[:, 2], 300.0)
        c *= (0.92 + 0.18 * grain)[:, None]
    elif kind == "red":
        band = 0.5 + 0.5 * np.sin(v[:, 2] * 150.0 + v[:, 0] * 60.0)
        c *= (0.78 + 0.40 * band)[:, None]
    return np.clip(c, 0, 1)


def stage_attributes(parts, store, union_fn):
    for p in parts:
        m = store[p["name"]]
        mt = CP.MATS[p["mat"]]
        m["col"] = part_color(p, m["v"], m["n"], None)
        m["rough"] = np.full(len(m["v"]), mt.get("rough", 0.6), float)
        m["metal"] = np.full(len(m["v"]), mt.get("metal", 0.0), float)
    # ---- AO по coarse occupancy
    lo = np.array([-0.45, -0.35, 0.0]); hi = np.array([0.45, 0.35, 1.86])
    vox = 0.0060
    n = np.ceil((hi - lo) / vox).astype(int)
    print(f"[ao] occupancy grid {n[0]}x{n[1]}x{n[2]}")
    occ = np.zeros((n[0], n[1], n[2]), bool)
    xs = lo[0] + np.arange(n[0]) * vox
    ys = lo[1] + np.arange(n[1]) * vox
    zz = lo[2] + np.arange(n[2]) * vox
    t0 = time.time()
    for p in parts:                       # только внутри своего aabb
        a = np.clip(((p["lo"] - lo) / vox - 3).astype(int), 0, n - 1)
        b = np.clip(((p["hi"] - lo) / vox + 4).astype(int), 1, n)
        if not (np.all(b > a)):
            continue
        X, Y, Z = np.meshgrid(xs[a[0]:b[0]], ys[a[1]:b[1]], zz[a[2]:b[2]], indexing="ij")
        d = np.asarray(p["fn"](X, Y, Z), float)
        occ[a[0]:b[0], a[1]:b[1], a[2]:b[2]] |= (d < 0.0)
    print(f"[ao] сетка заполнена за {time.time()-t0:.1f}s, занято {100*occ.mean():.1f}%")
    ocs = np.ascontiguousarray(occ.astype(np.float32))
    for p in parts:
        m = store[p["name"]]
        m["ao"] = bake_ao_grid(m["v"], m["n"], ocs, lo, vox)
        print(f"[ao] {p['name']:14s} ao min={m['ao'].min():.2f} mean={m['ao'].mean():.2f}")


def bake_ao_grid(v, nrm, occ, lo, vox, dirs=None, steps=(0.010, 0.024, 0.048, 0.085)):
    if dirs is None:
        dirs = np.array([[0, 0, 1], [0.75, 0.3, 0.58], [-0.75, 0.3, 0.58], [0.3, 0.9, 0.32],
                         [-0.3, 0.9, 0.32], [0.86, -0.36, 0.36], [-0.86, -0.36, 0.36],
                         [0.28, -0.9, 0.34], [-0.28, -0.9, 0.34], [0.55, 0.55, -0.62],
                         [-0.55, 0.55, -0.62], [0.0, 0.0, -1.0]], float)
        dirs /= np.linalg.norm(dirs, axis=1, keepdims=True)
    n = nrm / (np.linalg.norm(nrm, axis=1, keepdims=True) + 1e-12)
    shape = occ.shape
    acc = np.zeros(len(v), np.float32)
    wsum = 0.0
    for d in dirs:
        hemi = np.clip(n @ d, 0.0, 1.0).astype(np.float32)
        if not hemi.any():
            continue
        wsum += 1.0
        occ_v = np.zeros(len(v), np.float32)
        for t in steps:
            pos = v + d * t
            ix = ((pos[:, 0] - lo[0]) / vox).astype(np.int32)
            iy = ((pos[:, 1] - lo[1]) / vox).astype(np.int32)
            iz = ((pos[:, 2] - lo[2]) / vox).astype(np.int32)
            inside = (ix >= 0) & (iy >= 0) & (iz >= 0) & (ix < shape[0]) & (iy < shape[1]) & (iz < shape[2])
            hit = np.zeros(len(v), bool)
            hit[inside] = occ[ix[inside], iy[inside], iz[inside]] > 0.5
            occ_v = np.maximum(occ_v, hit * np.clip(1.0 - t / 0.09, 0.15, 1.0))
        acc += hemi * occ_v
    acc /= max(wsum, 1e-6)
    ao = np.clip(1.0 - acc, 0.10, 1.0).astype(np.float64)
    return ao


def smooth_vertex(ao, faces, iters=2):
    """Лёгкое лапласово сглаживание атрибута по рёбрам сетки."""
    e = np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]])
    e = np.vstack([e, e[:, ::-1]])
    a = ao.copy()
    for _ in range(iters):
        acc = np.zeros(len(a)); cnt = np.zeros(len(a))
        np.add.at(acc, e[:, 0], a[e[:, 1]])
        np.add.at(cnt, e[:, 0], 1.0)
        nb = acc / np.maximum(cnt, 1)
        a = 0.45 * a + 0.55 * nb
    return a


# ============================================================== риг
def bone_list():
    heads = {n: np.asarray(h, float) for n, _p, h in CP.BONES}
    kids = {n: [] for n in heads}
    for n, par, _h in CP.BONES:
        if par:
            kids[par].append(n)
    fr = {}
    for n, par, h in CP.BONES:
        h = np.asarray(h, float)
        if n in BONE_TAIL:
            t = np.asarray(BONE_TAIL[n], float)
        elif kids[n]:
            t = np.mean([heads[k] for k in kids[n]], axis=0)
        else:
            t = h + np.array((0, 0, -0.05))
        if np.linalg.norm(t - h) < 1e-4:
            t = h + np.array((0, 0, 0.08))
        fr[n] = (h, t, par)
    return fr


def seg_dist(p, a, b):
    ab = b - a
    L2 = float(ab @ ab) + 1e-12
    t = np.clip(((p - a) @ ab) / L2, 0.0, 1.0)
    d = p - (a + ab * t[:, None] if np.ndim(p) == 2 else (a + ab * t))
    return np.linalg.norm(d, axis=1) if np.ndim(p) == 2 else float(np.linalg.norm(d))


def stage_rig(parts, store, max_bones=4, radius=0.26):
    fr = bone_list()
    names = [n for n, _p, _h in CP.BONES]
    for p in parts:
        m = store[p["name"]]
        v = m["v"]
        rigid = p["bone"]
        if rigid:
            i = names.index(rigid)
            m["joint"] = np.tile(np.array([i, 0, 0, 0], np.uint16), (len(v), 1))
            w = np.zeros((len(v), 4)); w[:, 0] = 1.0
            m["weight"] = w
            continue
        allow = [names.index(b) for b in SKIN_BONES[p["name"]]]
        D = np.empty((len(v), len(allow)))
        for j, bi in enumerate(allow):
            a, b, _ = fr[names[bi]]
            D[:, j] = seg_dist(v, a, b)
        D = np.minimum(D, radius)
        W = 1.0 / (D ** 4 + 1e-9)
        keep = D < radius
        W = W * keep
        order = np.argsort(-W, axis=1)[:, :max_bones]
        rows = np.arange(len(v))[:, None]
        wsel = W[rows, order]
        ssum = wsel.sum(1) + 1e-12
        wsel = wsel / ssum[:, None]
        m["joint"] = np.asarray(order, np.uint16)
        m["weight"] = wsel
        hard = (wsel[:, 0] < 0.55).mean()
        print(f"[rig] {p['name']:14s} мягкий: доля вершин с доминантой<55% = {100*hard:.0f}%")


# ============================================================== пёк + живопись
def stage_bake(parts, store, res=3072):
    joined = S.join([store[p["name"]] | {"f": store[p["name"]]["f"]} for p in parts])
    print(f"[bake] вершин {len(joined['v']):,}, треугольников {len(joined['f']):,}")
    out, mask = S.bake_atlas(joined, res=res, channels=("col", "ao", "rough", "metal"), margin=7)
    sq = lambda a: a[..., 0] if a.ndim == 3 and a.shape[-1] == 1 else a
    base = np.clip(out["col"], 0, 1)[..., :3]
    orm = np.stack([sq(out["ao"]), sq(out["rough"]), sq(out["metal"])], 2)
    print(f"[bake] покрытие атласа {100*mask.mean():.0f}%")
    np.save(os.path.join(CACHE, "bake_base_clean.npy"), base.astype(np.float32))
    np.save(os.path.join(CACHE, "bake_orm_clean.npy"), orm.astype(np.float32))
    return joined, base, orm


def uv_px(map_head, u, v):
    m = map_head
    x = m["ox"] + (u - m["u0"]) * m["sc"]
    y = m["oy"] + (v - m["v0"]) * m["sc"]
    return x, m["res"] - y


def head_uv_px(map_head, pts):
    """3D-точки лица -> пиксели атласа (та же проекция, что и для меша головы)."""
    c = CP.HEAD_C
    m = map_head
    out = []
    for (x, y, z) in pts:
        u = np.arctan2(x - c[0], y - c[1]) * 0.1075
        vv = z - m["_lo"][2]
        X = m["ox"] + (u - m["u0"]) * m["sc"]
        Y = m["oy"] + (vv - m["v0"]) * m["sc"]   # glTF: v вниз по изображению
        out.append((X, Y))
    return np.asarray(out, float)


def face_affine(map_head):
    """Атлас-пиксели на метр по осям X/Z в центре лица + позиция центра."""
    m = map_head
    p = head_uv_px(m, [(0.0, 0.1045, 1.5855), (0.010, 0.1045, 1.5855), (0.0, 0.1045, 1.5955)])
    sx = (p[1][0] - p[0][0]) / 0.010
    sy = (p[2][1] - p[0][1]) / 0.010
    return p[0], (sx, sy)


def paste_affine(dst, patch, A):
    """Вставить RGBA-патч по аффинной матрице A (пиксели патча -> пиксели атласа)."""
    from PIL import Image
    pw, ph = patch.size
    corners = np.array([A @ np.array([u, v, 1.0]) for u, v in
                        [(0, 0), (pw, 0), (pw, ph), (0, ph)]])
    x0 = int(np.floor(corners[:, 0].min())); x1 = int(np.ceil(corners[:, 0].max()))
    y0 = int(np.floor(corners[:, 1].min())); y1 = int(np.ceil(corners[:, 1].max()))
    x0, y0 = max(x0, 0), max(y0, 0)
    x1, y1 = min(x1, dst.size[0]), min(y1, dst.size[1])
    if x1 <= x0 or y1 <= y0:
        return
    inv = np.linalg.inv(A)
    out = patch.transform((x1 - x0, y1 - y0), Image.AFFINE,
                          (inv[0, 0], inv[0, 1], inv[0, 2] + inv[0, 0] * x0 + inv[0, 1] * y0,
                           inv[1, 0], inv[1, 1], inv[1, 2] + inv[1, 0] * x0 + inv[1, 1] * y0),
                          resample=Image.BICUBIC)
    dst.alpha_composite(out, (x0, y0))


# ============================================================== лицо
def draw_face(base_arr, map_head):
    """Рисуёт аниме-лицо прямо в атлас (head cell)."""
    from PIL import Image, ImageDraw, ImageFilter
    center, scale = face_affine(map_head)
    S_SUP = 3
    K = float(abs(scale[0])) * S_SUP           # px на метр внутри патча
    PW, PH = int(0.215 * K), int(0.170 * K)
    img = Image.new("RGBA", (PW, PH), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    def P(x, z):                               # метры от центра лица -> px патча (y вниз)
        return (PW / 2 + x * K, PH / 2 - z * K)

    def poly(points, fill=None, outline=None, width=1):
        d.polygon([P(*q) for q in points], fill=fill, outline=outline, width=width)

    def ell(cx, cz, rx, rz, fill=None, outline=None, width=1):
        a = P(cx - rx, cz + rz)
        b = P(cx + rx, cz - rz)
        d.ellipse([a[0], a[1], b[0], b[1]], fill=fill, outline=outline, width=width)

    def arc_poly(cx, cz, rx, rz, a0, a1, fill, width_m=0.0):
        """Полоса между двумя эллиптическими дугами (для ресниц/бровей)."""
        n = 26
        up, lo = [], []
        for i in range(n + 1):
            a = a0 + (a1 - a0) * i / n
            up.append((cx + np.cos(a) * rx, cz + np.sin(a) * rz))
        for i in range(n, -1, -1):
            a = a0 + (a1 - a0) * i / n
            t = width_m if width_m > 0 else 0.0026
            up.append((cx + np.cos(a) * (rx - t), cz + np.sin(a) * (rz - t)))
        poly(up + lo, fill=fill)

    SKIN_W = (246, 244, 241, 255)
    IRIS_T = (44, 60, 76, 255)
    IRIS_B = (128, 168, 192, 255)
    PUP = (16, 22, 30, 255)
    LASH = (21, 22, 28, 255)
    BROW = (150, 156, 168, 255)

    # румянец
    blush = Image.new("RGBA", (PW, PH), (0, 0, 0, 0))
    bd = ImageDraw.Draw(blush)
    for s in (1, -1):
        q1 = P(s * 0.0615 - 0.030, -0.0295 + 0.016)
        q2 = P(s * 0.0615 + 0.030, -0.0295 - 0.016)
        bd.ellipse([q1[0], q1[1], q2[0], q2[1]], fill=(228, 138, 142, 90))
    img.alpha_composite(blush.filter(ImageFilter.GaussianBlur(0.011 * K)))

    EW, EH = 0.0236, 0.0194
    for s in (1, -1):
        ex = s * 0.0370
        ez = 0.0
        # белок: миндалевидный контур
        top = [(ex + EW * np.cos(a) * 1.0, ez + 0.0020 + EH * 0.92 * np.sin(a)) for a in
               np.linspace(0, np.pi, 15)]
        bot = [(ex + EW * np.cos(a), ez - EH * 0.86 * np.abs(np.sin(a)) * 0.78) for a in
               np.linspace(0, -np.pi, 15)]
        outline = [(ex - EW * 1.02, ez + 0.0016)] + top + [(ex + EW * 1.10, ez + 0.0030)] + bot
        poly(outline, fill=SKIN_W)
        # радужка (градиент из трёх слоёв)
        ell(ex + 0.0006 * s, ez - 0.0010, 0.0162, 0.0168, fill=(150, 182, 202, 255))
        ell(ex + 0.0006 * s, ez + 0.0016, 0.0156, 0.0138, fill=(96, 128, 152, 255))
        ell(ex + 0.0006 * s, ez + 0.0056, 0.0142, 0.0084, fill=IRIS_T)
        ell(ex + 0.0006 * s, ez - 0.0012, 0.0072, 0.0080, fill=PUP)
        # блики
        ell(ex - 0.0070 * s, ez + 0.0076, 0.0048, 0.0042, fill=(255, 255, 255, 235))
        ell(ex + 0.0068 * s, ez - 0.0074, 0.0028, 0.0026, fill=(255, 255, 255, 160))
        # верхняя ресница: толстая дуга с «крылом»
        lash = []
        for i, a in enumerate(np.linspace(np.pi * 0.02, np.pi * 0.98, 22)):
            t = 0.0042 + 0.0034 * (i / 21) ** 1.6 if s > 0 else 0.0042 + 0.0034 * (1 - i / 21) ** 1.6
            lash.append((ex + EW * np.cos(a), ez + 0.0020 + EH * 0.95 * np.sin(a) + t * 0.55))
        for i, a in enumerate(np.linspace(np.pi * 0.98, np.pi * 0.02, 22)):
            t = 0.0042 + 0.0034 * (i / 21) ** 1.6 if s > 0 else 0.0034 + 0.0030 * (i / 21) ** 1.6
            lash.append((ex + (EW - t) * np.cos(a), ez + 0.0020 + (EH * 0.95 - t) * np.sin(a)))
        poly(lash, fill=LASH)
        # «крыло» ресницы снаружи
        wing = [(ex + s * EW * 0.98, ez + 0.0075), (ex + s * EW * 1.34, ez + 0.0135),
                (ex + s * EW * 1.30, ez + 0.0035), (ex + s * EW * 1.00, ez + 0.0005)]
        poly(wing, fill=LASH)
        # нижняя ресница — тонкая линия
        lp = [(ex - EW * 0.86, ez - EH * 0.80)] + \
             [(ex + EW * np.cos(a), ez - EH * 0.86 * np.abs(np.sin(a)) * 0.80 - 0.0012)
              for a in np.linspace(0, -np.pi, 16)]
        d.line([P(*q) for q in lp], fill=(40, 42, 50, 190), width=max(2, int(0.0013 * K)))
        # складка века
        cp = [(ex - EW * 0.95, ez + 0.0175)] + \
             [(ex + EW * np.cos(a), ez + 0.0190 + 0.0075 * np.sin(a)) for a in np.linspace(np.pi, 0, 14)]
        d.line([P(*q) for q in cp], fill=(158, 128, 126, 120), width=max(2, int(0.0012 * K)))
        # бровь
        brow = [(ex - EW * 1.05, ez + 0.0325)] + \
               [(ex + s * 0.004 + t * 0.0215 * np.cos(a) * s if False else
                 ex + np.linspace(-1.05, 1.05, 14)[i] * EW, 0.0)
                for i, a in enumerate(np.linspace(0, 0, 14))]
        bx = np.linspace(-1.02, 1.10, 16) * EW
        bz = ez + 0.0330 + 0.0050 * np.cos(np.linspace(-1.2, 1.2, 16)) ** 2 + \
            (0.0035 if s < 0 else 0.0) - 0.0040 * (bx / EW)
        b1 = [(ex + b, z) for b, z in zip(bx, bz)]
        b2 = [(ex + b, z - 0.0034 - 0.0016 * (1 - abs(b / EW))) for b, z in zip(bx[::-1], bz[::-1])]
        poly(b1 + b2, fill=BROW)

    # нос: мягкая тень
    poly([(0.0, -0.0250), (0.0038, -0.0340), (-0.0038, -0.0345)], fill=(180, 146, 140, 90))
    # губы
    mouth = Image.new("RGBA", (PW, PH), (0, 0, 0, 0))
    md = ImageDraw.Draw(mouth)
    mz = -0.0440
    pts = [(x * 0.0136, mz + 0.0022 * np.sin(np.pi * (x + 1) / 2) - abs(x) * 0.0012)
           for x in np.linspace(-1, 1, 18)]
    md.line([P(*q) for q in pts], fill=(140, 66, 72, 235), width=max(3, int(0.0022 * K)))
    liplo = [(x * 0.0104, mz - 0.0018 - 0.0046 * np.sqrt(np.maximum(1 - (x / 0.95) ** 2, 0)))
             for x in np.linspace(-1, 1, 16)]
    md.polygon([P(*q) for q in pts + liplo[::-1]], fill=(196, 104, 108, 105))
    img.alpha_composite(mouth)

    patch = img.resize((PW // S_SUP, PH // S_SUP), Image.LANCZOS)
    pw, ph = patch.size
    sx, sy = float(scale[0]), float(scale[1])
    ppx = float(scale[0]) * S_SUP / S_SUP          # патч-пикселей на метр после ресайза
    fx, fy = sx / ppx, sy / ppx
    A = np.array([[fx, 0.0, center[0] - pw * 0.5 * fx],
                  [0.0, -fy, center[1] + ph * 0.5 * fy],
                  [0.0, 0.0, 1.0]])
    paste_affine(base_arr, patch, A)
    return base_arr


# ============================================================== GLB
def stage_glb(joined, maps, path, res=3072):
    import io
    from PIL import Image

    names = [n for n, _p, _h in CP.BONES]
    b = S.GLBBuilder()
    acc_pos = b.accessor(joined["v"].astype(np.float32), np.float32, S.COMP["FLOAT"],
                        S.ARRAY_BUFFER, compute_minmax=True)
    acc_nrm = b.accessor(joined["n"].astype(np.float32), np.float32, S.COMP["FLOAT"], S.ARRAY_BUFFER)
    acc_uv = b.accessor(joined["uv"].astype(np.float32), np.float32, S.COMP["FLOAT"], S.ARRAY_BUFFER)
    acc_j = b.accessor(joined["joint"].astype(np.uint16), np.uint16, S.COMP["USHORT"],
                       S.ARRAY_BUFFER)
    acc_w = b.accessor(joined["weight"].astype(np.float32), np.float32, S.COMP["FLOAT"], S.ARRAY_BUFFER)
    f = joined["f"].astype(np.uint32)
    acc_i = b.accessor(f, np.uint32, S.COMP["UINT"], S.ELEMENT_ARRAY_BUFFER)

    # текстуры
    base_img, orm_img = maps["_base_png"], maps["_orm_png"]
    im_base = b.add_image_png(base_img)
    im_orm = b.add_image_png(orm_img)
    tex_base = b.add_texture(im_base)
    tex_orm = b.add_texture(im_orm)
    material = {
        "name": "agent_atlas",
        "pbrMetallicRoughness": {
            "baseColorTexture": {"index": tex_base, "texCoord": 0},
            "metallicRoughnessTexture": {"index": tex_orm, "texCoord": 0},
            "roughnessFactor": 1.0, "metallicFactor": 1.0,
        },
        "occlusionTexture": {"index": tex_orm, "texCoord": 0, "strength": 1.0},
        "doubleSided": False,
    }
    b.materials.append(material)

    # узлы скелета
    fr = bone_list()
    node_of = {}
    root_index = len(b.nodes)
    b.nodes.append({"name": "Armature", "children": []})
    for n, par, _h in CP.BONES:
        node_of[n] = len(b.nodes)
        head, _tail, _ = fr[n]
        local = head
        if par:
            local = head - fr[par][0]
        b.nodes.append({"name": n, "translation": [float(x) for x in local]})
        if par is None:
            b.nodes[root_index]["children"].append(node_of[n])
        else:
            b.nodes[node_of[par]].setdefault("children", []).append(node_of[n])

    bind = []
    for n, _p, _h in CP.BONES:
        bind.append(S._mat_inv_rigid(S._mat_from_t(fr[n][0])))
    inv_view = b._add_view(np.asarray(bind, np.float32).tobytes(), align=4)
    b.accessors.append({"bufferView": inv_view, "componentType": S.COMP["FLOAT"],
                        "count": len(CP.BONES), "type": "MAT4"})
    acc_bind_i = len(b.accessors) - 1

    mesh_node = len(b.nodes)
    b.meshes.append({"name": "katana_agent",
                     "primitives": [{"attributes": {"POSITION": acc_pos, "NORMAL": acc_nrm,
                                                    "TEXCOORD_0": acc_uv, "JOINTS_0": acc_j,
                                                    "WEIGHTS_0": acc_w},
                                     "indices": acc_i, "material": 0}]})
    b.nodes.append({"name": "katana_agentMesh", "mesh": 0})
    b.skins.append({"name": "rig", "joints": [node_of[n] for n in names],
                    "skeleton": node_of["hips"], "inverseBindMatrices": acc_bind_i})
    b.meshes[0]["primitives"][0]["mode"] = 4
    b.nodes[mesh_node]["skin"] = 0

    # конвертация Z-up -> glTF (Y-up)
    qrot = [-0.7071067811865476, 0.0, 0.0, 0.7071067811865476]
    conv = len(b.nodes)
    b.nodes.append({"name": "KatanaAgent", "rotation": qrot, "children": [root_index, mesh_node]})
    scene = [conv]

    # -------- анимации
    def quat(axis, ang):
        return S.quat_from_axis_angle(axis, ang)

    def add_anim(aname, channels, dur=3.2, nkeys=17):
        times = np.linspace(0, dur, nkeys).astype(np.float32)
        acc_t = b.accessor(times, np.float32, S.COMP["FLOAT"])
        b.accessors[-1]["min"] = [float(times.min())]
        b.accessors[-1]["max"] = [float(times.max())]
        gltf_ch, samplers = [], []
        for (bone, kind, fn) in channels:
            vals = []
            for k in range(nkeys):
                t = times[k] / dur
                vals.append(fn(t))
            arr = np.asarray(vals, np.float32)
            acc_v = b.accessor(arr, np.float32, S.COMP["FLOAT"])
            samplers.append({"input": acc_t, "output": acc_v,
                             "interpolation": "LINEAR"})
            gltf_ch.append({"target": {"node": node_of[bone], "path": kind}, "sampler": len(samplers) - 1})
        b.animations.append({"name": aname, "channels": gltf_ch, "samplers": samplers})

    def idle_bob(t):
        return [0.0, 0.0, 0.955 + 0.0060 * np.sin(2 * np.pi * t)]

    add_anim("Idle", [
        ("hips", "translation", idle_bob),
        ("chest", "rotation", lambda t: quat((1, 0, 0), 0.022 * np.sin(2 * np.pi * t))),
        ("spine", "rotation", lambda t: quat((1, 0, 0), 0.014 * np.sin(2 * np.pi * t + 0.7))),
        ("head", "rotation", lambda t: quat((0, 1, 0), 0.075 * np.sin(2 * np.pi * t * 0.5 + 0.3))),
        ("upperarm.R", "rotation", lambda t: quat((0, 1, 0), -0.035 + 0.030 * np.sin(2 * np.pi * t))),
        ("upperarm.L", "rotation", lambda t: quat((0, -1, 0), -0.035 + 0.030 * np.sin(2 * np.pi * t + 0.35))),
        ("forearm.R", "rotation", lambda t: quat((1, 0, 0), 0.10 + 0.04 * np.sin(2 * np.pi * t + 1.0))),
        ("forearm.L", "rotation", lambda t: quat((1, 0, 0), 0.10 + 0.04 * np.sin(2 * np.pi * t + 1.4))),
        ("hair_bun", "rotation", lambda t: quat((1, 0, 0), 0.030 * np.sin(2 * np.pi * t + 1.6))),
    ], dur=3.6, nkeys=25)

    def wave_up(t):
        a = np.clip(t / 0.28, 0, 1)
        b2 = np.clip((t - 0.75) / 0.28, 0, 1)
        return quat((0, 1, 0), -np.deg2rad(78) * a * (1 - b2))

    add_anim("Wave", [
        ("upperarm.R", "rotation", wave_up),
        ("forearm.R", "rotation", lambda t: quat((1, 0, 0), np.deg2rad(96 + 22 * np.sin(2 * np.pi * 3 * t) *
                                                                      np.clip((t - 0.28) / 0.15, 0, 1) *
                                                                      np.clip((0.75 - t) / 0.15, 0, 1)))),
        ("hand.R", "rotation", lambda t: quat((0, 1, 0), np.deg2rad(16 * np.sin(2 * np.pi * 3 * t)))),
        ("hips", "translation", lambda t: [0.0, 0.0, 0.955 + 0.004 * np.sin(2 * np.pi * t)]),
        ("head", "rotation", lambda t: quat((0, 0, 1), np.deg2rad(-4) * np.clip(t / 0.3, 0, 1))),
    ], dur=1.9, nkeys=40)

    gltf_bin = b.finalize(scene, name="KatanaAgent")
    with open(path, "wb") as fh:
        fh.write(gltf_bin)
    return len(gltf_bin), b


# ============================================================== превью
def stage_preview(joined, base_f, orm_f, out_dir, views=None):
    base8 = (np.clip(base_f, 0, 1) * 255).astype(np.uint8)
    orm8 = (np.clip(orm_f, 0, 1) * 255).astype(np.uint8)
    tex = {"baseColor": base8.astype(np.float32) / 255.0, "orm": orm8.astype(np.float32) / 255.0}
    if views is None:
        views = [("front", (0.0, 4.45, 1.06)), ("three-quarter", (2.75, 3.55, 1.18)),
                 ("side", (4.45, 0.06, 1.02)), ("back", (0.10, -4.45, 1.12)),
                 ("head", (0.0, 1.16, 1.585))]
    tiles = []
    for nm, eye in views:
        t0 = time.time()
        tgt = (0, 0.012, 1.572) if nm == "head" else (0, 0, 0.90)
        w, hh = (700, 700) if nm == "head" else (700, 880)
        fv = 19.0 if nm == "head" else 30.0
        img = S.render_preview(joined, tex, width=w, height=hh, eye=eye,
                               target=tgt, bg=(48, 54, 68), fov=fv, exposure=1.0)
        tiles.append(img)
        S.save_png(img, os.path.join(out_dir, f"preview_{nm}.png"), flip=False)
        print(f"[prev] {nm:15s} {time.time()-t0:.1f}s")
    sheet = np.concatenate([t if t.shape[0] == tiles[0].shape[0] else __import__("numpy").pad(t, ((0, tiles[0].shape[0]-t.shape[0]), (0, 0), (0, 0))) for t in tiles[:4]], axis=1)
    S.save_png(sheet, os.path.join(out_dir, "preview_turnaround.png"), flip=False)
    return sheet


# ============================================================== main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--stage", default="all", choices=["all", "geo", "prev", "sketch", "face"])
    ap.add_argument("--res", type=int, default=3072)
    ap.add_argument("--force", action="store_true")
    a = ap.parse_args()

    t_all = time.time()
    parts, store = stage_geometry(force=a.force and a.stage == "all")
    if a.stage == "geo":
        return
    if a.stage == "sketch":
        store = stage_decimate(parts, store)
        order = {p["name"]: i for i, p in enumerate(parts)}
        vb, ob = [], []
        for p in parts:
            m = store[p["name"]]
            c = np.asarray(CP.MATS[p["mat"]]["color"], float)
            m["uv"] = np.tile([(order[p["name"]] + 0.5) / len(parts), 0.5], (len(m["v"]), 1))
            m["rough"] = np.full(len(m["v"]), p["mat"] and CP.MATS[p["mat"]].get("rough", 0.6))
            m["metal"] = np.full(len(m["v"]), CP.MATS[p["mat"]].get("metal", 0.0))
        jn = S.join([store[p["name"]] for p in parts])
        n = len(parts)
        lut = np.zeros((1, n, 3), np.float32)
        lut2 = np.zeros((1, n, 3), np.float32)
        import colorsys as _cs
        for p in parts:
            mt = CP.MATS[p["mat"]]
            k = order[p["name"]]
            if DEBUG_HUE:
                hue = (k * 0.6180339887) % 1.0
                lut[0, k] = np.array(_cs.hsv_to_rgb(float(hue), 0.70, 0.96), float)
            else:
                lut[0, k] = mt["color"]
            lut2[0, k] = (1.0, mt.get("rough", 0.6), mt.get("metal", 0.0))

        for nm, eye in (("sketch_front", (0.0, 4.15, 1.05)), ("sketch_side", (4.15, 0.0, 1.05)),
                        ("sketch_back", (0.0, -4.15, 1.05)),
                        ("sketch_34", (2.55, 3.30, 1.15))):
            img = S.render_preview(jn, {"baseColor": lut, "orm": lut2}, width=520, height=820,
                                   eye=eye, target=(0, 0, 0.90), fov=24.0)
            S.save_png(img, os.path.join(ROOT, "previews", f"{nm}.png"), flip=False)
        for nm, eye in (("sketch_head_f", (0.00, 1.16, 1.585)), ("sketch_head_34", (0.82, 0.84, 1.600)),
                        ("sketch_head_s", (1.16, 0.02, 1.585))):
            img = S.render_preview(jn, {"baseColor": lut, "orm": lut2}, width=560, height=560,
                                   eye=eye, target=(0, 0.012, 1.572), fov=19.0)
            S.save_png(img, os.path.join(ROOT, "previews", f"{nm}.png"), flip=False)
        print("[sketch] готово")
        return
    if a.stage == "face":
        store = stage_decimate(parts, store)
        maps = pack_atlas(parts, store, res=a.res)
        from PIL import Image as _I
        base = np.load(os.path.join(CACHE, "bake_base_clean.npy"))
        orm_f = np.load(os.path.join(CACHE, "bake_orm_clean.npy"))
        img0 = _I.fromarray((np.clip(base, 0, 1) * 255).astype(np.uint8), "RGB").convert("RGBA")
        draw_face(img0, maps["skin_head"])
        base_f = np.asarray(img0.convert("RGB"), np.float32) / 255.0
        buf = io.BytesIO(); img0.convert("RGB").save(buf, "PNG", optimize=True); base_png = buf.getvalue()
        buf2 = io.BytesIO()
        _I.fromarray((np.clip(orm_f, 0, 1) * 255).astype(np.uint8), "RGB").save(buf2, "PNG", optimize=True)
        orm_png = buf2.getvalue()
        with open(os.path.join(OUT, "katana-agent_basecolor.png"), "wb") as fh:
            fh.write(base_png)
        with open(os.path.join(OUT, "katana-agent_orm.png"), "wb") as fh:
            fh.write(orm_png)
        stage_rig(parts, store)
        joined = S.join([store[p["name"]] for p in parts])
        maps["_base_png"], maps["_orm_png"] = base_png, orm_png
        size, _b = stage_glb(joined, maps, os.path.join(OUT, "katana-agent.glb"), res=a.res)
        print(f"[face] glb {size/1e6:.2f} MB")
        stage_preview(joined, base_f, orm_f, os.path.join(ROOT, "previews"),
                      views=[("front", (0.0, 4.45, 1.06)), ("head", (0.0, 1.16, 1.585))])
        return
    if a.stage == "prev":
        store = stage_decimate(parts, store)
        pack_atlas(parts, store, res=a.res)
        joined = S.join([store[p["name"]] for p in parts])
        from PIL import Image as _I
        base_f = np.asarray(_I.open(os.path.join(OUT, "katana-agent_basecolor.png")).convert("RGB"), np.float32) / 255.0
        orm_f = np.asarray(_I.open(os.path.join(OUT, "katana-agent_orm.png")).convert("RGB"), np.float32) / 255.0
        stage_preview(joined, base_f, orm_f, os.path.join(ROOT, "previews"))
        return
    store = stage_decimate(parts, store)
    maps = pack_atlas(parts, store, res=a.res)
    union_fn = S.su(*[p["fn"] for p in parts], k=0.0)
    stage_attributes(parts, store, union_fn)
    for p in parts:
        store[p["name"]]["ao"] = smooth_vertex(store[p["name"]]["ao"], store[p["name"]]["f"], 3)
    joined, base, orm = stage_bake(parts, store, res=a.res)

    from PIL import Image
    base_img = Image.fromarray((np.clip(base, 0, 1) * 255).astype(np.uint8), "RGB").convert("RGBA")
    draw_face(base_img, maps["skin_head"])
    base_f = np.asarray(base_img.convert("RGB"), np.float32) / 255.0
    orm_f = np.clip(orm, 0, 1)

    buf = io.BytesIO()
    base_img.convert("RGB").save(buf, "PNG", optimize=True)
    base_png = buf.getvalue()
    buf2 = io.BytesIO()
    Image.fromarray((orm_f * 255).astype(np.uint8), "RGB").save(buf2, "PNG", optimize=True)
    orm_png = buf2.getvalue()
    print(f"[tex] baseColor {len(base_png)/1e6:.2f}MB, ORM {len(orm_png)/1e6:.2f}MB")
    with open(os.path.join(OUT, "katana-agent_basecolor.png"), "wb") as fh:
        fh.write(base_png)
    with open(os.path.join(OUT, "katana-agent_orm.png"), "wb") as fh:
        fh.write(orm_png)
    np.save(os.path.join(CACHE, "face_maps.npy"),
            np.array([1.0], dtype=object), allow_pickle=True)


    stage_rig(parts, store)
    joined = S.join([store[p["name"]] for p in parts])
    maps["_base_png"], maps["_orm_png"] = base_png, orm_png
    size, _b = stage_glb(joined, maps, os.path.join(OUT, "katana-agent.glb"), res=a.res)
    print(f"[glb] {size/1e6:.2f} MB, tris={len(joined['f']):,}, verts={len(joined['v']):,}")

    stage_preview(joined, base_f, orm_f, os.path.join(ROOT, "previews"))
    with open(os.path.join(ROOT, ".cache_build", "uv_maps.json"), "w") as fh:
        json.dump({k: {kk: (vv.tolist() if isinstance(vv, np.ndarray) else vv)
                       for kk, vv in v.items()} for k, v in maps.items()
                   if not k.startswith("_")}, fh, indent=1, default=float)
    print(f"[done] {time.time()-t_all:.1f}s")


import io   # noqa: E402

if __name__ == "__main__":
    main()
