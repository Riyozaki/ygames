# -*- coding: utf-8 -*-
"""Детали персонажа по референсу.

Координаты: метры, Z вверх, персонаж смотрит на +Y, +X — её правая сторона.

Структура: список деталей. Кожа собирается в два «органных» меша (верх и
ноги) с мягким скиннингом; одежда и реквизит — жёсткие послойные оболочки,
каждая привязана к одной кости (классический game-пайплайн: одежда поверх
тела, швы в зонах сгиба).
"""

from __future__ import annotations
import numpy as np
import sdfkit as S

deg = np.deg2rad

# ------------------------------------------------------------------ landmarks
H = 1.70
Z_HIP, Z_WAIST, Z_CHEST = 0.93, 1.06, 1.245
Z_SHOULDER, Z_NECK_TOP = 1.382, 1.508
HEAD_C = (0.0, 0.002, 1.581)
HEAD_B = (0.1020, 0.1145, 0.1250)
ELBOW_R = (0.1785, -0.012, 1.092)
WRIST_R = (0.2115, 0.028, 0.846)
HIP_R = (0.0965, 0.0, 0.905)
KNEE_R = (0.1165, 0.012, 0.477)
ANKLE_R = (0.1255, -0.012, 0.076)
TOE_R = (0.1325, 0.166, 0.028)

MATS = {
    "skin":    dict(color=(0.945, 0.870, 0.845), rough=0.46),
    "hair":    dict(color=(0.878, 0.884, 0.908), rough=0.32),
    "cloth":   dict(color=(0.052, 0.055, 0.064), rough=0.86),
    "cloth2":  dict(color=(0.036, 0.038, 0.046), rough=0.80),
    "sheer":   dict(color=(0.082, 0.077, 0.084), rough=0.50),
    "leather": dict(color=(0.026, 0.026, 0.031), rough=0.26),
    "patent":  dict(color=(0.018, 0.018, 0.023), rough=0.09),
    "steel":   dict(color=(0.700, 0.715, 0.745), rough=0.19, metal=1.0),
    "lacquer": dict(color=(0.024, 0.024, 0.030), rough=0.08),
    "red":     dict(color=(0.470, 0.055, 0.075), rough=0.60),
    "brass":   dict(color=(0.540, 0.450, 0.240), rough=0.26, metal=1.0),
}

P = []          # список деталей


def add(name, fn, lo, hi, voxel, mat, bone, uv="triplanar", uv_center=None, shade=None):
    fn = S.freeze(fn)          # фиксируем состояние цикла
    P.append(dict(name=name, fn=fn, lo=np.asarray(lo, float), hi=np.asarray(hi, float),
                  voxel=float(voxel), mat=mat, bone=bone, uv=uv, uv_center=uv_center, shade=shade))


# ------------------------------------------------------------------ утилиты
def orient(origin, direction):
    """Матрица, у которой локальная +Z смотрит вдоль direction."""
    d = np.asarray(direction, float)
    d = d / np.linalg.norm(d)
    up = np.array([0.0, 0.0, 1.0]) if abs(d[2]) < 0.9 else np.array([1.0, 0.0, 0.0])
    x = np.cross(up, d); x /= np.linalg.norm(x)
    y = np.cross(d, x)
    m = np.eye(4)
    m[:3, 0], m[:3, 1], m[:3, 2], m[:3, 3] = x, y, d, np.asarray(origin, float)
    return m


def along(fn, origin, direction, *pre):
    """Поставить локальную SDF-форму на ось origin->direction."""
    m = orient(origin, direction)
    for a in pre:
        m = m @ a
    return S.xform(fn, m)


def box_on_line(a, b, hw, hl=0.0, rad=0.004):
    """Брус с округлыми рёбрами вдоль отрезка a->b."""
    d = np.asarray(b) - np.asarray(a)
    L = float(np.linalg.norm(d))
    fn = lambda X, Y, Z: S.roundbox(X, Y, Z, (0, 0, L * 0.5), (hw[0], hw[1], max(L * 0.5 - rad, 0.001)), rad)
    return along(fn, a, d)


