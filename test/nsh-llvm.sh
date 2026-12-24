#!/bin/sh
# Run from the repository root on Ubuntu. No network, privilege or package changes.
set -eu
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
export LOG=$dir/log
node=$(command -v node)
mkdir "$dir/bin"
# the system's own (command -p): one found on PATH may be a wrapper that looks for the next on PATH, where there is none
for cmd in sh cat rm mktemp cp mkdir; do ln -s "$(command -p -v "$cmd")" "$dir/bin/$cmd"; done
cat > "$dir/bin/dpkg" <<'MOCK'
#!/bin/sh
echo "$ARCH"
MOCK
cat > "$dir/bin/sudo" <<'MOCK'
#!/bin/sh
set -eu
if [ "$1" = rm ]; then exec "$@"; fi
test "$1" = apt-get
test "$2" = -o
file=${3#Dir::Etc::sourcelist=}
cp "$file" "$LOG.sources"
echo "$*" >> "$LOG"
case "$*" in
  *" update --error-on=any -q") test "$FAIL" != update ;;
  *" install -y -q --download-only -o Dir::Cache::archives="*" clang llvm") test "$FAIL" != install ;;
  *) exit 2 ;;
esac
MOCK
chmod +x "$dir/bin/dpkg" "$dir/bin/sudo"
export ARCH=amd64 FAIL='' GITHUB_ACTIONS=true
run() {
  PATH="$dir/bin" "$node" --input-type=module -e "import {setupWebTools} from './scripts/setup-nsh.ts'; setupWebTools()"
}
GITHUB_ACTIONS=false run
test ! -e "$LOG"
touch "$dir/bin/clang" "$dir/bin/llvm-ar"
run
test ! -e "$LOG"
rm "$dir/bin/llvm-ar"
run
test "$(grep -c 'Dir::Etc::sourceparts=-' "$LOG")" = 2
test "$(grep -c '^Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg$' "$LOG.sources")" = 2
grep -Fx 'URIs: https://archive.ubuntu.com/ubuntu' "$LOG.sources"
grep -Fx 'URIs: https://security.ubuntu.com/ubuntu' "$LOG.sources"
test "$(cut -d' ' -f3 "$LOG" | sort -u | wc -l)" = 1
test ! -e "$(head -n 1 "$LOG" | cut -d' ' -f3 | cut -d= -f2)"
rm "$dir/bin/clang"
touch "$dir/bin/llvm-ar"
ARCH=arm64 run
test "$(grep -c '^URIs: https://ports.ubuntu.com/ubuntu-ports$' "$LOG.sources")" = 2
: > "$LOG"
if FAIL=update run 2>"$dir/error"; then exit 1; fi
test "$(wc -l < "$LOG")" = 1
if FAIL=install run 2>"$dir/error"; then exit 1; fi
test "$(wc -l < "$LOG")" = 3
if ARCH=unknown run 2>"$dir/error"; then exit 1; fi
test "$(wc -l < "$LOG")" = 3
