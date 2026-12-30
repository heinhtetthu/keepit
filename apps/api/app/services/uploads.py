"""What an uploaded image or slip really is, judged by its contents.

The type a browser sends with a file is only a claim, and it decides how the file is served
later, so these uploads keep the type found in the file itself. (Documents have their own
rules in app/services/documents/validation.py.)
"""
import re

from app.services.documents.validation import sniff_mime

ICO = "image/x-icon"
SVG = "image/svg+xml"
# Script in any form, including behind a namespace prefix or an entity.
_ACTIVE_SVG = re.compile(r"<\s*(?:[\w.-]+:)?(?:script|foreignobject|iframe|embed|object|handler)\b|\bon\w+\s*=|javascript:|<!entity", re.I)


def _is_svg(data: bytes) -> bool:
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return False
    # Prolog, comments and doctype may come first; nothing else may.
    return "\0" not in text and bool(re.match(r"\s*(?:<\?xml[^>]*\?>|<!--.*?-->|<!doctype[^>]*>|\s)*<(?:[\w.-]+:)?svg[\s>/]", text, re.I | re.S))


def real_type(data: bytes) -> str | None:
    """The file's type from its contents: PNG, JPEG, GIF, WebP, PDF, ICO or SVG; otherwise None."""
    found = sniff_mime(data)
    if found:
        return found
    if data[:4] == b"\x00\x00\x01\x00":
        return ICO
    return SVG if _is_svg(data) else None


def has_active_content(svg: bytes) -> bool:
    return bool(_ACTIVE_SVG.search(svg.decode("utf-8-sig", "replace")))
