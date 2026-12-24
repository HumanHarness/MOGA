#!/usr/bin/env bash
# FFmpeg as the Linux app carries it (issue #1257, docs/decisions/media.md backlog 12): built from pinned sources under
# the LGPL, with no GPL part (x264, x265) in it, and NVIDIA's and VA-API's hardware decoding and encoding.
#
#   scripts/linux-ffmpeg.sh            # builds once per version of this file, then prints the folder
#   MOGA_FFMPEG_DIR=/elsewhere scripts/linux-ffmpeg.sh
#
# The folder holds
#   bin/ffmpeg, bin/ffprobe   what MOGA runs: every decoder; H.264 by NVENC, VA-API or OpenH264, HEVC by NVENC or VA-API
#   libs/                     static libraries with the decoders alone, for the engine's `libav-static` feature
#                             (PKG_CONFIG_PATH=<folder>/libs/lib/pkgconfig)
#   licenses/                 each part's licence, and SOURCES: where its source is and how it was built
#
# Everything not on every desktop is linked in. NVIDIA's libcuda, libnvcuvid and libnvidia-encode are opened at run time
# (nv-codec-headers), as is the VA-API driver, which comes with Mesa or intel-media-driver: a computer with neither
# starts the same and uses the CPU. freetype, harfbuzz and fontconfig, which every desktop has, stay the system's.
#
# Needs a C and C++ compiler, nasm, meson, ninja, cmake, pkg-config, git, curl and, on Debian and Ubuntu,
# libfreetype-dev libharfbuzz-dev libfontconfig1-dev zlib1g-dev.
set -euo pipefail

[[ "$(uname -s)" == Linux ]] || { echo "linux-ffmpeg.sh builds on Linux" >&2; exit 1; }
self=$(realpath "$0")
key=$(sha256sum "$self" | cut -c1-16)-$(uname -m)
out=${MOGA_FFMPEG_DIR:-${XDG_CACHE_HOME:-$HOME/.cache}/moga-ffmpeg/$key}
if [[ "$(cat "$out/.complete" 2>/dev/null)" == "$key" ]]; then echo "$out"; exit 0; fi

# said on stderr: the folder is all that stdout carries
exec 3>&1 1>&2
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
deps=$work/deps
jobs=$(nproc)
rm -rf "$out"/{bin,libs,licenses,.complete}
mkdir -p "$out/licenses" "$deps" "$work/src"
export PKG_CONFIG_PATH=$deps/lib/pkgconfig
export CFLAGS="-O2 -fPIC" CXXFLAGS="-O2 -fPIC"

mkdir -p "$work/notes"
# a release archive, checked by its SHA-256
archive() { # name url sha256
  curl -fsSL --retry 3 -o "$work/$1.tar" "$2"
  echo "$3  $work/$1.tar" | sha256sum -c --quiet -
  mkdir -p "$work/src/$1"
  tar -xf "$work/$1.tar" -C "$work/src/$1" --strip-components=1
  echo "$1: $2 (sha256 $3)" >"$work/notes/$1"
  cd "$work/src/$1"
}
# a commit, which names its own content
commit() { # name repository commit tag
  git init -q "$work/src/$1"
  cd "$work/src/$1"
  git fetch -q --depth 1 "$2" "$3"
  git checkout -q FETCH_HEAD
  echo "$1: $2 $4 ($3)" >"$work/notes/$1"
}
licence() { for f in "$@"; do cp "$f" "$out/licenses/$(basename "$PWD")-$(basename "$f")"; done; }
note() { echo "  $*" >>"$work/notes/$(basename "$PWD")"; }
meson_build() {
  meson setup build --prefix "$deps" --libdir lib --buildtype release --default-library static --wrap-mode nodownload "$@"
  ninja -C build install
}
cmake_build() {
  cmake -S . -B build -DCMAKE_INSTALL_PREFIX="$deps" -DCMAKE_INSTALL_LIBDIR=lib -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF "$@"
  cmake --build build -j"$jobs" --target install
}

