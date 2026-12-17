"""sdfkit — минимальный тулкит процедурного скульптинга и запекания.

Всё на numpy: SDF-примитивы, Marching Cubes, UV-раскладка в атлас,
бейк текстур (vertex attributes -> texture), программный растеризатор
для превью и ручной сборщик GLB со скиннингом и анимациями.

Система координат: правая, Z вверх, метры, персонаж смотрит на +Y.
"""

from __future__ import annotations

import json
import struct
import numpy as np

# ----------------------------------------------------------------------------
# SDF-примитивы. Каждая функция принимает (x, y, z) — массивы одинаковой формы
# и возвращает массив расстояний (отрицательное внутри).
# ----------------------------------------------------------------------------


def sphere(x, y, z, c, r):
    return np.sqrt((x - c[0]) ** 2 + (y - c[1]) ** 2 + (z - c[2]) ** 2) - r


def ellipsoid(x, y, z, c, b):
    px = (x - c[0]) / b[0]
    py = (y - c[1]) / b[1]
    pz = (z - c[2]) / b[2]
    return (np.sqrt(px * px + py * py + pz * pz) - 1.0) * min(b)


def capsule(x, y, z, a, b, r):
    ax, ay, az = a
    bx, by, bz = b
    pax, pay, paz = x - ax, y - ay, z - az
    bax, bay, baz = bx - ax, by - ay, bz - az
    h2 = bax * bax + bay * bay + baz * baz
    if h2 <= 1e-12:
        return np.sqrt(pax * pax + pay * pay + paz * paz) - r
    t = (pax * bax + pay * bay + paz * baz) / h2
    t = np.clip(t, 0.0, 1.0)
    dx = pax - bax * t
    dy = pay - bay * t
    dz = paz - baz * t
    return np.sqrt(dx * dx + dy * dy + dz * dz) - r


def seg(x, y, z, a, b):
    """Расстояние до отрезка (нулевой толщины)."""
    return capsule(x, y, z, a, b, 0.0)


def roundbox(x, y, z, c, h, r=0.0):
    dx = np.abs(x - c[0]) - h[0] + r
    dy = np.abs(y - c[1]) - h[1] + r
    dz = np.abs(z - c[2]) - h[2] + r
    ax = np.maximum(dx, 0.0)
    ay = np.maximum(dy, 0.0)
    az = np.maximum(dz, 0.0)
    outer = np.sqrt(ax * ax + ay * ay + az * az)
    inner = np.minimum(np.maximum(np.maximum(dx, dy), dz), 0.0)
    return outer + inner - r


def superell(x, y, z, c, b, n=4.0):
    px = np.abs((x - c[0]) / b[0])
    py = np.abs((y - c[1]) / b[1])
    pz = np.abs((z - c[2]) / b[2])
    return (np.power(px**n + py**n + pz**n, 1.0 / n) - 1.0) * min(b)


def cyl(x, y, z, a, b, r, cap=True):
    """Цилиндр вдоль отрезка a->b."""
    ax, ay, az = a
    bx, by, bz = b
    bax, bay, baz = bx - ax, by - ay, bz - az
    h2 = bax * bax + bay * bay + baz * baz
    h = np.sqrt(h2) if h2 > 1e-12 else 1.0
    pax, pay, paz = x - ax, y - ay, z - az
    t = (pax * bax + pay * bay + paz * baz) / (h2 + 1e-12)
    rad = np.sqrt((pax - bax * t) ** 2 + (pay - bay * t) ** 2 + (paz - baz * t) ** 2)
    side = rad - r
    if not cap:
        return side
    axial = (np.abs(t - 0.5) * 2.0 - 0.5) * h
    return np.maximum(axial, side)


def frustum(x, y, z, a, b, r1, r2):
    """Усечённый конус вдоль отрезка a->b."""
    ax, ay, az = a
    bx, by, bz = b
    bax, bay, baz = bx - ax, by - ay, bz - az
    h2 = bax * bax + bay * bay + baz * baz
    h = np.sqrt(h2) if h2 > 1e-12 else 1.0
    pax, pay, paz = x - ax, y - ay, z - az
    t = np.clip((pax * bax + pay * bay + paz * baz) / (h2 + 1e-12), 0.0, 1.0)
    rad = np.sqrt((pax - bax * t) ** 2 + (pay - bay * t) ** 2 + (paz - baz * t) ** 2)
    rl = r1 + (r2 - r1) * t
    # наклон стенки учитываем через проекцию на нормаль образующей
    dr = (r2 - r1) / h
    return (rad - rl) / np.sqrt(1.0 + dr * dr)


def torus(x, y, z, c, R, r, axis="z"):
    cx, cy, cz = c
    if axis == "z":
        dx, dy, dz = x - cx, y - cy, z - cz
        q1 = np.sqrt(dx * dx + dy * dy) - R
        return np.sqrt(q1 * q1 + dz * dz) - r
    if axis == "y":
        dx, dy, dz = x - cx, y - cy, z - cz
        q1 = np.sqrt(dx * dx + dz * dz) - R
        return np.sqrt(q1 * q1 + dy * dy) - r
    dx, dy, dz = x - cx, y - cy, z - cz
    q1 = np.sqrt(dy * dy + dz * dz) - R
    return np.sqrt(q1 * q1 + dx * dx) - r


