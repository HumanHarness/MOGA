#!/bin/sh
# Use the runner's signed Ubuntu archives for this invocation only (#2345, #2356).
set -eu
[ "${GITHUB_ACTIONS:-}" = true ] && [ "$#" -gt 0 ] || exit 1
. /etc/os-release
[ "$ID" = ubuntu ] || exit 1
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
apt() {
  sudo apt-get -o "Dir::Etc::sourcelist=$sources" -o Dir::Etc::sourceparts=- -o APT::Get::List-Cleanup=false "$@"
}
apt update --error-on=any -q
apt install -y -q "$@"
