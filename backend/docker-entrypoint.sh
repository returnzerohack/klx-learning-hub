#!/bin/sh
# Starts as root only to make the mounted /outputs folder writable, then drops to the unprivileged
# "klx" user for everything else (database bootstrap and the API).
set -e
if [ "$(id -u)" = "0" ]; then
  mkdir -p /outputs/snapshots 2>/dev/null || true
  chown -R klx:klx /outputs 2>/dev/null || true
  exec setpriv --reuid=klx --regid=klx --init-groups --no-new-privs "$0" "$@"
fi
exec "$@"