def halfspace(x, y, z, n, d):
    """Полупространство: n·p + d > 0 внутри (n единичный)."""
    return -(x * n[0] + y * n[1] + z * n[2] + d)


# ----------------------------------------------------------------------------
# Операции
# ----------------------------------------------------------------------------


def freeze(f, _seen=None):
    """Копия SDF-функции с независимым состоянием свободных переменных.

    Лямбды, созданные в цикле (правая/левая сторона тела), при отложенном
    вычислении иначе видят значения последней итерации. Клетки создаются
    заранее и заполняются по месту — так переживаются циклы в замыканиях.
    """
    import types as _t
    if _seen is None:
        _seen = {}
    if isinstance(f, _t.FunctionType):
        hit = _seen.get(id(f))
        if hit is not None:
            return hit
        free = f.__code__.co_freevars
        cells = tuple(_t.CellType(None) for _ in free)
        new_f = _t.FunctionType(f.__code__, f.__globals__, f.__name__, None, cells)
        _seen[id(f)] = new_f
        if f.__defaults__:
            new_f.__defaults__ = tuple(freeze(d, _seen) for d in f.__defaults__)
        if f.__closure__:
            for cell, src in zip(cells, f.__closure__):
                cell.cell_contents = freeze(src.cell_contents, _seen)
        return new_f
    if isinstance(f, (tuple, list)):
        hit = _seen.get(id(f))
        if hit is not None:
            return hit
        out = []
        _seen[id(f)] = out
        for x in f:
            out.append(freeze(x, _seen))
        return tuple(out) if isinstance(f, tuple) else out
    return f


def _ev(f, x, y, z):
    return f(x, y, z) if callable(f) else np.asarray(f)


def _combinator(op):
    """Сделать из числовой операции операцию над SDF-функциями."""
    def wrapped(*args):
        if any(callable(a) for a in args):
            return lambda x, y, z: wrapped(*[_ev(a, x, y, z) for a in args])
        return op(*args)
    return wrapped


union = _combinator(lambda *ds: np.minimum.reduce(np.asarray([np.asarray(d, float) for d in ds])))
intersect = _combinator(lambda *ds: np.maximum.reduce(np.asarray([np.asarray(d, float) for d in ds])))
subtract = _combinator(lambda a, b: np.maximum(a, -b))


def smin(a, b, k):
    if callable(a) or callable(b):
        return lambda x, y, z: smin(_ev(a, x, y, z), _ev(b, x, y, z), k)
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0.0, 1.0)
    return b * (1.0 - h) + a * h - k * h * (1.0 - h)


def smax(a, b, k):
    if callable(a) or callable(b):
        return lambda x, y, z: -smin(-_ev(a, x, y, z), -_ev(b, x, y, z), k)
    return -smin(-a, -b, k)


def smax(a, b, k):
    return -smin(-a, -b, k)


def su(*shapes, k=0.0):
    """Объединение SDF: принимает и функции, и готовые поля. k>0 — гладкое."""
    if any(callable(s_) for s_ in shapes):
        def f(x, y, z, _sh=shapes, _k=k):
            return su(*[_ev(g, x, y, z) for g in _sh], k=_k)
        return f
    ds = [np.asarray(d, float) for d in shapes]
    if len(ds) == 1:
        return ds[0]
    if k <= 0:
        return union(*ds)
    h = ds[0]
    for d in ds[1:]:
        kk = np.full_like(h, k) if np.isscalar(k) else k
        h = smin(h, d, kk)
    return h


# ----------------------------------------------------------------------------
# Трансформации: применяем обратную матрицу к точкам выборки.
# ----------------------------------------------------------------------------


def _mat_inv_rigid(m):
    r = m[:3, :3]
    t = m[:3, 3]
    rt = r.T
    out = np.eye(4)
    out[:3, :3] = rt
    out[:3, 3] = -rt @ t
    return out


def xform(fn, m):
    """Обложить SDF трансформацией m (4x4, точка -> мир)."""
    mi = _mat_inv_rigid(np.asarray(m, dtype=np.float64))

    def f(x, y, z):
        sx = mi[0, 0] * x + mi[0, 1] * y + mi[0, 2] * z + mi[0, 3]
        sy = mi[1, 0] * x + mi[1, 1] * y + mi[1, 2] * z + mi[1, 3]
        sz = mi[2, 0] * x + mi[2, 1] * y + mi[2, 2] * z + mi[2, 3]
        return f_(sx, sy, sz)

    f_ = fn
    return f


def rot_x(a):
    c, s = np.cos(a), np.sin(a)
    return np.array([[1, 0, 0, 0], [0, c, -s, 0], [0, s, c, 0], [0, 0, 0, 1]], float)


