#!/bin/sh
# Update Keepit on the droplet to the latest main and restart what changed.
# Migrations run by themselves before the API starts. Run from the repo root:
#   sh deploy/digitalocean/deploy.sh
set -eu
cd "$(dirname "$0")/../.."
[ -f .env ] || { echo "No .env: see docs/digitalocean.md"; exit 1; }
grep -q '^COMPOSE_FILE=.*compose.prod.yml' .env || { echo ".env must set COMPOSE_FILE (see env.production.example)"; exit 1; }
# Placeholders from env.production.example still in place?
left=$(grep -vE '^[[:space:]]*#' .env | grep -E '<[^>@]+>|example\.com' | cut -d= -f1 || true)
if [ -n "$left" ]; then echo "Fill in these settings in .env first:"; echo "$left"; exit 1; fi

# Back up before changing anything.
docker compose exec -T backups python3 /ops/secure_backup.py --verify >/dev/null 2>&1 && echo "Backup taken" || echo "No running backup service yet (first deploy?)"

git pull --ff-only
docker compose up -d --build --remove-orphans
docker image prune -f >/dev/null
sleep 20
docker compose ps
curl -fsS "https://$(grep '^KEEPIT_DOMAIN=' .env | cut -d= -f2)/api/v1/health/ready" && echo " Keepit is up"