# ================================================================== КОЖА
def build_skin():
    """Верх тела (торс, шея, голова, руки, кисти) и ноги — две мягких детали."""
    def torso(x, y, z):
        return S.su(
            S.ellipsoid(x, y, z, (0, 0.0, 0.930), (0.1385, 0.0985, 0.1035)),
            S.ellipsoid(x, y, z, (0, 0.002, Z_WAIST - 0.005), (0.0898, 0.0718, 0.1035)),
            S.ellipsoid(x, y, z, (0, -0.006, Z_CHEST - 0.01), (0.1265, 0.0980, 0.1450)),
            S.capsule(x, y, z, (0, 0.006, Z_SHOULDER - 0.052), (0, -0.018, Z_SHOULDER + 0.022), 0.0605),
            S.capsule(x, y, z, (-0.1215, 0.0, Z_SHOULDER + 0.001), (0.1215, 0.0, Z_SHOULDER + 0.001), 0.0322),
            k=0.030)

    def bust(x, y, z):
        return S.su(*[S.ellipsoid(x, y, z, (0.0570 * s, 0.0770, Z_CHEST - 0.030), (0.0478, 0.0360, 0.0462))
                      for s in (1, -1)], k=0.05)

    def neck(x, y, z):
        return S.capsule(x, y, z, (0, 0.004, Z_CHEST + 0.125), (0, 0.013, Z_NECK_TOP + 0.022), 0.0292)

    def _head_sdf(x, y, z):
        cranium = S.ellipsoid(x, y, z, HEAD_C, HEAD_B)
        lower = S.ellipsoid(x, y, z, (0, 0.014, 1.512), (0.0755, 0.0845, 0.0735))
        chin = S.capsule(x, y, z, (0, 0.0690, 1.484), (0, 0.0750, 1.514), 0.0255)
        nose = S.ellipsoid(x, y, z, (0, 0.1025, 1.556), (0.0092, 0.0110, 0.0170))
        brow = S.ellipsoid(x, y, z, (0, 0.0955, 1.613), (0.0600, 0.0105, 0.0175))
        lips = S.ellipsoid(x, y, z, (0, 0.0880, 1.500), (0.0225, 0.0090, 0.0105))
        eyes = S.su(*[S.ellipsoid(x, y, z, (0.0378 * s, 0.0985, 1.5855), (0.0162, 0.0110, 0.0162))
                      for s in (1, -1)], k=0.006)
        lids = S.su(*[S.ellipsoid(x, y, z, (0.0380 * s, 0.0975, 1.6005), (0.0198, 0.0092, 0.0086))
                      for s in (1, -1)], k=0.005)
        return S.su(cranium, S.su(lower, chin, k=0.02), nose, brow, lips, eyes, lids, k=0.010)

    def arm(s):
        sh = (0.1320 * s, -0.004, Z_SHOULDER - 0.004)
        el = (ELBOW_R[0] * s, ELBOW_R[1], ELBOW_R[2])
        wr = (WRIST_R[0] * s, WRIST_R[1], WRIST_R[2])
        def f(x, y, z):
            return S.su(S.capsule(x, y, z, sh, el, 0.0298),
                        S.ellipsoid(x, y, z, (el[0] * 0.98, el[1] - 0.004, el[2] + 0.005), (0.0318, 0.0312, 0.0345)),
                        S.capsule(x, y, z, el, wr, 0.0226),
                        S.capsule(x, y, z, wr, (wr[0] + 0.011 * s, wr[1] + 0.018, wr[2] - 0.058), 0.0202),
                        k=0.010)
        return f

    def hand(s):
        wr = np.array((WRIST_R[0] * s, WRIST_R[1], WRIST_R[2]))
        palm = wr + np.array([0.008 * s, 0.020, -0.058])
        out = [lambda x, y, z: S.roundbox(x, y, z, palm, (0.0352, 0.0148, 0.0462), 0.0105)]
        xs = np.array([0.0265, 0.0090, -0.0090, -0.0265])
        ln = np.array([0.060, 0.068, 0.064, 0.050])
        tilt = np.array([0.012, 0.004, -0.004, -0.014])
        for k in range(4):
            a = palm + np.array([xs[k] * s, 0.004, -0.046])
            b = a + np.array([tilt[k] * s, 0.028, -ln[k]])
            c = b + np.array([tilt[k] * 0.6 * s, 0.014, -0.021])
            out.append(lambda x, y, z, a=a, b=b: S.capsule(x, y, z, a, b, 0.0102))
            out.append(lambda x, y, z, b=b, c=c: S.capsule(x, y, z, b, c, 0.0087))
        ta = palm + np.array([0.030 * s, 0.013, -0.014])
        tb = ta + np.array([0.026 * s, 0.030, -0.026])
        out.append(lambda x, y, z, a=ta, b=tb: S.capsule(x, y, z, a, b, 0.0118))
        def f(x, y, z):
            return S.su(*[g(x, y, z) for g in out], k=0.004)
        return f

    # голова отдельной деталью: нужна своя сферическая UV-развёртка под лицо
    add("skin_head", _head_sdf, (-0.142, -0.112, 1.440), (0.142, 0.152, 1.718), 0.0019,
        "skin", None, "spherical")
    upper = S.su(torso, bust, neck, arm(1), arm(-1), hand(1), hand(-1), k=0.012)
    add("skin_body", upper, (-0.36, -0.20, 0.620), (0.36, 0.22, 1.478), 0.0030,
        "skin", None, "triplanar")

    # ---------------- ноги
    def leg(s):
        hip = np.array((HIP_R[0] * s, 0.0, 0.900))
        kn = np.array((KNEE_R[0] * s, KNEE_R[1], KNEE_R[2]))
        an = np.array((ANKLE_R[0] * s, ANKLE_R[1], ANKLE_R[2]))
        toe = np.array((TOE_R[0] * s, TOE_R[1], TOE_R[2]))
        def f(x, y, z):
            thigh = S.su(S.capsule(x, y, z, hip, kn, 0.0698),
                         S.ellipsoid(x, y, z, (hip[0] * 1.03, hip[1] + 0.005, 0.795), (0.0642, 0.0682, 0.1075)),
                         k=0.026)
            calf = S.su(S.capsule(x, y, z, kn, an, 0.0404),
                        S.ellipsoid(x, y, z, (an[0] * 0.95, -0.030, 0.402), (0.0494, 0.0602, 0.0970)),
                        k=0.024)
            foot = S.su(S.capsule(x, y, z, an, (an[0], 0.075, 0.030), 0.0362),
                        S.capsule(x, y, z, (an[0], 0.020, 0.035), toe, 0.0340),
                        S.ellipsoid(x, y, z, (toe[0] - 0.004 * s, toe[1] - 0.022, 0.033), (0.0400, 0.0530, 0.0315)),
                        k=0.012)
            # выше чулка нога не нужна: её закрывают шорты — обрезаем, чтобы кожа не выпирала
            legs = S.su(thigh, calf, foot, k=0.018)
            return S.intersect(legs, lambda x, y, z: S.halfspace(x, y, z, (0, 0, -1.0), 0.848))(x, y, z)
        return f

    add("skin_legs.R", leg(1), (0.02, -0.17, 0.0), (0.28, 0.24, 1.00), 0.0026, "skin", None, "triplanar")
    add("skin_legs.L", leg(-1), (-0.28, -0.17, 0.0), (-0.02, 0.24, 1.00), 0.0026, "skin", None, "triplanar")


