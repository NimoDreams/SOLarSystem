#!/bin/bash
# Runs inside an amazonlinux:2023 arm64 container with the repository mounted read-only at /src
# and /var/lib/solarsystem a tmpfs owned by uid and gid 2400 (a real mount point, as on the server).
# It repeats what the real server does: the packages and Node from user-data.sh, the service user,
# the release build with the environment and command parsed out of update-recorder.sh, and then the
# real update script, as root, through the sequence the owner's server will see: today's script, the
# self-update, the publisher, a rollback and a roll forward, and the first-boot bootstrap. Only the
# committed tree is used: it is served to the scripts over local HTTPS, as GitHub serves it.
# There is no systemd here, so `systemctl` and `systemd-run` are stubs (below); there is no AWS access.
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
# The container image is smaller than the server's: these come with the server image or are only
# needed here (openssl for the local HTTPS certificate).
dnf install -y "${pkgs[@]}" shadow-utils findutils openssl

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

step "service user, and the committed tree"
getent group solarsystem >/dev/null || groupadd --gid 2400 solarsystem
id -u solarsystem >/dev/null 2>&1 || useradd --uid 2400 --gid 2400 --system --home-dir /var/lib/solarsystem --no-create-home --shell /sbin/nologin solarsystem
install -d -m 755 /etc/solarsystem # the build's global npm config points here, at a file that never exists
mountpoint -q /var/lib/solarsystem || fail "/var/lib/solarsystem is not a mount point; run through scripts/rehearse-server.sh"
[ "$(stat -c %u:%g /var/lib/solarsystem)" = "2400:2400" ] || fail "/var/lib/solarsystem is not owned by 2400:2400"
git config --global --add safe.directory '*' # the mounted repository belongs to another user
head_sha="$(git -C "$SRC" rev-parse HEAD)"
BARE=/srv/git/repo.git
git clone --quiet --bare "$SRC" "$BARE"
git -C "$BARE" update-ref refs/heads/rehearsal "$head_sha"
git -C "$BARE" rev-parse --verify --quiet refs/tags/recorder-v3 > /dev/null || fail "the repository has no tag recorder-v3 (the rehearsal starts from the released script)"
git -C "$BARE" update-server-info
echo "rehearsing commit ${head_sha:0:12}"

step "the build's environment and command, read from update-recorder.sh"
install -d -o solarsystem -g solarsystem -m 700 "$BUILD" "$BUILD/home" "$BUILD/npm-cache"
mkdir "$BUILD/r"
git -C "$BARE" archive rehearsal | tar -C "$BUILD/r" -xf -
chown -R solarsystem:solarsystem "$BUILD/r"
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
  value="${value//\$BUILD/$BUILD}"
  case "$value" in *'$'*) fail "the -E value of ${BASH_REMATCH[1]} still holds a shell variable the rehearsal cannot expand ($value); only \$BUILD is substituted" ;; esac
  envs+=("${BASH_REMATCH[1]}=$value")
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

step "publisher-start.sh refuses to run without BACKUP_BUCKET"
rc=0
msg="$(as_service env SOLARSYSTEM_DB="$WORK/data/solarsystem.db" bash "$BUILD/r/infra/lib/publisher-start.sh" 2>&1)" || rc=$?
[ "$rc" != 0 ] || fail "publisher-start.sh exited 0 with BACKUP_BUCKET unset"
grep -q "BACKUP_BUCKET is not set" <<< "$msg" || fail "publisher-start.sh did not say BACKUP_BUCKET is not set: $msg"
echo "publisher-start.sh without BACKUP_BUCKET: exit $rc, $msg"

step "the repository, served over local HTTPS (the scripts clone with the file protocol disabled)"
PORT=8443
REPO_URL_TEST="https://localhost:$PORT/repo.git"
openssl req -x509 -newkey rsa:2048 -nodes -keyout "$WORK/key.pem" -out "$WORK/cert.pem" -days 2 \
  -subj /CN=localhost -addext subjectAltName=DNS:localhost 2> /dev/null
