"""What the server writes itself (emails, Telegram, the guide, the assistant) in every language."""
import ast
import json
import re
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.models.document import DOCUMENT_CATEGORIES
from app.services import assistant_answers as answers
from app.services import guide, texts
from app.services.burmese_questions import english_words, is_burmese

APP = Path(texts.__file__).resolve().parents[1]
MY = json.loads((APP / "locales" / "my.json").read_text())
PLACE = re.compile(r"{(\w+)}")
ADMIN = SimpleNamespace(is_superuser=True, permissions=set())


def written() -> set[str]:
    """Every text the code passes to tr() or marks with N_()."""
    found = set(DOCUMENT_CATEGORIES)
    for path in APP.rglob("*.py"):
        for node in ast.walk(ast.parse(path.read_text())):
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in ("tr", "N_"):
                arg = node.args[-1]
                if isinstance(arg, ast.Constant):
                    found.add(arg.value)
    return found


def test_every_text_is_translated_and_none_is_left_over():
    wanted = written()
    assert len(wanted) > 80
    assert not wanted - set(MY), "Add to app/locales/my.json:\n" + "\n".join(sorted(wanted - set(MY)))
    assert not set(MY) - wanted, "No longer used:\n" + "\n".join(sorted(set(MY) - wanted))
    wrong = [k for k, v in MY.items() if sorted(PLACE.findall(k)) != sorted(PLACE.findall(v)) or k.count("<b>") != v.count("<b>")]
    assert not wrong, "The {placeholders} or bold tags differ:\n" + "\n".join(wrong)


def test_the_guide_has_every_topic_and_step():
    assert set(guide.TRANSLATIONS["my"]) == {s["id"] for s in guide.SECTIONS}
    for s in guide.SECTIONS:
        title, steps = guide.TRANSLATIONS["my"][s["id"]]
        assert is_burmese(title) or title in ("Dashboard",), s["id"]
        assert len(steps) == len(s["steps"]) and all(map(is_burmese, steps)), s["id"]
    shown = {s["id"]: s for s in guide.visible_sections(ADMIN, "my")}
    assert shown["assets"]["title"] != "Track assets" and shown["assets"]["path"] == "/assets" and shown["assets"]["group"] == "Assets"
    assert guide.visible_sections(ADMIN)[0]["title"] == "Trash and recovery"


@pytest.mark.parametrize("question, topic", [
    ("ပစ္စည်း ဘယ်လို ငှားပေးရမလဲ။", "itlogs"), ("ပြင်ဆင်မှုကို ဘယ်လို မှတ်တမ်းတင်ရမလဲ။", "itlogs"),
    ("ဝန်ထမ်း အလုပ်ထွက်ရင် ဘာတွေ လုပ်ရမလဲ။", "assign"), ("ဝန်ထမ်းသစ်ကို laptop ဘယ်လို ထုတ်ပေးရမလဲ", "assign"),
    ("Asset ကို ဘယ်လို ထုတ်ပေးရမလဲ", "assign"),
    ("စာရွက်စာတမ်း ဘယ်လို တင်ရမလဲ။", "documents"), ("Passkey ဘယ်လို ထည့်ရမလဲ။", "passkeys"),
    ("စကားဝှက် မေ့သွားရင် ဘယ်လို လုပ်ရမလဲ", "passkeys"), ("စကားဝှက် ဘယ်လို ပြောင်းရမလဲ။", "account"),
    ("သတိပေး မက်ဆေ့ဂျ်ကို ဘယ်လို ပြင်ရမလဲ။", "renewals"), ("အချိန်ဇုန် ဘယ်လို ပြောင်းရမလဲ။", "settings"),
    ("Record တွေ ဘယ်လို Import လုပ်ရမလဲ။", "create"), ("ဖျက်မိတဲ့ record ကို ဘယ်လို ပြန်ယူရမလဲ", "recovery"),
])
def test_how_to_questions_in_burmese(question, topic):
    title, steps = guide.TRANSLATIONS["my"][topic]
    found = answers.guide_answer(english_words(question), ADMIN, "my")
    assert found and found["answer"].startswith(title) and steps[0] in found["answer"], english_words(question)


@pytest.mark.parametrize("question, words", [
    ("ဒီနေ့ ဘာတွေ သက်တမ်းကုန်လဲ။", ("today", "expire")), ("နောက် ၇ ရက်အတွင်း ဘာတွေ ကုန်မလဲ", ("next 7 days", "expire")),
    ("ရက် 30 အတွင်း သက်တမ်းကုန်မယ့် license တွေ", ("next 30 days", "expire", "license")),
    ("Asset ဘယ်နှစ်ခု ရှိလဲ။", ("asset", "how many")), ("ပြန်အပ်ရက် ကျော်နေတဲ့ ပစ္စည်းတွေက ဘာတွေလဲ။", ("overdue", "asset")),
    ("မကြာခင် ကုန်တော့မယ့် Warranty တွေက ဘာတွေလဲ။", ("soon", "expire", "warranty")), ("မင်္ဂလာပါ။", ("hello",)),
    ("ကျေးဇူးတင်ပါတယ်", ("thanks",)), ("ဘာတွေ လုပ်ပေးနိုင်လဲ။", ("what can you do",)),
])
def test_burmese_questions_become_the_words_the_answers_match(question, words):
    assert all(w in english_words(question) for w in words), english_words(question)
    assert not is_burmese(english_words(question))


def test_english_is_unchanged_and_staff_read_english():
    assert english_words("How do I add a passkey?") == "How do I add a passkey?"
    assert texts.tr("en", "Hi {name},", name="{x}") == "Hi {x},"
    assert texts.language_of(SimpleNamespace(language="my", is_platform_admin=True)) == "en"
    assert texts.language_of(SimpleNamespace(language="my", is_platform_admin=False)) == "my"
