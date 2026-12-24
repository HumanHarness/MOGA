#!/usr/bin/env bash
# Puts this computer on the tools every MOGA device and CI share: NSH from the project's fork at the pinned revision,
# and huacnlee/cargo (a Cargo that keeps build output small on its own and shares dependencies across projects and
# worktrees). Run it on a new device and again whenever the pin moves: it installs what is missing and updates what
# is behind.
#
#   scripts/dev-tools.sh          install or update both
#   scripts/dev-tools.sh --check  only say what is behind; exits 1 if anything is
#
# Guide: docs/dev-setup.md
set -euo pipefail
cd "$(dirname "$0")/.."

check=0
[[ "${1:-}" == --check ]] && check=1
behind=0

# NSH from the project's fork at the revision moga-native pins, built from source and linked as ~/.local/bin/nsh
# (scripts/setup-nsh.ts): the CLI and the Studio's native code are the same revision.
want=$(node -e "import('./scripts/setup-nsh.ts').then((m) => console.log(m.pinnedRev()))")
# The nsh a shell finds says its own revision, `nsh 0.10.0 (fb1e84e)`: where its file is kept does not prove what it is.
# Both it and the link are asked, as either can be an older one.
rev_of() { "$1" --version 2>/dev/null | sed -n 's/^nsh .*(\([0-9a-f]\{7,40\}\)).*/\1/p' || true; }
pinned() { local rev; rev=$(rev_of "$1"); [[ -n "$rev" && "$want" == "$rev"* ]]; }
nsh_behind() {
  local found link="$HOME/.local/bin/nsh"
  found=$(command -v nsh || true)
  if [[ -z "$found" ]]; then
    echo "NSH: not installed, pinned ${want:0:12}"
    return 0
  fi
  local at behind_here=1
  [[ "$found" == "$link" ]] && link=
  for at in "$found" "$link"; do
    [[ -n "$at" && -e "$at" ]] || continue
    pinned "$at" && continue
    echo "NSH: $at is $("$at" --version 2>/dev/null || echo unreadable), pinned ${want:0:12}"
    behind_here=0
  done
  return "$behind_here"
}
if nsh_behind; then
  behind=1
  if ((!check)); then
    node scripts/setup-nsh.ts --link
    hash -r
    if nsh_behind; then echo "NSH: put the pinned one first on PATH, before any other nsh"; fi
  fi
else
  echo "NSH: ${want:0:12} (the pinned revision), $(command -v nsh)"
fi

# huacnlee/cargo installs over ~/.cargo/bin/cargo and keeps rustup's proxy as cargo.rustup; it updates itself daily.
if ! command -v rustup >/dev/null 2>&1; then
  echo "Rust: rustup not found; install it from https://rustup.rs, then run this again"
  behind=1
elif [[ -e "$HOME/.cargo/bin/cargo.rustup" ]]; then
  echo "Cargo: huacnlee/cargo ($(cargo --version))"
  if ((!check)); then cargo self-update; fi
else
  echo "Cargo: stock Cargo, not huacnlee/cargo"
  behind=1
  if ((!check)); then curl -fsSL https://huacnlee.github.io/cargo/install.sh | sh; fi
fi

# wasm-bindgen at the version engine/Cargo.lock names: `pnpm install` builds the TSX format's Wasm with it
# (scripts/format-wasm.ts), which Git does not carry
bindgen=$(grep -A1 '^name = "wasm-bindgen"$' engine/Cargo.lock | sed -n 's/^version = "\(.*\)"$/\1/p')
have=$(wasm-bindgen --version 2>/dev/null | cut -d' ' -f2) || have=
if [[ "$have" != "$bindgen" ]]; then
  echo "wasm-bindgen: ${have:-not installed}, needed $bindgen"
  behind=1
  if ((!check)); then cargo install wasm-bindgen-cli --version "$bindgen" --locked; fi
fi

if ((check)); then exit "$behind"; fi
echo
command -v nsh >/dev/null 2>&1 && nsh --version
command -v cargo >/dev/null 2>&1 && cargo --version
