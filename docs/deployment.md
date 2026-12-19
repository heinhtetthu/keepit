# Deployment

See [docker.md](docker.md) for the stack. Production checklist:

1. Set `DEPLOYMENT_ENV=production`. The API then refuses to start without a strong `SECRET_KEY`, a non-default database password, `DATA_ENCRYPTION_KEYS`, an HTTPS `FRONTEND_URL` and explicit `ALLOWED_HOSTS`.
2. Run `scripts/init-local-security.py`. It generates `SECRET_KEY`, `DATA_ENCRYPTION_KEYS`, `BACKUP_ENCRYPTION_KEY`, `POSTGRES_PASSWORD` and `APP_DB_PASSWORD` (the limited role that row-level security applies to).
3. Set `BOOTSTRAP_ADMIN_PASSWORD` (at least 14 characters). The first admin must change it on first sign-in.
4. Put TLS in front of the `frontend` container (a reverse proxy or load balancer). Set `WEBAUTHN_RP_ID` to your domain and `WEBAUTHN_ORIGINS` to the exact https origin.
5. Optional:
   * `STORAGE_BACKEND=s3` + `S3_*` for documents, so API replicas can scale horizontally;
   * `RESEND_*` for password-reset email;
   * an AI provider under Settings → AI (https only, unless `AI_ALLOW_LOCAL_PROVIDER=true` for a local model server).
6. Keep `./backups` and the encryption keys somewhere else as well; see [backups.md](backups.md).

Upgrades: `docker compose up -d --build`. Migrations run automatically, as the owner account, before the API starts.

## Reverse proxy and TLS

The `frontend` container (nginx) serves the app and forwards `/api/` to the API. It listens on 8080 inside the container and is published on `FRONTEND_PORT` (default 80). Put TLS in front of it: a DigitalOcean load balancer, Caddy, or nginx with certificates.

```nginx
server {
    listen 443 ssl;
    server_name keepit.example.com;
    location / {
        proxy_pass http://127.0.0.1:80;   # FRONTEND_PORT
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }
}
```

## Health checks

- `GET /api/v1/health`: liveness
- `GET /api/v1/health/ready`: readiness (checks the database)

## Performance and scaling

What is already in place:

* **Compression and caching.** nginx gzips text responses. Build files under `/_app/` have hashed names and are cached for a year; `index.html` is always revalidated, so a deploy reaches everyone on their next page load.
* **Timeouts.** nginx gives the API 10 seconds to accept a connection and up to 10 minutes to answer (large reports and imports), and drops clients that stall. The browser gives up on a request after 60 seconds (10 minutes for uploads) and retries reads that failed for network or server reasons, up to three times with backoff. A 4xx answer is never retried.
* **Several API processes.** `WEB_CONCURRENCY` (default 2) sets how many API processes run in the container. Sessions, rate limits and cached dashboards live in Postgres, so they agree across processes and across API containers.
* **Database connections.** Each API process opens up to `DB_POOL_SIZE + DB_MAX_OVERFLOW` connections (default 5 + 10). Keep `(DB_POOL_SIZE + DB_MAX_OVERFLOW) × WEB_CONCURRENCY`, plus the worker's, below Postgres `max_connections` (100 by default; DigitalOcean managed databases list theirs, and offer a connection pooler for more).

Rough sizing: a 2 vCPU / 4 GB droplet runs the whole stack with `WEB_CONCURRENCY=2`. For more traffic, raise `WEB_CONCURRENCY` to about the number of vCPUs, or run more API containers behind the load balancer. With more than one API container, set `STORAGE_BACKEND=s3` (DigitalOcean Spaces works) so every container sees the same documents, and use a managed Postgres.

What visitors see while waiting: a loading bar before the app's code arrives, a thin progress bar at the top while a page or data loads or something saves, spinners on buttons that are working, a strip when the server cannot be reached, and a calm error card (with Reload) if a page fails. A tab left open across a deploy reloads itself once to pick up the new version.

Load-test results and the tools to repeat them: [load-testing.md](load-testing.md).
