#!/bin/bash
# Stage a disposable copy of the current commit and build its two fixture compositions.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
out=$(cd "${1:?working directory}" && pwd)
studio="$out/studio-work"
project="$out/app-project"
if [[ -e "$studio" || -e "$project" ]]; then
    echo "Choose a fresh directory for the Studio and fixture." >&2
    exit 1
fi
[[ -x "$repo/node_modules/.bin/esbuild" ]] || { echo 'Install checkout dependencies with pnpm install --frozen-lockfile.' >&2; exit 1; }
mkdir "$studio"
git -C "$repo" archive HEAD | tar xf - -C "$studio"
ln -s "$repo/node_modules" "$studio/node_modules"
python3 "$here/prepare.py" studio "$studio"

mkdir -p "$project"/{media,compositions} "$out/model-src"
cp "$here/fixture/"quad-*.json "$project/compositions/"
echo '{"name":"4K PQ multicam and MMD","lang":"en"}' > "$project/moga.json"
# Three r169 includes the MMD loader used for the reviewed frames.
npm install --prefix "$out/model-src" --ignore-scripts --no-fund --no-audit --no-save three@0.169.0
cp "$here/fixture/mmd-camera.js" "$out/model-src/"
"$repo/node_modules/.bin/esbuild" "$out/model-src/mmd-camera.js" --bundle --minify --format=esm --outfile="$project/media/mmd-camera.js"
cp "$out/model-src/node_modules/three/LICENSE" "$project/media/three.LICENSE"
python3 "$here/fixture/model.py" "$project/media"

# Remux two public Apple HDR renditions. An existing copy avoids the network transfer.
base=https://devstreaming-cdn.apple.com/videos/streaming/examples/adv_dv_atmos
for i in 0 1; do
    file="$project/media/track$i.mp4"
    if [[ -n "${2:-}" ]]; then
        cp -c "$2/track$i.mp4" "$file" || cp "$2/track$i.mp4" "$file"
    else
        rendition=$((798-i))
        ffmpeg -nostdin -loglevel error -i "$base/Job8208634a-0add-4223-9782-600c14a70339-139240443-hls_bundle_hdrhls${rendition}_hdr10plus/prog_index.m3u8" \
            -map 0:v:0 -an -c copy -tag:v hvc1 -movflags +faststart "$file"
    fi
    ln "$file" "$project/media/track$((i+2)).mp4"
done
(cd "$studio" && node --input-type=module - "$project" <<'JS'
import { idOf } from './ops/media-ids.ts';
for (let i = 0; i < 4; ++i) {
    if (idOf(process.argv[2], `media/track${i}.mp4`) !== `track${i}`) throw Error('Missing fixture media');
}
JS
)
