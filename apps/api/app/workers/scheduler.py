import asyncio
import logging


from app.core.config import get_settings
from sqlalchemy import select

from app.db.session import AsyncSessionLocal, use_workspace
from app.models.workspace import Workspace
from app.services.reminder import process_due_reminders
from app.services.delivery import dispatch_deliveries
from app.services.operations import heartbeat
from app.services.report_jobs import report_loop
from app.services.data_export import export_loop

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
logger = logging.getLogger("worker")


async def active_workspace_ids() -> list[int]:
    async with AsyncSessionLocal() as db:
        return list((await db.execute(select(Workspace.id).where(Workspace.status == "active").order_by(Workspace.id))).scalars())


async def run_workspace_cycle(workspace_id: int) -> dict:
    """One workspace's reminders, asset digest and in-app notifications, inside
    that workspace only (settings, bots and rows of other workspaces are invisible)."""
    async with AsyncSessionLocal() as db:
        await use_workspace(db, workspace_id)
        try:
            from app.services.plans import effective_plan, has_feature, workspace_of
            if has_feature(effective_plan(await workspace_of(db, workspace_id)), "reminders"):
                result = await process_due_reminders(db)
                await db.commit()
                from app.services.asset_alerts import run_asset_digest
                result["asset_digest"] = await run_asset_digest(db)
                await db.commit()
            else:
                result = {"reminders": "not on this plan"}
            from app.services.inbox import generate_for_all
            result["in_app"] = await generate_for_all(db)
            await db.commit()
            return result
        except Exception:
            await db.rollback()
            raise


async def run_billing_step() -> bool:
    """Closed workspaces, renewal notices, the end of Pro and archiving (all workspaces, system context)."""
    from app.services.billing import run_billing_cycle
    async with AsyncSessionLocal() as db:
        try:
            result = await run_billing_cycle(db)
            await db.commit()
            if result["notices"] or result["archived"] or result["deleted"]:
                logger.info("Billing cycle: %s", result)
            return True
        except Exception:
            await db.rollback()
            logger.exception("Billing cycle failed")
            return False


async def run_reminder_cycle():
    await heartbeat('schedule')
    failed = not await run_billing_step()
    for workspace_id in await active_workspace_ids():
        try:
            result = await run_workspace_cycle(workspace_id)
            logger.info("Reminder cycle completed for workspace %s: %s", workspace_id, result)
        except Exception:
            # One workspace's failure must not stop the others.
            failed = True
            logger.exception("Reminder cycle failed for workspace %s", workspace_id)
    await heartbeat('schedule', failure=failed, success=not failed)


async def schedule_loop():
    settings = get_settings()
    logger.info("Worker started (interval=%ss)", settings.WORKER_INTERVAL_SECONDS)
    while True:
        await run_reminder_cycle()
        await asyncio.sleep(settings.WORKER_INTERVAL_SECONDS)


async def delivery_loop():
    while True:
        try:
            result = await dispatch_deliveries()
            await heartbeat('dispatch', success=True)
            if result["delivered"] or result["delivery_failures"]:
                logger.info("Delivery batch completed: %s", result)
        except Exception:
            await heartbeat('dispatch', failure=True)
            logger.exception("Delivery batch failed; durable jobs will be retried")
        await asyncio.sleep(5)


async def main():
    settings = get_settings()
    settings.validate_production()
    from app.db.session import ensure_rls_enforced
    await ensure_rls_enforced()
    await asyncio.gather(schedule_loop(), delivery_loop(), report_loop(), export_loop())


if __name__ == "__main__":
    asyncio.run(main())
