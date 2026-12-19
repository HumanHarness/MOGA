# The pinned reference for OpenColorIO's built-in transforms in MOGA (engine/format/src/ocio/builtin.rs): each style
# MOGA has, forward and inverse, run by OpenColorIO's own CPU processor on the same colours as reference.py, written
# to builtins.json, which `cargo test` in engine/format holds MOGA's evaluation to. Run it only to pin a new
# OpenColorIO or to add a style, never to make a test pass:
#
#   python3 -m venv /tmp/ocio && /tmp/ocio/bin/pip install opencolorio==2.6.0
#   /tmp/ocio/bin/python engine/fixture/ocio/builtins.py
#
# OPTIMIZATION_NONE and 32-bit float, as reference.py. OpenColorIO builds the built-in curves as 1D tables sampled
# from their formulas; MOGA evaluates the formulas, so the tests allow for the tables' interpolation.
import json, math, os, platform
import PyOpenColorIO as ocio

HERE = os.path.dirname(os.path.abspath(__file__))
assert ocio.__version__ == '2.6.0', f'pinned to OpenColorIO 2.6.0, found {ocio.__version__}'

# reference.py's colours, then codes across 0 to 1 for the curves
SAMPLES = [
    [0.18, 0.18, 0.18], [0.0, 0.0, 0.0], [1.0, 1.0, 1.0], [4.0, 4.0, 4.0], [16.0, 12.0, 9.0],
    [1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0], [0.9, 0.1, 0.05], [0.05, 0.7, 0.9],
    [-0.05, 0.2, 0.5], [0.5, -0.1, -0.02], [0.45, 0.3, 0.22], [0.004, 0.002, 0.001], [-0.5, -0.5, -0.5],
    [0.1, 0.25, 0.4], [0.5, 0.6, 0.75], [0.03, 0.09, 0.95],
]

