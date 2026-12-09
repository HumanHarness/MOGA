#!/usr/bin/env bash
# Runs every engine on the same 1080p scene and prints one JSON line each. Usage: ./run.sh [outdir]
# Needs node, cargo, ffmpeg (for the encode rows). FONT defaults to Arial Bold on macOS.
set -u
cd "$(dirname "$0")"
export OUT="${1:-$PWD/out}"; mkdir -p "$OUT"
[ -z "${FONT:-}" ] && [ -f "/System/Library/Fonts/Supplemental/Arial Bold.ttf" ] && export FONT="/System/Library/Fonts/Supplemental/Arial Bold.ttf"
NCPU=$(sysctl -n hw.perflevel0.physicalcpu 2>/dev/null || nproc)
echo "{\"machine\":\"$(sysctl -n machdep.cpu.brand_string 2>/dev/null || uname -m)\",\"pcores\":$NCPU,\"load\":\"$(uptime | sed 's/.*load averages*: //')\"}"
[ -d node_modules ] || npm i --silent
node js/chrome-dom.mjs 60
CHROME_CHANNEL=chrome node js/chrome-dom.mjs 60 2>/dev/null
CHROME_CHANNEL=chrome HEADED=1 node js/chrome-dom.mjs 60 2>/dev/null
node js/node-canvas.mjs 60 1
node js/node-canvas.mjs 240 "$NCPU"
node js/takumi.mjs 30 1
node js/takumi.mjs 120 "$NCPU"
(cd vello && cargo build --release -q 2>&1 | tail -3)
./vello/target/release/vbench render 240 "$FONT"
./vello/target/release/vbench readback 240 "$FONT"
(cd "$OUT" && "$OLDPWD/vello/target/release/vbench" shot 5 "$FONT" && ffmpeg -loglevel error -y -i vello-frame30.ppm out-vello.png && rm vello-frame30.ppm)
if command -v ffmpeg >/dev/null; then
  for C in h264_videotoolbox libx264; do
    S=$(python3 -c "import time;print(time.time())")
    ./vello/target/release/vbench pipe 240 "$FONT" 2>/dev/null | ffmpeg -loglevel error -y -f rawvideo -pix_fmt rgba -s 1920x1080 -r 60 -i - -c:v $C -b:v 20M -pix_fmt yuv420p "$OUT/vello-$C.mp4"
    E=$(python3 -c 'import time;print(time.time())')
    python3 -c "print('{\"engine\":\"vello gpu + readback + ffmpeg $C\",\"frames\":240,\"wallSeconds\":%.2f,\"msPerFrame\":%.1f}' % ($E-$S, ($E-$S)*1000/240))"
  done
  node format/render.mjs format/sample.vf.xml "$OUT/format-x264.mp4" "$NCPU"
  CODEC=videotoolbox node format/render.mjs format/sample.vf.xml "$OUT/format-vt.mp4" "$NCPU"
fi
