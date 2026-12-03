#!/bin/bash
# Starts the recorder. Run by systemd as the solarsystem user.
# The API key is fetched into a shell variable, never written to disk, never
# printed, never passed on a command line (argv is world-readable).
set -euo pipefail
set +x

: "${KEY_PARAM_NAME:?KEY_PARAM_NAME is not set}"

cd "$(dirname "$0")/../.."

COINGECKO_API_KEY="$(aws ssm get-parameter --name "$KEY_PARAM_NAME" --with-decryption --query Parameter.Value --output text)"
if [ -z "$COINGECKO_API_KEY" ] || [ "$COINGECKO_API_KEY" = "None" ]; then
  echo "recorder-start: the key parameter is empty" >&2
  exit 1
fi

export COINGECKO_API_KEY
export SOLARSYSTEM_DB=/var/lib/solarsystem/solarsystem.db
export SOLARSYSTEM_DAILY_CAP=22000

exec node recorder/dist/main.js
