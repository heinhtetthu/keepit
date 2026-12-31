"""Burmese in PDFs: the right font, shaped letters, and lines broken between syllables."""
import re
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace

from app.services import pdf_text
from app.services.export import export_to_pdf

NAME = "သက်တမ်းတိုးရမည့် လိုင်စင်များကို ကြည့်ရန်"
LONG = "ကုမ္ပဏီလိုင်စင်သက်တမ်းတိုးရန်လိုအပ်သောစာရွက်စာတမ်းများကိုပြင်ဆင်ပါ" * 3


def _pdf(*names, type_name="Licenses"):
    return export_to_pdf([], [{"name": n, "status": "active", "values": {}} for n in names], type_name, {"Total": len(names)})


def test_burmese_uses_the_burmese_font_and_english_does_not():
    assert b"NotoSansMyanmar" in _pdf(NAME) and b"NotoSansMyanmar" in _pdf("Plain", type_name="လိုင်စင်")
    assert b"NotoSansMyanmar" not in _pdf("Adobe Creative Cloud")


def test_vowel_and_medial_move_before_their_consonant():
    pdf_text._register()
    # ေ is typed after its consonant and drawn before it.
    shaped, _ = pdf_text._shape("ပေး", pdf_text.REGULAR, 10)
    assert [ord(c) for c in shaped] == [0x1031, 0x1015, 0x1038]


def test_long_text_wraps_between_syllables_only():
    lines = [t for t, _ in pdf_text.BurmeseCell(LONG, 8, max_width=150).lines]
    assert len(lines) > 2 and "".join(lines) == LONG
    for line in lines:
        # Never starts with a vowel sign, medial, asat or stacked letter, nor with a consonant closing the last syllable.
        assert not re.match(r"[\u102b-\u103e]|.\u103a", line)
    assert all(w <= 150 for _, w in pdf_text.BurmeseCell(LONG, 8, max_width=150).lines)


def test_mixed_and_empty_text():
    cell = pdf_text.cell("Dell XPS 13 (ရုံးချုပ်)\nCafé", 8)
    assert [t for t, _ in cell.lines] == ["Dell XPS 13 (ရုံးချုပ်)", "Café"]
    assert pdf_text.cell("Plain", 8) == "Plain" and pdf_text.cell(None, 8) is None


def test_receipt_with_burmese_company():
    from datetime import datetime, timezone
    from decimal import Decimal
    from app.services.billing import receipt_pdf
    now = datetime(2026, 12, 31, tzinfo=timezone.utc)
    p = SimpleNamespace(receipt_number="KP-1", reviewed_at=now, years=1, period_start=now, period_end=now, method_label="KBZPay",
                        reference="123", amount=Decimal(2200000), currency="MMK")
    assert b"NotoSansMyanmar" in receipt_pdf(p, SimpleNamespace(name="မြန်မာကုမ္ပဏီ"))


def test_several_reports_at_once():
    with ThreadPoolExecutor(6) as pool:
        pdfs = list(pool.map(lambda i: _pdf(*[f"{NAME} {i}"] * 40), range(18)))
    assert all(p.startswith(b"%PDF") and b"NotoSansMyanmar" in p for p in pdfs)