def rot_y(a):
    c, s = np.cos(a), np.sin(a)
    return np.array([[c, 0, s, 0], [0, 1, 0, 0], [-s, 0, c, 0], [0, 0, 0, 1]], float)


def rot_z(a):
    c, s = np.cos(a), np.sin(a)
    return np.array([[c, -s, 0, 0], [s, c, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]], float)


def trans(*t):
    m = np.eye(4)
    m[:3, 3] = t
    return m


def scale(*s):
    m = np.eye(4)
    m[0, 0], m[1, 1], m[2, 2] = s
    return m


def trs(*args):
    m = np.eye(4)
    for a in args:
        m = m @ a
    return m


# ----------------------------------------------------------------------------
# Огрид + Marching Cubes
# ----------------------------------------------------------------------------

MAX_VOXELS = 26_000_000


def bounds_of(shapes, pad=0.02):
    """Оценка aabb по списку (fn, aabb) пар."""
    lo = np.full(3, np.inf)
    hi = np.full(3, -np.inf)
    for s in shapes:
        b = s
        lo = np.minimum(lo, np.asarray(b[0], float))
        hi = np.maximum(hi, np.asarray(b[1], float))
    return lo - pad, hi + pad


def march(fn, lo, hi, voxel, max_voxels=MAX_VOXELS):
    """Тетраизация поля расстояний. Возвращает verts, faces, normals."""
    from skimage.measure import marching_cubes

    lo = np.asarray(lo, float)
    hi = np.asarray(hi, float)
    n = np.ceil((hi - lo) / voxel).astype(int) + 1
    total = int(n[0]) * int(n[1]) * int(n[2])
    if total > max_voxels:  # деградируем по разрешению
        f = (max_voxels / total) ** (1.0 / 3.0)
        voxel = float(voxel / f)
        n = np.ceil((hi - lo) / voxel).astype(int) + 1
    nx, ny, nz = int(n[0]), int(n[1]), int(n[2])
    xs = lo[0] + np.arange(nx) * voxel
    ys = lo[1] + np.arange(ny) * voxel
    zs = lo[2] + np.arange(nz) * voxel
    field = np.empty((nz, ny, nx), dtype=np.float32)
    yy, xx = np.meshgrid(ys, xs, indexing="ij")          # (ny, nx)
    for iz in range(nz):
        d = fn(xx, yy, np.float64(zs[iz]))
        field[iz] = d.astype(np.float32)
    verts, faces, normals, _ = marching_cubes(field, level=0.0, spacing=(voxel, voxel, voxel))
    w = verts[:, ::-1].astype(np.float64) + lo            # (i,j,k) -> (z,y,x)
    wn = normals[:, ::-1].astype(np.float64)
    return w, faces, wn


# ----------------------------------------------------------------------------
# Меши + атрибуты
# ----------------------------------------------------------------------------
def make_mesh(fn, lo, hi, voxel, *, attrs=None, check=True):
    """SDF -> меш. attrs: dict имя -> callable(v, n) -> (m,) или (m,k)."""
    import trimesh

    v, f, n = march(fn, lo, hi, voxel)
    if len(f) == 0:
        raise RuntimeError("пустой меш — проверьте границы")
    m = trimesh.Trimesh(vertices=v, faces=f, vertex_normals=n, process=False)
    if check:
        try:
            if m.volume < 0:
                m.invert()
                n = -n
                m.vertex_normals = None
        except Exception:
            pass
    out = {"v": np.asarray(m.vertices, np.float64), "f": np.asarray(m.faces, np.int32),
           "n": np.asarray(m.vertex_normals, np.float64)}
    if attrs:
        for k, g in attrs.items():
            out[k] = np.asarray(g(out["v"], out["n"]), dtype=np.float64)
    return out, m


def join(parts):
    """Склейка dict-мешей со смещением атрибутов."""
    keys = ["v", "f", "n", "uv", "col", "ao", "rough", "metal", "joint", "weight"]
    acc = {k: [] for k in keys}
    off = 0
    for p in parts:
        acc["v"].append(p["v"])
        acc["n"].append(p["n"])
        acc["f"].append(p["f"] + off)
        off += len(p["v"])
        for k in ("uv", "col", "ao", "rough", "metal", "joint", "weight"):
            if k in p:
                acc[k].append(p[k])
    out = {"v": np.concatenate(acc["v"]), "f": np.concatenate(acc["f"]),
           "n": np.concatenate(acc["n"])}
    for k in keys:
        if k in ("v", "f", "n"):
            continue
        if acc[k]:
            out[k] = np.concatenate(acc[k])
    return out


