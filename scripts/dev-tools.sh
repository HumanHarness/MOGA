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
have=$(command -v nsh >/dev/null 2>&1 && readlink "$(command -v nsh)" || true)
if [[ "$have" == *"/moga-nsh/$want/"* ]]; then
  echo "NSH: ${want:0:12} (the pinned revision)"
else
  echo "NSH: ${have:-not installed}, pinned ${want:0:12}"
  behind=1
  if ((!check)); then node scripts/setup-nsh.ts --link; fi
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
