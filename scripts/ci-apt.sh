#!/bin/sh
# Installs the packages named. Uses the runner's signed Ubuntu archives for this invocation only (#2345, #2356).
# CI_APT_DEBS names a folder that keeps what was downloaded: once it is complete, the packages are installed from it and
# no archive is asked (#2597; .github/actions/apt caches it).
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

dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
debs=${CI_APT_DEBS:-$dir/debs}
mkdir -p "$debs"

if [ ! -e "$debs/complete" ]; then
  # Both apt invocations read only these deb822 stanzas. Keep other jobs' list files.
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
  apt install -y -q --download-only -o "Dir::Cache::archives=$debs" "$@"
  # apt's own, which only root can read
  sudo rm -rf "$debs/partial" "$debs/lock"
  : > "$debs/complete"
fi

# What was downloaded is all the image lacks, so apt gets no archive to ask. None is there if the image has every package.
set -- "$debs"/*.deb
[ -e "$1" ] || exit 0
: > "$dir/none.list"
sudo apt-get -o "Dir::Etc::sourcelist=$dir/none.list" -o Dir::Etc::sourceparts=- install -y -q "$@"