# ================================================================== ОДЕЖДА
def build_shirt():
    body = S.su(
        (lambda x, y, z: S.su(
            S.ellipsoid(x, y, z, (0, 0.002, Z_WAIST + 0.004), (0.0992, 0.0798, 0.0985)),
            S.ellipsoid(x, y, z, (0, -0.008, Z_CHEST - 0.010), (0.1310, 0.1035, 0.1450)),
            S.ellipsoid(x, y, z, (0, -0.006, Z_HIP + 0.060), (0.1365, 0.0995, 0.0765)),
            S.capsule(x, y, z, (0, 0.008, Z_SHOULDER - 0.055), (0, -0.020, Z_SHOULDER + 0.018), 0.0670),
            S.capsule(x, y, z, (-0.1215, 0.002, Z_SHOULDER + 0.002), (0.1215, 0.002, Z_SHOULDER + 0.002), 0.0382),
            S.ellipsoid(x, y, z, (0.0615, 0.0900, Z_CHEST - 0.030), (0.0535, 0.0430, 0.0505)),
            S.ellipsoid(x, y, z, (-0.0635, 0.0995, Z_CHEST - 0.028), (0.0585, 0.0500, 0.0560)),
            k=0.024)),
        k=0.0)
    neck_hole = (lambda x, y, z: S.ellipsoid(x, y, z, (0, 0.0105, 1.492), (0.0375, 0.0410, 0.0620)))
    add("shirt_body", S.subtract(body, neck_hole), (-0.205, -0.175, 0.955), (0.205, 0.175, 1.470),
        0.0024, "cloth", "chest", "triplanar")

    # воротник: стойка + два отогнутых лацкана
    band = S.intersect(lambda x, y, z: S.ellipsoid(x, y, z, (0, 0.004, 1.452), (0.0475, 0.0485, 0.0295)),
                       lambda x, y, z: S.subtract(S.ellipsoid(x, y, z, (0, 0.004, 1.446), (0.09, 0.09, 0.09)),
                                                  S.ellipsoid(x, y, z, (0, 0.006, 1.452), (0.0340, 0.0385, 0.0240))))
    lapels = []
    for s in (1, -1):
        lapels.append(along(lambda X, Y, Z: S.roundbox(X, Y, Z, (0, 0, 0.030), (0.0295, 0.0075, 0.032), 0.0055),
                            (0.028 * s, 0.050, 1.460), (0.046 * s, 0.016, -0.055)))
    add("collar", S.su(band, *lapels, k=0.005), (-0.10, -0.07, 1.405), (0.10, 0.100, 1.500),
        0.0014, "cloth2", "neck", "triplanar")

    # планка и пуговицы
    pl = box_on_line((0, 0.1075, 1.038), (0, 0.1045, 1.428), (0.0125, 0.0070), 0.39, 0.0050)
    btn = [lambda x, y, z, zz=zz: S.ellipsoid(x, y, z, (0, 0.1175 if zz > 1.2 else 0.1150, zz), (0.0078, 0.0042, 0.0078))
           for zz in (1.395, 1.325, 1.252, 1.178, 1.104)]
    add("placket", S.su(pl, *btn, k=0.0016), (-0.045, 0.095, 1.02), (0.045, 0.165, 1.44),
        0.0013, "cloth2", "chest", "triplanar")

    # рукава-фонари + манжеты
    for s in (1, -1):
        nm = "R" if s > 0 else "L"
        sh = np.array((0.1325 * s, -0.004, Z_SHOULDER + 0.003))
        el = np.array((ELBOW_R[0] * s, ELBOW_R[1], ELBOW_R[2]))
        wr = np.array((WRIST_R[0] * s, WRIST_R[1], WRIST_R[2]))
        puff = S.su(
                (lambda x, y, z: S.su(
                S.ellipsoid(x, y, z, sh + np.array((0.002 * s, -0.002, -0.038)), (0.0518, 0.0548, 0.0692)),
                S.capsule(x, y, z, sh, el + np.array((0, 0, 0.030)), 0.0452),
                S.capsule(x, y, z, el + np.array((0, 0, -0.012)), wr + np.array((0, 0.0, 0.084)), 0.0366),
                S.ellipsoid(x, y, z, wr + np.array((0, 0.005, 0.088)), (0.0352, 0.0384, 0.0430)),
                k=0.028)),
            k=0.0)
        add(f"sleeve{nm}", puff, (min(sh[0], wr[0]) - 0.105, -0.115, wr[2] - 0.055),
            (max(sh[0], wr[0]) + 0.105, 0.125, Z_SHOULDER + 0.095), 0.0028, "cloth",
            f"upperarm.{nm}", "triplanar")
        cc = wr + np.array((0, 0.006, 0.006))
        cuff = S.intersect(lambda x, y, z: S.ellipsoid(x, y, z, cc, (0.0346, 0.0370, 0.0278)),
                           lambda x, y, z: S.subtract(S.ellipsoid(x, y, z, cc, (0.075, 0.075, 0.075)),
                                                      S.ellipsoid(x, y, z, cc, (0.0295, 0.0330, 0.0235))))
        cbtn = [lambda x, y, z, a=a: S.sphere(x, y, z, a, 0.0052)
                for a in (cc + np.array((0.030 * s, 0.036, 0.004)), cc + np.array((0.014 * s, 0.043, 0.004)))]
        add(f"cuff{nm}", S.su(cuff, *cbtn, k=0.002), (cc[0] - 0.065, cc[1] - 0.065, cc[2] - 0.050),
            (cc[0] + 0.065, cc[1] + 0.070, cc[2] + 0.050), 0.0012, "leather", f"forearm.{nm}", "triplanar")


