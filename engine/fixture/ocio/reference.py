# The pinned reference for MOGA's colour configurations (docs/decisions/colour.md#ocio): OpenColorIO's own CPU
# processor run on the mini-v1 fixture, written to mini-v1/reference.json, which `cargo test` in engine/format holds
# MOGA's evaluation to. Run it only to pin a new OpenColorIO or a new fixture version, never to make a test pass:
#
#   python3 -m venv /tmp/ocio && /tmp/ocio/bin/pip install opencolorio==2.6.0
#   /tmp/ocio/bin/python engine/fixture/ocio/reference.py
#
# OpenColorIO evaluates in single precision with no optimisation (OPTIMIZATION_NONE): each op as the config writes
# it, with exact powers and logarithms. Its default processor (approximate powers and logarithms, ops folded
# together) is also run, and how far it lands from the exact one is recorded beside the figures as `defaultSpread`.
# The figures come from the Linux wheel, whose camera Log break point is taken in double precision
# (engine/format/src/ocio/ops.rs).
import hashlib, json, math, os, platform
import PyOpenColorIO as ocio

HERE = os.path.dirname(os.path.abspath(__file__))
FIXTURE = os.path.join(HERE, 'mini-v1')
assert ocio.__version__ == '2.6.0', f'pinned to OpenColorIO 2.6.0, found {ocio.__version__}'

# grey, black, white, above white, saturated primaries and secondaries, colours outside Rec.709 (negative parts),
# a skin tone, and values past what the 1D table's domain covers
SAMPLES = [
    [0.18, 0.18, 0.18], [0.0, 0.0, 0.0], [1.0, 1.0, 1.0], [4.0, 4.0, 4.0], [16.0, 12.0, 9.0],
    [1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0], [0.9, 0.1, 0.05], [0.05, 0.7, 0.9],
    [-0.05, 0.2, 0.5], [0.5, -0.1, -0.02], [0.45, 0.3, 0.22], [0.004, 0.002, 0.001], [-0.5, -0.5, -0.5],
]

# (from, to): every kind of transform the subset has, both ways where it inverts, names, aliases and roles
PAIRS = [
    ('ACEScg', 'Linear Rec.709'), ('Linear Rec.709', 'ACEScg'),
    ('Linear Rec.709', 'Camera Log'), ('Camera Log', 'Linear Rec.709'),
    ('Linear Rec.709', 'Film Log'), ('Film Log (table)', 'Linear Rec.709'), ('Linear Rec.709', 'Film Log (table)'),
    ('sRGB Encoded', 'ACEScg'), ('Gamma 2.2', 'srgb_texture'),
    ('Linear Rec.709', 'Graded Film'), ('Graded Film', 'Linear Rec.709'),
    ('Linear Rec.709', 'Graded Film (ASC)'), ('Graded Film (ASC)', 'Linear Rec.709'),
    ('Linear Rec.709', 'Squeezed'), ('Squeezed', 'Linear Rec.709'),
    ('ACEScg', 'sRGB Display'), ('Camera Log', 'sRGB Display'), ('sRGB Display', 'Film Log'),
    ('compositing_log', 'lin_rec709'), ('Raw', 'sRGB Display'),
]
# the view transform read trilinearly instead: the same pair through a config whose default is the other one
TRILINEAR = [('ACEScg', 'sRGB Display')]

def run(config, src, dst, optimisation):
    proc = config.getProcessor(src, dst).getOptimizedCPUProcessor(ocio.BIT_DEPTH_F32, ocio.BIT_DEPTH_F32, optimisation)
    return [proc.applyRGB(list(s)) for s in SAMPLES]

def convert(config, pairs):
    out, spread = [], 0.0
    for src, dst in pairs:
        exact = run(config, src, dst, ocio.OPTIMIZATION_NONE)
        default = run(config, src, dst, ocio.OPTIMIZATION_DEFAULT)
        for e, d in zip(exact, default):
            for a, b in zip(e, d):
                spread = max(spread, abs(a - b) / max(1.0, abs(a)))
        # JSON has no infinities: a value past the largest float (a Log curve decoding a huge code) is written as text
        rgb = [[v if math.isfinite(v) else str(v) for v in e] for e in exact]
        out.append({'from': src, 'to': dst, 'rgb': rgb})
    return out, spread

