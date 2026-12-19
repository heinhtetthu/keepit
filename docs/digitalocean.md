# Going live on DigitalOcean

One small droplet runs the whole stack: Postgres, the API, the worker, nginx and Caddy (HTTPS). Uploaded documents and the daily encrypted backups stay on the droplet's disk, and DigitalOcean's weekly droplet backups keep a copy of the whole disk. Everything this needs is in `deploy/digitalocean/`; the general production notes are in [deployment.md](deployment.md).

## What it costs

| Item | Monthly |
|---|---|
| Droplet `s-1vcpu-2gb` (1 vCPU, 2 GB RAM, 50 GB disk), Ubuntu 24.04 | $12.00 |
| Weekly droplet backups (20% of the droplet price) | $2.40 |
| Monitoring and uptime checks | $0 |
| HTTPS certificate (Let's Encrypt, via Caddy) | $0 |
| Email via Resend (free tier, 3,000 emails a month) | $0 |
| **Total** | **$14.40** |

The setup script adds 2 GB of swap, so building the app and a busy moment fit in 2 GB of memory. You can add more later (see [Growing](#growing)), each with its own cost:

* **Off-site backups and documents in Spaces** ($5/month): see [Optional: Spaces](#optional-spaces).
* **A bigger droplet** (2 vCPU / 4 GB, $24/month plus $4.80 for backups) once you have more users.

## 1. Create the droplet

1. In DigitalOcean, create a droplet: **Ubuntu 24.04**, **Basic → Regular, $12/month (1 vCPU, 2 GB)**, in the region nearest your customers (Singapore, `sgp1`, for Myanmar). Add your SSH key, and turn on **Backups (weekly)** and **Monitoring**.
2. At your DNS provider, add an **A record** for the app's address (for example `app.example.com`) pointing at the droplet's IP. Wait until it resolves (`dig +short app.example.com`).
3. In Resend, verify your sending domain (SPF, DKIM and DMARC records) and create an API key with sending access only.

## 2. Prepare the droplet

```bash
ssh root@<droplet-ip>
git clone https://github.com/<you>/Keepit.git /opt/keepit && cd /opt/keepit
sh deploy/digitalocean/setup-droplet.sh
```

This installs Docker, opens only SSH, HTTP and HTTPS in the firewall, turns on automatic security updates and fail2ban, adds 2 GB of swap and switches SSH to keys only.

## 3. Fill in the settings

```bash
cp deploy/digitalocean/env.production.example .env
nano .env          # replace every <...>
docker run --rm -v "$PWD:/workspace" -w /workspace python:3.12-slim \
  sh -c 'pip install -q cryptography && python scripts/init-local-security.py'
chmod 600 .env
```

The template is already sized for this droplet (`WEB_CONCURRENCY=1`, `STORAGE_BACKEND=local`). The last command adds the signing key, the encryption keys and both database passwords to `.env` without printing them. **Copy `.env` to your password manager now**: without `DATA_ENCRYPTION_KEYS` and `BACKUP_ENCRYPTION_KEY`, no backup can be read.

## 4. Start it

```bash
sh deploy/digitalocean/deploy.sh
```

It refuses to start while a placeholder is left in `.env`, takes a backup when there is something to back up, builds and starts everything, and checks `https://<your domain>/api/v1/health/ready`. The first build takes several minutes on one vCPU. Caddy gets the HTTPS certificate on its own within a minute of starting.

## 5. First sign-in

1. Open `https://<your domain>/login` and sign in as `admin@example.com` with `BOOTSTRAP_ADMIN_PASSWORD`. Choose a new password, then set up an authenticator (required for admins while `REQUIRE_ADMIN_MFA=true`). This account is the admin of the built-in **Demo** workspace; give it your own email under *Users*.
2. Create your own Keepit staff account for the platform console:
   ```bash
   docker compose exec backend python -m app.tools.create_platform_admin you@yourcompany.com you --name "Your Name"
   ```
   It prints a temporary password once; sign in with it at `/login` and change it.
3. In the console (`/platform`), set the Free plan limits, the payment methods and Keepit's email sender, then create a test workspace through `/signup` with a real address of yours to check the confirmation email arrives (not in spam).

## 6. Watch it

* **Uptime:** in DigitalOcean, *Monitoring → Uptime*, add a check on `https://<your domain>/api/v1/health/ready` with an email alert. Add alerts for droplet CPU above 80%, memory above 90% and disk above 80%.
* **Logs:** `docker compose logs -f backend worker` (each service keeps 100 MB of logs at most).
* **Backups:** one encrypted database backup a day in `./backups`, kept 30 days and verified after each run. Uploaded documents live in a Docker volume on the same disk. Both are on the droplet only, so the weekly droplet backup is your copy if the droplet is lost: you could lose up to a week. To shorten that, now and then copy the newest file from `./backups` to your own computer (`scp root@<droplet-ip>:/opt/keepit/backups/backup_*.enc .`), or turn on [Spaces](#optional-spaces). Once a month, restore the latest backup into a scratch database ([local-operations.md](local-operations.md#backups-and-restore)).

## Updating

```bash
cd /opt/keepit && sh deploy/digitalocean/deploy.sh
```

Pull, rebuild and restart. Migrations run before the API starts; a backup is taken first. To roll back, see [local-operations.md](local-operations.md#deployment-rollback).

## Optional: Spaces

For $5/month, a Spaces subscription adds an off-site copy of the backups and can hold the uploaded documents.

1. Create two private **Spaces** buckets in the droplet's region (*File listing: restricted*): one for backups, one for documents. Under *API → Spaces keys*, create a key limited to those two buckets.
2. In `.env`, uncomment and fill in the `SPACES_*` settings, and add the off-site file to `COMPOSE_FILE`:
   ```
   COMPOSE_FILE=docker-compose.yml:deploy/digitalocean/compose.prod.yml:deploy/digitalocean/compose.offsite.yml
   ```
   A copy of the encrypted backups then goes to the bucket every six hours and is kept 35 days there (`docker compose logs offsite-backups`). It only copies, so losing the droplet never removes them.
3. To keep documents there as well, set `STORAGE_BACKEND=s3` and uncomment the `S3_*` settings. Do this before customers upload files: documents already on the droplet are not moved for you.
4. Run `sh deploy/digitalocean/deploy.sh`.

## Growing

* More visitors: resize the droplet to 2 vCPU / 4 GB, then set `WEB_CONCURRENCY=2` and `DB_MAX_OVERFLOW=10` and deploy again.
* Several droplets: first move documents to Spaces (above), move Postgres to a **Managed Database** (with its connection pool), put a **Load Balancer** in front with the certificate there, and run the stack without Caddy on each droplet. Keep `KEEPIT_TRUSTED_PROXIES` empty (the load balancer uses private addresses) or set it to the VPC range.
