#!/usr/bin/env bash
# Parity of the native painter against MOGA's own Chrome render, on what the tracer covers: the composition is copied
# with every element the display list skips taken out, rendered as stills by `moga still`, painted by mogapaint, and
# both are compared on a black matte. Motion blur and a lens's depth-of-field blur (tracer 5) are taken out of both
# unless KEEP_MOTION_BLUR is set.  Usage: parity.sh <project> <composition> <frame> [<frame>…]
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(cd "$HERE/../../.." && pwd)
PROJ=$(cd "$1" && pwd); COMP=$2; shift 2
WORK=$(mktemp -d /tmp/parity.XXXX); cp -r "$PROJ" "$WORK/p"
cd "$REPO"
SKIP=$(for f in "$@"; do node "$HERE/display-list.ts" "$WORK/p" "$COMP" "$f"; done | node -e '
let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const by={},todo=new Set();
for(const l of s.trim().split("\n")){const f=JSON.parse(l);for(const x of f.skipped)(by[x.in||process.argv[1]]??=new Set()).add(x.id);for(const t of f.todo)todo.add(t)}
console.log(JSON.stringify({by:Object.fromEntries(Object.entries(by).map(([k,v])=>[k,[...v]])),todo:[...todo]}))})' "$COMP")
node -e '
const fs=require("fs"),[dir,skip]=process.argv.slice(1),{by}=JSON.parse(skip);
const still=(o)=>{if(o&&typeof o==="object"){if(!Array.isArray(o)){delete o.motionBlur;delete o.shutter;if(o.lens!==undefined)delete o.aperture;}Object.values(o).forEach(still);}};
for(const file of fs.readdirSync(dir).filter(f=>f.endsWith(".json"))){const d=JSON.parse(fs.readFileSync(dir+"/"+file));const ids=new Set(by[file.slice(0,-5)]||[]);
const strip=(ls)=>ls&&ls.filter(l=>!ids.has(l.id)).map(l=>({...l,elements:strip(l.elements)}));
if(!process.env.KEEP_MOTION_BLUR)still(d);
if(d.elements)d.elements=strip(d.elements);if(d.layers)d.layers=strip(d.layers);(d.scenes||[]).forEach(s=>s.layers=strip(s.layers));fs.writeFileSync(dir+"/"+file,JSON.stringify(d))}' "$WORK/p/compositions" "$SKIP"
mkdir -p "$WORK/native"
for f in "$@"; do
  node cli/moga.ts still --project "$WORK/p" --composition "$COMP" --t "$(node -e "const c=JSON.parse(require('fs').readFileSync('$WORK/p/compositions/$COMP.json'));console.log($f/(c.meta.fps||30))")" --json >/dev/null
  node "$HERE/display-list.ts" "$WORK/p" "$COMP" "$f"
done | "$HERE/../vello/target/release/mogapaint" "$WORK/native" --matte '#000000' 2>"$WORK/paint.json"
python3 - "$WORK" "$COMP" "$SKIP" "$@" <<'PY'
import sys, glob, json, numpy as np
from PIL import Image
work, comp, skip, frames = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4:]
for f in frames:
    ch = Image.open(glob.glob(f"{work}/p/out/stills/{comp}/f{int(f):05d}.png")[0]).convert('RGBA')
    bg = Image.new('RGBA', ch.size, (0, 0, 0, 255)); bg.alpha_composite(ch); c = np.asarray(bg.convert('RGB')).astype(int)
    n = np.asarray(Image.open(f"{work}/native/f{int(f):05d}.ppm").convert('RGB')).astype(int)
    d = np.abs(c - n).max(axis=2); best = d
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1): best = np.minimum(best, np.abs(c - np.roll(np.roll(n, dy, 0), dx, 1)).max(axis=2))
    mse = ((c - n) ** 2).mean(); psnr = 99 if mse == 0 else 10 * np.log10(255 ** 2 / mse)
    side = np.concatenate([c, n, np.repeat(np.clip(d * 4, 0, 255)[:, :, None], 3, axis=2)], axis=1).astype('uint8')
    Image.fromarray(side).save(f"{work}/cmp-{comp}-{f}.png")
    print(json.dumps({"composition": comp, "frame": int(f), "psnr": round(psnr, 1), "over8": round(100 * (d > 8).mean(), 2), "over32_1px": round(100 * (best > 32).mean(), 2), "skipped": json.loads(skip)["by"], "todo": json.loads(skip)["todo"], "cmp": f"{work}/cmp-{comp}-{f}.png"}))
PY
cat "$WORK/paint.json"