def build_belt():
    band = S.subtract(              (lambda x, y, z: S.ellipsoid(x, y, z, (0, 0.004, 1.050), (0.1175, 0.0995, 0.0265))),
                      lambda x, y, z: S.ellipsoid(x, y, z, (0, 0.004, 1.050), (0.1035, 0.0865, 0.0500)))
    buckle = S.su(
        S.subtract(lambda x, y, z: S.roundbox(x, y, z, (0, 0.1135, 1.050), (0.0250, 0.0070, 0.0205), 0.0038),
                   lambda x, y, z: S.roundbox(x, y, z, (0, 0.1160, 1.050), (0.0165, 0.010, 0.0128), 0.0028)),
        lambda x, y, z: S.roundbox(x, y, z, (-0.002, 0.1115, 1.050), (0.0038, 0.0055, 0.0165), 0.0028),
        k=0.0015)
    keep = [box_on_line((0.082 * s, 0.0720, 1.028), (0.082 * s, 0.0720, 1.072), (0.0052, 0.0050), 0.05, 0.0035)
            for s in (1, -0.4)]
    add("belt", S.su(band, buckle, *keep, k=0.002), (-0.155, -0.135, 1.018), (0.155, 0.135, 1.084),
        0.0016, "leather", "hips", "triplanar")

    # нагрудная сбруя + бейдж
    straps = []
    for s in (1, -1):
        pts = [(0.098 * s, 0.026, Z_SHOULDER + 0.018), (0.107 * s, 0.050, 1.290),
               (0.081 * s, 0.104, 1.180), (0.056 * s, 0.080, 1.082)]
        straps.append(S.su(*[(lambda x, y, z, a=pts[i], b=pts[i + 1]: S.capsule(x, y, z, a, b, 0.0056))
                             for i in range(len(pts) - 1)], k=0.0035))
    badge = lambda x, y, z: S.cyl(x, y, z, (0, 0.0955, 1.206), (0, 0.1070, 1.206), 0.0180)
    star = S.su(*[box_on_line((np.cos(a) * 0.004, 0.1070, 1.206 + np.sin(a) * 0.004),
                              (np.cos(a) * 0.0128, 0.1046, 1.206 + np.sin(a) * 0.0128),
                              (0.0032, 0.0026), 0.0, 0.0014)
                  for a in (deg(90), deg(210), deg(330), deg(30), deg(150), deg(270))], k=0.0012)
    add("harness", S.su(*straps, badge, star, k=0.0025), (-0.175, 0.000, 1.040), (0.175, 0.150, 1.460),
        0.0014, "leather", "chest", "triplanar")


