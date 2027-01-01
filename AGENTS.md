# AGENTS.md: guidance for AI agents working on Keepit

Keepit is a renewals and IT-asset management app: a FastAPI + PostgreSQL + React/Vite monorepo. It is the merger of Renewly and AssetWise.

## Golden rules

1. **Never commit secrets.** `.env` and `apps/api/.env` are git-ignored; `.env.example` shows the shape.
2. **Commit only when asked.**
3. **Version every feature batch:** bump `apps/api/app/core/version.py` and add a matching `## X.Y.Z - YYYY-MM-DD` heading at the top of `CHANGELOG.md` then run `pnpm gen:api`, because the generated client carries the version (`tests/test_version.py` checks all three match). Settings > General shows it.
4. **Keep words true.** Every change updates, in the same batch, whatever describes it: the landing page (`apps/web/src/pages/Landing.tsx`, and new screens or clips in `apps/web/public/landing/` taken from the showcase workspace), `README.md`, the matching `docs/*.md`, guide topics in `app/services/guide.py`, and any UI hint, help text or email that mentions it. Search the repo for old wording before finishing (e.g. a removed feature, a renamed page). Never leave text promising something the app no longer does.
5. Match existing conventions. Check `package.json` / `requirements.txt` before adding a library.
6. Migrations are append-only (head: `0035_bot_for_database_copies`). Use `alembic revision --autogenerate` and keep `alembic check` clean.
7. `Mapped["X"]` annotations cause 8 known ruff F821 false positives. Gate with `ruff check app tests --select F401,F811,E9`.

## Layout

| Path | What |
|---|---|
| `apps/api/app/api/v1/*` | Routers. Permission checks: `Depends(require_permission("x.y"))`, `require_superuser`, `require_any_permission` |
| `apps/api/app/services/*` | Business logic: `access.py` (record-type visibility/edit), `access_levels.py` (role catalogue), `asset.py`, `document.py`, `ai.py`, `record.py`, `assignment.py`, `reminder.py`, `audit.py` |
| `apps/api/app/db/rls.py` + `session.py` | Row-level security policies and per-request context (`set_rls_context`) |
| `apps/web/src` | Pages, components, `lib/branding.tsx` (runtime brand colour/logo), `store/*` (zustand) |
| `packages/core` | Platform-neutral API map + React Query hooks (no DOM APIs, so mobile can reuse it) |
| `packages/api-client` | Types generated from OpenAPI by `pnpm gen:api` |
| `apps/mcp` | MCP server; REST-only, authenticated with an API token |

## Checks (same as CI)

```bash
# API (needs a disposable Postgres; conftest drops the schema, so never point it at real data)
cd apps/api
.venv/bin/ruff check app tests --select F401,F811,E9
RECORDS_TEST_DB=postgresql+asyncpg://postgres:postgres@localhost:5432/records_test .venv/bin/pytest tests -q
RECORDS_TEST_RLS=1 RECORDS_TEST_DB=... .venv/bin/pytest tests -q        # whole suite as keepit_app under RLS
# Web / core / MCP
pnpm typecheck && pnpm --filter web lint && pnpm --filter @workspace/core test && pnpm build
pnpm gen:api   # after any API schema change; commit packages/api-client
```

Add new DB-backed test files to `collect_ignore` in `tests/conftest.py` so CI without a database still passes.

Running stack: `docker compose up -d --build` → http://localhost (admin@example.com / admin12345 in development). See `docs/docker.md`.

## Conventions and gotchas

