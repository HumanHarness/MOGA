#!/bin/bash
# Build the private NSH host and display observer. Run inside heavy on the shared Mac.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
out=$(cd "${1:?prepared working directory}" && pwd)
native="$here/native"
export MOGA_TRIAL_LIB="$out/adapter" RUSTUP_TOOLCHAIN=stable
export CARGO_BUILD_JOBS=2 CARGO_PROFILE_RELEASE_LTO=false CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16
mkdir -p "$MOGA_TRIAL_LIB" "$out/nsh-runtime/macos"

if [[ ! -d "$out/nsh-src" ]]; then
    archive="$out/nsh.tar.gz"
    curl --fail --location --silent --show-error https://codeload.github.com/longbridge/nsh/tar.gz/refs/tags/v0.9.0 -o "$archive"
    (cd "$out" && echo '64f3df1a489d9ac7ae9d620e6b78634f93d7c6d651d1e2a1beb42fcc82786948  nsh.tar.gz' | shasum -a 256 --check)
    unpacked=$(mktemp -d "$out/nsh-source.XXXXXX")
    tar xzf "$archive" --strip-components=1 -C "$unpacked"
    python3 "$here/prepare.py" nsh "$unpacked"
    mv "$unpacked" "$out/nsh-src"
fi

cargo build --release --locked --manifest-path "$native/plans/Cargo.toml" --target-dir "$out/plans-target"
cp "$out/plans-target/release/libmoga_metal_preview.a" "$MOGA_TRIAL_LIB/libplans.a"
for unit in Adapter VideoStage CodeLayer; do
    clang++ -O2 -fobjc-arc -std=c++17 -Wno-deprecated-declarations -Wno-nullability-completeness -c "$native/$unit.mm" -o "$MOGA_TRIAL_LIB/$unit.o"
done
ar rcs "$MOGA_TRIAL_LIB/libadapter.a" "$MOGA_TRIAL_LIB"/{Adapter,VideoStage,CodeLayer}.o
(cd "$out/nsh-src" && cargo build --locked --release -p nsh-macos-host --features nshm --target-dir "$out/nsh-target")
ln -sf "$out/nsh-target/release/nsh-macos-host" "$out/nsh-runtime/macos/nsh-macos-host"
clang++ -Os -fobjc-arc -std=c++17 "$native/window-audit.mm" -framework AppKit -framework CoreGraphics -framework ScreenCaptureKit -framework CoreMedia -framework CoreVideo -o "$out/studio-audit"
