"""Public facts the Terms of Service and Privacy Policy pages show (no sign-in, no database)."""
from fastapi import APIRouter

from app.core.config import get_settings
from app.core.legal import LEGAL_VERSION

router = APIRouter(prefix="/legal", tags=["legal"])


@router.get("")
async def legal_facts():
    """Who runs this Keepit service, how to reach them, and which law applies (set in the server's environment)."""
    s = get_settings()
    return {"version": LEGAL_VERSION, "product": s.APP_NAME, "entity": s.LEGAL_ENTITY_NAME.strip() or None,
            "contact_email": s.CONTACT_EMAIL.strip() or None, "jurisdiction": s.LEGAL_JURISDICTION.strip() or None}
