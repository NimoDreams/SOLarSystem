#!/bin/bash
# Nightly backup of the SQLite database to the private bucket.
# The database runs in WAL mode, so it is never copied as a file: sqlite3's
# .backup command takes a consistent snapshot while the recorder keeps writing.
set -euo pipefail

: "${BACKUP_BUCKET:?BACKUP_BUCKET is not set}"
DB="${SOLARSYSTEM_DB:-/var/lib/solarsystem/solarsystem.db}"

if [ ! -f "$DB" ]; then
  echo "backup: no database yet at $DB, nothing to back up"
  exit 0
fi

# /tmp is memory-backed on this image, so the temporary copy goes on the data volume.
tmp="$(mktemp -d -p /var/lib/solarsystem backup.XXXXXX)"
trap 'rm -rf "$tmp"' EXIT

sqlite3 -cmd ".timeout 30000" "$DB" ".backup '$tmp/s.db'"
gzip -f "$tmp/s.db"
aws s3 cp --only-show-errors "$tmp/s.db.gz" "s3://$BACKUP_BUCKET/backups/$(date -u +%Y-%m-%d).db.gz"
