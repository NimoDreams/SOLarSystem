#!/bin/bash
# First-boot setup. The CDK stack inserts the validated settings (REPO_URL,
# RECORDER_REF, KEY_PARAM_NAME, BACKUP_BUCKET, DATA_VOLUME_ID, AWS_REGION_NAME)
# right after the first line. Written to be safe to re-run.
set -euo pipefail

: "${REPO_URL:?}" "${RECORDER_REF:?}" "${KEY_PARAM_NAME:?}" "${BACKUP_BUCKET:?}" "${DATA_VOLUME_ID:?}" "${AWS_REGION_NAME:?}"

# Pinned Node 24 LTS release; the download is verified against nodejs.org's SHASUMS256.txt.
NODE_VERSION="v24.23.0"

APP_DIR=/opt/solarsystem
DATA_DIR=/var/lib/solarsystem
NODE_DIR=/opt/node

if [ "$(uname -m)" != "aarch64" ]; then
  echo "user-data: expected an arm64 instance" >&2
  exit 1
fi

dnf install -y git sqlite gcc-c++ make python3 xz tar gzip xfsprogs util-linux
command -v aws >/dev/null || { echo "user-data: aws cli is missing" >&2; exit 1; }

# --- service user -----------------------------------------------------------
id -u solarsystem >/dev/null 2>&1 || useradd --system --home-dir "$DATA_DIR" --no-create-home --shell /sbin/nologin solarsystem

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
if [ -z "$(blkid -o value -s TYPE "$dev" || true)" ]; then
  mkfs.xfs -L solarsystem "$dev"
fi
uuid="$(blkid -o value -s UUID "$dev")"
mkdir -p "$DATA_DIR"
if ! grep -q "UUID=$uuid" /etc/fstab; then
  echo "UUID=$uuid $DATA_DIR xfs defaults,nofail 0 2" >> /etc/fstab
fi
mountpoint -q "$DATA_DIR" || mount "$DATA_DIR"
chown solarsystem:solarsystem "$DATA_DIR"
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

# --- recorder code ----------------------------------------------------------
# Built as the service user, so no dependency install script runs as root.
mkdir -p "$APP_DIR"
chown solarsystem:solarsystem "$APP_DIR"
# shellcheck disable=SC2016  # the single-quoted script is meant to expand in the child shell
runuser -u solarsystem -- env HOME="$APP_DIR" PATH="/usr/local/bin:/usr/bin:/bin" \
  REPO_URL="$REPO_URL" RECORDER_REF="$RECORDER_REF" APP_DIR="$APP_DIR" bash -euo pipefail -c '
  cd "$APP_DIR"
  if [ ! -d .git ]; then
    git clone "$REPO_URL" .
  else
    git fetch --all --tags
  fi
  git checkout "$RECORDER_REF" --
  npm ci
  npm run build
'

# --- configuration (no secrets: the key stays in Parameter Store) -----------
install -d -m 755 /etc/solarsystem
cat > /etc/solarsystem/recorder.env <<EOF
KEY_PARAM_NAME=$KEY_PARAM_NAME
BACKUP_BUCKET=$BACKUP_BUCKET
AWS_DEFAULT_REGION=$AWS_REGION_NAME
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

# --- systemd units ----------------------------------------------------------
cat > /etc/systemd/system/solarsystem-recorder.service <<'EOF'
[Unit]
Description=SOLarSystem recorder
After=network-online.target
Wants=network-online.target
RequiresMountsFor=/var/lib/solarsystem

[Service]
User=solarsystem
Group=solarsystem
WorkingDirectory=/opt/solarsystem
EnvironmentFile=/etc/solarsystem/recorder.env
Environment=HOME=/var/lib/solarsystem
ExecStart=/bin/bash /opt/solarsystem/infra/lib/recorder-start.sh
Restart=always
RestartSec=30
KillSignal=SIGTERM
TimeoutStopSec=300
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/lib/solarsystem

[Install]
WantedBy=multi-user.target
EOF

cat > /etc/systemd/system/solarsystem-backup.service <<'EOF'
[Unit]
Description=SOLarSystem database backup
RequiresMountsFor=/var/lib/solarsystem

[Service]
Type=oneshot
User=solarsystem
Group=solarsystem
EnvironmentFile=/etc/solarsystem/recorder.env
Environment=HOME=/var/lib/solarsystem
ExecStart=/bin/bash /opt/solarsystem/infra/lib/backup.sh
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/lib/solarsystem
EOF

cat > /etc/systemd/system/solarsystem-backup.timer <<'EOF'
[Unit]
Description=Daily SOLarSystem database backup

[Timer]
OnCalendar=*-*-* 03:00:00 UTC
Persistent=true

[Install]
WantedBy=timers.target
EOF

systemctl daemon-reload
systemctl enable --now solarsystem-recorder.service solarsystem-backup.timer
