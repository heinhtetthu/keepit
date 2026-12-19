#!/bin/sh
# One-time setup of a fresh Ubuntu 24.04 droplet for Keepit. Run as root:
#   sh deploy/digitalocean/setup-droplet.sh
# Installs Docker from Ubuntu's own packages, turns on the firewall (SSH, HTTP, HTTPS only),
# automatic security updates and fail2ban, adds swap, and turns off SSH password sign-in
# (only once a key is installed, so you can't lock yourself out).
set -eu
[ "$(id -u)" = 0 ] || { echo "Run as root"; exit 1; }

export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get upgrade -yq
apt-get install -yq docker.io docker-compose-v2 git ufw fail2ban unattended-upgrades
systemctl enable --now docker

# Firewall. Docker publishes only Caddy's ports (80/443); Postgres and the API stay private.
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

# Security updates install themselves.
dpkg-reconfigure -f noninteractive unattended-upgrades
systemctl enable --now fail2ban

# 2 GB swap, so a busy moment (a big import, a build) never kills Postgres.
if ! swapon --show | grep -q .; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
  sysctl -w vm.swappiness=10 && echo 'vm.swappiness=10' > /etc/sysctl.d/99-keepit.conf
fi

# SSH keys only, once a key is present.
if [ -s /root/.ssh/authorized_keys ]; then
  printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin prohibit-password\n' > /etc/ssh/sshd_config.d/90-keepit.conf
  systemctl reload ssh || systemctl reload sshd || true
fi

docker compose version
echo "Droplet ready. Next: docs/digitalocean.md, step 4."