cp "$WORK/cert.pem" /etc/pki/ca-trust/source/anchors/rehearsal.crt
update-ca-trust
cat > "$WORK/serve.py" <<'PY'
import http.server, os, ssl, sys
os.chdir(sys.argv[1])
ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
ctx.load_cert_chain(sys.argv[2], sys.argv[3])
srv = http.server.ThreadingHTTPServer(("localhost", int(sys.argv[4])), http.server.SimpleHTTPRequestHandler)
srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
srv.serve_forever()
PY
python3 "$WORK/serve.py" /srv/git "$WORK/cert.pem" "$WORK/key.pem" "$PORT" > "$WORK/serve.log" 2>&1 &
server_pid=$!
trap 'kill "$server_pid" 2> /dev/null || true' EXIT
for _ in $(seq 1 30); do
  curl -fsS "$REPO_URL_TEST/HEAD" > /dev/null 2>&1 && break
  sleep 1
done
curl -fsS "$REPO_URL_TEST/HEAD" > /dev/null || fail "the local HTTPS server did not come up: $(cat "$WORK/serve.log")"
echo "serving $REPO_URL_TEST"

step "stubs for systemctl and systemd-run, and the environment file"
# There is no systemd in the container. These stubs live only here; no release carries them.
STUBS=$WORK/stubs
CALLS=$WORK/calls.log
STATE=$WORK/sysd
install -d "$STUBS" "$STATE/active" "$STATE/enabled" /etc/systemd/system # the directory exists on a server
: > "$CALLS"
cat > "$STUBS/systemctl" <<'STUB'
#!/bin/bash
# Records every call; keeps active/enabled state; fails for a unit with no file in /etc/systemd/system.
CALLS=/rehearsal/calls.log
STATE=/rehearsal/sysd
echo "systemctl $*" >> "$CALLS"
cmd="${1:-}"
shift || true
now=0
units=()
for a in "$@"; do
  case "$a" in
    --now) now=1 ;;
    -*) ;;
    *) units+=("$a") ;;
  esac
done
rc=0
for u in "${units[@]}"; do
  case "$cmd" in
    is-active) if [ -e "$STATE/active/$u" ]; then echo active; else echo inactive; rc=3; fi ;;
    is-enabled) if [ -e "$STATE/enabled/$u" ]; then echo enabled; else echo disabled; rc=1; fi ;;
    stop | start | enable | disable)
      if [ ! -f "/etc/systemd/system/$u" ]; then
        echo "Failed to $cmd $u: Unit $u not found." >&2
        rc=5
        continue
      fi
      case "$cmd" in
        start) touch "$STATE/active/$u" ;;
        stop) rm -f "$STATE/active/$u" ;;
        enable) touch "$STATE/enabled/$u"; [ "$now" = 0 ] || touch "$STATE/active/$u" ;;
        disable) rm -f "$STATE/enabled/$u"; [ "$now" = 0 ] || rm -f "$STATE/active/$u" ;;
      esac ;;
  esac
done
exit "$rc"
STUB
cat > "$STUBS/systemd-run" <<'STUB'
#!/bin/bash
# Runs the command as the -p User= user, in -p WorkingDirectory=, with ONLY the -E variables.
echo "systemd-run $*" >> /rehearsal/calls.log
user=""
wd=/
envs=()
while [ "$#" -gt 0 ]; do
  case "$1" in
    --unit=* | --wait | --collect | --pipe | --quiet) shift ;;
    -p)
      case "$2" in
        User=*) user="${2#User=}" ;;
        WorkingDirectory=*) wd="${2#WorkingDirectory=}" ;;
      esac
      shift 2 ;;
    -E) envs+=("$2"); shift 2 ;;
    *) break ;;
  esac
