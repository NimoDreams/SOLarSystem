#!/bin/bash
# Rehearses the server's build before a release is tagged: lints the server scripts, then runs
# the real build and the real start-up checks inside an Amazon Linux 2023 arm64 container.
# Run it with: npm run rehearse
set -euo pipefail
cd "$(dirname "$0")/.."

scripts=(infra/lib/*.sh scripts/rehearse-server.sh scripts/rehearse-in-container.sh)
for f in "${scripts[@]}"; do
  bash -n "$f"
done
if ! command -v shellcheck >/dev/null; then
  echo "rehearse: shellcheck is not installed (brew install shellcheck)" >&2
  exit 1
fi
shellcheck "${scripts[@]}"
echo "shellcheck and bash -n: clean"

if ! docker info >/dev/null 2>&1; then
  echo "rehearse: Docker is not running; start Docker Desktop and run again" >&2
  exit 1
fi

docker run --rm --platform linux/arm64 -v "$PWD":/src:ro amazonlinux:2023 bash /src/scripts/rehearse-in-container.sh
