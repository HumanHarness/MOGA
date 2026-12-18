# Writes the LUTs of the mini-v1 colour configuration (engine/fixture/ocio/mini-v1/luts/): deterministic, so the
# committed files can be checked against this script (python3 make-luts.py --check). Plain Python, no packages.
#
#   film-look.cube    a 9-point 3D table from Film Log codes to display-linear light: an S-curve per channel and
#                     some crosstalk between channels, so tetrahedral and trilinear reads differ measurably
#   film-curve.spi1d  a 1D table from Film Log codes to scene-linear light (Cineon's printing density curve) over
#                     a domain of -0.125 to 1.125, so a code below black or above white is read inside the table
import math, os, sys

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'mini-v1', 'luts')

def cube() -> str:
    n = 9
    mix = [[0.86, 0.10, 0.04], [0.06, 0.88, 0.06], [0.03, 0.09, 0.88]]
    s = lambda x: x * x * (3 - 2 * x)
    rows = ['TITLE "MOGA mini-v1 film look"', '# Film Log codes in, display-linear light out', f'LUT_3D_SIZE {n}', '']
    for b in range(n):
        for g in range(n):
            for r in range(n):
                c = [s(v / (n - 1)) for v in (r, g, b)]
                out = [min(1.0, max(0.0, sum(m * v for m, v in zip(row, c)))) ** 1.1 for row in mix]
                rows.append(' '.join(f'{v:.6f}' for v in out))
    return '\n'.join(rows) + '\n'

def spi1d() -> str:
    n, lo, hi = 64, -0.125, 1.125
    gain = lambda code: 10 ** ((code * 1023 - 685) / 300)
    black = gain(95 / 1023)
    rows = ['Version 1', f'From {lo} {hi}', f'Length {n}', 'Components 1', '{']
    for i in range(n):
        code = lo + (hi - lo) * i / (n - 1)
        rows.append(f'    {(gain(code) - black) / (1 - black):.8f}')
    rows.append('}')
    return '\n'.join(rows) + '\n'

files = {'film-look.cube': cube(), 'film-curve.spi1d': spi1d()}
check = '--check' in sys.argv
for name, text in files.items():
    path = os.path.join(HERE, name)
    if check:
        with open(path, newline='') as f:
            if f.read() != text:
                sys.exit(f'{path} differs from what make-luts.py writes')
    else:
        with open(path, 'w', newline='') as f:
            f.write(text)
print('checked' if check else 'written', ', '.join(files))
