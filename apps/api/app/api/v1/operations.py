from datetime import datetime, timezone
from fastapi import APIRouter, Depends
from sqlalchemy import select, func, text
from sqlalchemy.ext.asyncio import AsyncSession
from app.api.deps import require_permission, require_superuser
from app.db.session import get_db
from app.models.delivery import ReminderDelivery
from app.models.reminder import ReminderLog
from app.models.record import Record
from app.services.access import allowed_type_ids
from app.services.operations import worker_status, backup_status
from app.core.config import get_settings

router = APIRouter(prefix='/operations', tags=['operations'])


@router.get('/notifications')
async def notification_health(db: AsyncSession = Depends(get_db, scope="function"), user=Depends(require_permission('notification.view'))):
    allowed = await allowed_type_ids(db, user)
    scope = [] if allowed is None else [Record.record_type_id.in_(allowed)]
    jobs = select(ReminderDelivery.status, func.count().label('count')).join(ReminderLog, ReminderLog.id == ReminderDelivery.log_id).join(Record, Record.id == ReminderLog.record_id).where(*scope).group_by(ReminderDelivery.status)
    counts = {r.status: r.count for r in (await db.execute(jobs)).all()}
    oldest = (await db.execute(select(func.min(ReminderDelivery.available_at)).join(ReminderLog, ReminderLog.id == ReminderDelivery.log_id).join(Record, Record.id == ReminderLog.record_id).where(
        ReminderDelivery.status.in_(['pending', 'retry', 'processing']), *scope))).scalar()
    age = max(0, (datetime.now(timezone.utc) - oldest).total_seconds()) if oldest else 0
    workers = await worker_status(db)
    attention = []
    if not all(w['healthy'] for w in workers.values()): attention.append('Worker is stale or reporting a failure. Ask an administrator to inspect the worker service.')
    if age > 900: attention.append('Deliveries have been waiting over 15 minutes. Check Telegram connectivity and queue throughput.')
    if counts.get('failed'): attention.append('Some deliveries exhausted retries. Review notification logs before retrying to avoid duplicate messages.')
    return {'workers': workers, 'counts': counts, 'oldest_due_age_seconds': round(age), 'attention': attention,
            'scope': 'Only your permitted record types are included in delivery counts.',
            'semantics': 'Delivery is at least once. A provider timeout can cause a duplicate on retry.'}


@router.get('/security')
async def security_health(db: AsyncSession = Depends(get_db, scope="function"), user=Depends(require_superuser)):
    from app.models.user import User
    from app.core.security import verify_password
    # Support-visit accounts (support_for_id) are Keepit staff, not this workspace's admins.
    admins = (await db.execute(select(User).where(User.is_superuser == True, User.is_active == True,
                                                  User.support_for_id.is_(None)))).scalars().all()
    settings = get_settings()
    from app.models.workspace import Workspace
    enforced = settings.REQUIRE_ADMIN_MFA and (await db.execute(select(Workspace.admin_mfa_required).where(Workspace.id == user.workspace_id))).scalar_one()
    warnings = []
    if any(verify_password('admin12345', a.hashed_password) for a in admins): warnings.append('An administrator still uses the bootstrap password. Change it in My Account.')
    if any(not a.mfa_secret for a in admins): warnings.append('One or more administrators have not enrolled an authenticator.')
    if not settings.FRONTEND_URL.startswith('https://'): warnings.append('Local HTTP is enabled. Configure HTTPS before exposing this installation outside the trusted machine/network.')
    if not settings.DATA_ENCRYPTION_KEYS: warnings.append('Data encryption keys are not configured.')
    backup = backup_status()
    try:
        backup_age = (datetime.now(timezone.utc) - datetime.fromisoformat(backup.get('last_success'))).total_seconds()
        verify_age = (datetime.now(timezone.utc) - datetime.fromisoformat(backup.get('last_restore_verified'))).total_seconds()
    except (ValueError, TypeError): backup_age = verify_age = None
    if backup.get('error') or backup_age is None or backup_age > 172800: warnings.append('A successful encrypted backup is missing, failed or older than two days.')
    if verify_age is None or verify_age > 604800: warnings.append('A verified restore is missing or older than seven days.')
    return {'warnings': warnings, 'backup': backup, 'environment': settings.APP_ENV,
            'admin_mfa_enforced': enforced, 'data_encryption_configured': bool(settings.DATA_ENCRYPTION_KEYS)}


def _age_hours(iso: str | None) -> float | None:
    try:
        return (datetime.now(timezone.utc) - datetime.fromisoformat(iso)).total_seconds() / 3600
    except (TypeError, ValueError):
        return None


def _ago(hours: float | None) -> str:
    if hours is None:
        return 'never'
    if hours < 1:
        return f'{max(1, round(hours * 60))} min ago'
    if hours < 48:
        return f'{round(hours)} h ago'
    return f'{round(hours / 24)} days ago'


