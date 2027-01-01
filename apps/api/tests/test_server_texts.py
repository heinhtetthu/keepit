"""The web app shows what the server says in the reader's language. It finds each text by its
English wording in apps/web/src/i18n/locales/en/server.json, so a new or reworded message must be
added there (and to the other languages). See docs/translation.md."""
import ast
import json
import re
from pathlib import Path

APP = Path(__file__).resolve().parents[1] / "app"
LOCALES = Path(__file__).resolve().parents[2] / "web" / "src" / "i18n" / "locales" / "en"
TEXTS = set(json.loads((LOCALES / "server.json").read_text())) | set(json.loads((LOCALES / "values.json").read_text()))

# English only: Keepit's own console, start-up checks, command-line tools and errors nobody sees in the app.
NOT_SHOWN = ("api/v1/platform.py", "core/config.py", "db/", "sample_data.py", "seed.py", "tools/",
             "services/encryption.py", "services/documents/storage.py")
INTERNAL = {"No JSON object in reply", "empty list", "Unknown schedule: x", "No SQL for x"}

PLACE = re.compile(r"{{\w+}}")
PATTERNS = [re.compile("(.+?)".join(re.escape(part) for part in PLACE.split(text)), re.DOTALL)
            # "{{said_action}}: {{name}}" would match nearly anything
            for text in TEXTS if PLACE.search(text) and len(PLACE.sub("", text).strip()) > 3]


def listed(message: str) -> bool:
    return message in TEXTS or any(p.fullmatch(message) for p in PATTERNS)


def wordings(node: ast.AST | None) -> list[str]:
    """Every sentence an expression can produce, with x for each value filled in."""
    if isinstance(node, ast.Constant):
        return [node.value] if isinstance(node.value, str) else []
    if isinstance(node, ast.JoinedStr):
        found = [""]
        for part in node.values:
            if isinstance(part, ast.Constant):
                choices = [part.value]
            else:
                assert isinstance(part, ast.FormattedValue)
                choices = (wordings(part.value) if isinstance(part.value, ast.IfExp) else []) or ["x"]
            found = [f + c for f in found for c in choices]
        return found
    if isinstance(node, ast.IfExp):
        return wordings(node.body) + wordings(node.orelse)
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
        return [a + b for a in wordings(node.left) for b in wordings(node.right)]
    if isinstance(node, ast.BoolOp):
        return [text for value in node.values for text in wordings(value)]
    return []


def _messages(args: list[ast.expr]) -> list[ast.expr]:
    """The texts in a call, also inside {"row": 3, "message": "..."}."""
    return [v for a in args for v in (a.values if isinstance(a, ast.Dict) else [a]) if v is not None]


def test_every_error_message_can_be_translated():
    missing = []
    for path in sorted(APP.rglob("*.py")):
        name = path.relative_to(APP).as_posix()
        if name.startswith(NOT_SHOWN):
            continue
        for node in ast.walk(ast.parse(path.read_text())):
            if not isinstance(node, ast.Call):
                continue
            raised = node.func.attr if isinstance(node.func, ast.Attribute) else getattr(node.func, "id", "")
            noted = raised == "append" and getattr(getattr(node.func, "value", None), "id", "") in ("errors", "warnings", "attention")
            if not noted and not raised.endswith(("Exception", "Error")):
                continue
            for arg in [*_messages(node.args), *(k.value for k in node.keywords if k.arg in ("message", "detail"))]:
                missing += [f"{name}:{node.lineno} {m}" for m in wordings(arg)
                            if " " in m and re.search("[A-Za-z]{2}", m) and m not in INTERNAL and not listed(m)]
    assert not missing, "Add these to server.json in every language:\n" + "\n".join(missing)


def test_activity_access_and_plan_names_can_be_translated():
    from app.services.access_levels import CATALOG
    from app.services.audit_labels import ACTIONS, ENTITY_ACTIONS, ENTITY_TYPES
    from app.services.plans import FEATURES

    def texts(value, key=""):
        if isinstance(value, dict):
            return [t for k, v in value.items() if k not in ("key", "permissions") for t in texts(v, k)]
        if isinstance(value, (list, tuple)):
            return [t for v in value for t in texts(v)]
        return [value] if isinstance(value, str) else []

    labels = [label for action, (label, _) in {**ACTIONS, **ENTITY_ACTIONS}.items() if not str(action).startswith("platform.")]
    shown = [*texts(CATALOG), *labels, *ENTITY_TYPES.values(), *FEATURES.values()]
    missing = sorted({t for t in shown if not listed(t)})
    assert not missing, "Add these to server.json in every language:\n" + "\n".join(missing)


def test_report_tiles_can_be_translated():
    tree = ast.parse((APP / "services/asset_reports.py").read_text())
    tiles = [t for node in ast.walk(tree) if isinstance(node, ast.Dict)
             for k, v in zip(node.keys, node.values) if isinstance(k, ast.Constant) and k.value == "summary" and isinstance(v, ast.List)
             for t in v.elts if isinstance(t, ast.Tuple)]
    texts = [w for t in tiles for e in (t.elts[0], *t.elts[3:]) for w in wordings(e)]
    missing = sorted({t for t in texts if not listed(t)})
    assert len(texts) > 20 and not missing, "Add these to server.json in every language:\n" + "\n".join(missing)


def test_bell_notifications_can_be_translated():
    texts = []
    for node in ast.walk(ast.parse((APP / "services/inbox.py").read_text())):
        if isinstance(node, ast.Dict):  # {"kind": ..., "title": ..., "body": ...}
            item = {k.value: v for k, v in zip(node.keys, node.values) if isinstance(k, ast.Constant)}
            if "title" in item and "key" in item:
                texts += wordings(item["title"]) + wordings(item["body"])
    # "{name} {when}" in inbox.py is put together from a separate variable
    texts = [t for t in texts if t != "x x"] + ["x is overdue", "x renews today", "x renews in 3 days"]
    for node in ast.walk(ast.parse((APP / "services/collab.py").read_text())):
        if isinstance(node, ast.Call) and getattr(node.func, "id", "") == "_tell":
            texts += [t.replace("x gave x a", "x gave you a") for t in wordings(node.args[5])]
    texts += ["x gave x (your team) a task: x"]
    assert "due {{date}}" in TEXTS  # too short for listed()
    missing = sorted({t for t in texts if not listed(t)})
    assert len(texts) > 15 and not missing, "Add these to server.json in every language:\n" + "\n".join(missing)


def test_assistant_notices_can_be_translated():
    notices = [w for node in ast.walk(ast.parse((APP / "api/v1/help.py").read_text())) if isinstance(node, ast.Dict)
               for k, v in zip(node.keys, node.values) if isinstance(k, ast.Constant) and k.value == "notice" for w in wordings(v)]
    missing = [n for n in notices if not listed(n)]
    assert len(notices) >= 5 and not missing, "Add these to server.json in every language:\n" + "\n".join(missing)
