#!/bin/bash
# Prints the recorder's status. Run with sudo; it drops to the service user.
set -euo pipefail
echo "Publisher: $(systemctl is-active solarsystem-publisher.service || true)"
exec runuser -u solarsystem -- bash -c '
  set -a
  . /etc/solarsystem/recorder.env
  set +a
  cd /opt/solarsystem/current
  exec /usr/local/bin/node recorder/dist/status.js
'