# NVIDIA's interface as of driver 470 (2021): a newer header asks for a newer driver (13.1 for 610) and adds nothing
# MOGA encodes with
nvidia() {
  commit nv-codec-headers https://github.com/FFmpeg/nv-codec-headers ac1e0cd09a122009d1efe7e06eac086ecc49ced3 n11.1.5.4
  sed -n '1,/\*\//p' include/ffnvcodec/nvEncodeAPI.h >"$out/licenses/nv-codec-headers-LICENSE"
  make install PREFIX="$deps"
}
# libva as a static library, so a computer without it still starts MOGA. The newest there is: it opens drivers built
# for an older one, and not the other way round. It looks where each distribution keeps its drivers.
vaapi() {
  archive libdrm https://dri.freedesktop.org/libdrm/libdrm-2.4.134.tar.xz ac5e74d157830eb8bee44c6a6bf3ad49774ef0dd2a72bdad74a8f20308b52a95
  sed -n '/^ \* Copyright/,/\*\//{s/^ \*\/\{0,1\} \{0,1\}//;p}' xf86drm.h >"$out/licenses/libdrm-LICENSE"
  grep -q 'Permission is hereby granted' "$out/licenses/libdrm-LICENSE"
  meson_build -D{intel,radeon,amdgpu,nouveau,vmwgfx,cairo-tests,man-pages,valgrind}=disabled -Dtests=false
  commit libva https://github.com/intel/libva 710eb465c6277ee2cac3e6948767b01eebe7e77a 2.24.1
  licence COPYING
  sed -i 's/shared_library(/static_library(/; /soversion :/d; /^ *version : libva_lt_version/d; /vs_module_defs :/d' va/meson.build
  note "changed: built as a static library"
  local dri=/usr/lib/$(uname -m)-linux-gnu/dri:/usr/lib64/dri-nonfree:/usr/lib64/dri-freeworld:/usr/lib64/dri:/usr/lib/dri
  meson_build -Ddriverdir="$dri" -Dwith_x11=no -Dwith_glx=no -Dwith_wayland=no -Ddisable_drm=false
}
# AV1 in software (FFmpeg's own AV1 decoder is hardware only)
av1() {
  archive dav1d https://downloads.videolan.org/pub/videolan/dav1d/1.5.5/dav1d-1.5.5.tar.xz ca96b1d0ba3f01f55de7231d775892b64994ba061aaeeaaa4f662a390b3abf9e
  licence COPYING
  meson_build -Denable_tools=false -Denable_tests=false
}
h264() {
  commit openh264 https://github.com/cisco/openh264 1bca62311e447fd9c39fc93de2c4b96cd5ce971c v2.7.0
  licence LICENSE
  make -j"$jobs" PREFIX="$deps" BUILDTYPE=Release install-static
}
vp9() {
  commit libvpx https://github.com/webmproject/libvpx 6df3ec34557879fff673706f4a1d9fbd0f3a6f0e v1.17.0
  licence LICENSE
  ./configure --prefix="$deps" --enable-pic --enable-vp9-highbitdepth --disable-examples --disable-tools --disable-docs --disable-unit-tests
  make -j"$jobs" install
}
webp() {
  commit libwebp https://github.com/webmproject/libwebp 4fa21912338357f89e4fd51cf2368325b59e9bd9 v1.6.0
  licence COPYING
  cmake_build -DWEBP_BUILD_{ANIM_UTILS,CWEBP,DWEBP,GIF2WEBP,IMG2WEBP,VWEBP,WEBPINFO,WEBPMUX,EXTRAS}=OFF
}
sound() {
  commit opus https://github.com/xiph/opus 22244de5a79bd1d6d623c32e72bf1954b56235be v1.6.1
  licence COPYING
  cmake_build
  archive lame https://downloads.sourceforge.net/project/lame/lame/3.100/lame-3.100.tar.gz ddfe36cab873794038ae2c1210557ad34857a4b6bdc515785d1da9e175b1da1e
  licence COPYING
  ./configure --prefix="$deps" --enable-static --disable-shared --with-pic --disable-frontend --enable-nasm
  make -j"$jobs" install
}
# side by side: none needs another
together() {
  local pids=() names=() i
  for f in "$@"; do
    (set -e; $f) >"$work/$f.log" 2>&1 &
    pids+=($!) names+=("$f")
  done
  for i in "${!pids[@]}"; do
    wait "${pids[$i]}" || { tail -40 "$work/${names[$i]}.log"; echo "linux-ffmpeg.sh: ${names[$i]} failed"; exit 1; }
  done
}
together nvidia vaapi av1 h264 vp9 webp sound

# FFmpeg's release key signs the archive; its SHA-256 here is the one that signature was checked for
archive ffmpeg https://ffmpeg.org/releases/ffmpeg-9.1.tar.xz 1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433
licence COPYING.LGPLv2.1 LICENSE.md
build_ffmpeg() { # folder prefix flags...
  local flags=(--pkg-config-flags=--static --enable-static --disable-shared --enable-pic --disable-autodetect --disable-doc --disable-debug
    --extra-cflags="-I$deps/include" --extra-ldflags="-L$deps/lib" --disable-network --enable-zlib --enable-libdav1d --enable-ffnvcodec --enable-cuvid --enable-nvdec --enable-vaapi --enable-libdrm "${@:3}")
  mkdir "$work/src/ffmpeg/$1"
  cd "$work/src/ffmpeg/$1"
  ../configure --prefix="$2" "${flags[@]}" || { tail -20 ffbuild/config.log; return 1; }
  make -j"$jobs" install
  echo "  $1 configured with: ${flags[*]}" >"$work/notes/ffmpeg-$1"
}
programs() {
  build_ffmpeg programs "$work/programs" --enable-nvenc --enable-libopenh264 --enable-libvpx --enable-libwebp --enable-libopus \
    --enable-libmp3lame --enable-libfreetype --enable-libharfbuzz --enable-libfontconfig --disable-ffplay
}
libraries() { build_ffmpeg libraries "$out/libs" --disable-programs --disable-avdevice --disable-avfilter --disable-encoders --disable-muxers; }
together programs libraries

mkdir -p "$out/bin"
for tool in ffmpeg ffprobe; do
  # built with a GPL part, or one that cannot be passed on, it would say so here
  "$work/programs/bin/$tool" -v error -L | grep -q 'GNU Lesser General Public'
  install -s -m 755 "$work/programs/bin/$tool" "$out/bin/$tool"
done
# the libraries FFmpeg's .pc files name go beside them
for lib in libva libva-drm libdrm libdav1d; do cp "$deps/lib/$lib.a" "$out/libs/lib/"; done
for pc in libva libva-drm libdrm dav1d; do cp "$deps/lib/pkgconfig/$pc.pc" "$out/libs/lib/pkgconfig/"; done
sed -i "s#$deps#$out/libs#g" "$out"/libs/lib/pkgconfig/*.pc

{
  echo "FFmpeg and the libraries linked into it, as MOGA's Linux app carries them. Each is unmodified except where said here."
  echo "scripts/linux-ffmpeg.sh in https://github.com/HumanHarness/MOGA builds them, and the rest of that repository the"
  echo "programs that link them."
  echo
  cat "$work"/notes/*
} >"$out/licenses/SOURCES"

echo "$key" >"$out/.complete"
echo "$out" >&3