def build_shorts():
    pel = S.su(lambda x, y, z: S.ellipsoid(x, y, z, (0, 0.002, 0.952), (0.1520, 0.1175, 0.1040)),
               lambda x, y, z: S.ellipsoid(x, y, z, (0, -0.040, 0.886), (0.1490, 0.1125, 0.1035)),
               lambda x, y, z: S.roundbox(x, y, z, (0, 0.020, 0.880), (0.0760, 0.0700, 0.0540), 0.030), k=0.035)
    legs, hems = [], []
    for s in (1, -1):
        a = np.array((0.1045 * s, 0.004, 0.900))
        b = np.array((0.1105 * s, 0.006, 0.784))
        legs.append(lambda x, y, z, a=a, b=b: S.su(S.capsule(x, y, z, a, b, 0.0858),
                                                   S.ellipsoid(x, y, z, b, (0.0886, 0.0906, 0.0465)), k=0.030))
        hems.append(lambda x, y, z, a=a, b=b: S.intersect(S.capsule(x, y, z, b + np.array((0, 0, -0.006)),
                                                                    b + np.array((0, 0, -0.038), ), 0.0892),
                                                          S.subtract(S.ellipsoid(x, y, z, b, (0.16, 0.16, 0.10)),
                                                                     S.ellipsoid(x, y, z, b, (0.092, 0.092, 0.033)))))
    body = S.su(pel, *legs, *hems, k=0.018)
    cut = S.su(lambda x, y, z: S.roundbox(x, y, z, (0, -0.070, 0.744), (0.0300, 0.070, 0.074), 0.020),
               (lambda x, y, z: S.capsule(x, y, z, (0, -0.104, 0.764), (0, -0.084, 0.926), 0.0295)), k=0.02)
    fly = lambda x, y, z: S.roundbox(x, y, z, (0, 0.1190, 0.942), (0.0425, 0.0115, 0.050), 0.011)
    add("shorts", S.su(S.subtract(body, cut), fly, k=0.006), (-0.255, -0.215, 0.700), (0.255, 0.205, 1.080),
        0.0026, "cloth", "hips", "triplanar")


def build_stockings():
    for s in (1, -1):
        nm = "R" if s > 0 else "L"
        hip = np.array((0.1000 * s, 0.006, 0.856))
        kn = np.array((KNEE_R[0] * s, KNEE_R[1], KNEE_R[2]))
        an = np.array((ANKLE_R[0] * s, ANKLE_R[1], ANKLE_R[2]))
        toe = np.array((TOE_R[0] * s, TOE_R[1], TOE_R[2]))
        TOPZ = 0.902
        leg = S.su(lambda x, y, z: S.capsule(x, y, z, hip - np.array((0, 0, 0.030)), kn, 0.0768),
                   lambda x, y, z: S.su(S.capsule(x, y, z, kn, an, 0.0464),
                                        S.ellipsoid(x, y, z, (an[0] * 0.95, -0.031, 0.402), (0.0542, 0.0650, 0.1025)),
                                        k=0.026),
                   lambda x, y, z: S.su(S.capsule(x, y, z, (an[0], 0.070, 0.0345), (an[0], 0.0, 0.040), 0.0425),
                                        S.capsule(x, y, z, (an[0], 0.020, 0.0375), toe, 0.0392), k=0.014),
                   k=0.016)
        leg = S.intersect(leg, lambda x, y, z, hz=TOPZ: S.halfspace(x, y, z, (0, 0, -1.0), hz))
        welt = S.intersect(lambda x, y, z: S.ellipsoid(x, y, z, hip + np.array((0, 0, 0.020)), (0.0802, 0.0826, 0.0250)),
                           lambda x, y, z: S.subtract(S.ellipsoid(x, y, z, hip + np.array((0, 0, 0.020)), (0.15, 0.15, 0.06)),
                                                      S.ellipsoid(x, y, z, hip + np.array((0, 0, 0.020)), (0.0742, 0.0766, 0.0215))))
        add(f"stocking{nm}", S.su(leg, welt, k=0.004), (min(hip[0], toe[0]) - 0.145, -0.155, 0.0),
            (max(hip[0], toe[0]) + 0.145, 0.215, 0.895), 0.0024, "sheer", f"calf.{nm}", "triplanar")
        # подвязки с зажимами
        ringz = (hip[2] - 0.062, hip[2] - 0.030)
        rings, clips = [], []
        for zz in ringz:
            c = np.array((hip[0], hip[1], zz))
            rings.append(S.intersect(lambda x, y, z, c=c: S.ellipsoid(x, y, z, c, (0.0786, 0.0810, 0.0090)),
                                     lambda x, y, z, c=c: S.subtract(S.ellipsoid(x, y, z, c, (0.14, 0.14, 0.05)),
                                                                    S.ellipsoid(x, y, z, c, (0.0736, 0.0760, 0.0180)))))
            for ang in (0, 90, 180, 270):
                a = deg(ang)
                p = c + np.array((np.sin(a) * 0.0776, np.cos(a) * 0.0800, 0))
                clips.append(along(lambda X, Y, Z: S.roundbox(X, Y, Z, (0, 0, 0.008), (0.0072, 0.0058, 0.008), 0.0022),
                                   p, p - c + np.array((0, 0, 0.010))))
        add(f"garter{nm}", S.su(*rings, *clips, k=0.0016), (hip[0] - 0.140, hip[1] - 0.145, hip[2] - 0.088),
            (hip[0] + 0.140, hip[1] + 0.145, hip[2] + 0.006), 0.0012, "leather", f"thigh.{nm}", "triplanar")