def decimate(mesh, target_tris):
    """QEM-упрощение с переносом всех атрибутов по ближайшей вершине."""
    import fast_simplification as _fs
    from scipy.spatial import cKDTree

    cur = len(mesh["f"])
    if cur <= target_tris:
        return mesh
    for _ in range(3):
        cur = len(mesh["f"])
        if cur <= target_tris * 1.05:
            break
        reduction = float(np.clip(1.0 - target_tris / cur, 0.02, 0.95))
        res = _fs.simplify(np.ascontiguousarray(mesh["v"], np.float64),
                           np.ascontiguousarray(mesh["f"], np.int64), reduction)
        v, f = res[0], res[1]
        step = {"v": np.asarray(v, np.float64),
                "f": np.asarray(f, np.int64).reshape(-1, 3).astype(np.int32)}
        from scipy.spatial import cKDTree as _K
        tr = _K(mesh["v"])
        _, ix = tr.query(step["v"], k=1)
        for k in ("n", "uv", "col", "ao", "rough", "metal", "joint", "weight"):
            if k in mesh:
                step[k] = np.asarray(mesh[k])[ix]
        mesh = step
    new = {"v": np.asarray(v, np.float64),
           "f": np.asarray(f, np.int64).reshape(-1, 3).astype(np.int32)}
    tree = cKDTree(np.ascontiguousarray(mesh["v"], np.float64))
    _, idx = tree.query(new["v"], k=1)
    for k in ("n", "uv", "col", "ao", "rough", "metal", "joint", "weight"):
        if k in mesh:
            new[k] = np.asarray(mesh[k])[idx]
    if "n" in new:
        new["n"] = new["n"] / (np.linalg.norm(new["n"], axis=1, keepdims=True) + 1e-12)
    return new


# ----------------------------------------------------------------------------
# Атлас UV
# ----------------------------------------------------------------------------
class Atlas:
    def __init__(self, size=2048):
        self.size = size
        self.cells = {}

    def cell(self, name, x, y, w, h):
        self.cells[name] = (x / self.size, 1.0 - (y + h) / self.size,
                            w / self.size, h / self.size)

    def place(self, name, uv):
        cx, cy, cw, ch = self.cells[name]
        u = uv[:, 0]
        v = uv[:, 1]
        u0, u1 = u.min(), u.max() + 1e-9
        v0, v1 = v.min(), v.max() + 1e-9
        su = cw / (u1 - u0)
        sv = ch / (v1 - v0)
        s = min(su, sv)
        ox = cx + (cw - (u1 - u0) * s) * 0.5
        oy = cy + (ch - (v1 - v0) * s) * 0.5
        return np.stack([ox + (u - u0) * s, oy + (v - v0) * s], 1)


def uv_planar(v, n, ua=0, va=2, flip_u=False):
    a = v[:, ua].copy()
    b = v[:, va].copy()
    if flip_u:
        a = -a
    return np.stack([a, b], 1)


def uv_cyl(v, center, forward=1):
    """Развёртка вокруг вертикальной оси: u — азимут, v — высота."""
    dx = v[:, 0] - center[0]
    dz = v[:, 2] - center[1] if forward == 0 else v[:, 2] - center[2]
    dy = v[:, 1] - center[1]
    ang = np.arctan2(dx, dy)                      # 0 вперёд (+Y)
    return np.stack([ang / (2 * np.pi) + 0.5, v[:, 2]], 1)


def uv_triplanar(v, n):
    ax = np.abs(n)
    pick = np.argmax(ax, axis=1)
    u = np.select([pick == 0, pick == 1, pick == 2], [v[:, 1], v[:, 0], v[:, 0]])
    vv = np.select([pick == 0, pick == 1, pick == 2], [v[:, 2], v[:, 2], v[:, 1]])
    return np.stack([u, vv], 1)


