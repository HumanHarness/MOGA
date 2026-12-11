#!/usr/bin/env bash
# Puts this computer on the tools every MOGA device and CI share: the latest NSH, and huacnlee/cargo (a Cargo
# that keeps build output small on its own and shares dependencies across projects and worktrees).
# Run it on a new device and again whenever NSH releases: it installs what is missing and updates what is behind.
#
#   scripts/dev-tools.sh          install or update both
#   scripts/dev-tools.sh --check  only say what is behind; exits 1 if anything is
#
# Guide: docs/dev-setup.md
set -euo pipefail

check=0
[[ "${1:-}" == --check ]] && check=1
behind=0

# The newest NSH release, from the redirect GitHub gives for releases/latest (no API call, no rate limit).
latest_nsh() {
  curl -fs -o /dev/null -w '%{redirect_url}' https://github.com/longbridge/nsh/releases/latest 2>/dev/null | sed 's#.*/tag/v\{0,1\}##'
}

want=$(latest_nsh || true)
have=$(command -v nsh >/dev/null 2>&1 && nsh --version | awk '{print $2}' || true)
if [[ -z "$have" ]]; then
  echo "NSH: not installed (latest ${want:-unknown})"
  behind=1
  if ((!check)); then curl -fsSL https://nsh.dev/install.sh | sh; fi
elif [[ -n "$want" && "$have" != "$want" ]]; then
  echo "NSH: $have, latest $want"
  behind=1
  if ((!check)); then nsh upgrade; fi
elif [[ -z "$want" ]]; then
  echo "NSH: $have (could not reach GitHub to compare with the latest)"
  if ((!check)); then nsh upgrade; fi
else
  echo "NSH: $have (latest)"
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

if ((check)); then exit "$behind"; fi
echo
command -v nsh >/dev/null 2>&1 && nsh --version
command -v cargo >/dev/null 2>&1 && cargo --version
