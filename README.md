# Keepit

[![CI](https://github.com/heinhtetthu/keepit/actions/workflows/ci.yml/badge.svg)](https://github.com/heinhtetthu/keepit/actions/workflows/ci.yml)
[![Security](https://github.com/heinhtetthu/keepit/actions/workflows/security.yml/badge.svg)](https://github.com/heinhtetthu/keepit/actions/workflows/security.yml)

**Everything your company owns. Who has it. When it renews.**

Keepit tracks IT assets (laptops, monitors, phones…), the people who hold them, repairs, maintenance and borrows, and the paperwork that comes with them. It also tracks renewals such as subscriptions, licenses and domains, with reminders before anything expires. It merges two earlier apps, Renewly and AssetWise, into one API, one database and one web app, and is ready for a future mobile app.

## Highlights

* **Assets:** assignment history, repairs (they set the asset to *In Repair*; *Repair Needed* marks a broken one not sent out yet), maintenance checklists, borrows with overdue tracking, QR labels, CSV import, bulk actions, auto product numbers, trash and restore. Filters find assets by how often they were assigned, repaired, checked or lent. Writing one off records why (broken, lost, given away, traded in…).
* **Places in layers:** locations and regions nest as deep as needed (*Head Office > IT Cabinet > First drawer*, *India > Kolkata*), on one page with every other list in Settings.
* **Renewals:** custom record types with 16 field types, batch adding of licences paired with their holders (switched on per type), renewals and forecasts, auto-renewal, license-seat ownership, Telegram reminders, saved views, reports.
* **People:** one employee directory. *Employee 360* shows everything a person holds, and filters find people who had the same type of asset more than once or hold several license seats. *Offboarding* returns their assets, closes borrows, releases seats and deactivates them in one step. *Shared accounts* such as hr@ or finance@ hold licenses without being employees. [docs/shared-accounts.md](docs/shared-accounts.md)
* **Documents:** invoices, warranties and contracts linked to any number of assets, people and records, with expiry dates. Upload several at once from the asset, employee or record itself.
* **Working together:** comments with `@mentions` and replies, and tasks for a person or a team, on assets, employees, records and documents, plus an Inbox with every mention of you or your teams and every task. [docs/collaboration.md](docs/collaboration.md)
* **Ask Keepit:** a simple chat for quick answers about assets and renewals. It works without AI; AI is optional.
* **Run it as a service (SaaS):** every company gets its own **workspace**, isolated by PostgreSQL row-level security. One email can belong to several workspaces. Companies sign up themselves, invite their people by email and choose a **Free** or yearly **Pro** plan, paid by mobile wallet or bank transfer and checked by Keepit staff. Pro adds AI, API tokens, Sign in with Microsoft 365, branding, exports, Telegram reminders and email from your own domain.
* **Your data, your call:** the workspace owner can export everything (CSV, JSON and every uploaded file in one ZIP), download the whole workspace as an SQL file that loads into PostgreSQL, have that file sent to administrators on Telegram every day, week or month behind a password (Pro), or close the workspace from Settings › Your data. A closed workspace can be reopened for 30 days, then it is deleted for good. [docs/your-data.md](docs/your-data.md)
* **Platform console** (`/platform`) for Keepit staff: workspaces (filter tabs, search, sort, Pro time left), each workspace's usage against the Free limits, whether its admins must use an authenticator, its people, payments, support visits (audited, at most two hours) and activity in tabs, the Pro price with its history, Free-plan limits, payment methods with QR codes (show or hide each with a switch), staff alerts, AI keys and platform admins.
* **Landing page** at `/` for signed-out visitors, in English or Burmese: a guided tour of real screens with hotspots, the same screen in English and Burmese, live feature demos, short clips, a plan calculator and FAQs, with dot navigation down the side. Its sections live in `apps/web/src/components/landing/`. Sign-in and a two-step sign-up show Keepit at work beside the form (sign-up previews your workspace as you type), and the Terms of Service and Privacy Policy are at `/terms` and `/privacy` ([docs/authentication.md](docs/authentication.md)).
* **Access you can explain:** separate Assets and Records levels, View/Edit per record type, and plain-language explanations in the UI. [docs/permissions.md](docs/permissions.md)
* **Security:**
  * PostgreSQL **row-level security**, with the app running as a limited database role;
  * Argon2 passwords, rotating sessions, MFA, passkeys, email password reset;
  * personal API tokens, a tamper-evident audit log and encrypted secrets;
  * rate limits in nginx per visitor address (stricter for sign-in and sign-up), on top of the API's per-account limits ([docs/deployment.md](docs/deployment.md#rate-limits)).
  
  [SECURITY.md](SECURITY.md) · [docs/row-level-security.md](docs/row-level-security.md)
* **English and Burmese:** each person picks their language on the front page, the sign-in page or in Settings, for themselves on that device only, starting in English; the guide and the assistant follow it; emails and Telegram messages have their own setting; technical terms stay in English and what people typed is never changed. [docs/translation.md](docs/translation.md)
* **Design:**
  * light and dark themes, with your own brand colour, logo and favicon;
  * one Create menu: press `C` on any page, or use Create on the dashboard (+ in the phone tab bar); ⌘K search; searchable dropdowns everywhere;
  * a phone tab bar and subtle animations.

## Quick start (Docker)

```bash
git clone https://github.com/heinhtetthu/keepit.git && cd keepit
cp .env.example .env
docker run --rm -v "$PWD:/workspace" -w /workspace python:3.12-slim \
  sh -c 'pip install -q cryptography && python scripts/init-local-security.py'
docker compose up -d --build
```

Open **http://localhost** and sign in as `admin@example.com` / `admin12345` (development only; change it right away). More: [docs/docker.md](docs/docker.md) · production: [docs/deployment.md](docs/deployment.md) · on DigitalOcean: [docs/digitalocean.md](docs/digitalocean.md).

### Showcase workspace

**Demo data:** `docker compose exec -w /app backend python -m app.sample_data --reset` clears the demo workspace's sample data (users, record types, reminder rules and settings stay) and fills it again: 260 employees with Myanmar names, about 430 assets whose brands, models, specs and serials match real products, repairs, maintenance, loans, renewal and seat history, exchange rates and saved views, and records for the existing record types (subscriptions, domains, Microsoft 365 licences tied to real employees, vehicles, BitLocker keys for the Windows laptops). It also adds colleagues, teams, comments with mentions, tasks and documents. On a workspace that is already filled, use `--add` instead of `--reset`: it adds only that part and removes nothing. See [docs/development.md](docs/development.md#demo-data).

The landing page's screens and clips (`apps/web/public/landing/`) come from **Northwind Trading**, a made-up company with sample data, people and offices from many countries and costs in USD. Create it locally with `docker compose exec -w /app backend python -m app.tools.showcase`; `--token` prints a short-lived session for capturing new screens. Never capture real customer data.

## Repository layout

```
apps/api      FastAPI + SQLAlchemy + Alembic (Python 3.12). API, worker, migrations, tests
apps/web      React + Vite + Tailwind web app, served by nginx
apps/mcp      MCP server for AI clients; talks to the REST API with an API token
apps/mobile   Plan for the future Expo app (shares packages/core)
packages/api-client  TypeScript types generated from the OpenAPI schema (pnpm gen:api)
packages/core        Platform-neutral API map, React Query hooks, formatters
docs/         Feature and operations docs (start at docs/README.md)
```

```
web / mobile / MCP ──▶ REST API (/api/v1, OpenAPI at /docs) ──▶ PostgreSQL 16 (RLS)
                          └─ worker: reminders, auto-renewals, asset digest, reports
```

## Development

Requirements: Python 3.12+, Node 22, pnpm 9, Docker (for Postgres).

```bash
pnpm install
python3 -m venv apps/api/.venv && apps/api/.venv/bin/pip install -r apps/api/requirements.txt -r apps/api/requirements-dev.txt
docker run -d --name keepit-dev-db -p 5432:5432 -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=records postgres:16-alpine
cd apps/api && .venv/bin/alembic upgrade head && .venv/bin/python -m app.seed && .venv/bin/uvicorn app.main:app --reload
pnpm dev   # web app on http://localhost:5173 (proxies /api to :8000; set API_PROXY_TARGET to change)
```

| Task | Command |
|---|---|
| API tests | `cd apps/api && RECORDS_TEST_DB=postgresql+asyncpg://postgres:postgres@localhost:5432/records_test .venv/bin/pytest tests -q` |
| API tests under RLS (as `keepit_app`) | add `RECORDS_TEST_RLS=1` |
| Lint | `.venv/bin/ruff check app tests --select F401,F811,E9` · `pnpm --filter web lint` |
| Types / build | `pnpm typecheck && pnpm build` |
| Regenerate the TS client after API changes | `pnpm gen:api` (CI fails if it drifts) |
| New migration | `cd apps/api && .venv/bin/alembic revision --autogenerate -m "..."` |

See [CONTRIBUTING.md](CONTRIBUTING.md) for conventions and [AGENTS.md](AGENTS.md) for AI-agent guidance.

## MCP server

Create a token in **Settings → Password & security → API tokens**, then run:

```bash
docker compose run --rm -T -e API_TOKEN=rnw_... mcp
```

It provides 21 tools (search, assets, employees, shared accounts, borrows, repairs, documents, summaries, offboarding). They act with the token owner's permissions and are audited.

## Migrating data from Renewly / AssetWise

This version starts with an empty database. The column mapping is in [docs/data-migration-notes.md](docs/data-migration-notes.md).

## License

Proprietary. All rights reserved unless a license file says otherwise.
