# Architecture

Keepit is a modular monolith. One FastAPI service and one background worker share a
single PostgreSQL database. Every client (the web app, the MCP server and the planned
mobile app) talks to the same REST API under `/api/v1`. Company isolation is enforced by
PostgreSQL row-level security (RLS), not only by application code.

## Deployed system

```
                         ┌──────────────── internal network ──────────────────┐
 Browser (React SPA) ──► │ frontend (nginx :8080) ──/api──► backend (FastAPI)  │
                         │   SPA files, rate limits             │  SQL as      │
 AI client ─ stdio ──►   │ mcp (on demand) ──REST + rnw_ token──┤  keepit_app  │
                         │                                      ▼              │
                         │ worker ───────────────────────► postgres (RLS on)   │
                         │                                      ▲              │
                         │ backups (encrypted pg_dump loop) ────┘              │
                         └─────────────────────────────────────────────────────┘
 Outbound: AI provider (OpenAI-compatible), Resend (email), Telegram, Microsoft Entra ID (SSO)
```

| Service | Image / command | Role |
|---|---|---|
| `frontend` | `apps/web/Dockerfile` (nginx) | Serves the SPA (`/_app/` cached as immutable), proxies `/api/`, per-IP rate limits (20 r/s for the API, 20 POSTs a minute for sign-in and similar), security headers, 12 MB body limit |
| `backend` | `apps/api` (uvicorn, `WEB_CONCURRENCY`) | The REST API; health at `/api/v1/health/ready` |
| `worker` | same image, `python -m app.workers.scheduler` | Reminders, deliveries, billing and report jobs |
| `postgres` | `postgres:16-alpine` | All data; the API and worker log in as `keepit_app` |
| `backups` | `ops/backup/Dockerfile` | Encrypted dumps to `./backups` (`BACKUP_RETENTION_DAYS`) |
| `mcp` | `apps/mcp/Dockerfile`, profile `tools` | MCP server, started by an AI client with `docker compose run` |

Volumes: `postgres_data`, `documents_data` (document files when `STORAGE_BACKEND=local`;
use `s3` to scale out) and `exports_data` (report files shared by API and worker).
See [docker.md](docker.md) and [deployment.md](deployment.md).

## Repository

| Path | What |
|---|---|
| `apps/api` | FastAPI app, worker, Alembic migrations, seed and admin tools (`app/tools`) |
| `apps/web` | React 18 + Vite + Tailwind SPA, TanStack Query, React Router, Zustand |
| `apps/mcp` | MCP server (Node, MCP SDK); REST-only, authenticated with an API token |
| `apps/mobile` | Planned; see its README |
| `packages/core` | Platform-neutral API map, fetch transport and React Query hooks (no DOM) |
| `packages/api-client` | Types generated from the API's OpenAPI schema (`pnpm gen:api`) |
| `ops/`, `scripts/` | Backup image, restore, legacy import, security init, smoke and load tests |

The TypeScript side is a pnpm workspace driven by Turborepo; the API is a separate
Python project.

## Design principles

1. **One API for every client.** The web app has no private back door; MCP and mobile use the same endpoints.
2. **The backend is authoritative.** The UI hides what you can't do only for convenience; the API checks every call.
3. **The database is the last line of defence.** RLS filters every query by workspace and record-type grant, so a forgotten filter cannot leak another company's rows.
4. **Generic records, fixed assets.** Renewal record types and fields are data, defined per workspace. Assets have a fixed model because their lifecycle (assign, lend, repair, retire) is the product.
5. **Slow or external work leaves the request.** Reminder deliveries, reports and billing run in the worker.

## Backend layers

```
Router (app/api/v1) → Pydantic schema (app/schemas) → Service (app/services) → SQLAlchemy model (app/models) → PostgreSQL
```

There is no separate repository layer: services query with SQLAlchemy directly. Routers
stay thin and declare access with dependencies.

* `app/api/deps.py`: `get_current_user`, `require_permission`, `require_any_permission`,
  `require_superuser`, `require_feature`, `platform_db`, `optional_user_db`.
* `app/services`: business rules. Main groups: records engine (`record`, `record_type`,
  `validation`, `import_records`, `forecast`), assets (`asset`, `assignment`,
  `asset_alerts`, `asset_insights`, `asset_reports`), identity (`auth`, `mfa`, `sso`,
  `identity`, `signup`), SaaS (`plans`, `billing`, `support`), messaging (`reminder`,
  `delivery`, `notification`, `email`, `inbox`), files and reports (`document`,
  `documents/storage`, `export`, `report_jobs`) and cross-cutting helpers (`audit`,
  `access`, `access_levels`, `encryption`, `throttle`, `query_cache`, `guide`, `ai`).