# ----------------------------------------------------------------------------
# Запекание атрибутов в текстуру (UV space raster)
# ----------------------------------------------------------------------------
def bake_atlas(mesh, faces=None, res=1024, channels=("col", "ao", "rough", "metal"),
               margin=6):
    """Растровка треугольников в UV. Возвращает dict канал -> float массив (res,res,C)."""
    uv = mesh["uv"]
    f = mesh["f"] if faces is None else faces
    W = H = res
    px = (uv[:, 0] * W).astype(np.float64)
    # glTF: uv.v растёт вниз по изображению (three.js flipY=false) -> row = uv.y * H
    py = (uv[:, 1] * H).astype(np.float64)
    attr_names = [c for c in channels if c in mesh]
    data = {c: np.asarray(mesh[c], np.float64) for c in attr_names}
    ndim = {c: (1 if data[c].ndim == 1 else data[c].shape[1]) for c in attr_names}
    out = {c: np.zeros((H, W, ndim[c]), np.float32) for c in attr_names}
    mask = np.zeros((H, W), bool)
    covered = np.zeros((H, W), np.int32)

    t0 = np.stack([px[f[:, 0]], py[f[:, 0]]], 1)
    t1 = np.stack([px[f[:, 1]], py[f[:, 1]]], 1)
    t2 = np.stack([px[f[:, 2]], py[f[:, 2]]], 1)
    area2 = (t1[:, 0] - t0[:, 0]) * (t2[:, 1] - t0[:, 1]) - (t1[:, 1] - t0[:, 1]) * (t2[:, 0] - t0[:, 0])
    good = np.abs(area2) > 1e-9
    t0, t1, t2, area2 = t0[good], t1[good], t2[good], area2[good]

    minx = np.minimum(np.minimum(t0[:, 0], t1[:, 0]), t2[:, 0]).astype(np.int32)
    maxx = np.ceil(np.maximum(np.maximum(t0[:, 0], t1[:, 0]), t2[:, 0])).astype(np.int32)
    miny = np.minimum(np.minimum(t0[:, 1], t1[:, 1]), t2[:, 1]).astype(np.int32)
    maxy = np.ceil(np.maximum(np.maximum(t0[:, 1], t1[:, 1]), t2[:, 1])).astype(np.int32)
    np.clip(minx, 0, W - 1, out=minx); np.clip(maxx, 0, W - 1, out=maxx)
    np.clip(miny, 0, H - 1, out=miny); np.clip(maxy, 0, H - 1, out=maxy)

    A0, A1, A2 = t0, t1, t2
    inv = 1.0 / area2
    # атрибуты треугольников
    tri_attr = {c: [data[c][f[good][:, i]] for i in range(3)] for c in attr_names}

    order = np.argsort((maxx - minx) * (maxy - miny))
    for ti in order:
        x0, x1 = minx[ti], maxx[ti]
        y0, y1 = miny[ti], maxy[ti]
        w = x1 - x0 + 1
        h = y1 - y0 + 1
        if w <= 0 or h <= 0 or w * h > 4_000_000:
            continue
        gx = np.arange(x0, x1 + 1, dtype=np.float64) + 0.5
        gy = np.arange(y0, y1 + 1, dtype=np.float64) + 0.5
        X, Y = np.meshgrid(gx, gy)
        w0 = ((A1[ti, 0] - X) * (A2[ti, 1] - Y) - (A1[ti, 1] - Y) * (A2[ti, 0] - X)) * inv[ti]
        w1 = ((A2[ti, 0] - X) * (A0[ti, 1] - Y) - (A2[ti, 1] - Y) * (A0[ti, 0] - X)) * inv[ti]
        w2 = 1.0 - w0 - w1
        inside = (w0 >= 0) & (w1 >= 0) & (w2 >= 0)
        if not inside.any():
            continue
        cov = covered[y0:y1 + 1, x0:x1 + 1]
        take = inside & (cov == 0)
        if not take.any():
            take = inside
        yy, xx = np.nonzero(take)
        bary = np.stack([w0[yy, xx], w1[yy, xx], w2[yy, xx]], 1)
        for c in attr_names:
            a0, a1, a2 = tri_attr[c]
            val = (bary[:, 0:1] * a0[ti] + bary[:, 1:2] * a1[ti] + bary[:, 2:3] * a2[ti])
            if ndim[c] == 1:
                out[c][y0 + yy, x0 + xx, 0] = val[:, 0]
            else:
                out[c][y0 + yy, x0 + xx] = val
        covered[y0 + yy, x0 + xx] = 1
    mask = covered > 0

    # расширение границ (padding) + заливка пустоты средним
    from scipy import ndimage
    for c in attr_names:
        img = out[c]
        if not mask.all():
            fill = ndimage.distance_transform_edt(~mask, return_distances=False,
                                                  return_indices=True)
            for ch in range(img.shape[2]):
                g = img[:, :, ch]
                g[~mask] = g[fill[0][~mask], fill[1][~mask]]
                img[:, :, ch] = g
        m = mask
        for _ in range(margin):
            grown = ndimage.binary_dilation(m, np.ones((3, 3), bool)) & ~m
            if not grown.any():
                break
            shifted = ndimage.median_filter(img, size=3, mode="nearest")
            for ch in range(img.shape[2]):
                g = img[:, :, ch]
                g[grown] = shifted[:, :, ch][grown]
                img[:, :, ch] = g
            m = grown | m
    return out, mask


# ----------------------------------------------------------------------------
# Ambient occlusion по объединённому полю расстояний
# ----------------------------------------------------------------------------
_AO_DIRS = np.array([
    [0, 0, 1], [0.82, 0, 0.57], [-0.82, 0, 0.57], [0, 0.82, 0.57], [0, -0.82, 0.57],
    [0.6, 0.6, 0.52], [-0.6, 0.6, 0.52], [0.6, -0.6, 0.52], [-0.6, -0.6, 0.52],
    [0.95, 0, -0.3], [-0.95, 0, -0.3], [0, 0.95, -0.3], [0, -0.95, -0.3],
], float)
_AO_DIRS /= np.linalg.norm(_AO_DIRS, axis=1, keepdims=True)