done
[ -n "$user" ] || { echo "systemd-run stub: no -p User=" >&2; exit 2; }
cd "$wd"
exec runuser -u "$user" -- env -i "${envs[@]}" "$@"
STUB
chmod +x "$STUBS/systemctl" "$STUBS/systemd-run"
# The environment file, written by the same lines user-data.sh uses (placeholder names).
KEY_PARAM_NAME=placeholder-key-parameter BACKUP_BUCKET=placeholder-bucket AWS_REGION_NAME=us-east-1 \
  REPO_URL="$REPO_URL_TEST" DATA_DIR=/var/lib/solarsystem bash -c "$(sed -n '/^cat > \/etc\/solarsystem\/recorder.env <<EOF$/,/^chmod 644 \/etc\/solarsystem\/recorder.env$/p' "$USER_DATA")"
grep -q "^REPO_URL=$REPO_URL_TEST\$" /etc/solarsystem/recorder.env || fail "could not write /etc/solarsystem/recorder.env from user-data.sh"

# ---- helpers for the sequence ----------------------------------------------------------------
UPDATE_BIN=/usr/local/sbin/solarsystem-update
STEP=""
mark=0
begin_step() { STEP="$1"; mark="$(wc -l < "$CALLS")"; echo; echo "== step $1"; }
pass() { echo "PASS step $STEP: $*"; }
calls_since() { tail -n +"$((mark + 1))" "$CALLS"; }
expect_call() {
  local calls
  calls="$(calls_since)"
  grep -qxF "$1" <<< "$calls" || fail "step $STEP: expected the call '$1'; calls were:
$calls"
}
expect_no_call() {
  local calls
  calls="$(calls_since)"
  if grep -qF "$1" <<< "$calls"; then fail "step $STEP: did not expect a call mentioning '$1'; calls were:
$calls"; fi
}
# Line number of the first call equal to $1 (0 when absent), among the calls of this step.
call_line() { calls_since | grep -nxF "$1" | head -n 1 | cut -d: -f1 || true; }
expect_before() {
  local a b
  a="$(call_line "$1")"
  b="$(call_line "$2")"
  { [ -n "$a" ] && [ -n "$b" ] && [ "$a" -lt "$b" ]; } || fail "step $STEP: expected '$1' before '$2'"
}
expect() { # description, then a command that must succeed
  local what="$1"
  shift
  "$@" || fail "step $STEP: $what"
}
sd() { PATH="$STUBS:$PATH" systemctl "$@"; }
has_state() { [ "$(sd "$1" "$2" 2> /dev/null || true)" = "$3" ]; }
# Runs the installed update script (or the given one) as root with the stubs first on PATH.
run_update() {
  local rc=0
  env PATH="$STUBS:$PATH" "$@" > "$WORK/update.out" 2>&1 || rc=$?
  if [ "$rc" != 0 ]; then
    sed 's/^/  | /' "$WORK/update.out" >&2
    fail "step $STEP: the update script exited $rc"
  fi
  sed 's/^/  | /' "$WORK/update.out"
}
out_has() { grep -qF "$1" "$WORK/update.out"; }
out_lacks() { ! grep -qF "$1" "$WORK/update.out"; }
current_release() { basename "$(readlink -e /opt/solarsystem/current)"; }
release_named() { # prefix -> the one release directory name
  local found
  found="$(find /opt/solarsystem/releases -mindepth 1 -maxdepth 1 -name "$1-*" -printf '%f\n')"
  [ "$(wc -l <<< "$found")" = 1 ] && [ -n "$found" ] || fail "step $STEP: expected exactly one release named $1-*, found: $found"
  echo "$found"
}
repo_file() { git -C "$BARE" show "$1:$2"; }
same_as_ref() { # ref, repo path, installed path
  cmp -s <(repo_file "$1" "$2") "$3"
}
no_staging() { ! compgen -G "/opt/solarsystem/.staging-*" > /dev/null; }
lock_free() { flock -n /run/solarsystem-update.lock true; }
PUB_UNIT=/etc/systemd/system/solarsystem-publisher.service
PUB=solarsystem-publisher.service
REC=solarsystem-recorder.service

