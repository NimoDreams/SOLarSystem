#!/bin/bash
# Runs inside an amazonlinux:2023 arm64 container with the repository mounted read-only at /src.
# It repeats what the real server does: the packages and Node from user-data.sh, the service
# user, and the release build with the environment and command taken from update-recorder.sh
# itself (parsed, not copied), as the service user under `env -i`. There is no systemd and no
# AWS access here, so the units are only syntax-checked and nothing is uploaded.
set -euo pipefail

SRC=/src
USER_DATA=$SRC/infra/lib/user-data.sh
UPDATE=$SRC/infra/lib/update-recorder.sh
WORK=/rehearsal
BUILD=$WORK/build

fail() { echo "REHEARSAL FAILED: $*" >&2; exit 1; }
step() { echo; echo "== $*"; }

[ "$(id -u)" = 0 ] || fail "run as root inside the container"
[ -f "$USER_DATA" ] && [ -f "$UPDATE" ] || fail "mount the repository at $SRC"

step "packages and Node, as user-data.sh installs them"
pkg_line="$(grep -m1 '^dnf install -y ' "$USER_DATA")" || fail "no 'dnf install -y' line in infra/lib/user-data.sh"
read -r -a pkgs <<< "${pkg_line#dnf install -y }"
[ "${#pkgs[@]}" -gt 0 ] || fail "the dnf install line in infra/lib/user-data.sh names no packages"
# The container image is smaller than the server's: these two come with the server image.
dnf install -y "${pkgs[@]}" shadow-utils findutils

node_version="$(sed -n 's/^NODE_VERSION="\(v[0-9.]*\)"$/\1/p' "$USER_DATA")"
[ -n "$node_version" ] || fail "no NODE_VERSION in infra/lib/user-data.sh"
[ "$(uname -m)" = "aarch64" ] || fail "expected an arm64 container"
node_dir=/opt/node
tarball="node-$node_version-linux-arm64.tar.xz"
dl="$(mktemp -d)"
curl -fsSL --proto '=https' --tlsv1.2 -o "$dl/$tarball" "https://nodejs.org/dist/$node_version/$tarball"
curl -fsSL --proto '=https' --tlsv1.2 -o "$dl/SHASUMS256.txt" "https://nodejs.org/dist/$node_version/SHASUMS256.txt"
(cd "$dl" && grep " $tarball\$" SHASUMS256.txt | sha256sum -c -)
mkdir -p "$node_dir"
tar -xJf "$dl/$tarball" -C "$node_dir" --strip-components=1
rm -rf "$dl"
ln -sf "$node_dir/bin/node" /usr/local/bin/node
ln -sf "$node_dir/bin/npm" /usr/local/bin/npm
ln -sf "$node_dir/bin/npx" /usr/local/bin/npx
node --version

step "service user, and a writable copy of the repository"
getent group solarsystem >/dev/null || groupadd --gid 2400 solarsystem
id -u solarsystem >/dev/null 2>&1 || useradd --uid 2400 --gid 2400 --system --home-dir /var/lib/solarsystem --no-create-home --shell /sbin/nologin solarsystem
install -d -m 755 /etc/solarsystem # the build's global npm config points here, at a file that never exists
install -d -o solarsystem -g solarsystem -m 700 "$BUILD" "$BUILD/home" "$BUILD/npm-cache"
mkdir "$BUILD/r"
tar -C "$SRC" -cf - --exclude=node_modules --exclude=dist --exclude=cdk.out --exclude=.git \
  --exclude=.superpowers --exclude=./data --exclude=./published . | tar -C "$BUILD/r" -xf -
chown -R solarsystem:solarsystem "$BUILD/r"

step "the build's environment and command, read from update-recorder.sh"
# The systemd-run command runs from its first line to the line holding the bash -c command.
run_cmd="$(sed -n '/systemd-run /,/ -c '"'"'/p' "$UPDATE")"
[ -n "$run_cmd" ] || fail "cannot find the systemd-run command in infra/lib/update-recorder.sh"
envs=()
rest="$run_cmd"
env_re=' -E ([A-Za-z_][A-Za-z0-9_]*)=("[^"]*"|[^ ]+)'
while [[ $rest =~ $env_re ]]; do
  value="${BASH_REMATCH[2]}"
  value="${value#\"}"
  value="${value%\"}"
  envs+=("${BASH_REMATCH[1]}=${value//\$BUILD/$BUILD}")
  rest="${rest#*"${BASH_REMATCH[0]}"}"
done
[ "${#envs[@]}" -gt 0 ] || fail "found no -E NAME=value flags in the systemd-run command of infra/lib/update-recorder.sh; the rehearsal would test nothing"
cmd_re=" -c '([^']+)'"
[[ $run_cmd =~ $cmd_re ]] || fail "found no bash -c '...' command in the systemd-run command of infra/lib/update-recorder.sh; the rehearsal would test nothing"
build_cmd="${BASH_REMATCH[1]}"
case "$build_cmd" in *'$'*) fail "the build command refers to a shell variable; the rehearsal cannot expand it faithfully: $build_cmd" ;; esac
printf 'environment: %s\n' "${envs[@]}"
printf 'command: %s\n' "$build_cmd"

step "the build, as the service user, under env -i"
cd "$BUILD/r"
runuser -u solarsystem -- env -i "${envs[@]}" /bin/bash -euo pipefail -c "$build_cmd"

step "the built release starts"
as_service() { runuser -u solarsystem -- env -i PATH=/usr/local/bin:/usr/bin:/bin HOME="$BUILD/home" "$@"; }
as_service node recorder/dist/main.js --help > /dev/null
echo "recorder --help: ok"
out="$WORK/out"
install -d -o solarsystem -g solarsystem -m 700 "$out" "$WORK/data"
as_service env SOLARSYSTEM_DB="$WORK/data/solarsystem.db" node --input-type=module -e \
  "import { openDb } from './recorder/dist/db.js'; openDb(process.env.SOLARSYSTEM_DB).close();"
as_service env SOLARSYSTEM_DB="$WORK/data/solarsystem.db" SOLARSYSTEM_PUBLISH_DIR="$out" node recorder/dist/publish.js --once
[ -s "$out/data/v1/meta.json" ] || fail "the publisher did not write data/v1/meta.json"
echo "publisher --once: wrote data/v1/meta.json"

step "unit files parse"
dnf install -y systemd
# The executables the units name exist only on a real server; those are reported as warnings
# and shown. Anything else systemd-analyze says (an unknown key or section, a bad value) fails.
for unit in "$SRC"/infra/lib/systemd/*.service "$SRC"/infra/lib/systemd/*.timer; do
  rc=0
  report="$(systemd-analyze verify "$unit" 2>&1)" || rc=$?
  [ -z "$report" ] || echo "$report"
  [ "$rc" = 0 ] || fail "$(basename "$unit") did not verify (exit $rc)"
  if grep -vE 'is not executable|No such file or directory' <<< "$report" | grep -q .; then
    fail "$(basename "$unit") has a syntax problem"
  fi
  echo "$(basename "$unit"): ok"
done

echo
echo "REHEARSAL OK"