def compute_ao(verts, normals, sdf, *, dists=(0.008, 0.022, 0.045, 0.08), chunk=120_000):
    """Возвращает (n,) в [0,1]: 1 — открыто, 0 — полностью закрыто."""
    n = np.asarray(normals, float)
    n = n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)
    out = np.zeros(len(verts), np.float32)
    for i0 in range(0, len(verts), chunk):
        i1 = min(i0 + chunk, len(verts))
        p = np.asarray(verts[i0:i1], float)
        nn = n[i0:i1]
        acc = np.zeros(len(p), np.float32)
        wsum = 0.0
        for di, d in enumerate(_AO_DIRS):
            hemi = np.clip(nn @ d, 0.0, 1.0)
            if di >= 9:                       # нижняя полусфера слабее
                hemi *= 0.45
            if not hemi.any():
                continue
            wsum += 1.0
            occ = np.zeros(len(p), np.float32)
            for t in dists:
                sx = p[:, 0] + d[0] * t
                sy = p[:, 1] + d[1] * t
                sz = p[:, 2] + d[2] * t
                dist = np.asarray(sdf(sx, sy, sz), float)
                sh = np.clip(1.0 - dist / t, 0.0, 1.0)
                occ = np.maximum(occ, sh)
            acc += hemi * occ
        acc /= max(wsum, 1e-6)
        out[i0:i1] = np.clip(1.0 - acc, 0.0, 1.0)
    # сглаживание по соседству вершин
    return out


# ----------------------------------------------------------------------------
# Программный растеризатор (для превью-рендеров без GPU)
# ----------------------------------------------------------------------------
def _look_at(eye, target, up=(0, 0, 1)):
    f = np.asarray(target, float) - np.asarray(eye, float)
    f /= np.linalg.norm(f)
    u = np.asarray(up, float)
    r = np.cross(f, u)
    if np.linalg.norm(r) < 1e-6:
        r = np.array([1.0, 0, 0])
    r /= np.linalg.norm(r)
    u = np.cross(r, f)
    m = np.eye(4)
    m[0, :3] = r          # базисные векторы — СТРОКИ матрицы вида
    m[1, :3] = u
    m[2, :3] = -f
    m[:3, 3] = -m[:3, :3] @ np.asarray(eye, float)
    return m


