"""The terms version the API records must match the version the web app sends at sign-up."""
import re
from pathlib import Path

from app.core.legal import LEGAL_VERSION

LEGAL_TS = Path(__file__).resolve().parents[2] / "web" / "src" / "pages" / "legal" / "content.ts"


def test_web_legal_pages_show_the_recorded_version():
    if not LEGAL_TS.exists():  # API-only checkout
        return
    shown = re.search(r"LEGAL_VERSION = '([\d.-]+)'", LEGAL_TS.read_text()).group(1)
    assert shown == LEGAL_VERSION