step "the update script through the server's whole life (real scripts, as root)"

begin_step "1 (the server today: the recorder-v3 script updates to recorder-v3)"
repo_file recorder-v3 infra/lib/update-recorder.sh > "$UPDATE_BIN"
chmod 755 "$UPDATE_BIN"
run_update "$UPDATE_BIN" recorder-v3
v3_release="$(release_named recorder-v3)"
expect "current does not point at $v3_release" [ "$(current_release)" = "$v3_release" ]
expect "the release is not marked built" [ -f "/opt/solarsystem/releases/$v3_release/.built" ]
expect_call "systemctl start $REC"
expect_call "systemctl enable --now solarsystem-backup.timer"
expect "the recorder is not active" has_state is-active "$REC" active
expect "the publisher unit exists before any release shipped it" [ ! -e "$PUB_UNIT" ]
pass "built $v3_release, recorder started"

begin_step "2 (run 1: the installed recorder-v3 script updates to the commit under test)"
v3_script_sum="$(sha256sum < "$UPDATE_BIN")"
run_update "$UPDATE_BIN" rehearsal
new_release="$(release_named rehearsal)"
expect "the old script did not install the new one" same_as_ref rehearsal infra/lib/update-recorder.sh "$UPDATE_BIN"
expect "the installed script is unchanged" [ "$(sha256sum < "$UPDATE_BIN")" != "$v3_script_sum" ]
expect "the old script installed the publisher unit" [ ! -e "$PUB_UNIT" ]
expect_no_call "$PUB"
expect_before "systemctl stop $REC" "systemctl start $REC"
expect "current does not point at $new_release" [ "$(current_release)" = "$new_release" ]
expect "the release under test has no publisher code" [ -f "/opt/solarsystem/releases/$new_release/recorder/dist/publish.js" ]
pass "script replaced, publisher not installed yet, recorder stopped and started"

assert_final_state() { # the state after the publisher is adopted
  expect "current does not point at $new_release" [ "$(current_release)" = "$new_release" ]
  expect "the publisher unit file is not the release's" same_as_ref rehearsal infra/lib/systemd/solarsystem-publisher.service "$PUB_UNIT"
  expect "the publisher is not enabled" has_state is-enabled "$PUB" enabled
  expect "the publisher is not active" has_state is-active "$PUB" active
  expect "the recorder is not active" has_state is-active "$REC" active
  expect "the backup timer is not enabled" has_state is-enabled solarsystem-backup.timer enabled
  expect_call "systemctl enable $PUB"
  expect_call "systemctl start $PUB"
  expect_call "systemctl start $REC"
  expect_call "systemctl enable --now solarsystem-backup.timer"
  expect_before "systemctl stop $PUB" "systemctl stop $REC"
  expect "the status script was not installed" [ -x /usr/local/bin/solarsystem-status ]
}

begin_step "3 (run 2: the new script, same commit)"
run_update "$UPDATE_BIN" rehearsal
expect "the script re-executed itself although it is current" out_lacks "updating solarsystem-update itself"
out_has "already built" || fail "step $STEP: the release was not reused ('already built' missing)"
expect "the release was rebuilt" out_lacks "building release"
expect_no_call "systemd-run"
assert_final_state
expect "a staging directory is left" no_staging
pass "no self-update, release reused, publisher enabled and started, recorder started, timer enabled"