def build_shoes():
    for s in (1, -1):
        nm = "R" if s > 0 else "L"
        an = np.array((ANKLE_R[0] * s, ANKLE_R[1], ANKLE_R[2]))
        toe = np.array((TOE_R[0] * s, TOE_R[1], TOE_R[2]))
        upper = S.su(lambda x, y, z: S.ellipsoid(x, y, z, (an[0], 0.036, 0.066), (0.0480, 0.0700, 0.0520)),
                     lambda x, y, z: S.su(S.capsule(x, y, z, (an[0], 0.010, 0.056), (toe[0], 0.118, 0.032), 0.0442),
                                          S.ellipsoid(x, y, z, (toe[0] - 0.002 * s, 0.142, 0.0305), (0.0455, 0.0385, 0.0315)),
                                          k=0.010),
                     S.intersect(lambda x, y, z: S.ellipsoid(x, y, z, (an[0], 0.004, 0.072), (0.0492, 0.0608, 0.0552)),
                                 lambda x, y, z: S.halfspace(x, y, z, (0, -1, 0), 0.004)),
                     k=0.008)
        sole = S.su(lambda x, y, z: S.roundbox(x, y, z, (an[0], 0.058, 0.0135), (0.0510, 0.0955, 0.0130), 0.0105),
                    lambda x, y, z: S.roundbox(x, y, z, (toe[0] - 0.004 * s, 0.144, 0.0175), (0.0440, 0.0330, 0.0155), 0.0130),
                    k=0.006)
        heel = S.su(lambda x, y, z: S.roundbox(x, y, z, (an[0], -0.034, 0.0235), (0.0232, 0.0285, 0.0232), 0.0070),
                    lambda x, y, z: S.roundbox(x, y, z, (an[0], -0.016, 0.0520), (0.0310, 0.0430, 0.0170), 0.0110),
                    k=0.006)
        vamp = S.intersect(lambda x, y, z: S.ellipsoid(x, y, z, (an[0], 0.074, 0.070), (0.0555, 0.0580, 0.0420)),
                           lambda x, y, z: S.subtract(S.ellipsoid(x, y, z, (an[0], 0.074, 0.074), (0.09, 0.09, 0.075)),
                                                      S.ellipsoid(x, y, z, (an[0], 0.076, 0.088), (0.0395, 0.0520, 0.0440))))
        add(f"shoe{nm}", S.su(upper, sole, heel, vamp, k=0.0030), (an[0] - 0.075, -0.105, 0.0),
            (an[0] + 0.075, 0.215, 0.128), 0.0014, "patent", f"foot.{nm}", "triplanar")


# ================================================================== ВОЛОСЫ
def build_hair():
    cap = S.su(lambda x, y, z: S.ellipsoid(x, y, z, (0, -0.008, 1.590), (0.1058, 0.1178, 0.1285)),
               lambda x, y, z: S.ellipsoid(x, y, z, (0, -0.032, 1.628), (0.1030, 0.1095, 0.0990)), k=0.018)
    face_void = S.su(lambda x, y, z: S.ellipsoid(x, y, z, (0, 0.086, 1.528), (0.0880, 0.0760, 0.1010)),
                     lambda x, y, z: S.roundbox(x, y, z, (0, 0.107, 1.458), (0.0590, 0.0520, 0.0530), 0.022), k=0.02)
    cap = S.subtract(cap, face_void)

    # чёлка: единая лента с заострёнными концами (как в аниме-оригинале)
    band = S.su(lambda x, y, z: S.ellipsoid(x, y, z, (0, 0.052, 1.654), (0.0880, 0.0560, 0.0420)),
                lambda x, y, z: S.ellipsoid(x, y, z, (0, 0.026, 1.676), (0.0940, 0.0640, 0.0380)), k=0.016)
    tips = []
    for xo, dx, dy, ln, r0, r1 in ((0.000, 0.012, 0.012, 0.042, 0.0168, 0.0022),
                                   (0.026, 0.020, 0.014, 0.050, 0.0160, 0.0022),
                                   (0.052, 0.026, 0.014, 0.056, 0.0150, 0.0022),
                                   (0.076, 0.020, 0.012, 0.048, 0.0130, 0.0022)):
        for s in (1, -1):
            L = float(np.hypot(np.hypot(dx, dy), ln))
            tips.append(along(lambda X, Y, Z, L=L, r0=r0, r1=r1: S.frustum(X, Y, Z, (0, 0, 0), (0, 0, L), r0, r1),
                              (xo * s, 0.082, 1.666), (dx * s, dy, -ln)))
    # две длинные пряди у висков
    for s in (1, -1):
        L = 0.086
        tips.append(along(lambda X, Y, Z, L=L: S.frustum(X, Y, Z, (0, 0, 0), (0, 0, L), 0.0112, 0.0020),
                          (0.0905 * s, 0.070, 1.646), (0.010 * s, 0.014, -0.084)))
    fringe = S.su(band, *tips, k=0.006)
    sides = []
    for s in (1, -1):
        pts = [np.array((0.0935 * s, 0.052, 1.630)), np.array((0.1010 * s, 0.068, 1.556)),
               np.array((0.1015 * s, 0.060, 1.478)), np.array((0.0930 * s, 0.038, 1.412))]
        sides.append(S.su(*[lambda x, y, z, a=pts[i], b=pts[i + 1], r=r: S.capsule(x, y, z, a, b, r)
                            for i, r in enumerate((0.0128, 0.0112, 0.0088))], k=0.005))
    nape = S.su(lambda x, y, z: S.ellipsoid(x, y, z, (0, -0.072, 1.550), (0.0930, 0.0600, 0.0800)),
                lambda x, y, z: S.capsule(x, y, z, (0, -0.092, 1.520), (0, -0.084, 1.446), 0.0495),
                k=0.018)
    bc = np.array((0.0, -0.050, 1.752))
    bun = S.su(lambda x, y, z: S.ellipsoid(x, y, z, bc, (0.0815, 0.0775, 0.0710)),
               lambda x, y, z: S.ellipsoid(x, y, z, bc + np.array((0, 0.014, 0.025)), (0.0635, 0.0590, 0.0520)),
               *[lambda x, y, z, a=bc + np.array((np.cos(k / 7 * 6.2832) * 0.0725, np.sin(k / 7 * 6.2832) * 0.0685, -0.012)),
                 b=bc + np.array((np.cos(k / 7 * 6.2832 + 0.85) * 0.0620, np.sin(k / 7 * 6.2832 + 0.85) * 0.0580, 0.042)):
                 S.capsule(x, y, z, a, b, 0.0205) for k in range(7)], k=0.012)
    tie = along(lambda X, Y, Z: S.torus(X, Y, Z, (0, 0, 0), 0.0570, 0.0110, axis="z"),
                bc - np.array((0, 0.004, 0.048)), (0, -0.20, 0.98))
    fly = []
    for pts in ([[0.056, -0.086, 1.700], [0.088, -0.108, 1.736], [0.100, -0.100, 1.778]],
                [[-0.050, -0.090, 1.704], [-0.082, -0.114, 1.732], [-0.093, -0.110, 1.770]],
                [[0.002, -0.098, 1.692], [0.008, -0.128, 1.728], [0.005, -0.136, 1.764]]):
        fly.append(S.su(*[lambda x, y, z, a=np.array(pts[i]), b=np.array(pts[i + 1]):
                          S.capsule(x, y, z, a, b, 0.0045) for i in range(2)], k=0.001))
    add("hair", S.su(cap, fringe, S.su(*sides, k=0.005), nape, bun, tie, S.su(*fly, k=0.0012), k=0.003),
        (-0.170, -0.175, 1.335), (0.170, 0.135, 1.832), 0.0016, "hair", "head", "spherical")


