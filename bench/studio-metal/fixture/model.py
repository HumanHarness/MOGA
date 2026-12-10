"""Build an original articulated PMD stage robot and a four-second bone VMD."""

import math
import struct
import sys
from pathlib import Path

pack = lambda f, *x: struct.pack("<" + f, *x)


def name(s, n):
    return s.encode("ascii").ljust(n, b"\0")


out = Path(sys.argv[1])
bones = [("hips", -1, (0, 1.05, 0)), ("torso", 0, (0, 1.28, 0)), ("head", 1, (0, 2.10, 0))]
for sign, side in [(-1, "L"), (1, "R")]:
    for tag, parent, pos in [
        ("arm", 1, (0.49 * sign, 1.94, 0)),
        ("elbow", len(bones), (0.67 * sign, 1.51, 0)),
        ("leg", 0, (0.25 * sign, 1.03, 0)),
        ("knee", len(bones) + 2, (0.25 * sign, 0.55, 0)),
    ]:
        bones.append((tag + side, parent, pos))
parts = []


def oval(b, center, radii, material):
    parts.append((b, center, radii, material))


oval(0, (0, 1.10, 0), (0.42, 0.24, 0.27), 1)
oval(1, (0, 1.68, 0), (0.53, 0.50, 0.31), 0)
oval(2, (0, 2.35, 0), (0.49, 0.40, 0.34), 0)
oval(2, (0, 2.36, -0.235), (0.39, 0.21, 0.15), 1)
for sg in [-1, 1]:
    oval(2, (sg * 0.145, 2.37, -0.367), (0.065, 0.075, 0.032), 2)
for at, sg in [(3, -1), (7, 1)]:
    oval(at, (sg * 0.57, 1.76, 0), (0.18, 0.28, 0.19), 0)
    oval(at + 1, (sg * 0.70, 1.36, 0), (0.16, 0.25, 0.17), 2)
    oval(at + 2, (sg * 0.25, 0.83, 0), (0.19, 0.27, 0.22), 0)
    oval(at + 3, (sg * 0.25, 0.36, -0.04), (0.18, 0.27, 0.19), 1)
    oval(at + 3, (sg * 0.25, 0.14, -0.14), (0.23, 0.13, 0.32), 0)
verts = []
faces = []
mats = []
N = 40
M = 20
for mi, rgb in enumerate([(0.97, 0.48, 0.08), (0.06, 0.09, 0.15), (0.12, 0.91, 0.91)]):
    first = len(faces)
    for bi, ctr, rad, mat in parts:
        if mat != mi:
            continue
        start = len(verts)
        for j in range(M + 1):
            for i in range(N + 1):
                a = 2 * math.pi * i / N
                b = math.pi * j / M
                n = (math.sin(b) * math.cos(a), math.cos(b), math.sin(b) * math.sin(a))
                xyz = [v + r * h for v, r, h in zip(ctr, rad, n)]
                normal = [v / r for v, r in zip(n, rad)]
                l = math.hypot(*normal)
                verts.append(pack("8f2H2B", *xyz, *(v / l for v in normal), i / N, j / M, bi, bi, 100, 0))
        for j in range(M):
            for i in range(N):
                k = start + j * (N + 1) + i
                faces.extend([k, k + 1, k + N + 1, k + 1, k + N + 2, k + N + 1])
    mats.append(
        pack("11fbBI", *rgb, 1, 30, 0.45, 0.45, 0.45, *(v * 0.18 for v in rgb), -1, 0, len(faces) - first)
        + bytes(20)
    )
p = (
    b"Pmd"
    + pack("f", 1)
    + name("StageBot", 20)
    + name("Original stress fixture", 256)
    + pack("I", len(verts))
    + b"".join(verts)
    + pack("I", len(faces))
    + pack(str(len(faces)) + "H", *faces)
    + pack("I", len(mats))
    + b"".join(mats)
    + pack("H", len(bones))
)
for nm, parent, pos in bones:
    p += name(nm, 20) + pack("hhBh3f", parent, 0, 1, 0, *pos)
p += pack("HHBBIB", 0, 0, 0, 0, 0, 0) + bytes(1000) + pack("II", 0, 0)
(out / "stagebot.pmd").write_bytes(p)
keys = []
for bi, (nm, parent, pos) in enumerate(bones):
    for fr in range(0, 121, 10):
        phase = fr * math.pi / 30 + (math.pi if nm.endswith("R") else 0)
        angle = math.sin(phase) * (0.92 if bi > 2 else 0.14)
        axis = 2 if nm.startswith("arm") else (1 if bi == 2 else 0)
        q = [0, 0, 0, math.cos(angle / 2)]
        q[axis] = math.sin(angle / 2)
        keys.append(
            name(nm, 15)
            + pack("I7f", fr, 0, 0.07 * (1 - math.cos(phase * 2)) if bi == 0 else 0, 0, *q)
            + bytes(([20] * 8 + [107] * 8) * 4)
        )
(out / "step.vmd").write_bytes(
    name("Vocaloid Motion Data 0002", 30)
    + name("StageBot", 20)
    + pack("I", len(keys))
    + b"".join(keys)
    + pack("II", 0, 0)
)
print(len(verts), len(faces) // 3, len(bones), len(keys))