config = ocio.Config.CreateFromFile(os.path.join(FIXTURE, 'config.ocio'))
config.validate()
conversions, spread = convert(config, PAIRS)
trilinear = ocio.Config.CreateFromFile(os.path.join(FIXTURE, 'config.ocio'))
trilinear.setDefaultViewTransformName('Film Look Trilinear')
tri, spread2 = convert(trilinear, TRILINEAR)
for t in tri:
    t['defaultViewTransform'] = 'Film Look Trilinear'

# displays and views (#2006): the working space through a view's looks, its view transform and its display's space,
# as OpenColorIO's DisplayViewTransform runs them; the views with looks are added to a copy of the config in memory
VIEWS = [
    ('ACEScg', 'sRGB', 'Film'), ('Linear Rec.709', 'sRGB', 'Film (trilinear)'), ('Camera Log', 'sRGB', 'Film'),
    ('ACEScg', 'sRGB', 'Raw'), ('ACEScg', 'sRGB', 'Film Warm'), ('ACEScg', 'sRGB', 'Film Cool'),
]
LOOK_VIEWS = (
    '    - !<View> {name: Raw, colorspace: Raw}\n'
    '    - !<View> {name: Film Warm, view_transform: Film Look, display_colorspace: sRGB Display, looks: +Warm}\n'
    '    - !<View> {name: Film Cool, view_transform: Film Look, display_colorspace: sRGB Display, looks: -Warm}'
)

def views_config():
    with open(os.path.join(FIXTURE, 'config.ocio')) as f:
        text = f.read()
    text = text.replace('    - !<View> {name: Raw, colorspace: Raw}', LOOK_VIEWS)
    text = text.replace('active_views: [Film, Film (trilinear), Raw]', 'active_views: []')
    c = ocio.Config.CreateFromStream(text)
    c.setWorkingDir(FIXTURE)
    return c

def run_view(config, src, display, view):
    t = ocio.DisplayViewTransform(src=src, display=display, view=view)
    proc = config.getProcessor(t).getOptimizedCPUProcessor(ocio.BIT_DEPTH_F32, ocio.BIT_DEPTH_F32, ocio.OPTIMIZATION_NONE)
    return [[v if math.isfinite(v) else str(v) for v in proc.applyRGB(list(s))] for s in SAMPLES]

vc = views_config()
views = [{'from': src, 'display': d, 'view': v, 'rgb': run_view(vc, src, d, v)} for src, d, v in VIEWS]

def sha(path):
    with open(path, 'rb') as f:
        return hashlib.sha256(f.read()).hexdigest()

files = {}
for root, _, names in os.walk(FIXTURE):
    for n in sorted(names):
        p = os.path.join(root, n)
        rel = os.path.relpath(p, FIXTURE).replace(os.sep, '/')
        if rel != 'reference.json':
            files[rel] = sha(p)

reference = {
    'generator': 'engine/fixture/ocio/reference.py',
    'opencolorio': ocio.__version__,
    'platform': f'{platform.system()} {platform.machine()}, Python {platform.python_version()}',
    'optimisation': 'OPTIMIZATION_NONE, BIT_DEPTH_F32',
    'defaultSpread': max(spread, spread2),
    'files': dict(sorted(files.items())),
    'samples': SAMPLES,
    'conversions': conversions + tri,
    'views': views,
}
# one line per conversion, so a change to one shows as one line in a diff
lines = ['{']
for i, (k, v) in enumerate(reference.items()):
    end = ',' if i < len(reference) - 1 else ''
    if k in ('conversions', 'views'):
        rows = ',\n'.join('  ' + json.dumps(c) for c in v)
        lines.append(f'"{k}": [\n{rows}\n]{end}')
    else:
        lines.append(f'"{k}": {json.dumps(v)}{end}')
lines.append('}')
with open(os.path.join(FIXTURE, 'reference.json'), 'w', newline='\n') as f:
    f.write('\n'.join(lines) + '\n')
print(f"{len(reference['conversions'])} conversions of {len(SAMPLES)} samples; default processor within {reference['defaultSpread']:.2e}")
