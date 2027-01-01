"""What the server itself writes to people (emails, Telegram messages, the assistant's answers),
in the reader's language. The code keeps the English; other languages are in app/locales/<code>.json
by that English text, and a text without an entry stays English (tests/test_languages.py finds them).

Error messages and bell notifications are not here: they stay English and the web app translates them.
"""
import json
from functools import lru_cache
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

LANGUAGES = ("en", "my")
LOCALES = Path(__file__).resolve().parents[1] / "locales"
SETTING = "language"


@lru_cache
def _texts(language: str) -> dict[str, str]:
    if language == "en" or language not in LANGUAGES:
        return {}
    return json.loads((LOCALES / f"{language}.json").read_text(encoding="utf-8"))


def N_(text: str) -> str:
    """Marks a text that is translated later, where the reader is known."""
    return text


def tr(language: str, text: str, **values: Any) -> str:
    """The text in this language, with its {placeholders} filled in."""
    found = _texts(language).get(text, text)
    return found.format(**values) if values else found


def language_of(user) -> str:
    """The language to email this person in: English until they choose another. Keepit staff work in English."""
    return user.language if user.language in LANGUAGES and not user.is_platform_admin else "en"


def screen_language(request, user) -> str:
    """The language on the screen that asks (the web sends X-Language); it is chosen per device, so the
    account does not know it. English for staff, API tokens and anything that does not say."""
    code = request.headers.get("X-Language")
    return code if code in LANGUAGES and not user.is_platform_admin else "en"


async def workspace_language(db: AsyncSession, workspace_id: int | None = None) -> str:
    """For messages that belong to no one person: Telegram, and invitations to new people."""
    from app.db.session import current_workspace_id
    from app.models.settings import SystemSetting
    found = (await db.execute(select(SystemSetting.value).where(
        SystemSetting.workspace_id == (workspace_id or current_workspace_id(db)), SystemSetting.key == SETTING))).scalar_one_or_none()
    return found if found in LANGUAGES else "en"


def email_html(language: str, html: str) -> str:
    """Burmese letters are taller than English ones and need more space between lines."""
    return html if language == "en" else f'<div lang="{language}" style="font-size:15px;line-height:1.9">{html}</div>'
