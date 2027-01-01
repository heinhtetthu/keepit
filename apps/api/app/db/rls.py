"""PostgreSQL row-level security for renewal records.

Defence in depth behind the API's own checks: even if a query forgets a
record-type filter, Postgres only returns rows from record types granted to
the signed-in user, and only lets them change rows in types granted with Edit.

How the context gets in:
  * The API connects as the non-owner role ``keepit_app`` (RLS applies to it).
  * Every authenticated request sets ``app.user_id`` / ``app.is_admin`` on the
    session (see ``app.db.session.set_rls_context``); it is re-applied at the
    start of every transaction, so mid-request commits keep the scope.
  * With no user in context (worker, migrations, seed, health checks) the
    policies allow access: those are trusted system jobs.
  * The table owner (used for migrations) bypasses RLS, as do superusers.
"""

import re

APP_ROLE = "keepit_app"

# Tables keyed by record_type_id directly or through records.
TABLES = ("records", "record_values", "record_renewals", "record_assignments")

_UID = "nullif(current_setting('app.user_id', true), '')"
_SYSTEM = f"({_UID} IS NULL OR current_setting('app.is_admin', true) = 'on')"


def _visible(type_expr: str) -> str:
    return (f"({_SYSTEM} OR {type_expr} IN (SELECT a.record_type_id FROM user_record_type_access a "  # nosec B608 (constants only)
            f"WHERE a.user_id = {_UID}::int))")


def _editable(type_expr: str) -> str:
    return (f"({_SYSTEM} OR {type_expr} IN (SELECT a.record_type_id FROM user_record_type_access a "  # nosec B608 (constants only)
            f"WHERE a.user_id = {_UID}::int AND a.can_edit))")


_TYPE_OF = {
    "records": "record_type_id",
    "record_values": "(SELECT r.record_type_id FROM records r WHERE r.id = record_id)",
    "record_renewals": "(SELECT r.record_type_id FROM records r WHERE r.id = record_id)",
    "record_assignments": "(SELECT r.record_type_id FROM records r WHERE r.id = record_id)",
}


def enable_statements() -> list[str]:
    out = []
    for t in TABLES:
        expr = _TYPE_OF[t]
        out += [
            f"ALTER TABLE {t} ENABLE ROW LEVEL SECURITY",
            f"DROP POLICY IF EXISTS keepit_select ON {t}",
            f"DROP POLICY IF EXISTS keepit_insert ON {t}",
            f"DROP POLICY IF EXISTS keepit_update ON {t}",
            f"DROP POLICY IF EXISTS keepit_delete ON {t}",
            f"CREATE POLICY keepit_select ON {t} FOR SELECT USING {_visible(expr)}",
            f"CREATE POLICY keepit_insert ON {t} FOR INSERT WITH CHECK {_editable(expr)}",
            f"CREATE POLICY keepit_update ON {t} FOR UPDATE USING {_editable(expr)} WITH CHECK {_editable(expr)}",
            f"CREATE POLICY keepit_delete ON {t} FOR DELETE USING {_editable(expr)}",
        ]
    return out


def disable_statements() -> list[str]:
    out = []
    for t in TABLES:
        out += [f"DROP POLICY IF EXISTS keepit_{c} ON {t}" for c in ("select", "insert", "update", "delete")]
        out.append(f"ALTER TABLE {t} DISABLE ROW LEVEL SECURITY")
    return out


def grant_statements() -> list[str]:
    """Least privilege for the app role: data access only, no DDL, no ownership."""
    return [f"""DO $$ BEGIN  
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{APP_ROLE}') THEN
    GRANT USAGE ON SCHEMA public TO {APP_ROLE};
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO {APP_ROLE};
    GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO {APP_ROLE};
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO {APP_ROLE};
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO {APP_ROLE};
    -- The audit trail is append-only for the app (redaction still updates payloads).
    REVOKE DELETE, TRUNCATE ON audit_logs FROM {APP_ROLE};
  END IF;
END $$"""]  # nosec B608 - fixed identifiers only


def role_statements(password: str) -> list[str]:
    """Create/refresh the least-privileged login role the API and worker use."""
    # Embedded in DDL (roles can't take bind parameters), so allow only a safe alphabet.
    if not re.fullmatch(r"[A-Za-z0-9_.~+=/-]{12,128}", password):
        raise ValueError("APP_DB_PASSWORD must be 12-128 chars of letters, digits or _.~+=/-")
    pw = password
    return [f"""DO $$ BEGIN  
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{APP_ROLE}') THEN
    CREATE ROLE {APP_ROLE} LOGIN PASSWORD '{pw}' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  ELSE
    ALTER ROLE {APP_ROLE} WITH LOGIN PASSWORD '{pw}' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END $$"""]  # nosec B608 - password validated above


# --- Workspace (tenant) isolation -------------------------------------------
#
# Every company-owned table carries workspace_id. RESTRICTIVE policies are
# AND-ed with any other policy, so a row is visible only when it belongs to the
# session's workspace (``app.workspace_id``), on top of the record-type rules
# above. Contexts:
#   * signed-in request or per-workspace job: app.workspace_id set -> that workspace only;
#   * user set but no workspace: nothing (fail closed);
#   * neither set (migrations, seed, cross-workspace worker steps): everything.
# FORCE makes the rules apply to the table owner too; only superusers and
# BYPASSRLS roles skip them, and production refuses to run the API as one.

