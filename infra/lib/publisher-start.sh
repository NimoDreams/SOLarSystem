#!/bin/bash
# Starts the publisher. Run by systemd as the solarsystem user.
# It reads the recorder's database and uploads the public files; it holds no API
# credentials of its own beyond the instance role the AWS SDK finds by itself.
set -euo pipefail
set +x

: "${BACKUP_BUCKET:?BACKUP_BUCKET is not set}"
: "${SOLARSYSTEM_DB:?SOLARSYSTEM_DB is not set}"

cd "$(dirname "$0")/../.."

# The published files live in the same bucket as the backups, under their own prefixes.
export SOLARSYSTEM_PUBLISH_BUCKET="$BACKUP_BUCKET"
export SOLARSYSTEM_DB

exec node recorder/dist/publish.js
