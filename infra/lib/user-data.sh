#!/bin/bash
# First-boot setup. The CDK stack inserts the validated settings (REPO_URL,
# RECORDER_REF, KEY_PARAM_NAME, BACKUP_BUCKET, DATA_VOLUME_ID, AWS_REGION_NAME)
# right after the first line. The update script is fetched from the repository by the
# bootstrap block at the end. Written to be safe to re-run.
set -euo pipefail

: "${REPO_URL:?}" "${RECORDER_REF:?}" "${KEY_PARAM_NAME:?}" "${BACKUP_BUCKET:?}" "${DATA_VOLUME_ID:?}" "${AWS_REGION_NAME:?}"

# Pinned Node 24 LTS release; the download is verified against nodejs.org's SHASUMS256.txt.
NODE_VERSION="v24.23.0"

DATA_DIR=/var/lib/solarsystem
NODE_DIR=/opt/node

if [ "$(uname -m)" != "aarch64" ]; then
  echo "user-data: expected an arm64 instance" >&2
  exit 1
fi

dnf install -y git sqlite gcc-c++ make python3 xz tar gzip xfsprogs util-linux diffutils
command -v aws >/dev/null || { echo "user-data: aws cli is missing" >&2; exit 1; }

# --- service user -----------------------------------------------------------
# Fixed ids: a replacement instance must give the service the same uid and gid
# as the files already on the retained data volume.
getent group solarsystem >/dev/null || groupadd --gid 2400 solarsystem
id -u solarsystem >/dev/null 2>&1 || useradd --uid 2400 --gid 2400 --system --home-dir "$DATA_DIR" --no-create-home --shell /sbin/nologin solarsystem

# --- data volume ------------------------------------------------------------
# On Nitro instances the volume attached as /dev/sdf shows up as /dev/nvme*n1
# with the EBS volume id (without the dash) as its serial number.
serial="${DATA_VOLUME_ID//-/}"
dev=""
for _ in $(seq 1 120); do
  dev="$(lsblk -dno NAME,SERIAL | awk -v s="$serial" '$2 == s { print "/dev/" $1; exit }')"
  if [ -n "$dev" ]; then break; fi
  sleep 5
done
if [ -z "$dev" ]; then
  echo "user-data: data volume did not appear" >&2
  exit 1
fi

# Format only a device with no filesystem, so existing data is never wiped.
if [ -z "$(blkid -p -o value -s TYPE "$dev" || true)" ]; then
  mkfs.xfs -L solarsystem "$dev"
fi
uuid="$(blkid -p -o value -s UUID "$dev")"
mkdir -p "$DATA_DIR"
if ! grep -q "UUID=$uuid" /etc/fstab; then
  echo "UUID=$uuid $DATA_DIR xfs defaults,nofail 0 2" >> /etc/fstab
fi
mountpoint -q "$DATA_DIR" || mount "$DATA_DIR"
chown -R solarsystem:solarsystem "$DATA_DIR"
chmod 750 "$DATA_DIR"

# --- Node -------------------------------------------------------------------
if [ ! -x "$NODE_DIR/bin/node" ] || [ "$("$NODE_DIR/bin/node" --version)" != "$NODE_VERSION" ]; then
  work="$(mktemp -d)"
  tarball="node-$NODE_VERSION-linux-arm64.tar.xz"
  curl -fsSL --proto '=https' --tlsv1.2 -o "$work/$tarball" "https://nodejs.org/dist/$NODE_VERSION/$tarball"
  curl -fsSL --proto '=https' --tlsv1.2 -o "$work/SHASUMS256.txt" "https://nodejs.org/dist/$NODE_VERSION/SHASUMS256.txt"
  # Abort on any mismatch (set -e); the line must exist and the hash must match.
  (cd "$work" && grep " $tarball\$" SHASUMS256.txt | sha256sum -c -)
  rm -rf "$NODE_DIR"
  mkdir -p "$NODE_DIR"
  tar -xJf "$work/$tarball" -C "$NODE_DIR" --strip-components=1
  rm -rf "$work"
fi
ln -sf "$NODE_DIR/bin/node" /usr/local/bin/node
ln -sf "$NODE_DIR/bin/npm" /usr/local/bin/npm
ln -sf "$NODE_DIR/bin/npx" /usr/local/bin/npx

# --- configuration (no secrets: the key stays in Parameter Store) -----------
install -d -m 755 /etc/solarsystem
cat > /etc/solarsystem/recorder.env <<EOF
KEY_PARAM_NAME=$KEY_PARAM_NAME
BACKUP_BUCKET=$BACKUP_BUCKET
AWS_DEFAULT_REGION=$AWS_REGION_NAME
REPO_URL=$REPO_URL
SOLARSYSTEM_DB=$DATA_DIR/solarsystem.db
SOLARSYSTEM_DAILY_CAP=22000
EOF
chmod 644 /etc/solarsystem/recorder.env

# --- journal size cap -------------------------------------------------------
install -d -m 755 /etc/systemd/journald.conf.d
cat > /etc/systemd/journald.conf.d/solarsystem.conf <<'EOF'
[Journal]
Storage=persistent
SystemMaxUse=200M
EOF
systemctl restart systemd-journald

# --- recorder code and units ------------------------------------------------
# --- bootstrap: begin
# The update script comes from the repository, so first boot and every later update share one
# code path. Root clones with a neutral git configuration into a root-owned temporary directory.
boot="$(mktemp -d)"
boot_git() {
  env -i PATH=/usr/local/bin:/usr/bin:/bin HOME="$boot" GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0 \
    git -c protocol.file.allow=never -c core.hooksPath=/dev/null "$@"
}
boot_git clone --quiet --no-checkout "$REPO_URL" "$boot/src"
boot_sha="$(boot_git -C "$boot/src" rev-parse --verify --quiet "origin/$RECORDER_REF^{commit}" \
  || boot_git -C "$boot/src" rev-parse --verify --quiet "$RECORDER_REF^{commit}")" || { echo "user-data: unknown ref $RECORDER_REF" >&2; exit 1; }
boot_git -C "$boot/src" checkout --quiet --detach "$boot_sha"
[ -f "$boot/src/infra/lib/update-recorder.sh" ] && [ ! -L "$boot/src/infra/lib/update-recorder.sh" ] \
  || { echo "user-data: the update script is missing from $RECORDER_REF" >&2; exit 1; }
install -m 755 "$boot/src/infra/lib/update-recorder.sh" /usr/local/sbin/solarsystem-update
rm -rf "$boot"
/usr/local/sbin/solarsystem-update "$RECORDER_REF"
# --- bootstrap: end
