#!/bin/sh
set -eu
umask 077
runtime=$(mktemp -d)
python /app/prepare_relay.py "$runtime"
read -r peer port < "$runtime/peer"

# Default deny in both address families before the media process starts.
for firewall in iptables ip6tables; do
    "$firewall" -P OUTPUT DROP
    "$firewall" -A OUTPUT -m conntrack --ctstate ESTABLISHED -j ACCEPT
done
case "$peer" in
    *:*) firewall=ip6tables ;;
    *) firewall=iptables ;;
esac
"$firewall" -A OUTPUT -p tcp -d "$peer" --dport "$port" -j ACCEPT
chown -R 10001:10001 "$runtime"
exec setpriv --reuid=10001 --regid=10001 --clear-groups --no-new-privs \
    --bounding-set=-all --inh-caps=-all --ambient-caps=-all \
    /usr/local/bin/mediamtx "$runtime/mediamtx.yml"
