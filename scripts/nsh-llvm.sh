#!/bin/sh
# Only the GitHub Actions Ubuntu runner needs this archive selection (#2345).
set -eu
[ "${GITHUB_ACTIONS:-}" = true ] || exit 1
. /etc/os-release
if [ "$ID" != ubuntu ]; then
  sudo apt-get update -q
  exec sudo apt-get install -y -q clang llvm
fi

exec sh "${0%/*}/ci-apt.sh" clang llvm
