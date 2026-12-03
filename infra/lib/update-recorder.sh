#!/bin/bash
# solarsystem-update <git-ref>          build a new release and switch to it
# solarsystem-update --rollback <name>  switch back to a release already on disk
#
# Releases live in /opt/solarsystem/releases/<name>; /opt/solarsystem/current is a
# symlink to the active one. A new release is cloned and built first; only if that
# succeeds is the recorder stopped and the symlink switched, so a failed build
# leaves the running recorder untouched. First boot uses this same script.
set -euo pipefail

ROOT=/opt/solarsystem
RELEASES=$ROOT/releases
CURRENT=$ROOT/current
HOME_DIR=/var/lib/solarsystem/home
KEEP=3

die() { echo "solarsystem-update: $*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "run as root"

validate_ref() {
  [[ "$1" =~ ^[A-Za-z0-9._/-]+$ ]] || return 1
  [[ "$1" != -* ]] || return 1
  [[ "$1" != *..* ]] || return 1
}

set -a
# shellcheck source=/dev/null
. /etc/solarsystem/recorder.env
set +a
: "${REPO_URL:?REPO_URL missing from /etc/solarsystem/recorder.env}"

install_units() {
  local rel="$1"
  [ -d "$rel/infra/lib/systemd" ] || return 0
  install -m 644 "$rel"/infra/lib/systemd/solarsystem-recorder.service /etc/systemd/system/
  install -m 644 "$rel"/infra/lib/systemd/solarsystem-backup.service /etc/systemd/system/
  install -m 644 "$rel"/infra/lib/systemd/solarsystem-backup.timer /etc/systemd/system/
  install -m 755 "$rel"/infra/lib/solarsystem-status.sh /usr/local/bin/solarsystem-status
  install -m 755 "$rel"/infra/lib/update-recorder.sh /usr/local/sbin/solarsystem-update
  systemctl daemon-reload
}

switch_to() {
  local target="$1" previous=""
  previous="$(readlink -f "$CURRENT" 2>/dev/null || true)"
  systemctl stop solarsystem-recorder.service || true
  ln -sfn "$target" "$CURRENT.new"
  mv -Tf "$CURRENT.new" "$CURRENT"
  install_units "$target"
  systemctl enable solarsystem-recorder.service
  systemctl enable --now solarsystem-backup.timer
  systemctl start solarsystem-recorder.service
  echo "active release: $target"
  if [ -n "$previous" ] && [ "$previous" != "$target" ]; then
    echo "previous release: $previous"
    echo "roll back with: solarsystem-update --rollback $(basename "$previous")"
  fi
}

prune() {
  local active
  active="$(readlink -f "$CURRENT" 2>/dev/null || true)"
  find "$RELEASES" -mindepth 2 -maxdepth 2 -name .built -printf '%T@ %h\n' \
    | sort -rn | awk -v keep="$KEEP" 'NR > keep { print $2 }' \
    | while read -r dir; do
        if [ "$dir" != "$active" ]; then rm -rf "$dir"; fi
      done
}

if [ "${1:-}" = "--rollback" ]; then
  name="${2:-}"
  [[ "$name" =~ ^[A-Za-z0-9._-]+$ ]] || die "invalid release name"
  [ -f "$RELEASES/$name/.built" ] || die "no built release named $name"
  switch_to "$RELEASES/$name"
  exit 0
fi

ref="${1:-}"
[ -n "$ref" ] || die "usage: solarsystem-update <git-ref> | --rollback <release-name>"
validate_ref "$ref" || die "invalid ref"

install -d -o solarsystem -g solarsystem -m 755 "$ROOT" "$RELEASES"
install -d -o solarsystem -g solarsystem -m 700 "$HOME_DIR"

# Everything below the clone runs as the service user, with HOME and the npm
# cache outside any release directory.
as_service() {
  runuser -u solarsystem -- env HOME="$HOME_DIR" npm_config_cache="$HOME_DIR/.npm" \
    PATH="/usr/local/bin:/usr/bin:/bin" "$@"
}

tmp="$RELEASES/.new-$$"
trap 'rm -rf "$tmp"' EXIT
as_service git clone --quiet --no-checkout "$REPO_URL" "$tmp"
sha="$(as_service git -C "$tmp" rev-parse --verify --quiet "origin/$ref^{commit}" \
  || as_service git -C "$tmp" rev-parse --verify --quiet "$ref^{commit}")" || die "unknown ref"
as_service git -C "$tmp" checkout --quiet --detach "$sha"

name="$(echo "$ref" | tr '/' '_')-${sha:0:12}"
target="$RELEASES/$name"
if [ -f "$target/.built" ]; then
  echo "release $name is already built"
else
  rm -rf "$target"
  mv "$tmp" "$target"
  # Only what the recorder needs: no infra (CDK) dependencies on the instance.
  # shellcheck disable=SC2016  # expands in the child shell, as the service user
  as_service bash -euo pipefail -c 'cd "$1" && npm ci --workspace shared --workspace recorder --include-workspace-root && npm run build --workspace shared --workspace recorder' _ "$target"
  as_service touch "$target/.built"
fi

switch_to "$target"
prune
