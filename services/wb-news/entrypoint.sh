#!/bin/sh
set -eu
umask 077
mkdir -p "${DATA_DIR:-/var/lib/ed-pvz}"
chown pwuser:pwuser "${DATA_DIR:-/var/lib/ed-pvz}"
chmod 700 "${DATA_DIR:-/var/lib/ed-pvz}"
if [ "${WB_BROWSER_HEADFUL:-false}" = true ]; then
    exec /usr/bin/tini -- /usr/bin/supervisord -n -c /etc/supervisor/conf.d/ed-pvz.conf
fi
export HOME=/home/pwuser
exec /usr/bin/setpriv --reuid=pwuser --regid=pwuser --init-groups /usr/bin/tini -- /usr/bin/node /app/server.mjs
