#!/usr/bin/env bash
# stage-bench.ts over the heavy scenes at 60 and 120 fps (fps-variant.ts makes each rate from a copy), each with the
# page engine and the native engine, in Chromium and WebKit: one JSON line a run into <out> (default stage-bench.jsonl).
# 4 s of each scene: from its start, or from where its blur and motion blur are heaviest (a third column, seconds). The M3e poster is made as perf-all.sh makes it.  Usage: stage-bench-all.sh [out]
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(cd "$HERE/../../.." && pwd)
OUT=${1:-stage-bench.jsonl}; : > "$OUT"
WORK=${WORK:-/tmp/moga-stage-bench}; mkdir -p "$WORK"
POSTER=$WORK/poster
if [ ! -f "$POSTER/compositions/poster.json" ]; then
  rm -rf "$POSTER"; cp -r "$REPO/examples/sample" "$POSTER"
  rm -rf "$POSTER/compositions"/* "$POSTER/media"; mkdir -p "$POSTER/media" "$POSTER/ref"
  ffmpeg -v error -f lavfi -i testsrc2=s=1080x1350:d=1 -frames:v 1 -y "$POSTER/ref/card.png"
  echo '{"image":"ref/card.png","composition":"poster","duration":10,"colors":12,"density":2}' > "$POSTER/poster.json"
  node "$REPO/scripts/m3e-poster.ts" "$POSTER" >/dev/null
fi
BROWSERS=${BROWSERS:-chromium webkit}
while read -r proj comp from; do
  # ONLY="el-panel-taste@6 poster": just those (scene, @start when it has one)
  if [ -n "${ONLY:-}" ] && [[ " $ONLY " != *" $comp${from:+@$from} "* ]]; then continue; fi
  for fps in ${RATES:-60 120}; do
    name=$(basename "$proj")
    v="$WORK/$name-$fps"
    [ -d "$v" ] || node "$HERE/fps-variant.ts" "$proj" "$v" "$fps" >/dev/null
    for b in $BROWSERS; do
      for e in page native; do
        echo "== $comp ${from:-0}s $fps fps $b $e" >&2
        node "$HERE/stage-bench.ts" "$v" "$comp" "$e" "$b" --frames $((fps * 4)) --seconds 4 --from "${from:-0}" | tee -a "$OUT" || true
      done
    done
  done
done <<LIST
$REPO/examples/sample-en el-panel-taste
$REPO/examples/sample-en el-panel-taste 6
$REPO/examples/sample-en moga-promo 6
$REPO/examples/sample-en moga-promo 88
$REPO/examples/sample-en el-type-name-hold
$REPO/examples/sample-en moga-promo
$REPO/examples/depth depth
$REPO/examples/transitions slideshow
$POSTER poster
LIST