TENANT_TABLES = (
    "users", "user_record_type_access", "record_types", "record_fields", "record_field_options",
    "records", "record_values", "record_renewals", "record_assignments", "employees",
    "business_units", "departments", "exchange_rates", "reference_items",
    "assets", "asset_assignments", "asset_repairs", "asset_maintenance", "asset_borrows",
    "asset_type_templates", "asset_serial_settings", "documents", "document_links",
    "reminder_rules", "reminder_logs", "reminder_deliveries", "telegram_bots", "telegram_bot_users", "notification_recipients",
    "user_notifications", "saved_views", "report_jobs", "system_settings", "audit_logs", "roles",
    "payments", "data_exports", "export_schedules", "teams", "team_members", "comments", "tasks", "shared_accounts", "shared_account_responsible",
)
# Tables that already have permissive record-type policies; the rest get an
# allow-all permissive policy so the restrictive tenant rule decides alone.
_HAS_PERMISSIVE = set(TABLES)

_WS = "nullif(current_setting('app.workspace_id', true), '')::int"
_TENANT = f"(workspace_id = {_WS} OR ({_WS} IS NULL AND {_UID} IS NULL))"
# Platform-wide rows in system_settings: the worker heartbeats of app/services/operations.py
# (worker_schedule_*, worker_dispatch_*, worker_reports_*). Every workspace may read them
# (System health page). Other worker_* keys, such as worker_last_run, are per workspace.
PLATFORM_SETTING_RE = "^worker_(schedule|dispatch|reports)_"
_TENANT_READ = {"system_settings": f"({_TENANT} OR (workspace_id IS NULL AND key ~ '{PLATFORM_SETTING_RE}'))",
                # System roles (workspace_id NULL) are shared and read-only for workspaces.
                "roles": f"({_TENANT} OR workspace_id IS NULL)"}

_TENANT_POLICIES = ("tenant_select", "tenant_insert", "tenant_update", "tenant_delete", "tenant_base")


def tenant_statements(tables: tuple[str, ...] = TENANT_TABLES) -> list[str]:
    out = []
    for t in tables:
        read = _TENANT_READ.get(t, _TENANT)
        out += [f"ALTER TABLE {t} ENABLE ROW LEVEL SECURITY", f"ALTER TABLE {t} FORCE ROW LEVEL SECURITY"]
        out += [f"DROP POLICY IF EXISTS keepit_{p} ON {t}" for p in _TENANT_POLICIES]
        out += [
            f"CREATE POLICY keepit_tenant_select ON {t} AS RESTRICTIVE FOR SELECT USING {read}",
            f"CREATE POLICY keepit_tenant_insert ON {t} AS RESTRICTIVE FOR INSERT WITH CHECK {_TENANT}",
            f"CREATE POLICY keepit_tenant_update ON {t} AS RESTRICTIVE FOR UPDATE USING {_TENANT} WITH CHECK {_TENANT}",
            f"CREATE POLICY keepit_tenant_delete ON {t} AS RESTRICTIVE FOR DELETE USING {_TENANT}",
        ]
        if t not in _HAS_PERMISSIVE:
            out.append(f"CREATE POLICY keepit_tenant_base ON {t} USING (true) WITH CHECK (true)")
    return out


_SYSTEM_ONLY = f"({_WS} IS NULL AND {_UID} IS NULL)"


def workspace_table_statements() -> list[str]:
    """A workspace reads only its own row; only system jobs (sign-up, the
    platform tools) create or change workspaces."""
    t = "workspaces"
    out = [f"ALTER TABLE {t} ENABLE ROW LEVEL SECURITY", f"ALTER TABLE {t} FORCE ROW LEVEL SECURITY"]
    out += [f"DROP POLICY IF EXISTS keepit_{p} ON {t}" for p in _TENANT_POLICIES]
    out += [
        f"CREATE POLICY keepit_tenant_base ON {t} USING (true) WITH CHECK (true)",
        f"CREATE POLICY keepit_tenant_select ON {t} AS RESTRICTIVE FOR SELECT USING (id = {_WS} OR {_SYSTEM_ONLY})",
        f"CREATE POLICY keepit_tenant_insert ON {t} AS RESTRICTIVE FOR INSERT WITH CHECK {_SYSTEM_ONLY}",
        f"CREATE POLICY keepit_tenant_update ON {t} AS RESTRICTIVE FOR UPDATE USING {_SYSTEM_ONLY} WITH CHECK {_SYSTEM_ONLY}",
        f"CREATE POLICY keepit_tenant_delete ON {t} AS RESTRICTIVE FOR DELETE USING {_SYSTEM_ONLY}",
    ]
    return out


def email_lookup_statements() -> list[str]:
    """keepit_email_taken(email, except_id): is an email used by any account, in any
    workspace? Runs as its owner with the workspace context cleared, so it sees
    every user, but it returns only yes or no."""
    return ["""CREATE OR REPLACE FUNCTION keepit_email_taken(addr text, except_id integer DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET app.workspace_id = '' SET app.user_id = ''
AS $$ SELECT EXISTS (SELECT 1 FROM users WHERE lower(email) = lower(addr) AND (except_id IS NULL OR id <> except_id)) $$"""]


def tenant_disable_statements(tables: tuple[str, ...] = TENANT_TABLES) -> list[str]:
    out = []
    for t in tables:
        out += [f"DROP POLICY IF EXISTS keepit_{p} ON {t}" for p in _TENANT_POLICIES]
        out.append(f"ALTER TABLE {t} NO FORCE ROW LEVEL SECURITY")
        if t not in _HAS_PERMISSIVE:
            out.append(f"ALTER TABLE {t} DISABLE ROW LEVEL SECURITY")
    return out
