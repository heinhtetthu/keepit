"""Burmese text in PDFs.

The built-in PDF fonts have no Burmese letters (they print black boxes), and Burmese
must be shaped: vowels and medials move around their consonant. Text that contains
Burmese is therefore drawn with Noto Sans Myanmar (app/assets/fonts, which also holds
the Latin letters, since one line is shaped with one font) through HarfBuzz. Text
without Burmese keeps the standard fonts, so those PDFs look as before.
"""
from __future__ import annotations

import re
from functools import lru_cache
from pathlib import Path
from threading import Lock

from reportlab.lib.abag import ABag
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont, shapeFragWord
from reportlab.platypus import Flowable, Paragraph

REGULAR, BOLD = "KeepitMyanmar", "KeepitMyanmar-Bold"
_FONTS = Path(__file__).resolve().parents[1] / "assets" / "fonts"
_LOCK = Lock()
_BURMESE = re.compile(r"[\u1000-\u109f\ua9e0-\ua9ff\uaa60-\uaa7f]")
# A line may break before a consonant or independent vowel that starts a syllable: not one
# that closes the syllable before it (followed by asat) or is stacked (next to a virama).
_SYLLABLE = re.compile(r"(?<=[\u1000-\u109f])(?<!\u1039)(?=[\u1000-\u102a\u103f\u104c-\u104f](?!\u1037?\u103a|\u1039))")
# Burmese stands taller than Latin: marks above and stacked letters below.
LEADING = 1.8


def has_burmese(text) -> bool:
    return bool(_BURMESE.search(str(text or "")))


def _register() -> None:
    with _LOCK:
        if REGULAR in pdfmetrics.getRegisteredFontNames():
            return
        pdfmetrics.registerFont(TTFont(BOLD, str(_FONTS / "NotoSansMyanmar-SemiBold.ttf")))
        pdfmetrics.registerFont(TTFont(REGULAR, str(_FONTS / "NotoSansMyanmar-Regular.ttf")))
        pdfmetrics.registerFontFamily(REGULAR, normal=REGULAR, bold=BOLD, italic=REGULAR, boldItalic=BOLD)


def paragraph(markup: str, style: ParagraphStyle) -> Paragraph:
    """``Paragraph`` that can also show Burmese. ``markup`` is already escaped."""
    if not has_burmese(markup):
        return Paragraph(markup, style)
    _register()
    bold = "bold" in style.fontName.lower()
    return Paragraph(markup, ParagraphStyle(f"{style.name}-my", parent=style, fontName=BOLD if bold else REGULAR, shaping=1,
                                            leading=max(style.leading, style.fontSize * LEADING)))


def _shape(text: str, font: str, size: float):
    """(shaped text, its width)"""
    word = shapeFragWord([0, (ABag(fontName=font, fontSize=size), text)], force=True)
    return word[1][1], word[0]


@lru_cache(maxsize=4096)
def _lines(text: str, font: str, size: float, width: float) -> tuple[tuple[str, float], ...]:
    out = []
    for source in text.splitlines() or [""]:
        line, line_w = "", 0.0
        for part in (p for chunk in re.split(r"(?<=\s)", source) for p in _SYLLABLE.split(chunk) if p):
            # Measured whole: a syllable can be narrower or wider next to its neighbours.
            w = _shape((line + part).rstrip(), font, size)[1]
            if line and w > width:
                out.append((line.rstrip(), line_w))
                line, w = part.lstrip(), _shape(part.strip(), font, size)[1] if part.strip() else 0.0
            else:
                line += part
            line_w = w
        out.append((line.rstrip(), line_w))
    return tuple(out)


class BurmeseCell(Flowable):
    """Table cell text, wrapped between syllables (Burmese puts few spaces between words)."""

    def __init__(self, text: str, size: float, bold: bool = False, color=None, max_width: float = 220):
        super().__init__()
        _register()
        self.font, self.size, self.color = BOLD if bold else REGULAR, size, color
        self.lines = [(t, w) for t, w in _lines(text, self.font, size, max_width)]
        self.leading = size * LEADING
        # Table reads these to size a column that has no fixed width.
        self.width = self.drawWidth = max(w for _, w in self.lines)
        self.height = self.leading * len(self.lines)

    def wrap(self, availWidth, availHeight):
        return self.width, self.height

    def draw(self):
        c = self.canv
        if self.color is not None:
            c.setFillColor(self.color)
        for i, (text, _) in enumerate(self.lines):
            if not text:
                continue
            t = c.beginText(0, self.height - self.leading * i - self.size * 1.2)
            t.setFont(self.font, self.size)
            t.textOut(_shape(text, self.font, self.size)[0])
            c.drawText(t)


def cell(value, size: float, bold: bool = False, color=None, max_width: float = 220):
    """A table cell: the plain text, or a ``BurmeseCell`` when it holds Burmese."""
    return BurmeseCell(str(value), size, bold, color, max_width) if has_burmese(value) else value
