# Going live on DigitalOcean

One droplet runs the whole stack: Postgres, the API, the worker, nginx and Caddy (HTTPS). Documents and an off-site copy of the encrypted backups live in DigitalOcean Spaces. Everything this needs is in `deploy/digitalocean/`; the general production notes are in [deployment.md](deployment.md).

| Piece | Choice |
|---|---|
| Droplet | Ubuntu 24.04, 2 vCPU / 4 GB, with droplet backups turned on |
| Spaces | Two private buckets in the droplet's region: one for documents, one for backups |
| Email | Resend, with your sending domain verified (SPF, DKIM and DMARC records) |
| DNS | An A record for your app's address pointing at the droplet |

## 1. Create the droplet and buckets

1. Create the droplet in the region nearest your customers. Add your SSH key, and turn on **Backups** and **Monitoring**.
2. Create two **Spaces** buckets in the same region, both with *File listing: restricted*. Under *API → Spaces keys*, create a key limited to those two buckets.
3. At your DNS provider, add an **A record** for the app's address (for example `app.example.com`) pointing at the droplet's IP. Wait until it resolves (`dig +short app.example.com`).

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

The last command adds the signing key, the encryption keys and both database passwords to `.env` without printing them. **Copy `.env` to your password manager now**: without `DATA_ENCRYPTION_KEYS` and `BACKUP_ENCRYPTION_KEY`, no backup can be read.

## 4. Start it

```bash
sh deploy/digitalocean/deploy.sh
```

It refuses to start while a placeholder is left in `.env`, takes a backup when there is something to back up, builds and starts everything, and checks `https://<your domain>/api/v1/health/ready`. Caddy gets the HTTPS certificate on its own within a minute.

## 5. First sign-in

1. Open `https://<your domain>/login` and sign in as `admin@example.com` with `BOOTSTRAP_ADMIN_PASSWORD`. Choose a new password, then set up an authenticator (required for admins while `REQUIRE_ADMIN_MFA=true`). This account is the admin of the built-in **Demo** workspace; give it your own email under *Users*.
2. Create your own Keepit staff account for the platform console:
   ```bash
   docker compose exec backend python -m app.tools.create_platform_admin you@yourcompany.com you --name "Your Name"
   ```
   It prints a temporary password once; sign in with it at `/login` and change it.
3. In the console (`/platform`), set the Free plan limits, the payment methods and Keepit's email sender, then create a test workspace through `/signup` with a real address of yours to check the confirmation email arrives (not in spam).

## 6. Watch it

* **Uptime:** in DigitalOcean, *Monitoring → Uptime*, add a check on `https://<your domain>/api/v1/health/ready` with an email alert. Add alerts for droplet CPU above 80% and disk above 80%.
* **Logs:** `docker compose logs -f backend worker` (each service keeps 100 MB of logs at most).
* **Backups:** one encrypted backup a day in `./backups`, kept 30 days, verified after each run; a copy goes to the backups bucket every six hours (`docker compose logs offsite-backups`). Once a month, restore the latest backup into a scratch database ([local-operations.md](local-operations.md#backups-and-restore)).

## Updating

```bash
cd /opt/keepit && sh deploy/digitalocean/deploy.sh
```

Pull, rebuild and restart. Migrations run before the API starts; a backup is taken first. To roll back, see [local-operations.md](local-operations.md#deployment-rollback).

## Growing

* More visitors: a bigger droplet, and `WEB_CONCURRENCY` up to the number of vCPUs.
* Several droplets: move Postgres to a **Managed Database** (with its connection pool), put a **Load Balancer** in front with the certificate there, and run the stack without Caddy on each droplet. Documents are already in Spaces, so every droplet sees the same files. Keep `KEEPIT_TRUSTED_PROXIES` empty (the load balancer uses private addresses) or set it to the VPC range.