@router.get('/checks')
async def system_checks(db: AsyncSession = Depends(get_db, scope="function"), user=Depends(require_superuser)):
    """System health at a glance: database, backups, worker, email, Telegram, sign-in and AI.
    Each check is ok, warn, fail or off, with a short explanation and where to fix it."""
    from app.models.reminder import NotificationRecipient, TelegramBot
    from app.services import sso
    from app.services.ai import get_ai_config
    from app.services.email import load_config
    from app.services.operations import last_check
    checks = []

    def add(key, label, status, detail, hint=None, link=None):
        checks.append({'key': key, 'label': label, 'status': status, 'detail': detail, 'hint': hint, 'link': link})

    # Database and migrations
    try:
        async with db.begin_nested():  # a failure here must not abort the other checks
            version = (await db.execute(text('SELECT version_num FROM alembic_version'))).scalar_one()
        from alembic.config import Config
        from alembic.script import ScriptDirectory
        from pathlib import Path
        head = ScriptDirectory.from_config(Config(str(Path(__file__).resolve().parents[3] / 'alembic.ini'))).get_current_head()
        ok = version == head
        add('database', 'Database', 'ok' if ok else 'warn', f'Connected, schema {version}' + ('' if ok else f' (latest is {head})'),
            None if ok else 'Restart the backend so it applies the latest migrations.')
    except Exception as e:  # noqa: BLE001 - shown to the admin as a failed check
        add('database', 'Database', 'fail', f'Check failed ({type(e).__name__})', 'See the backend logs.')

    # Backups
    b = backup_status()
    age = _age_hours(b.get('last_success'))
    verified = _age_hours(b.get('last_restore_verified'))
    if age is None:
        add('backups', 'Backups', 'fail', 'No backup recorded yet', 'Start the backups service (docker compose up -d backups).')
    else:
        status = 'ok' if age < 26 else 'warn' if age < 50 else 'fail'
        add('backups', 'Backups', status, f'Last backup {_ago(age)}, restore checked {_ago(verified)}',
            None if status == 'ok' else 'Backups run daily; check that the backups service is running and the machine stays on.')

    # Worker (reminders, digests, report jobs)
    workers = await worker_status(db)
    bad = [k for k, v in workers.items() if not v['healthy']]
    hb = _age_hours(workers.get('schedule', {}).get('last_success'))
    add('worker', 'Background worker', 'ok' if not bad else 'fail',
        f'Reminders last ran {_ago(hb)}' if not bad else f'Not healthy: {", ".join(bad)}',
        None if not bad else 'Restart the worker service (docker compose restart worker) and check its logs.')

    # Email
    email = await load_config(db)
    test = await last_check(db, 'email')
    if not email.ready:
        add('email', 'Email', 'off', 'Not set up: emails cannot be sent', 'Add a Resend API key.', '/settings/email')
    elif not (await load_config()).ready:
        add('email', 'Email', 'warn', "Password resets cannot be sent: they always use Keepit's own sender, which is not set up",
            'Set RESEND_API_KEY and RESEND_FROM_EMAIL on the server, or Global settings > Email in the platform console.')
    elif test and not test.get('ok'):
        add('email', 'Email', 'fail', f"Last test failed: {test.get('message') or 'unknown error'}", 'Check the API key and sender domain.', '/settings/email')
    else:
        sender = "Keepit's own sender" if email.source in ("platform", "environment") else f"Resend, sending as {email.from_email}"
        add('email', 'Email', 'ok', sender + (f"; test sent {_ago(_age_hours(test.get('at')))}" if test else '; not tested yet'),
            None if test else 'Send a test email to confirm.', '/settings/email')

    # Telegram
    bots = (await db.execute(select(func.count()).select_from(TelegramBot).where(TelegramBot.active.is_(True)))).scalar_one()
    recipients = (await db.execute(select(func.count()).select_from(NotificationRecipient).where(NotificationRecipient.active.is_(True)))).scalar_one()
    failed = (await db.execute(select(func.count()).select_from(ReminderDelivery).where(
        ReminderDelivery.status == 'failed', ReminderDelivery.created_at > func.now() - text("interval '7 days'")))).scalar_one()
    if not bots and not get_settings().TELEGRAM_BOT_TOKEN:
        add('telegram', 'Telegram', 'off', 'No bot set up: reminders are not sent to Telegram', 'Add a bot under Notifications.', '/notifications')
    elif not recipients:
        add('telegram', 'Telegram', 'warn', f'{bots} bot(s) but no active recipients', 'Add recipients under Notifications.', '/notifications')
    else:
        add('telegram', 'Telegram', 'warn' if failed else 'ok', f'{bots} bot(s), {recipients} recipient(s)' + (f', {failed} failed deliveries this week' if failed else ''),
            'Open Notifications to see why deliveries failed.' if failed else None, '/notifications')

    # Single sign-on
    cfg = await sso.load(db)
    add('sso', 'Microsoft 365 sign-in', 'ok' if cfg.ready else 'off', 'On' if cfg.ready else 'Off', None, '/settings/sso')

    # AI assistant
    ai = await get_ai_config(db)
    add('ai', 'AI assistant', 'ok' if getattr(ai, 'ready', False) else 'off',
        f'{getattr(ai, "model", "")}' if getattr(ai, 'ready', False) else 'Off: built-in answers only', None, '/settings/ai')

    # Two-factor for administrators
    from app.models.user import User
    # Support-visit accounts (support_for_id) are Keepit staff, not this workspace's admins.
    real_admins = (User.is_superuser.is_(True), User.is_active.is_(True), User.support_for_id.is_(None))
    admins = (await db.execute(select(func.count()).select_from(User).where(*real_admins))).scalar_one()
    admins_mfa = (await db.execute(select(func.count()).select_from(User).where(*real_admins, User.mfa_secret.isnot(None)))).scalar_one()
    add('mfa', 'Two-factor for admins', 'ok' if admins and admins_mfa == admins else 'warn',
        f'{admins_mfa} of {admins} system administrators use an authenticator',
        None if admins_mfa == admins else 'Turn on the authenticator in Settings > Password & security.', '/settings/security')

    order = {'fail': 0, 'warn': 1, 'off': 2, 'ok': 3}
    return {'checked_at': datetime.now(timezone.utc).isoformat(), 'overall': min((c['status'] for c in checks), key=lambda s: order[s]),
            'checks': checks}
