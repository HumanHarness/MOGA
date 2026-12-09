#!/usr/bin/env bash
# perf.ts over the scenes the tracers cover, plus the M3e heavy poster (about 1,350 m3e-shape elements, made as
# scripts/ui-heavy.ts makes it). One JSON line a scene into <out> (default perf.jsonl).  Usage: perf-all.sh [out]
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(cd "$HERE/../../.." && pwd)
OUT=${1:-perf.jsonl}; : > "$OUT"
POSTER=${POSTER:-/tmp/moga-heavy-poster}
if [ ! -f "$POSTER/compositions/poster.json" ]; then
  rm -rf "$POSTER"; cp -r "$REPO/examples/sample" "$POSTER"
  rm -rf "$POSTER/compositions"/* "$POSTER/media"; mkdir -p "$POSTER/media" "$POSTER/ref"
  ffmpeg -v error -f lavfi -i testsrc2=s=1080x1350:d=1 -frames:v 1 -y "$POSTER/ref/card.png"
  echo '{"image":"ref/card.png","composition":"poster","duration":10,"colors":12,"density":2}' > "$POSTER/poster.json"
  node "$REPO/scripts/m3e-poster.ts" "$POSTER" >/dev/null
fi
cd "$REPO"
while read -r proj comp frames; do
  echo "== $comp" >&2
  node "$HERE/perf.ts" "$proj" "$comp" --frames "$frames" ${SKIP:+--skip $SKIP} | tee -a "$OUT"
done <<LIST
examples/transitions slideshow 240
examples/transitions showcase 240
examples/depth depth 240
examples/sample-en moga-promo 240
examples/sample-en el-type-name-hold 240
examples/sample-en el-panel-taste 240
$POSTER poster 150
LIST