def render_preview(mesh, textures, *, width=760, height=760, eye=(0, 3.4, 1.05),
                   target=(0, 0, 0.95), up=(0, 0, 1), key=((0.45, 0.75, 0.55), (1.0, 0.97, 0.92), 0.62),
                   fill=((-0.7, 0.35, 0.62), (0.55, 0.68, 0.95), 0.30),
                   bg=(24, 27, 34), fov=32.0, exposure=1.0,
                   rim=((-0.35, -0.55, 0.75), (0.62, 0.72, 1.0), 0.85)):
    """mesh: v,f,n,uv. textures: dict с 'baseColor' и 'orm' (H,W,3 float 0..1)."""
    v = np.asarray(mesh["v"], float)
    f = np.asarray(mesh["f"], np.int64)
    n = np.asarray(mesh["n"], float)
    uv = np.asarray(mesh["uv"], float)
    view = _look_at(eye, target, up)
    cv = (view[:3, :3] @ v.T).T + view[:3, 3]
    nz = -cv[:, 2]
    keep = nz > 0.02
    fovr = np.deg2rad(fov)
    focal = (height * 0.5) / np.tan(fovr * 0.5)
    aspect = width / height
    sxp = width * 0.5 + (cv[:, 0] * focal / aspect) / nz.clip(1e-6)
    syp = height * 0.5 - (cv[:, 1] * focal) / nz.clip(1e-6)
    px = np.stack([sxp, syp, nz], 1)

    base = textures["baseColor"]
    orm = textures.get("orm")
    H, W = base.shape[0], base.shape[1]

    img = np.zeros((height, width, 3), np.float32)
    img[:, :, 0] = bg[0] / 255.0
    img[:, :, 1] = bg[1] / 255.0
    img[:, :, 2] = bg[2] / 255.0
    zbuf = np.full((height, width), -np.inf, np.float32)   # zz = 1/depth: больше = ближе

    kd = np.asarray(key[0], float); kd /= np.linalg.norm(kd)
    kcol = np.asarray(key[1], float) * key[2]
    fd = np.asarray(fill[0], float); fd /= np.linalg.norm(fd)
    fcol = np.asarray(fill[1], float) * fill[2]
    rd = np.asarray(rim[0], float); rd /= np.linalg.norm(rd)
    rcol = np.asarray(rim[1], float) * rim[2]

    vv = f[:, 0]
    e0x = px[f[:, 1], 0] - px[f[:, 0], 0]
    e0y = px[f[:, 1], 1] - px[f[:, 0], 1]
    e1x = px[f[:, 2], 0] - px[f[:, 1], 0]
    e1y = px[f[:, 2], 1] - px[f[:, 1], 1]
    e2x = px[f[:, 0], 0] - px[f[:, 2], 0]
    e2y = px[f[:, 1], 1] - px[f[:, 2], 1]
    area = e1x * e0y - e1y * e0x
    valid = keep[f].all(1) & (np.abs(area) > 1e-9)
    idx = np.nonzero(valid)[0]
    inv = np.zeros_like(area)
    inv[idx] = 1.0 / area[idx]

    minx = np.floor(np.minimum(np.minimum(px[f[:, 0], 0], px[f[:, 1], 0]), px[f[:, 2], 0])).astype(np.int64)
    maxx = np.ceil(np.maximum(np.maximum(px[f[:, 0], 0], px[f[:, 1], 0]), px[f[:, 2], 0])).astype(np.int64)
    miny = np.floor(np.minimum(np.minimum(px[f[:, 0], 1], px[f[:, 1], 1]), px[f[:, 2], 1])).astype(np.int64)
    maxy = np.ceil(np.maximum(np.maximum(px[f[:, 0], 1], px[f[:, 1], 1]), px[f[:, 2], 1])).astype(np.int64)

    uvz = uv / nz[:, None]
    nzr = 1.0 / nz
    for ti in idx:
        x0, x1 = max(minx[ti], 0), min(maxx[ti], width - 1)
        y0, y1 = max(miny[ti], 0), min(maxy[ti], height - 1)
        if x1 < x0 or y1 < y0:
            continue
        gx = np.arange(x0, x1 + 1, dtype=np.float32) + 0.5
        gy = np.arange(y0, y1 + 1, dtype=np.float32) + 0.5
        X, Y = np.meshgrid(gx, gy)
        a = ((X - px[f[ti, 1], 0]) * (px[f[ti, 2], 1] - px[f[ti, 1], 1]) -
             (Y - px[f[ti, 1], 1]) * (px[f[ti, 2], 0] - px[f[ti, 1], 0])) * inv[ti]
        b = ((X - px[f[ti, 2], 0]) * (px[f[ti, 0], 1] - px[f[ti, 2], 1]) -
             (Y - px[f[ti, 2], 1]) * (px[f[ti, 0], 0] - px[f[ti, 2], 0])) * inv[ti]
        c = 1.0 - a - b
        inside = (a >= 0) & (b >= 0) & (c >= 0)
        if not inside.any():
            continue
        zz = np.float32(a) * nzr[f[ti, 0]] + np.float32(b) * nzr[f[ti, 1]] + np.float32(c) * nzr[f[ti, 2]]
        tile = zbuf[y0:y1 + 1, x0:x1 + 1]
        take = inside & (zz > tile)
        if not take.any():
            continue
        yy, xx = np.nonzero(take)
        wz = (a[yy, xx] * nzr[f[ti, 0]] + b[yy, xx] * nzr[f[ti, 1]] + c[yy, xx] * nzr[f[ti, 2]])
        tu = (a[yy, xx] * uvz[f[ti, 0], 0] + b[yy, xx] * uvz[f[ti, 1], 0] + c[yy, xx] * uvz[f[ti, 2], 0]) / wz
        tv = (a[yy, xx] * uvz[f[ti, 0], 1] + b[yy, xx] * uvz[f[ti, 1], 1] + c[yy, xx] * uvz[f[ti, 2], 1]) / wz
        nn = (np.stack([a[yy, xx], b[yy, xx], c[yy, xx]], 1) @ np.asarray([n[f[ti, 0]], n[f[ti, 1]], n[f[ti, 2]]], float))
        nn /= np.linalg.norm(nn, axis=1, keepdims=True) + 1e-12
        tx = np.clip((tu % 1.0) * W, 0, W - 1).astype(np.int32)
        ty = np.clip((tv % 1.0) * H, 0, H - 1).astype(np.int32)
        col = np.asarray(base[ty, tx], np.float32)
        rough, metal, occl = 0.6, 0.0, 1.0
        if orm is not None:
            o = np.asarray(orm[ty, tx], np.float32)
            occl, rough, metal = o[:, 0], o[:, 1], o[:, 2]
        diff = np.clip(nn @ kd, 0, 1)[:, None] * kcol + np.clip(nn @ fd, 0, 1)[:, None] * fcol
        amb = (0.115 + 0.205 * (nn[:, 2] * 0.5 + 0.5))[:, None] * np.array([0.95, 0.97, 1.05], np.float32)
        nvv = np.clip(nn @ np.asarray(kd, float), -1, 1)
        spec = (np.power(np.clip(nvv * 0.5 + 0.5, 0, 1), (1.0 - rough) * 90 + 4) *
                (1.0 - rough) ** 2 * 0.55)[:, None] * np.array([1, 1, 1], np.float32)
        vd = np.clip(-nn @ rd, 0, 1)
        rimv = np.power(1.0 - np.clip(nn @ rd, -1, 1) * 0.5 - 0.5, 2.2)[:, None] * rcol * (0.35 + 0.65 * vd[:, None])
        shade = (amb * occl[:, None] + diff * occl[:, None]) * (1.0 - metal[:, None] * 0.85) + spec + rimv
        outc = np.clip(col * shade * exposure, 0, 1) ** (1.0 / 2.2)
        img[y0 + yy, x0 + xx] = outc
        tile[yy, xx] = zz[yy, xx]
    return img


