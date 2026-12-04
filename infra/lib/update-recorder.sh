#!/bin/bash
# solarsystem-update <git-ref>          build a new release and switch to it
# solarsystem-update --rollback <name>  switch back to a release already on disk
#
# Releases live in /opt/solarsystem/releases/<name>; /opt/solarsystem/current is a
# symlink to the active one. Root clones the ref into a root-owned staging area;
# everything root installs comes from that clone. The service user builds a copy
# in a throw-away directory with no access to its runtime home; root then makes the
# result root-owned, checks its scripts match the clone, and moves it into place.
# Only a complete, checked release stops the recorder. First boot uses this script.
# A release that carries the publisher (recorder/dist/publish.js) also gets the publisher
# unit running; a release without one (an older rollback target) leaves it stopped and
# disabled, so it cannot crash-loop. When the clone holds a newer copy of this script, that
# copy is installed and run in its place, once, so a single run adopts new behaviour. A
# rollback never replaces this script: it always stays the newest one installed.
set -euo pipefail
# A dropped Session Manager session must not kill a run half-way through a switch.
trap '' HUP

ROOT=/opt/solarsystem
RELEASES=$ROOT/releases
CURRENT=$ROOT/current
DATA=/var/lib/solarsystem
HOME_DIR=$DATA/home
STAGE=$ROOT/.staging-$$
SRC=$STAGE/src
BUILD=$STAGE/build
KEEP=3
PREVIOUS=""
SAFE_PATH=/usr/local/bin:/usr/bin:/bin
# Every script and unit a release must carry; root installs or runs only these.
# Releases from before the publisher have only the core files, and can still be rolled back to.
CORE_FILES=(infra/lib/recorder-start.sh infra/lib/backup.sh infra/lib/update-recorder.sh
  infra/lib/solarsystem-status.sh infra/lib/systemd/solarsystem-recorder.service
  infra/lib/systemd/solarsystem-backup.service infra/lib/systemd/solarsystem-backup.timer)
PUBLISHER_FILES=(infra/lib/publisher-start.sh infra/lib/systemd/solarsystem-publisher.service)
# Log shipping files: carried by releases from this one on. Shipping is optional, so an older release
# without them can still be rolled back to; it then leaves shipping as it is (see ship_logs).
LOGSHIP_FILES=(infra/lib/systemd/solarsystem-logship.service infra/lib/logrotate-solarsystem.conf infra/lib/cloudwatch-agent.json)
SCRIPTS=("${CORE_FILES[@]}" "${PUBLISHER_FILES[@]}" "${LOGSHIP_FILES[@]}")

