#!/bin/sh
# Runs before nginx starts (nginx image: /docker-entrypoint.d). Writes the address ranges allowed
# to tell nginx the visitor's real IP (X-Forwarded-For). Default: private networks, which covers
# a DigitalOcean load balancer, a proxy on the same host and Docker itself. Behind Cloudflare,
# add its ranges; with no proxy in front at all, set KEEPIT_TRUSTED_PROXIES=none.
set -eu
out=/etc/nginx/trusted-proxies.conf
ranges="${KEEPIT_TRUSTED_PROXIES:-10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,127.0.0.1/32}"
: > "$out"
[ "$ranges" = "none" ] && exit 0
echo "$ranges" | tr ',' '\n' | while read -r r; do
  r=$(echo "$r" | tr -d ' ')
  case "$r" in ''|*[!0-9a-fA-F:./]*) continue ;; esac   # addresses and CIDR ranges only
  echo "set_real_ip_from $r;" >> "$out"
done
