#!/bin/sh
# Only the GitHub Actions Ubuntu runner needs this archive selection (#2345).
set -eu
[ "${GITHUB_ACTIONS:-}" = true ] || exit 1
. /etc/os-release
if [ "$ID" != ubuntu ]; then
  sudo apt-get update -q
  exec sudo apt-get install -y -q clang llvm
fi

case "${VERSION_CODENAME:-}" in ''|*[!a-z]*) exit 1 ;; esac
key=/usr/share/keyrings/ubuntu-archive-keyring.gpg
test -s "$key"
case "$(dpkg --print-architecture)" in
  amd64|i386) archive=https://archive.ubuntu.com/ubuntu; security=https://security.ubuntu.com/ubuntu ;;
  arm64|armhf|ppc64el|riscv64|s390x) archive=https://ports.ubuntu.com/ubuntu-ports; security=$archive ;;
  *) exit 1 ;;
esac

# Both apt invocations read only these deb822 stanzas. Keep other jobs' list files.
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
sources=$dir/ubuntu.sources
cat > "$sources" <<SOURCES
Types: deb
URIs: $archive
Suites: $VERSION_CODENAME $VERSION_CODENAME-updates
Components: main universe
Signed-By: $key

Types: deb
URIs: $security
Suites: $VERSION_CODENAME-security
Components: main universe
Signed-By: $key
SOURCES
set -- -o "Dir::Etc::sourcelist=$sources" -o Dir::Etc::sourceparts=- -o APT::Get::List-Cleanup=false
sudo apt-get "$@" update --error-on=any -q
sudo apt-get "$@" install -y -q clang llvm