# ================================================================== КАТАНА
SWORD = {}


def build_katana():
    hilt_top = np.array((-0.152, -0.150, 1.472))
    guard = np.array((-0.072, -0.178, 1.240))
    tip = np.array((0.252, -0.152, 0.632))
    d1 = guard - hilt_top
    d2 = tip - guard
    L1 = float(np.linalg.norm(d1))
    L2 = float(np.linalg.norm(d2))
    SWORD.update(hilt_top=hilt_top, guard=guard, tip=tip, d1=d1 / L1, d2=d2 / L2, L1=L1, L2=L2)

    m1 = orient(hilt_top, d1)
    core = lambda X, Y, Z: S.roundbox(X, Y, Z, (0, 0, L1 * 0.5 - 0.006), (0.0138, 0.0172, L1 * 0.5 - 0.006), 0.0045)
    wrap = []
    step = (L1 - 0.070) / 7
    for k in range(7):
        z0 = 0.030 + k * step
        z1 = z0 + step * 0.78
        wrap.append(lambda X, Y, Z, a=(0.0175, 0.000, z0), b=(-0.0175, 0.007, z1): S.capsule(X, Y, Z, a, b, 0.0046))
        wrap.append(lambda X, Y, Z, a=(-0.0175, 0.000, z0), b=(0.0175, 0.007, z1): S.capsule(X, Y, Z, a, b, 0.0046))
    kashira = lambda X, Y, Z: S.ellipsoid(X, Y, Z, (0, 0, 0.014), (0.0185, 0.0200, 0.0175))
    fuchi = lambda X, Y, Z: S.cyl(X, Y, Z, (0, 0, L1 - 0.030), (0, 0, L1 - 0.006), 0.0205)
    tsuka = S.xform(S.su(core, S.su(*wrap, k=0.002), kashira, fuchi, k=0.003), m1)
    sageo = S.xform(S.su(lambda X, Y, Z: S.capsule(X, Y, Z, (0, 0.022, 0.075), (0.026, 0.052, 0.030), 0.0046),
                         lambda X, Y, Z: S.capsule(X, Y, Z, (0.026, 0.052, 0.030), (-0.012, 0.058, -0.012), 0.0044),
                         lambda X, Y, Z: S.capsule(X, Y, Z, (-0.012, 0.058, -0.012), (-0.030, 0.024, -0.062), 0.0040),
                         k=0.0025), m1)
    add("tsuka", S.su(tsuka, sageo, k=0.0015), (-0.245, -0.255, 1.170), (0.010, -0.040, 1.530),
        0.0010, "red", "sword", "triplanar")

    m2 = orient(guard, d2)
    disc = S.xform(lambda X, Y, Z: S.intersect(S.cyl(X, Y, Z, (0, 0, -0.0052), (0, 0, 0.0052), 0.0400),
                                               S.subtract(S.ellipsoid(X, Y, Z, (0, 0, 0), (0.0450, 0.0405, 0.06)),
                                                          S.ellipsoid(X, Y, Z, (0, 0, 0), (0.019, 0.019, 0.10)))), m2)
    rim = S.xform(lambda X, Y, Z: S.torus(X, Y, Z, (0, 0, 0), 0.0375, 0.0046, axis="z"), m2)
    add("tsuba", S.su(disc, rim, k=0.0015), guard - 0.062, guard + 0.062, 0.0010, "steel", "sword", "triplanar")

    segs, sy = 6, []
    for k in range(segs):
        t0, t1 = k / segs, (k + 1) / segs
        bow = lambda t: np.array((0, -0.024 * np.sin(np.pi * t), 0))
        p0 = guard + d2 * (L2 * t0) + bow(t0)
        p1 = guard + d2 * (L2 * t1) + bow(t1)
        r0, r1 = 0.0208 - 0.0048 * t0, 0.0208 - 0.0048 * t1
        sy.append(lambda X, Y, Z, a=p0, b=p1, ra=r0, rb=r1: S.frustum(X, Y, Z, a, b, max(ra, 0.004), max(rb, 0.004)))
        if k in (1, 3):
            c = (p0 + p1) * 0.5
            sy.append(lambda X, Y, Z, cc=c: S.intersect(S.cyl(X, Y, Z, cc - d2 * 0.013, cc + d2 * 0.013, 0.0262),
                                                        S.subtract(S.sphere(X, Y, Z, cc, 0.06),
                                                                   S.sphere(X, Y, Z, cc, 0.0232))))
    koiguchi = lambda X, Y, Z: S.frustum(X, Y, Z, guard + d2 * 0.004, guard + d2 * 0.032, 0.0238, 0.0216)
    def kojiri(X, Y, Z, _t=tip, _d=d2):
        return S.intersect(S.sphere(X, Y, Z, _t, 0.0205),
                           S.halfspace(X, Y, Z, _d, -float(np.dot(_d, _t))))
    add("saya", S.su(*sy, koiguchi, kojiri, k=0.0022), (-0.115, -0.265, 0.575), (0.310, -0.035, 1.300),
        0.0015, "lacquer", "spine", "triplanar")

    hang = []
    for t in (0.24, 0.66):
        p = guard + d2 * (L2 * t) + np.array((0, -0.022 * np.sin(np.pi * t), 0))
        hang.append(lambda X, Y, Z, a=p * 0.80 + np.array((0.0, 0.075, 0.030)),
                    b=np.array((p[0] * 0.45, 0.052, p[2] + 0.104)):
                    S.capsule(X, Y, Z, a, b, 0.0054))
    hang.append(lambda X, Y, Z: S.capsule(X, Y, Z, guard + d2 * 0.075 + np.array((-0.020, 0.048, 0.020)),
                                          (0.034, 0.055, 1.418), 0.0050))
    add("sword_sling", S.su(*hang, k=0.002), (-0.245, -0.225, 0.780), (0.210, 0.120, 1.420),
        0.0014, "leather", "spine", "triplanar")


