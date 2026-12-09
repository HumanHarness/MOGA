#!/usr/bin/env python3
# The faces MOGA's stage page loads (runtime/stage.html's @fontsource sheets and runtime/m3e.css), unpacked from woff2
# into plain OpenType files a native painter can read, with a manifest of each @font-face: family, weight (or range),
# style and unicode-range. mogapaint registers every face under its CSS family with its range, so a character finds its
# face as Chrome's unicode-range fallback finds it.
#   python3 fonts.py <out dir>   → <out dir>/manifest.json and one .otf per face
import base64, io, json, os, re, sys
from fontTools.ttLib import TTFont

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../..'))
out = sys.argv[1] if len(sys.argv) > 1 else '/tmp/moga-fonts'
os.makedirs(out, exist_ok=True)

def faces(css: str, base: str):
    for block in re.findall(r'@font-face\s*\{(.*?)\}', css, re.S):
        get = lambda k: (m.group(1).strip() if (m := re.search(rf'{k}\s*:\s*([^;]+);?', block)) else None)
        src = re.search(r"url\((?:'|\")?([^)'\"]+?\.woff2|data:font/woff2;base64,[^)'\"]+)(?:'|\")?\)", block)
        if not src: continue
        url = src.group(1)
        data = base64.b64decode(url.split(',', 1)[1]) if url.startswith('data:') else open(os.path.join(base, url), 'rb').read()
        yield {
            'family': get('font-family').strip('\'"'),
            'weight': [int(w) for w in (get('font-weight') or '400').split()],
            'style': get('font-style') or 'normal',
            # U+4??: a wildcard range, U+400-4FF
            'ranges': [[int(a.replace('?', '0'), 16), int((b or a).replace('?', 'F'), 16)] for a, b in re.findall(r'U\+([0-9A-Fa-f?]+)(?:-([0-9A-Fa-f]+))?', get('unicode-range') or 'U+0-10FFFF')],
            'data': data,
        }

stage = open(f'{REPO}/runtime/stage.html').read()
sheets = [(open(os.path.join(REPO, 'runtime', h)).read(), os.path.dirname(os.path.join(REPO, 'runtime', h))) for h in re.findall(r'href="(\.\./node_modules/@fontsource/[^"]+\.css)"', stage)]
sheets.append((open(f'{REPO}/runtime/m3e.css').read(), f'{REPO}/runtime'))
manifest = []
for css, base in sheets:
    for f in faces(css, base):
        name = f"{re.sub(r'[^a-z0-9]+', '-', f['family'].lower())}-{len(manifest):04d}.otf"
        font = TTFont(io.BytesIO(f.pop('data')))
        font.flavor = None
        font.save(os.path.join(out, name))
        manifest.append({**f, 'file': name})
json.dump(manifest, open(os.path.join(out, 'manifest.json'), 'w'))
print(f'{len(manifest)} faces → {out}')