STYLES = [
    'UTILITY - ACES-AP0_to_CIE-XYZ-D65_BFD', 'UTILITY - ACES-AP1_to_CIE-XYZ-D65_BFD',
    'UTILITY - ACES-AP1_to_LINEAR-REC709_BFD',
    'CURVE - ACEScct-LOG_to_LINEAR', 'ACEScct_to_ACES2065-1', 'ACEScc_to_ACES2065-1', 'ACEScg_to_ACES2065-1',
    'ADX10_to_ACES2065-1', 'ADX16_to_ACES2065-1',
    'ACES-LMT - ACES 1.3 Reference Gamut Compression',
    'CANON_CLOG2-CGAMUT_to_ACES2065-1', 'CURVE - CANON_CLOG2_to_LINEAR',
    'CANON_CLOG3-CGAMUT_to_ACES2065-1', 'CURVE - CANON_CLOG3_to_LINEAR',
    'APPLE_LOG_to_ACES2065-1', 'APPLE_LOG-APPLEWG_to_ACES2065-1', 'CURVE - APPLE_LOG_to_LINEAR',
    'DISPLAY - CIE-XYZ-D65_to_REC.1886-REC.709', 'DISPLAY - CIE-XYZ-D65_to_REC.1886-REC.709 - MIRROR NEGS',
    'DISPLAY - CIE-XYZ-D65_to_REC.1886-REC.2020', 'DISPLAY - CIE-XYZ-D65_to_REC.1886-REC.2020 - MIRROR NEGS',
    'DISPLAY - CIE-XYZ-D65_to_G2.2-REC.709', 'DISPLAY - CIE-XYZ-D65_to_G2.2-REC.709 - MIRROR NEGS',
    'DISPLAY - CIE-XYZ-D65_to_sRGB', 'DISPLAY - CIE-XYZ-D65_to_sRGB - MIRROR NEGS',
    'DISPLAY - CIE-XYZ-D65_to_G2.6-P3-D65', 'DISPLAY - CIE-XYZ-D65_to_G2.6-P3-D65 - MIRROR NEGS',
    'DISPLAY - CIE-XYZ-D65_to_DisplayP3', 'DISPLAY - CIE-XYZ-D65_to_DisplayP3-HDR',
    'CURVE - ST-2084_to_LINEAR', 'CURVE - LINEAR_to_ST-2084',
    'DISPLAY - CIE-XYZ-D65_to_REC.2100-PQ', 'DISPLAY - CIE-XYZ-D65_to_ST2084-P3-D65',
    'CURVE - HLG-OETF-INVERSE', 'CURVE - HLG-OETF', 'DISPLAY - CIE-XYZ-D65_to_REC.2100-HLG-1000nit',
] + ['ACES-OUTPUT - ACES2065-1_to_CIE-XYZ-D65 - ' + s + '_2.0' for s in [
    # the ACES 2.0 output transforms (#2007): D65, then a D60 white simulated
    'SDR-100nit-REC709', 'SDR-100nit-P3-D65', 'HDR-108nit-P3-D65', 'HDR-300nit-P3-D65', 'HDR-500nit-P3-D65',
    'HDR-1000nit-P3-D65', 'HDR-2000nit-P3-D65', 'HDR-4000nit-P3-D65', 'HDR-500nit-REC2020', 'HDR-1000nit-REC2020',
    'HDR-2000nit-REC2020', 'HDR-4000nit-REC2020',
    'SDR-100nit-REC709-D60-in-REC709-D65', 'SDR-100nit-REC709-D60-in-P3-D65', 'SDR-100nit-REC709-D60-in-REC2020-D65',
    'SDR-100nit-P3-D60-in-P3-D65', 'SDR-100nit-P3-D60-in-XYZ-E', 'HDR-108nit-P3-D60-in-P3-D65',
    'HDR-300nit-P3-D60-in-XYZ-E', 'HDR-500nit-P3-D60-in-P3-D65', 'HDR-1000nit-P3-D60-in-P3-D65',
    'HDR-2000nit-P3-D60-in-P3-D65', 'HDR-4000nit-P3-D60-in-P3-D65', 'HDR-500nit-P3-D60-in-REC2020-D65',
    'HDR-1000nit-P3-D60-in-REC2020-D65', 'HDR-2000nit-P3-D60-in-REC2020-D65', 'HDR-4000nit-P3-D60-in-REC2020-D65',
    'HDR-500nit-REC2020-D60-in-REC2020-D65', 'HDR-1000nit-REC2020-D60-in-REC2020-D65',
    'HDR-2000nit-REC2020-D60-in-REC2020-D65', 'HDR-4000nit-REC2020-D60-in-REC2020-D65',
]]

config = ocio.Config.CreateRaw()

def run(style, direction):
    t = ocio.BuiltinTransform(style=style, direction=direction)
    proc = config.getProcessor(t).getOptimizedCPUProcessor(ocio.BIT_DEPTH_F32, ocio.BIT_DEPTH_F32, ocio.OPTIMIZATION_NONE)
    # JSON has no NaN or infinities: written as text
    return [[v if math.isfinite(v) else str(v) for v in proc.applyRGB(list(s))] for s in SAMPLES]

rows = []
for style in STYLES:
    for name, d in (('forward', ocio.TRANSFORM_DIR_FORWARD), ('inverse', ocio.TRANSFORM_DIR_INVERSE)):
        rows.append({'style': style, 'direction': name, 'rgb': run(style, d)})

reference = {
    'generator': 'engine/fixture/ocio/builtins.py',
    'opencolorio': ocio.__version__,
    'platform': f'{platform.system()} {platform.machine()}, Python {platform.python_version()}',
    'optimisation': 'OPTIMIZATION_NONE, BIT_DEPTH_F32',
    'samples': SAMPLES,
}
lines = ['{'] + [f'"{k}": {json.dumps(v)},' for k, v in reference.items()]
lines.append('"styles": [\n' + ',\n'.join('  ' + json.dumps(r) for r in rows) + '\n]')
lines.append('}')
with open(os.path.join(HERE, 'builtins.json'), 'w', newline='\n') as f:
    f.write('\n'.join(lines) + '\n')
print(f'{len(STYLES)} styles both ways on {len(SAMPLES)} colours')