* **Access:** users have an Assets level, a Records level and Hidden/View/Edit per record type (`docs/permissions.md`). Record writes must call `ensure_type_access(db, user, type_id, write=True)`. RLS enforces the same rule in Postgres. New permission strings go into `app/seed.py` `PERMISSIONS` and a level in `access_levels.py`. `seed()` syncs them idempotently.
* **Workspaces (multi-company):** every company-owned table uses `WorkspaceMixin` (`app/db/tenant.py`); `workspace_id` defaults to the session's workspace, so never set it by hand. Add new company tables to `TENANT_TABLES` in `app/db/rls.py` and to a migration. Requests get the workspace from `set_rls_context`; jobs use `use_workspace(db, id)` or `workspace_session(id)`; signed-out endpoints use `platform_db` (the staff workspace, never a customer's). Never read settings or rows "for everyone" outside a workspace.
* **Plans:** Free/Pro limits and Pro-only features live in `app/services/plans.py`. Gate a Pro route with `dependencies=[Depends(require_feature("x"))]`, a create with `ensure_room(db, ws, "assets")`, a bulk import with `ensure_within(...)` after it; these answer 402 `UPGRADE_REQUIRED`, which opens the web's upgrade dialog. Mark Pro settings with `feature:` in `SECTIONS`.
* **One person, several workspaces:** a user row per workspace; rows with the same email and password hash are one person (`app/services/identity.py`). After changing a password or MFA, call `sync_identity` (pass `old_mfa` when MFA changes). `start_session(proof=...)` records how someone signed in; anything that reaches beyond one workspace or adds a credential uses `Depends(require_personal_session)`. Check MFA codes with `mfa.verify_limited`, and take the visitor's address from `client_ip(request)`. Cross-workspace reads go through `system_scope(db)`. Whether an admin must have an authenticator is `identity.admin_mfa_required(db, user)` (the server's `REQUIRE_ADMIN_MFA` and the workspace's own switch), never the setting alone.
* **Emails go only to people who have joined:** filter on `User.invitation_pending.is_(False)`. The one email an invited person gets is the invitation.
* **Console-owned globals:** Free limits (`plans.free_limits(db)`, key `free_limits`), Keepit's email sender, AI keys for support visits (`ai.get_ai_config`; `own=True` for a workspace's settings page) and staff Telegram bots all live in the staff workspace's settings. Never show them to customers.
* **Per person:** `users.theme` and `users.language` (the language of their emails only) are copied across a person's rows (`identity._SHARED`). The screen language is per person **and device**, English by default, and only in the browser (`store/language.ts`): never save it to the account, put it in a link, or show one person's choice to another; list views use `userKey(...)` in the web.
* **Billing and the console:** manual payment and grace/archive live in `app/services/billing.py` (worker: `run_billing_cycle`), support visits in `app/services/support.py`, staff routes in `app/api/v1/platform.py` (`require_platform_admin`). Staff changes to a customer are audited inside that workspace with `billing.in_workspace(db, id)`. Support users have `support_for_id` set: hide them from customer lists and counts. Archived/suspended workspaces are refused in `deps._ensure_workspace_open` except for an allowlist of paths.
* **Your data (owner only):** full export in `app/services/data_export.py` (worker `export_loop`, files under `/exports/workspace/`), the SQL file in `sql_export.py` (a new table that must not leave goes in `LEFT_OUT`, a secret column in `BLANK`), copies on Telegram in `scheduled_export.py`, closing in `app/services/closure.py` (status `closed`, deleted by `run_billing_cycle` after `delete_after`). Closed workspaces answer `423 WORKSPACE_CLOSED` except `deps._CLOSED_OPEN`. A new company table is deleted with its workspace through `WorkspaceMixin`'s cascade; anything stored outside Postgres must be removed in `closure.delete_workspace`. See `docs/your-data.md`.
* **Telegram bots:** read them through `bot_scope(user)` in `services/reminder.py`: Viewers and Editors see only bots they added (`created_by`), bots shared with them (`telegram_bot_users`) and bots connected to their own Telegram account (`docs/telegram.md`).
* **Sign-up and invites:** `app/services/signup.py`. Every user an admin adds is invited by email (`invitation_pending`); there is no password on create (tests use `tests/userhelp.add_user`). Only system jobs may write `workspaces` (RLS).
* **Comments, tasks, teams:** `app/services/collab.py` (`docs/collaboration.md`). Access follows the item: whoever can open it can read and write its discussion, so a new commentable page needs a kind there, not a permission. Mentions are stored as `@[Name](user:5)` / `@[Name](team:3)`. On the web use `components/collab/Discussion.tsx`.
* **License holders:** an employee or a shared account (`docs/shared-accounts.md`). Pick them with `useHolders` (`lib/holders.tsx`) and save `employee_id` or `shared_account_id`; never offer only employees for a license.
* **Lists with layers:** `location` and `region` reference items have a `parent_id`; assets and employees store the whole path as text (`Head Office > IT Cabinet`). Renaming or moving a place rewrites those paths (`_follow` in `api/v1/reference.py`), and a location filter includes what is inside. A new layered list goes into `LAYERED_KINDS`; a new list into `LISTS` in `pages/settings/ListsSettings.tsx`.
* **Write-offs:** the reason, note and date live on the asset and are cleared when it comes back into use (`services/asset.py`).
* **History cards:** use `components/assets/LogKit.tsx` (Summary, Timeline, Entry, GridCard) for logs and lists of linked things.
* **RLS:** the API and worker connect as `keepit_app`; migrations use `MIGRATION_DATABASE_URL` (the owner). Sessions with neither user nor workspace (seed, cross-workspace worker steps) are trusted system jobs. Workspace isolation rests on RLS, so tests that need it are marked `needs_rls`, and production refuses an RLS-bypassing login.
* **Queries:** `db/session.py` adds `workspace_id = …` to ORM selects so the `(workspace_id, …)` indexes are used (the RLS policy alone cannot use them); raw SQL must add it itself. Bulk jobs load everything first and write audit entries together with `AuditBatch`; `tests/test_query_counts.py` fails when a list or bulk action runs more queries for more rows.
* **Optimistic UI:** clicks (toggles, delete, archive, complete, comment) change the cached lists before the server answers, with `optimistic`, `dropFrom` and `patches` from `packages/core/src/optimistic.ts`, and roll back on an error.
* **No access = 404:** a page, settings section or item someone may not open shows `pages/NotFound.tsx` (item pages: `ItemUnavailable`), the same as an address that does not exist. Never a separate "no access" message.
* **Languages:** text comes from `apps/web/src/i18n` (`docs/translation.md`): `tx('area:key')`, whole sentences only (`<Rich>` when they hold a link), stored English values shown with `shown()` but never saved translated, server messages shown with `said()` and listed in `locales/*/server.json` (`tests/test_server_texts.py` finds missing ones), dates with `writeDate`/`formatDate` from core; files listed in `i18n/translated.json` may not contain text, technical terms in `i18n/glossary.json` stay in English, and `pnpm --filter web lint` checks both. Burmese is taller than English: use the `text-*`, `leading-*` and `tracking-*` classes, never `leading-[…]` or `tracking-[…]`. In PDFs use `services/pdf_text.py` for anything people typed. Emails, Telegram and assistant texts use `tr(lang, "English {x}", x=…)` (`services/texts.py`, Burmese in `app/locales/my.json`): emails in the recipient's `language_of(user)`, guide and assistant in `screen_language(request, user)`, Telegram in `workspace_language(db)`. A changed guide step also changes `services/guide_my.py`; `tests/test_languages.py` checks all of it.
* **React:** hooks must run before any conditional `return` (early returns caused React #310 blank pages).
* **UI:**
  * pages use the full width: never add a `max-w-*` wrapper to a page or console section;
  * every page must read well at 360 px: look at a screenshot, not only for overflow. In a wrapping row give the text column `max-sm:basis-full` (or `basis-[70%]`) or it is squeezed; label icon-only phone buttons with `max-sm:sr-only`, not `hidden`;
  * phones and tablets have no sidebar: pages are reached from the tab bar and `MoreMenu`; a new page goes into `navGroups` in `Layout.tsx`. Menus use `Popover` or `RowMenu`, which become a `BottomSheet` (`ui/sheet.tsx`) on phones;
  * money fields use `CurrencyInput`, which starts in the workspace's default currency;
  * never use a native `<select>`; use `components/ui/select.tsx` (same API, searchable) or `Combobox`;
  * colours come from tokens: Tailwind gray/status palettes and `white` are CSS variables, so dark mode needs no `dark:` classes, and the primary colour is set at runtime by `lib/branding.tsx`;
  * motion utilities: `animate-pop-in`, `animate-scale-in`, `animate-sheet-up`, `animate-page-in`, `press`, `card-hover`;
  * new creatable things go into `components/CreateMenu.tsx`, new settings into `SECTIONS` in `pages/Settings.tsx`, new guide topics into `app/services/guide.py` (with `group` and `icon`).
* `/assets/*` is an app route, so Vite build files live under `/_app/` (`vite.config.ts`, `nginx.conf`).
* Record values are JSONB `{"value": …}`. Employee and business-unit names are stored as snapshots in history.
* Landing screens and clips: `python -m app.tools.showcase` builds the fictional Northwind Trading workspace; `--token` prints a 15-minute session for capturing it. Save screens as WebP and clips as GIF (about 960 px wide) under `apps/web/public/landing/` (not `/assets/`, which is an app route).
* "Recently viewed" is per user (`recently-viewed:<user_id>`).
* The worker compares dates in `TIMEZONE` (default Asia/Yangon).