def save_png(arr, path, flip=True):
    from PIL import Image
    a = np.clip(np.asarray(arr) * 255.0, 0, 255).astype(np.uint8)
    if flip:
        a = a[::-1]
    Image.fromarray(a).save(path)
    return path


# ----------------------------------------------------------------------------
# Сборка GLB: скелет, скиннинг, материалы, текстуры, анимации
# ----------------------------------------------------------------------------
def quat_from_axis_angle(axis, angle):
    ax = np.asarray(axis, float)
    ax = ax / (np.linalg.norm(ax) + 1e-12)
    s = np.sin(angle / 2.0)
    return np.array([ax[0] * s, ax[1] * s, ax[2] * s, np.cos(angle / 2.0)])


def quat_mul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return np.array([
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz])


def _mat_from_t(t):
    m = np.eye(4)
    m[:3, 3] = t
    return m


class GLBBuilder:
    def __init__(self):
        self.chunks = []
        self.length = 0
        self.accessors = []
        self.bufferViews = []
        self.nodes = []
        self.meshes = []
        self.materials = []
        self.textures = []
        self.images = []
        self.samplers = []
        self.animations = []
        self.skins = []

    # --- буфер ---
    def _add_view(self, raw, target=None, align=4):
        if self.length % align:
            pad = align - self.length % align
            self.chunks.append(b"\x00" * pad)
            self.length += pad
        self.chunks.append(raw)
        view = {"buffer": 0, "byteOffset": self.length, "byteLength": len(raw)}
        if target:
            view["target"] = target
        self.length += len(raw)
        self.bufferViews.append(view)
        return len(self.bufferViews) - 1

    def add_array(self, arr, ctype, component, target=None, count=None, normalized=False):
        a = np.ascontiguousarray(arr, dtype=ctype)
        comp_size = np.dtype(ctype).itemsize
        n = count if count is not None else len(a)
        view = self._add_view(a.tobytes(), target)
        acc = {"bufferView": view, "componentType": component, "count": int(n), "type": self._atype(a)}
        return acc

    @staticmethod
    def _atype(a):
        if a.ndim == 1:
            return "SCALAR"
        if a.ndim == 2:
            return {2: "VEC2", 3: "VEC3", 4: "VEC4"}[a.shape[1]]
        raise ValueError(a.shape)

    def accessor(self, arr, ctype, component, target=None, compute_minmax=False, count=None):
        acc = self.add_array(arr, ctype, component, target, count=count)
        if compute_minmax:
            a = np.asarray(arr, dtype=ctype).reshape(-1, a_dim(np.asarray(arr))) if False else np.asarray(arr, dtype=ctype)
            acc["min"] = a.min(axis=0).tolist() if a.ndim > 1 else [float(a.min())]
            acc["max"] = a.max(axis=0).tolist() if a.ndim > 1 else [float(a.max())]
        self.accessors.append(acc)
        return len(self.accessors) - 1

    def add_image_png(self, png_bytes):
        view = self._add_view(png_bytes)
        self.bufferViews[-1].pop("target", None)
        self.images.append({"bufferView": view, "mimeType": "image/png"})
        return len(self.images) - 1

    def add_texture(self, image_idx, sampler_idx=0):
        self.textures.append({"sampler": sampler_idx, "source": image_idx})
        return len(self.textures) - 1

    def finalize(self, scene_nodes, name="character"):
        self.samplers.append({"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 33071})
        gltf = {
            "asset": {"version": "2.0", "generator": "sdfkit proc"},
            "scene": 0,
            "scenes": [{"nodes": scene_nodes, "name": name}],
            "accessors": self.accessors,
            "bufferViews": self.bufferViews,
            "nodes": self.nodes,
            "meshes": self.meshes,
            "materials": self.materials,
            "textures": self.textures,
            "images": self.images,
            "samplers": self.samplers,
            "skins": self.skins,
            "animations": self.animations,
        }
        pad = (4 - self.length % 4) % 4
        binchunk = b"".join(self.chunks) + b"\x00" * pad
        gltf["buffers"] = [{"byteLength": len(binchunk)}]
        js = json.dumps(gltf, separators=(",", ":")).encode()
        js += b" " * ((4 - len(js) % 4) % 4)
        total = 12 + 8 + len(js) + 8 + len(binchunk)
        out = b"glTF" + struct.pack("<II", 2, total)
        out += struct.pack("<II", len(js), 0x4E4F534A) + js
        out += struct.pack("<II", len(binchunk), 0x004E4942) + binchunk
        return out


def a_dim(a):
    a = np.asarray(a)
    return a.shape[1] if a.ndim > 1 else 1


COMP = {"BYTE": 5120, "UBYTE": 5121, "SHORT": 5122, "USHORT": 5123, "UINT": 5125, "FLOAT": 5126}
ARRAY_BUFFER = 34962
ELEMENT_ARRAY_BUFFER = 34963