* `app/core`: settings (`validate_production()`), JWT and password helpers, typed
  exceptions with one JSON error shape, version and legal-terms version.
* `app/db`: engine and sessions (`session.py`), `WorkspaceMixin` (`tenant.py`), RLS
  policies (`rls.py`), encrypted column type (`encrypted.py`).

## Request lifecycle

1. **nginx** applies rate limits and passes the real client IP only from trusted proxies.
2. **Middleware**: trusted hosts, CORS, then a request-ID middleware that logs each API
   call and resets the audit actor. Responses carry `X-Request-ID`.
3. **`get_current_user`** accepts a JWT access token (its session `sid` must be live and
   match the user's `session_version`) or an `rnw_` API token (hashed lookup, Pro only).
4. **`set_rls_context`** sets `app.user_id`, `app.is_admin` and `app.workspace_id` on the
   database session. An `after_begin` hook re-applies them for every transaction.
5. **`_ensure_workspace_open`** answers 423 for archived or suspended workspaces outside a
   short allowlist (billing, plan, branding, sign-in).
6. **Route dependencies** check permissions; `require_feature` answers 402
   `UPGRADE_REQUIRED`, which opens the web's upgrade dialog.
7. **Services** apply business rules, `ensure_type_access` for record writes,
   `ensure_room` for Free limits, and write audit entries.
8. **PostgreSQL policies** filter rows; `get_db` commits or rolls back.

## Workspaces and isolation

Keepit is multi-company. Each company is a **workspace**; every company-owned table uses
`WorkspaceMixin`, whose `workspace_id` defaults in SQL to the session's
`app.workspace_id`, so code never sets it by hand. Access narrows in four layers:

| Layer | Where | Rule |
|---|---|---|
| Access levels | `access_levels.py`, `seed.py` | Assets and Records levels plus switches expand to permission strings ([permissions.md](permissions.md)) |
| Record-type grants | `user_record_type_access` | Each record type is Hidden, View or Edit per user |
| Record-type RLS | `rls.py` `TABLES` | Records and their values, renewals and assignments are visible only for granted types, writable only with Edit |
| Tenant RLS | `rls.py` `TENANT_TABLES` | Restrictive, forced policies: rows only from the session's workspace |

| Session context | Used by | Sees |
|---|---|---|
| user + workspace | Signed-in requests | That workspace, filtered by grants |
| workspace only | Per-workspace jobs (`use_workspace`, `workspace_session`), signed-out pages (`platform_db`, the staff workspace) | That workspace |
| user, no workspace | Nothing should | Nothing (fails closed) |
| neither | Migrations, seed, billing cycle, `system_scope` | Everything |

Production refuses to run the API or worker under a login that bypasses RLS
(`ensure_rls_enforced`). The app role cannot delete from `audit_logs`, and only system
jobs may write `workspaces`. CI runs the test suite twice, the second time as
`keepit_app`. Details: [row-level-security.md](row-level-security.md).

One person may belong to several workspaces: a user row per workspace, joined by the
same email and password hash (`app/services/identity.py`). See
[authentication.md](authentication.md).

## Data model

| Area | Tables |
|---|---|
| Tenancy and identity | `workspaces`, `users`, `roles`, `permissions`, `user_record_type_access`, `auth_sessions`, `api_tokens`, `webauthn_credentials`, `webauthn_challenges`, `password_reset_tokens`, `signup_requests`, `support_access` |
| Records engine | `record_types`, `record_fields`, `record_field_options`, `records`, `record_values` (JSONB `{"value": …}`), `record_renewals`, `record_assignments`, `saved_views` |
| IT assets | `assets`, `asset_assignments`, `asset_repairs`, `asset_maintenance`, `asset_borrows`, `asset_type_templates`, `asset_serial_settings` |
| People | `employees`, `shared_accounts` (hold licenses, not people), `business_units`, `departments` (names are snapshotted into history) |
| Documents | `documents`, `document_links` (files in the storage backend) |
| Reminders and notifications | `reminder_rules`, `reminder_logs`, `reminder_deliveries`, `telegram_bots`, `notification_recipients`, `user_notifications` |
| Billing | `plan_prices`, `payment_methods`, `payments` |
| Operations | `audit_logs`, `system_settings`, `report_jobs`, `exchange_rates`, `reference_items` |

Migrations are append-only (`apps/api/alembic/versions`). Secrets kept in settings (AI and
email keys) are encrypted with `DATA_ENCRYPTION_KEYS` (Fernet; the first key writes, the
others still read). See [database.md](database.md).

## Worker

`app/workers/scheduler.py` runs its loops together with `asyncio.gather`, using the same
image and database role as the API:

| Loop | Interval | Work |
|---|---|---|
| Schedule | `WORKER_INTERVAL_SECONDS` (300 s) | Billing cycle in system context (notices, end of Pro, grace, archive); then, per active workspace, due reminders and the asset digest (Pro) and in-app notifications |
| Delivery | 5 s | Sends the `reminder_deliveries` outbox with leases and bounded concurrency (`DELIVERY_CONCURRENCY`); at-least-once |
| Reports | 5 s | Builds queued `report_jobs` (Excel, PDF, CSV) into the exports volume |

Each workspace runs in its own session, so one company's failure doesn't stop the others.
Heartbeats go to `system_settings` (`worker_schedule_*`, `worker_dispatch_*`,
`worker_reports_*`) for the System health page. Dates are compared in `TIMEZONE`.

Run **one** worker. Deliveries and report jobs are leased and tolerate a second
instance, but the schedule loop has no lock, so two workers would run the billing cycle
twice. See [reminders.md](reminders.md).

## Clients

* **Web** (`apps/web`): public pages (landing at `/` when signed out,
  and at `/welcome`, sign-in, sign-up, invites,
  reset, terms, privacy) and a protected app shell. Pages load through `lazyPage()`;
  routes are wrapped in `RequirePermission`. `lib/api.ts` refreshes the access token on a
  401. Branding (colour, logo, favicon) is applied at runtime by `lib/branding.tsx`.
  Build files live under `/_app/` because `/assets/*` is an app route.
  See [frontend.md](frontend.md).
* **MCP** (`apps/mcp`): tools for searching and managing assets, employees, borrows,
  repairs, maintenance and documents, over REST with an API token.
* **Mobile** (planned): `@workspace/core` already provides the API map and hooks; mobile
  receives the refresh token in the response body instead of a cookie.

## Plans, billing and the staff console

* `app/services/plans.py`: Free limits (users, assets, records, record types, documents;
  editable in the console) and Pro-only features (AI, API tokens and MCP, SSO, branding,
  exports, reminders, custom email sender).
* `app/services/billing.py`: manual payment. A customer uploads a payment slip, a platform
  admin approves it, and Pro extends a year. After expiry comes a grace period, then
  archiving if the workspace is over Free limits.
* `app/api/v1/platform.py` and `/platform` in the web: Keepit staff manage workspaces,
  payments and prices. Support visits (`app/services/support.py`) act through a hidden
  support user and are logged in the customer's activity.
* The staff workspace holds platform-wide settings (Free limits, Keepit's email sender,
  AI keys for support visits, staff Telegram bots), never shown to customers.

## Integrations

| Service | Used for | Configured in | If missing |
|---|---|---|---|
| AI (OpenAI-compatible) | Ask Keepit, document extraction | Settings > AI, else `AI_*` env | Built-in answers only |
| Resend | Invites, resets, sign-up, billing notices | Invites: Settings > Email. Everything else, and invites without it: console Global settings > Email, else `RESEND_*` env | Email is logged |
| Telegram | Reminders, asset digest, staff alerts | Per-workspace bots and recipients | In-app notifications only |
| Microsoft Entra ID | SSO (OIDC with PKCE) | Settings > Single sign-on (Pro) | Password and passkeys |
| S3-compatible storage | Document files | `STORAGE_BACKEND=s3`, `S3_*` | Local volume |

## Build and CI

`.github/workflows/ci.yml` runs three jobs: the API (ruff, migrations round-trip and
`alembic check`, tests as the owner and again as `keepit_app` under RLS, backup format),
web/core/MCP (`pnpm gen:api` must leave `packages/api-client` unchanged, typecheck, lint,
core tests, build) and Docker image builds. `security.yml` runs security checks.
`app/core/version.py` and the top of `CHANGELOG.md` must match.
