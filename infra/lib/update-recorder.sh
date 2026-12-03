#!/bin/bash
# solarsystem-update <git-ref>          build a new release and switch to it
# solarsystem-update --rollback <name>  switch back to a release already on disk
#
# Releases live in /opt/solarsystem/releases/<name>; /opt/solarsystem/current is a
# symlink to the active one. The service user clones and builds in a staging
# directory; root then makes the tree root-owned and read-only for everyone else
# and moves it into place. Only a complete, checked release stops the recorder, so
# a failed build leaves the running recorder untouched. First boot uses this script.
set -euo pipefail

ROOT=/opt/solarsystem
RELEASES=$ROOT/releases
CURRENT=$ROOT/current
DATA=/var/lib/solarsystem
HOME_DIR=$DATA/home
STAGE=$ROOT/.staging-$$
KEEP=3
PREVIOUS=""

die() { echo "solarsystem-update: $*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "run as root"
mountpoint -q "$DATA" || die "$DATA is not mounted (the data volume is missing); nothing was changed"

# One run at a time; the lock is released when the script exits.
exec 9>/run/solarsystem-update.lock
flock -n 9 || die "another solarsystem-update is running"
# Leftovers of interrupted runs (and of the older in-place layout).
rm -rf "$ROOT"/.staging-* "$RELEASES"/.new-*

validate_ref() {
  [[ "$1" =~ ^[A-Za-z0-9._/-]+$ ]] || return 1
  [[ "$1" != -* ]] || return 1
  [[ "$1" != *..* ]] || return 1
}

# Prints the release directory for a name, or fails: no leading dot, a direct
# child directory of $RELEASES, and fully built.
release_dir() {
  local dir
  [[ "$1" =~ ^[A-Za-z0-9_][A-Za-z0-9._-]*$ ]] || return 1
  dir="$(readlink -e "$RELEASES/$1")" || return 1
  [ -d "$dir" ] || return 1
  [ "$(dirname "$dir")" = "$(readlink -e "$RELEASES")" ] || return 1
  [ -f "$dir/.built" ] || return 1
  echo "$dir"
}

set -a
# shellcheck source=/dev/null
. /etc/solarsystem/recorder.env
set +a
: "${REPO_URL:?REPO_URL missing from /etc/solarsystem/recorder.env}"

check_release() {
  local f
  for f in recorder/dist/main.js infra/lib/recorder-start.sh infra/lib/backup.sh infra/lib/update-recorder.sh \
    infra/lib/solarsystem-status.sh infra/lib/systemd/solarsystem-recorder.service \
    infra/lib/systemd/solarsystem-backup.service infra/lib/systemd/solarsystem-backup.timer; do
    [ -f "$1/$f" ] || die "release $(basename "$1") is missing $f; the recorder was not touched"
  done
}

install_units() {
  local rel="$1"
  install -m 644 "$rel"/infra/lib/systemd/solarsystem-recorder.service /etc/systemd/system/
  install -m 644 "$rel"/infra/lib/systemd/solarsystem-backup.service /etc/systemd/system/
  install -m 644 "$rel"/infra/lib/systemd/solarsystem-backup.timer /etc/systemd/system/
  install -m 755 "$rel"/infra/lib/solarsystem-status.sh /usr/local/bin/solarsystem-status
  install -m 755 "$rel"/infra/lib/update-recorder.sh /usr/local/sbin/solarsystem-update
  systemctl daemon-reload
}

rollback_hint() {
  if [ -n "$PREVIOUS" ] && [ "$PREVIOUS" != "$1" ]; then
    echo "previous release: $(basename "$PREVIOUS")"
    echo "roll back with: sudo solarsystem-update --rollback $(basename "$PREVIOUS")"
  fi
}

switch_to() {
  local target="$1"
  check_release "$target"
  PREVIOUS="$(readlink -e "$CURRENT" || true)"
  rollback_hint "$target"
  echo "stopping the recorder (it may take up to 5 minutes to finish its current step)"
  systemctl stop solarsystem-recorder.service || true
  ln -sfn "$target" "$CURRENT.new"
  mv -Tf "$CURRENT.new" "$CURRENT"
  install_units "$target"
  systemctl enable solarsystem-recorder.service
  systemctl enable --now solarsystem-backup.timer
  systemctl start solarsystem-recorder.service
  echo "active release: $target"
  rollback_hint "$target"
}

# Keeps the newest $KEEP releases, and always the active one and the rollback target.
prune() {
  local active dir
  active="$(readlink -e "$CURRENT" || true)"
  find "$RELEASES" -mindepth 2 -maxdepth 2 -name .built -printf '%T@ %h\n' \
    | sort -rn | awk -v keep="$KEEP" 'NR > keep { print $2 }' \
    | while read -r dir; do
        if [ "$dir" != "$active" ] && [ "$dir" != "$PREVIOUS" ]; then rm -rf "$dir"; fi
      done
}

if [ "${1:-}" = "--rollback" ]; then
  target="$(release_dir "${2:-}")" || die "no built release named '${2:-}' in $RELEASES"
  touch "$target/.built"
  switch_to "$target"
  exit 0
fi

ref="${1:-}"
[ -n "$ref" ] || die "usage: solarsystem-update <git-ref> | --rollback <release-name>"
validate_ref "$ref" || die "invalid ref"

install -d -o root -g root -m 755 "$ROOT" "$RELEASES"
install -d -o solarsystem -g solarsystem -m 700 "$HOME_DIR" "$STAGE"
trap 'rm -rf "$STAGE"' EXIT

# Clone and build run as the service user, with HOME and the npm cache on the data volume.
as_service() {
  runuser -u solarsystem -- env HOME="$HOME_DIR" npm_config_cache="$HOME_DIR/.npm" \
    PATH="/usr/local/bin:/usr/bin:/bin" "$@"
}

as_service git clone --quiet --no-checkout "$REPO_URL" "$STAGE/r"
sha="$(as_service git -C "$STAGE/r" rev-parse --verify --quiet "origin/$ref^{commit}" \
  || as_service git -C "$STAGE/r" rev-parse --verify --quiet "$ref^{commit}")" || die "unknown ref"

name="$(echo "$ref" | tr '/' '_')-${sha:0:12}"
target="$RELEASES/$name"
if [ -f "$target/.built" ]; then
  echo "release $name is already built"
  touch "$target/.built"
else
  echo "building release $name (this takes a few minutes)"
  as_service git -C "$STAGE/r" checkout --quiet --detach "$sha"
  # Only what the recorder needs: no infra (CDK) dependencies on the instance.
  # shellcheck disable=SC2016  # expands in the child shell, as the service user
  as_service bash -euo pipefail -c 'cd "$1" && npm ci --workspace shared --workspace recorder --include-workspace-root && npm run build --workspace shared --workspace recorder' _ "$STAGE/r"
  # The recorder only reads its code: root owns it, nobody else can write it.
  chown -R root:root "$STAGE/r"
  chmod -R u+rwX,go+rX,go-w "$STAGE/r"
  touch "$STAGE/r/.built"
  rm -rf "$target"
  mv "$STAGE/r" "$target"
fi

switch_to "$target"
prune