begin_step "4 (self-update: a comment-only commit changes the update script)"
git clone --quiet "$BARE" "$WORK/work"
git -C "$WORK/work" checkout --quiet -b rehearsal-comment origin/rehearsal
sed -i '2a # rehearsal: this line changes only a comment' "$WORK/work/infra/lib/update-recorder.sh"
git -C "$WORK/work" -c user.name=rehearsal -c user.email=none commit --quiet -am "rehearsal: comment-only change"
git -C "$WORK/work" push --quiet origin rehearsal-comment
git -C "$BARE" update-server-info
before_sum="$(sha256sum < "$UPDATE_BIN")"
run_update "$UPDATE_BIN" rehearsal-comment
[ "$(grep -c "updating solarsystem-update itself" "$WORK/update.out")" = 1 ] || fail "step $STEP: expected exactly one re-exec"
expect "the installed script did not change" [ "$(sha256sum < "$UPDATE_BIN")" != "$before_sum" ]
expect "the installed script is not the commit's" same_as_ref rehearsal-comment infra/lib/update-recorder.sh "$UPDATE_BIN"
comment_release="$(release_named rehearsal-comment)"
expect "current does not point at $comment_release" [ "$(current_release)" = "$comment_release" ]
expect "the recorder was not stopped exactly once" [ "$(calls_since | grep -cxF "systemctl stop $REC")" = 1 ]
expect_call "systemctl start $REC"
expect_call "systemctl start $PUB"
expect "a staging directory is left" no_staging
expect "the lock is still held" lock_free
expect "the publisher is not active" has_state is-active "$PUB" active
pass "exactly one re-exec, installed script is the commit's, update completed, no staging, lock free"

begin_step "5a (rollback to the recorder-v3 release)"
run_update "$UPDATE_BIN" --rollback "$v3_release"
expect "current does not point at $v3_release" [ "$(current_release)" = "$v3_release" ]
expect_call "systemctl start $REC"
expect_call "systemctl stop $PUB"
expect_call "systemctl disable $PUB"
expect_no_call "enable $PUB"
expect "the publisher is still enabled" has_state is-enabled "$PUB" disabled
expect "the publisher is still active" has_state is-active "$PUB" inactive
# The unit file stays installed, stopped and disabled: a release without a publisher has none to install.
expect "the publisher unit file was removed" [ -f "$PUB_UNIT" ]
expect "the rollback replaced the newest update script with the older release copy" same_as_ref rehearsal-comment infra/lib/update-recorder.sh "$UPDATE_BIN"
pass "recorder started, publisher stopped and disabled, unit file kept, update script kept"

begin_step "5b (roll forward to the release of step 3)"
run_update "$UPDATE_BIN" --rollback "$new_release"
assert_final_state
pass "publisher enabled and started again, unit from the release"

begin_step "6 (first boot: the bootstrap block of user-data.sh on a clean prefix)"
sed -n '/^# --- bootstrap: begin$/,/^# --- bootstrap: end$/p' "$USER_DATA" > "$WORK/bootstrap.sh"
[ "$(wc -l < "$WORK/bootstrap.sh")" -gt 3 ] || fail "step $STEP: could not extract the bootstrap block from infra/lib/user-data.sh"
rm -rf /opt/solarsystem "$UPDATE_BIN" /usr/local/bin/solarsystem-status /etc/systemd/system/solarsystem-* /run/solarsystem-update.lock
rm -f "$STATE"/active/* "$STATE"/enabled/*
mark="$(wc -l < "$CALLS")"
run_update env REPO_URL="$REPO_URL_TEST" RECORDER_REF=rehearsal bash -euo pipefail "$WORK/bootstrap.sh"
new_release="$(release_named rehearsal)"
expect "the installed script is not the commit's" same_as_ref rehearsal infra/lib/update-recorder.sh "$UPDATE_BIN"
expect "the script re-executed itself on first boot" out_lacks "updating solarsystem-update itself"
assert_final_state
expect "a staging directory is left" no_staging
pass "first install ended in the same state as step 3"

step "unit files parse"
dnf install -y systemd
# The executables the units name exist only on a real server; those are reported as warnings and shown.
# systemd-analyze verify exits 0 even for an unknown key or section, so any other output fails too.
for unit in "$BUILD"/r/infra/lib/systemd/*.service "$BUILD"/r/infra/lib/systemd/*.timer; do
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