die() { echo "solarsystem-update: $*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "run as root"
mountpoint -q "$DATA" || die "$DATA is not mounted (the data volume is missing); nothing was changed"

# One run at a time; the lock is released when the script exits.
exec 9>/run/solarsystem-update.lock
flock -n 9 || die "another solarsystem-update is running"
# Leftovers of interrupted runs (and of the older in-place layout).
systemctl stop solarsystem-build.service >/dev/null 2>&1 || true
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

check_files() {
  local dir="$1" f
  shift
  for f in "$@"; do
    [ -f "$dir/$f" ] && [ ! -L "$dir/$f" ] || die "release $(basename "$dir") is missing $f; the recorder was not touched"
  done
}

has_publisher() {
  [ -f "$1/recorder/dist/publish.js" ] && [ ! -L "$1/recorder/dist/publish.js" ]
}

has_logship() {
  [ -f "$1/infra/lib/systemd/solarsystem-logship.service" ] && [ ! -L "$1/infra/lib/systemd/solarsystem-logship.service" ]
}

# A release with a publisher must carry its start script and unit, or it would crash-loop.
# A release with the log shipper unit must carry the rest of the log shipping files.
check_release() {
  check_files "$1" "${CORE_FILES[@]}" recorder/dist/main.js
  if has_publisher "$1"; then check_files "$1" "${PUBLISHER_FILES[@]}"; fi
  if has_logship "$1"; then check_files "$1" "${LOGSHIP_FILES[@]}"; fi
}

# Fails unless directory $2 holds exactly the files of $1, byte for byte, with no links.
cmp_tree() {
  local a="$1" b="$2" f
  [ "$(readlink -e "$b")" = "$b" ] || die "$b is not a plain directory"
  [ -z "$(find "$b" -type l)" ] || die "the build left links in $b"
  [ "$(cd "$a" && find . ! -type d | sort)" = "$(cd "$b" && find . ! -type d | sort)" ] || die "the build added or removed files in $b"
  while IFS= read -r f; do
    cmp -s "$a/$f" "$b/$f" || die "the build changed $b/$f"
  done < <(cd "$a" && find . -type f)
}

# $src is a pristine root-owned clone (or, for a rollback, a release checked against one).
# The publisher unit comes from $src when it has one; a release from before the publisher
# does not, and then the unit already installed stays (disabled by switch_to).
# This script is not installed here: the self-update below does that on a fresh run, and a
# rollback must not replace it with the older release's copy.
install_units() {
  local src="$1"
  install -m 644 "$src"/infra/lib/systemd/solarsystem-recorder.service /etc/systemd/system/
  install -m 644 "$src"/infra/lib/systemd/solarsystem-backup.service /etc/systemd/system/
  install -m 644 "$src"/infra/lib/systemd/solarsystem-backup.timer /etc/systemd/system/
  if [ -f "$src"/infra/lib/systemd/solarsystem-publisher.service ]; then
    install -m 644 "$src"/infra/lib/systemd/solarsystem-publisher.service /etc/systemd/system/
  fi
  install -m 755 "$src"/infra/lib/solarsystem-status.sh /usr/local/bin/solarsystem-status
  systemctl daemon-reload
}

warn_logs() { echo "warning: log shipping: $* (the recorder and publisher are unaffected)" >&2; }

# Ships the services' journal lines to CloudWatch: the agent package, the three files, the shipper unit
# and the agent's config. Optional: it runs after the recorder and publisher are started, and no
# step can fail the update; each failure is one warning and the rest is skipped. Every step is safe to
# repeat. A release without the files (an older rollback target) changes nothing here: shipping
# stays as it is, because it only follows the journal and does not depend on the release.
ship_logs() {
  local src="$1"
  has_logship "$src" || { echo "this release has no log shipping files; log shipping is left as it is"; return 0; }
  if ! rpm -q amazon-cloudwatch-agent >/dev/null 2>&1; then
    timeout 600 dnf install -y amazon-cloudwatch-agent >/dev/null || { warn_logs "could not install amazon-cloudwatch-agent; run the update again later"; return 0; }
  fi
  if ! rpm -q logrotate >/dev/null 2>&1; then
    timeout 600 dnf install -y logrotate >/dev/null || warn_logs "could not install logrotate; the log file will not be rotated"
  fi
  install -d -m 755 /var/log/solarsystem /etc/logrotate.d || { warn_logs "could not create /var/log/solarsystem"; return 0; }
  install -m 644 "$src"/infra/lib/logrotate-solarsystem.conf /etc/logrotate.d/solarsystem || { warn_logs "could not install the logrotate config"; return 0; }
  # The package's own timer runs logrotate daily; enabling it twice changes nothing.
  systemctl enable --now logrotate.timer || warn_logs "could not enable logrotate.timer; the log file will not be rotated"
  install -m 644 "$src"/infra/lib/cloudwatch-agent.json /etc/solarsystem/cloudwatch-agent.json || { warn_logs "could not install the agent config"; return 0; }
  install -m 644 "$src"/infra/lib/systemd/solarsystem-logship.service /etc/systemd/system/ || { warn_logs "could not install the shipper unit"; return 0; }
  systemctl daemon-reload || { warn_logs "daemon-reload failed"; return 0; }
  systemctl enable solarsystem-logship.service || { warn_logs "could not enable solarsystem-logship"; return 0; }
  systemctl restart solarsystem-logship.service || { warn_logs "could not start solarsystem-logship"; return 0; }
  # Loads the config and (re)starts the agent service.
  amazon-cloudwatch-agent-ctl -a fetch-config -m ec2 -c file:/etc/solarsystem/cloudwatch-agent.json -s >/dev/null || { warn_logs "the agent did not load its config"; return 0; }
  echo "log shipping: /solarsystem/recorder"
}

rollback_hint() {
  if [ -n "$PREVIOUS" ] && [ "$PREVIOUS" != "$1" ]; then
    echo "previous release: $(basename "$PREVIOUS")"
    echo "roll back with: sudo solarsystem-update --rollback $(basename "$PREVIOUS")"
  fi
}

switch_to() {
  local target="$1" src="$2"
  check_release "$target"
  check_files "$src" "${CORE_FILES[@]}"
  PREVIOUS="$(readlink -e "$CURRENT" || true)"
  rollback_hint "$target"
  echo "stopping the recorder (can take up to 5 minutes while it finishes its current step)..."
  # The publisher goes first: it reads the recorder's database.
  systemctl stop solarsystem-publisher.service || true
  systemctl stop solarsystem-recorder.service || true
  ln -sfn "$target" "$CURRENT.new"
  mv -Tf "$CURRENT.new" "$CURRENT"
  install_units "$src"
  systemctl enable solarsystem-recorder.service
  systemctl enable --now solarsystem-backup.timer
  systemctl start solarsystem-recorder.service
  if has_publisher "$target"; then
    systemctl enable solarsystem-publisher.service
    systemctl start solarsystem-publisher.service
  else
    systemctl disable solarsystem-publisher.service || true
  fi
  ship_logs "$src" || true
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
  switch_to "$target" "$target"
  exit 0
fi

# Git as root with no system, user or repository configuration and no hooks.
root_git() {
  env -i PATH="$SAFE_PATH" HOME="$STAGE/gh" GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0 \
    git -c protocol.file.allow=never -c core.hooksPath=/dev/null "$@"
}

ref="${1:-}"
[ -n "$ref" ] || die "usage: solarsystem-update <git-ref> | --rollback <release-name>"
validate_ref "$ref" || die "invalid ref"

install -d -o root -g root -m 755 "$ROOT" "$RELEASES" "$STAGE"
install -d -o root -g root -m 700 "$STAGE/gh"
# The runtime's home (the units set HOME to it); the build never uses it.
install -d -o solarsystem -g solarsystem -m 700 "$HOME_DIR"
trap 'rm -rf "$STAGE"' EXIT

root_git clone --quiet --no-checkout "$REPO_URL" "$SRC"
sha="$(root_git -C "$SRC" rev-parse --verify --quiet "origin/$ref^{commit}" \
  || root_git -C "$SRC" rev-parse --verify --quiet "$ref^{commit}")" || die "unknown ref"
root_git -C "$SRC" checkout --quiet --detach "$sha"
check_files "$SRC" "${SCRIPTS[@]}"

# Self-update. The installed script may predate this release. If the clone carries a different
# one, install it (install replaces the file, so this running copy keeps reading its old one)
# and run the new copy from the top with the same arguments. exec skips the EXIT trap and the
# new run keeps this process id, so close our lock and remove our staging directory first; the
# new run takes both afresh. The variable lets the new copy do this at most once, even if the
# two files still differ.
if [ -z "${SOLARSYSTEM_UPDATE_REEXEC:-}" ] && ! cmp -s "$SRC/infra/lib/update-recorder.sh" "$0"; then
  echo "updating solarsystem-update itself..."
  install -m 755 "$SRC/infra/lib/update-recorder.sh" /usr/local/sbin/solarsystem-update
  rm -rf "$STAGE"
  exec 9>&-
  SOLARSYSTEM_UPDATE_REEXEC=1 exec /usr/local/sbin/solarsystem-update "$@"
fi

name="$(echo "$ref" | tr '/' '_')-${sha:0:12}"
target="$RELEASES/$name"
if [ -f "$target/.built" ]; then
  echo "release $name is already built"
  touch "$target/.built"
else
  echo "building release $name (this takes a few minutes)..."
  install -d -o solarsystem -g solarsystem -m 700 "$BUILD" "$BUILD/home" "$BUILD/npm-cache"
  cp -a "$SRC" "$BUILD/r"
  rm -rf "$BUILD/r/.git"
  chown -R solarsystem:solarsystem "$BUILD/r"
  # Only what the recorder needs, as the service user, in a unit whose every
  # process is killed when the build ends; the lock descriptor is not passed on.
  # It can write only its build directory and cannot see the data volume at all.
  # npm refuses to load one file as both its user and its global config, so the
  # global one points at a root-owned path that is never created.
  systemd-run --unit=solarsystem-build --wait --collect --pipe --quiet -p User=solarsystem -p Group=solarsystem \
    -p KillMode=control-group -p WorkingDirectory="$BUILD/r" -p NoNewPrivileges=yes -p PrivateTmp=yes \
    -p ProtectSystem=strict -p ReadWritePaths="$BUILD" -p InaccessiblePaths="$DATA" \
    -E HOME="$BUILD/home" -E npm_config_cache="$BUILD/npm-cache" -E npm_config_userconfig=/dev/null \
    -E npm_config_globalconfig=/etc/solarsystem/no-npmrc -E GIT_CONFIG_NOSYSTEM=1 -E GIT_CONFIG_GLOBAL=/dev/null -E PATH=/usr/local/bin:/usr/bin:/bin \
    /bin/bash -euo pipefail -c 'npm ci --workspace shared --workspace recorder --include-workspace-root && npm run build --workspace shared --workspace recorder' 9>&-
  # The recorder only reads its code: root owns it, nobody else can write it.
  chown -R root:root "$BUILD/r"
  chmod -R u+rwX,go+rX,go-w "$BUILD/r"
  cmp_tree "$SRC/infra/lib" "$BUILD/r/infra/lib"
  check_release "$BUILD/r"
  check_files "$BUILD/r" recorder/dist/publish.js
  touch "$BUILD/r/.built"
  rm -rf "$target"
  mv "$BUILD/r" "$target"
fi

switch_to "$target" "$SRC"
prune
