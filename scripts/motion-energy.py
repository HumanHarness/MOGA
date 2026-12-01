#!/usr/bin/env python3
"""Compare the pace of two films: per-frame motion energy (mean absolute change between frames, small grey copy).

  python3 scripts/motion-energy.py <reference.mp4> <render.mp4> <seconds> [--json out.json] [--parts 0,9.5,11.8,...]

Prints each second's mean energy and peak time for both, and the correlation per part: near 1, the two move
at the same moments with the same rhythm; a peak that comes earlier or later shows as a shifted peak time.
"""
import json, subprocess, sys
import numpy as np


def energy(path, dur, w=160, h=90):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-t', str(dur), '-i', path, '-vf', f'scale={w}:{h},format=gray', '-r', '30', '-f', 'rawvideo', '-'],
                         capture_output=True, check=True).stdout
    a = np.frombuffer(raw, np.uint8).reshape(-1, h, w).astype(np.float32)
    return np.abs(np.diff(a, axis=0)).mean(axis=(1, 2))


def main(argv):
    ref, mine, dur = argv[0], argv[1], float(argv[2])
    opts = dict(zip(argv[3::2], argv[4::2]))
    a, b = energy(ref, dur), energy(mine, dur)
    n = min(len(a), len(b))
    a, b = a[:n], b[:n]
    for s in range(n // 30):
        sa, sb = a[s * 30:(s + 1) * 30], b[s * 30:(s + 1) * 30]
        print(f'{s:3d}s  ref {sa.mean():6.2f} peak {s + sa.argmax() / 30:6.2f}   render {sb.mean():6.2f} peak {s + sb.argmax() / 30:6.2f}')
    cuts = [float(x) for x in opts.get('--parts', f'0,{dur}').split(',')]
    for t0, t1 in zip(cuts, cuts[1:]):
        x, y = a[int(t0 * 30):int(t1 * 30)], b[int(t0 * 30):int(t1 * 30)]
        print(f'{t0:6.2f}–{t1:6.2f} s  r = {np.corrcoef(x, y)[0, 1]:.2f}')
    print(f'whole        r = {np.corrcoef(a, b)[0, 1]:.2f}')
    if '--json' in opts:
        json.dump({'ref': a.round(2).tolist(), 'render': b.round(2).tolist()}, open(opts['--json'], 'w'))


if __name__ == '__main__':
    main(sys.argv[1:])