def build():
    build_skin()
    build_shirt()
    build_belt()
    build_shorts()
    build_stockings()
    build_shoes()
    build_hair()
    build_katana()
    return P


# ================================================================== СКЕЛЕТ
BONES = [
    # (имя, родитель, положение сустава в bind-позе)
    ("hips",       None,          (0.0, 0.005, 0.955)),
    ("spine",      "hips",        (0.0, 0.004, 1.058)),
    ("chest",      "spine",       (0.0, 0.0, 1.185)),
    ("neck",       "chest",       (0.0, 0.006, 1.442)),
    ("head",       "neck",        (0.0, 0.004, 1.502)),
    ("shoulder.R", "chest",       (0.068, 0.0, 1.390)),
    ("upperarm.R", "shoulder.R",  (0.1290, -0.004, 1.384)),
    ("forearm.R",  "upperarm.R",  ELBOW_R),
    ("hand.R",     "forearm.R",   WRIST_R),
    ("shoulder.L", "chest",       (-0.068, 0.0, 1.390)),
    ("upperarm.L", "shoulder.L",  (-0.1290, -0.004, 1.384)),
    ("forearm.L",  "upperarm.L",  (-ELBOW_R[0], ELBOW_R[1], ELBOW_R[2])),
    ("hand.L",     "forearm.L",   (-WRIST_R[0], WRIST_R[1], WRIST_R[2])),
    ("thigh.R",    "hips",        (HIP_R[0], 0.0, 0.902)),
    ("calf.R",     "thigh.R",     KNEE_R),
    ("foot.R",     "calf.R",      ANKLE_R),
    ("thigh.L",    "hips",        (-HIP_R[0], 0.0, 0.902)),
    ("calf.L",     "thigh.L",     (-KNEE_R[0], KNEE_R[1], KNEE_R[2])),
    ("foot.L",     "calf.L",      (-ANKLE_R[0], ANKLE_R[1], ANKLE_R[2])),
    ("sword",      "chest",       (-0.072, -0.178, 1.240)),
    ("hair_bun",   "head",        (0.0, -0.054, 1.700)),
]
