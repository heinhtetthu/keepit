"""Sample teamwork for a workspace that already has people, assets and records: colleagues with
different access, teams, comments with mentions, tasks, documents (small PDFs) and a batch of licences.

It only adds, so it is safe on a workspace people have worked in:

    python -m app.sample_data --add

Everyone writes through the real API as themselves. Afterwards the new rows are spread over the last
weeks, so Inbox, the bell and each discussion read like a team at work. The colleagues are made up:
nobody can sign in as them (no password, example.com addresses) and no email is sent.
"""
import json
import random
from datetime import date, datetime, timedelta, timezone
from io import BytesIO

from sqlalchemy import select, text

from app.db.session import AsyncSessionLocal, use_workspace
from app.models.collab import Team
from app.models.record_type import RecordType
from app.models.user import Role, User, UserRecordTypeAccess
from app.services.clock import today as local_today

rng = random.Random(20261231)
TODAY = local_today()
NOW = datetime.now(timezone.utc)
FOOTER = "Sample document made for demonstration. Not a real transaction."

# username, name, roles, may edit the record types
COLLEAGUES = [("thiri.it", "Thiri Aung", ("Assets manager", "Records viewer"), False),
              ("kyaw.assets", "Kyaw Zin Htet", ("Assets editor", "Records viewer"), False),
              ("may.records", "May Thu Win", ("Assets editor", "Records editor"), True),
              ("aye.finance", "Aye Chan Moe", ("Assets editor", "Records editor", "Finance reviewer"), True),
              ("nandar.hr", "Nandar Khaing", ("Assets manager", "Records viewer"), False),
              ("zaw.audit", "Zaw Min Oo", ("Assets viewer", "Records viewer"), False),
              ("su.viewer", "Su Myat Noe", ("Assets viewer",), None)]
# name, what it does, members, whether the workspace's own administrators are in it
TEAMS = [("IT support", "Laptops, accounts and repairs", ("thiri.it", "kyaw.assets", "it.helpdesk"), True),
         ("Purchasing", "Quotes, orders and invoices", ("may.records", "aye.finance"), True),
         ("People & onboarding", "New starters, leavers and moves", ("nandar.hr", "thiri.it"), False),
         ("Finance", "Budgets, renewals and payments", ("aye.finance", "zaw.audit"), False)]


def nice(d) -> str:
    d = date.fromisoformat(str(d)[:10])
    return f"{d.day} {d:%b %Y}"


def money(amount, currency) -> str:
    return f"{float(amount or 0):,.2f} {currency}" if currency != "MMK" else f"{float(amount or 0):,.0f} {currency}"


def pdf(title: str, rows: list[tuple[str, str]], paragraphs: list[str]) -> bytes:
    from html import escape

    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
    out, styles = BytesIO(), getSampleStyleSheet()
    body = [Paragraph(escape(title), styles["Title"]), Spacer(1, 12)]
    if rows:
        t = Table([[Paragraph(f"<b>{escape(k)}</b>", styles["Normal"]), Paragraph(escape(str(v)), styles["Normal"])] for k, v in rows], colWidths=[150, 320])
        t.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), 0.4, colors.lightgrey), ("VALIGN", (0, 0), (-1, -1), "TOP"),
                               ("TOPPADDING", (0, 0), (-1, -1), 6), ("BOTTOMPADDING", (0, 0), (-1, -1), 6)]))
        body += [t, Spacer(1, 16)]
    for p in paragraphs + [f"<i>{FOOTER}</i>"]:
        body += [Paragraph(p, styles["Normal"]), Spacer(1, 8)]
    SimpleDocTemplate(out, pagesize=A4, title=title, author="Keepit sample data").build(body)
    return out.getvalue()


async def has_teamwork(ws_id: int) -> bool:
    async with AsyncSessionLocal() as db:
        await use_workspace(db, ws_id)
        return (await db.execute(select(Team.id).where(Team.name.in_([t[0] for t in TEAMS])).limit(1))).first() is not None


async def _colleagues(ws_id: int, email_domain: str) -> dict[str, dict]:
    """Make the sample colleagues; returns everyone who can take part: username -> id, name, token."""
    from app.services.auth import start_session
    from app.services.signup import unusable_password
    async with AsyncSessionLocal() as db:
        await use_workspace(db, ws_id)
        roles = {r.name: r for r in (await db.execute(select(Role))).scalars()}
        types = list((await db.execute(select(RecordType.id))).scalars())
        have = set((await db.execute(select(User.username))).scalars())
        for username, name, wanted, edit in COLLEAGUES:
            if username in have:
                continue
            u = User(email=f"{username}@{email_domain}", username=username, name=name, is_active=True, hashed_password=unusable_password())
            u.roles = [roles[r] for r in wanted if r in roles]
            db.add(u)
            await db.flush()
            if edit is not None:
                db.add_all([UserRecordTypeAccess(user_id=u.id, record_type_id=t, can_edit=edit) for t in types])
        await db.commit()

    out = {}
    async with AsyncSessionLocal() as db:
        await use_workspace(db, ws_id)
        everyone = list((await db.execute(select(User).where(User.is_active.is_(True), User.invitation_pending.is_(False),
                                                             User.support_for_id.is_(None)).order_by(User.id))).scalars())
        people = [(u.id, u.username, u.name, u.is_superuser, u.is_owner) for u in everyone]
    sample = {c[0] for c in COLLEAGUES} | {"it.helpdesk"}
    for uid, username, name, admin, owner in people:
        # Only made-up people act. The workspace's own people are mentioned and given tasks, never written for.
        token = None
        if username in sample:
            async with AsyncSessionLocal() as db:
                await use_workspace(db, ws_id)
                token = (await start_session(db, await db.get(User, uid), method="sample-data"))["access_token"]
                await db.commit()
        out[username] = {"id": uid, "name": name, "token": token, "admin": admin and username not in sample, "owner": owner}
    return out


async def add(ws_id: int, request, email_domain: str) -> None:
    """``request(method, url, token, **kw)`` calls the API as whoever the token belongs to."""
    who = await _colleagues(ws_id, email_domain)
    helper = who["it.helpdesk"]
    admins = [w for w in who.values() if w["admin"]]
    boss = next((w for w in admins if w["owner"]), admins[0] if admins else helper)
    deputy = next((w for w in admins if w is not boss), boss)

    async def act(username: str, method: str, url: str, **kw):
        return await request(method, url, who[username]["token"], **kw)

    teams = {}
    for name, desc, members, with_admins in TEAMS:
        ids = [who[m]["id"] for m in members if m in who] + ([w["id"] for w in admins] if with_admins else [])
        teams[name] = (await act("it.helpdesk", "POST", "/teams", json={"name": name, "description": desc, "member_ids": ids}))["id"]
    tag = {name: f"@[{name}](team:{i})" for name, i in teams.items()}

    def at(w: dict) -> str:
        return f"@[{w['name']}](user:{w['id']})"

    # Everything happens in time order, so ids, threads and dates agree.
    events: list[tuple[datetime, int, object]] = []

    def on(days_ago: float, fn, after: datetime | None = None) -> datetime:
        """Plan a step; `after` is the step it follows, which office hours must not move past it."""
        when = NOW - timedelta(days=days_ago)
        if days_ago >= 1:  # office hours in Yangon
            when = when.replace(hour=rng.randint(2, 10), minute=rng.randint(0, 59), second=rng.randint(0, 59))
        if after is not None and when <= after:
            when = after + timedelta(minutes=rng.randint(10, 50))
        events.append((when, len(events), fn))
        return when

    async def stamp(table: str, row_id: int, when: datetime, extra: str = "") -> None:
        async with AsyncSessionLocal() as db:
            await use_workspace(db, ws_id)
            await db.execute(text(f"UPDATE {table} SET created_at = :w, updated_at = :w{extra} WHERE id = :i"), {"w": when, "i": row_id})  # nosec B608 (constants only)
            await db.commit()

    async def telling(username: str, when: datetime, fn):
        """Run one action and give the notifications it caused the same time."""
        async with AsyncSessionLocal() as db:
            await use_workspace(db, ws_id)
            last = (await db.execute(text("SELECT COALESCE(max(id), 0) FROM user_notifications"))).scalar()
        result = await fn()
        async with AsyncSessionLocal() as db:
            await use_workspace(db, ws_id)
            await db.execute(text("UPDATE user_notifications SET created_at = :w, read_at = CASE WHEN :old THEN CAST(:w AS timestamptz) + interval '3 hours' END "
                                  "WHERE id > :last AND kind IN ('mention', 'comment', 'task', 'task_done') AND title LIKE :who"),
                             {"w": when, "old": when < NOW - timedelta(days=6), "last": last, "who": f"{who[username]['name']} %"})
            await db.commit()
        return result

    def thread(kind: str, item: dict, start: float, *messages: tuple[str, str]) -> None:
        """A comment on one item and the replies to it, each a few hours to two days after the one before."""
        t = start
        first: dict[str, int] = {}
        before: datetime | None = None
        for username, body in messages:
            def say(username=username, body=body):
                async def run(when):
                    c = await telling(username, when, lambda: act(username, "POST", "/comments", json={
                        "entity_type": kind, "entity_id": item["id"], "body": body, "parent_id": first.get("id")}))
                    first.setdefault("id", c["id"])
                    await stamp("comments", c["id"], when)
                return run
            before = on(t, say(), before)
            t = max(t - rng.uniform(0.2, 1.8), t / 2)

    n_tasks = 0

    def task(by: str, title: str, action: str, start: float, due: int | None, *, team: str | None = None, person: dict | None = None,
             kind: str | None = None, item: dict | None = None, details: str | None = None, status: str = "open", done_by: str | None = None) -> None:
        nonlocal n_tasks
        n_tasks += 1
        made = {}

        async def create(when):
            made["id"] = (await telling(by, when, lambda: act(by, "POST", "/tasks", json={
                "title": title, "action": action, "details": details, "entity_type": kind, "entity_id": item["id"] if item else None,
                "assignee_team_id": teams[team] if team else None, "assignee_user_id": person["id"] if person else None,
                "due_date": (TODAY + timedelta(days=due)).isoformat() if due is not None else None})))["id"]
            await stamp("tasks", made["id"], when)
        created = on(start, create)
        if status != "open":
            async def progress(when):
                me = done_by or by
                await telling(me, when, lambda: act(me, "PATCH", f"/tasks/{made['id']}", json={"status": status}))
                async with AsyncSessionLocal() as db:
                    await use_workspace(db, ws_id)
                    await db.execute(text("UPDATE tasks SET updated_at = :w, completed_at = CASE WHEN status = 'done' THEN CAST(:w AS timestamptz) END WHERE id = :i"),
                                     {"w": when, "i": made["id"]})
                    await db.commit()
            on(start * rng.uniform(0.2, 0.7), progress, created)

    try:
        await _story(act, on, thread, task, stamp, who, tag, at, boss, deputy)
        for when, _, fn in sorted(events, key=lambda e: (e[0], e[1])):
            await fn(when)
    finally:
        await _retire(ws_id, [w["id"] for w in who.values() if w["token"]])
    print(f"{len(COLLEAGUES)} colleagues, {len(teams)} teams, {n_tasks} tasks, {len(events)} steps")


async def _retire(ws_id: int, ids: list[int]) -> None:
    """End the sessions the sample people used."""
    async with AsyncSessionLocal() as db:
        await use_workspace(db, ws_id)
        await db.execute(text("DELETE FROM auth_sessions WHERE user_id = ANY(:ids)"), {"ids": ids})
        await db.execute(text("UPDATE users SET session_version = session_version + 1 WHERE id = ANY(:ids)"), {"ids": ids})
        await db.commit()


async def _story(act, on, thread, task, stamp, who, tag, at, boss, deputy) -> None:
    """What the team talks about. Facts (dates, vendors, holders) come from the items themselves."""
    it, buying, people, finance = tag["IT support"], tag["Purchasing"], tag["People & onboarding"], tag["Finance"]
    thiri, kyaw, may, aye, nandar = "thiri.it", "kyaw.assets", "may.records", "aye.finance", "nandar.hr"
    assets = [a for a in (await act(thiri, "GET", "/assets", params={"page_size": 500}))["items"] if a["condition_status"] != "Written-Off"]
    rng.shuffle(assets)
    used: set[int] = set()

    def take(n: int, test) -> list[dict]:
        found = [a for a in assets if a["id"] not in used and test(a)][:n]
        used.update(a["id"] for a in found)
        return found

    def label(a: dict) -> str:
        return f"{a['brand']} {a['model']}"

    def within(value, lo: int, hi: int) -> bool:
        return bool(value) and lo <= (date.fromisoformat(str(value)[:10]) - TODAY).days <= hi

    # ---- assets
    held = lambda a: bool(a.get("employee"))  # noqa: E731
    for i, a in enumerate(take(6, lambda a: a["asset_type"] == "Laptop" and held(a))):
        name, start = a["employee"]["name"], [0.4, 2, 5, 9, 16, 27][i]
        thread("asset", a, start, *[
            ((kyaw, f"{name} says the battery drains in under two hours. {it} can someone check it before the next hand-over?"),
             (thiri, "Battery health is at 61%. I am asking for a replacement."), (may, f"{at(who[thiri])} the part is in stock, it arrives on Friday.")),
            ((thiri, f"The fan is loud and the laptop gets hot. {it} please clean it and check the thermal paste."), (kyaw, "Cleaned today. Temperature is back to normal.")),
            ((may, f"{at(boss)} {name} asked for 16 GB of memory for reporting work. Are you happy for us to order it?"), (aye, "There is room in this quarter's budget."))][i % 3])
        task(kyaw if i % 3 != 2 else may, ["Replace the battery", "Clean the fan and vents", "Order a 16 GB memory module"][i % 3], ["update", "update", "add"][i % 3], start,
             [3, 6, 4, -2, -9, -20][i], team="Purchasing" if i % 3 == 2 else "IT support", kind="asset", item=a,
             details=f"Held by {name}. Agree a time before collecting it.", status=["open", "in_progress", "open", "in_progress", "done", "done"][i], done_by=may if i % 3 == 2 else thiri)
    for i, a in enumerate(take(4, lambda a: within(a.get("warranty_end_date"), 3, 90))):
        thread("asset", a, [1.2, 4, 11, 20][i], (aye, f"The warranty ends on {nice(a['warranty_end_date'])}. {buying} do we extend it with {a.get('supplier') or 'the seller'}?"),
               (may, f"I asked for a quote. {at([boss, deputy][i % 2])} please decide when it comes in."))
        task(aye, "Decide on the warranty extension", "review", [1.2, 4, 11, 20][i], [8, 12, 2, 15][i], person=[boss, deputy][i % 2], kind="asset", item=a,
             details=f"Warranty ends on {nice(a['warranty_end_date'])}.")
    for i, a in enumerate(take(4, lambda a: a["asset_type"] in ("Laptop", "Monitor") and not held(a) and a["condition_status"] == "Operational")):
        thread("asset", a, [0.8, 3, 7, 13][i], (kyaw, f"Wiped, updated and labelled. {people} it is ready for the next new starter."), (nandar, "Thank you, I have someone joining next week."))
        task(nandar, "Prepare for a new starter", "update", [0.7, 2.8, 6.5, 12][i], [4, 7, 10, -3][i], team="IT support", kind="asset", item=a,
             details="Create the account, install Microsoft 365 and add the charger and bag.", status=["open", "in_progress", "open", "done"][i], done_by=kyaw)
    for i, a in enumerate(take(3, lambda a: a["asset_type"] == "Phone" and held(a))):
        thread("asset", a, [2.4, 8, 18][i], (thiri, f"{a['employee']['name']} reports a cracked screen. {it} is this one covered by the warranty?"),
               (kyaw, "Accidental damage is not covered. I will get a price from the service centre."))
        task(thiri, "Get a price for the screen repair", "add", [2.4, 8, 18][i], [2, 5, -6][i], person=who[kyaw], kind="asset", item=a, status=["open", "in_progress", "done"][i], done_by=kyaw)
    for i, a in enumerate(take(3, lambda a: a["asset_type"] in ("Printer", "Network", "UPS"))):
        thread("asset", a, [3.3, 10, 22][i], ("it.helpdesk", f"Yearly service is due. {it} please book it and log it under Maintenance."), (thiri, "Booked for next week."))
        task("it.helpdesk", "Book the yearly service", "add", [3.3, 10, 22][i], [6, 9, -4][i], team="IT support", kind="asset", item=a, status=["open", "in_progress", "done"][i], done_by=thiri)
    for i, a in enumerate(take(3, lambda a: a["asset_type"] in ("Laptop", "Tablet", "Monitor"))):
        task("it.helpdesk", "Check the serial number on the label", "review", [1.6, 5, 15][i], [9, 11, -1][i], person=[who[kyaw], deputy, who[thiri]][i], kind="asset", item=a)

    # ---- people
    staff = await act(nandar, "GET", "/employees")
    active = [e for e in staff if e.get("active")]
    newest = sorted(active, key=lambda e: str(e.get("join_date") or ""), reverse=True)[:4]
    for i, e in enumerate(newest):
        thread("employee", e, [0.6, 2.6, 6, 14][i], (nandar, f"{e['name']} is in {e.get('department') or 'the office'}. {it} please check they have a laptop, a phone and a Microsoft 365 licence."),
               (thiri, "Laptop and licence are done. The phone is on its way."))
        task(nandar, "Finish the onboarding kit", "add", [0.6, 2.6, 6, 14][i], [3, 5, 1, -5][i], team="IT support", kind="employee", item=e,
             details="Laptop, phone, access card and Microsoft 365 licence.", status=["open", "in_progress", "in_progress", "done"][i], done_by=thiri)
    for i, e in enumerate(rng.sample([e for e in active if e not in newest], 4)):
        task(nandar, ["Confirm the phone number and business unit", "Collect the signed hand-over form"][i % 2], ["update", "add"][i % 2], [1.4, 4.5, 9, 19][i], [7, 14, 10, -8][i],
             team="People & onboarding" if i % 2 == 0 else None, person=who[thiri] if i % 2 else None, kind="employee", item=e, status="done" if i == 3 else "open", done_by=thiri)

    # ---- records: use whatever types the workspace has
    types = {t["slug"]: t for t in await act(may, "GET", "/record-types")}

    async def records(slug: str) -> list[dict]:
        rows, page = [], 1
        while slug in types and page < 20:
            r = await act(may, "GET", f"/records/by-type/{types[slug]['id']}", params={"page_size": 100, "page": page, "status": "active"})
            rows += r["items"]
            if page >= r["total_pages"]:
                break
            page += 1
        return rows

    subs, domains, licences = await records("subscription"), await records("domain"), await records("license")

    def due(r: dict):
        return r.get("reminder_date")
    soon = sorted([r for r in subs if within(due(r), 0, 120)], key=lambda r: str(due(r)))[:6]
    for i, r in enumerate(soon):
        when = nice(due(r))
        thread("record", r, [0.3, 1.5, 3.5, 7, 12, 24][i], *[
            ((aye, f"This renews on {when}. {finance} is it in the budget?"), (may, f"Yes. {at(boss)} please confirm that we keep the same plan.")),
            ((may, f"{it} how many seats do we really use? It renews on {when} and I would like to drop the spare ones."), (thiri, "Four people have not signed in this quarter. I will ask them.")),
            ((aye, f"{at(deputy)} the card on this account expires before the renewal on {when}. Can you add the new one?"),)][i % 3])
        task([aye, may, aye][i % 3], ["Confirm the plan before it renews", "Count the seats in use", "Update the payment card"][i % 3], ["review", "review", "update"][i % 3], [0.3, 1.5, 3.5, 7, 12, 24][i],
             max(1, (date.fromisoformat(str(due(r))[:10]) - TODAY).days - 5), person=[boss, None, deputy][i % 3], team=None if i % 3 != 1 else "IT support", kind="record", item=r, details=f"Renews on {when}.")
    for i, r in enumerate(sorted([r for r in domains if within(due(r), 0, 366)], key=lambda r: str(due(r)))[:3]):
        thread("record", r, [2.2, 9.5, 21][i], (may, f"The domain expires on {nice(due(r))}. {it} is it still used for email?"), (kyaw, "Yes, the mail records still point to Microsoft 365. Please keep it."))
        task(may, "Turn on automatic renewal", "update", [2.2, 9.5, 21][i], [5, 12, -10][i], person=who[aye], kind="record", item=r, status=["open", "open", "done"][i], done_by=aye)
    for i, r in enumerate(rng.sample(licences, min(4, len(licences)))):
        thread("record", r, [1.1, 5.5, 10.5, 17][i], (thiri, f"{buying} this person moved team. Can the seat go to someone on the waiting list?"), (may, "Moved to the next person. The seat history shows both."))
        if i < 2:
            task(thiri, "Reassign the licence seat", "update", [1.1, 5.5][i], [4, 6][i], team="Purchasing", kind="record", item=r, status=["open", "in_progress"][i], done_by=may)

    # ---- a batch of licences added together, one per person without a seat
    lic = types.get("license")
    if lic and licences and lic.get("bulk_add"):  # only where the workspace switched bulk add on
        full = await act(may, "GET", f"/record-types/{lic['id']}")
        fields = {f["slug"]: f for f in full["fields"]}
        holders = {str(v) for r in licences for v in r["values"].values()}
        waiting = [e for e in active if e["name"] not in holders and e.get("email")][:12]
        plans = [o["value"] if isinstance(o, dict) else o for o in fields.get("license_plan", {}).get("options") or []]
        plan = "Microsoft 365 Business Basic" if "Microsoft 365 Business Basic" in plans else (plans or ["Microsoft 365"])[0]
        cycles = [o["value"] if isinstance(o, dict) else o for o in fields.get("billing_cycle", {}).get("options") or []]
        shared = {"license_plan": plan, "billing_cycle": "Yearly" if "Yearly" in cycles or not cycles else cycles[0], "cost": 72, "currency": "USD",
                  "purchase_date": (TODAY - timedelta(days=2)).isoformat(), "expiry_date": (TODAY + timedelta(days=363)).isoformat(), "auto_renewal": True,
                  "notes": "Bought together for people who did not have a seat yet."}
        for slug, f in fields.items():  # required fields this script does not know
            if f.get("required") and slug not in shared and slug not in ("email_address", "business_unit") and f["field_type"] not in ("employee", "email"):
                opts = [o["value"] if isinstance(o, dict) else o for o in f.get("options") or []]
                shared[slug] = opts[0] if opts else shared["expiry_date"] if f["field_type"] == "date" else 1 if f["field_type"] in ("integer", "number", "currency") else plan
        if waiting:
            async def batch(when):
                r = await act(may, "POST", f"/records/by-type/{lic['id']}/bulk", json={
                    "base_name": plan, "values": [{"field_id": fields[k]["id"], "value": v} for k, v in shared.items() if k in fields],
                    "rows": [{"employee_id": e["id"], "name": f"{plan} - {e['name']}", "values": [{"field_id": fields[k]["id"], "value": v} for k, v in
                              {"email_address": e["email"], "business_unit": (e.get("business_units") or [None])[0]}.items() if k in fields and v]} for e in waiting]})
                print(f"{r['created']} licences added together")
            on(2, batch)

    # ---- tasks about nothing in particular
    task(may, "Prepare next quarter's hardware budget", "add", 3, 18, team="Finance", details="Use the replacement planning report.")
    task(aye, "Review licence costs per business unit", "review", 1.9, 6, person=boss, details="The licence cost allocation report has the numbers.")
    task(thiri, "Agree the date for the yearly stock count", "review", 4.2, 9, person=deputy)
    task(nandar, "Write the leaver checklist", "add", 12, -2, person=who[thiri], status="done", done_by=thiri)
    task("it.helpdesk", "Share the store room key list", "add", 25, -15, team="IT support", status="done", done_by=kyaw)

    await _documents(act, on, thread, task, stamp, assets, active, subs, domains, who, tag, at, boss)


async def _documents(act, on, thread, task, stamp, assets, active, subs, domains, who, tag, at, boss) -> None:
    files = 0

    def upload(by: str, days: float, title: str, category: str, rows, paragraphs=(), *, links=(), tags=(), ref=None, expiry=None, description=None, trash=False, talk=None):
        nonlocal files
        files += 1

        async def run(when):
            data = pdf(title, [(k, v) for k, v in rows if v], list(paragraphs))
            form = {"category": category, "title": title, "tags": json.dumps(list(tags)), "links": json.dumps([{"entity_type": k, "entity_id": i} for k, i in links])}
            form |= {k: v for k, v in {"reference_number": ref, "expiry_date": expiry, "description": description}.items() if v}
            name = "".join(c if c.isalnum() else "-" for c in title.lower()).strip("-")
            d = await act(by, "POST", "/documents", files={"file": (f"{name}.pdf", data, "application/pdf")}, data=form)
            await stamp("documents", d["id"], when)
            if trash:
                await act("thiri.it", "DELETE", f"/documents/{d['id']}")
            elif talk:
                await talk(d)
        on(days, run)

    bought = [a for a in assets if a.get("supplier") and a.get("purchase_cost") and a.get("serial_number")]
    device = lambda a: f"{a['brand']} {a['model']}"  # noqa: E731
    for i, a in enumerate(bought[:14]):
        same = [b for b in bought[14:] if b["supplier"] == a["supplier"] and b["currency"] == a["currency"]][:i % 3]
        ref = f"INV-{str(a['purchase_date'])[:4]}-{rng.randint(1000, 9999)}"
        upload(["may.records", "aye.finance"][i % 2], 2 + i * 5.5, f"Invoice {ref} {a['supplier']}", "Invoice",
               [("Seller", a["supplier"]), ("Invoice number", ref), ("Date", nice(a["purchase_date"])),
                *[(device(x), f"Serial {x['serial_number']}: {money(x['purchase_cost'], x['currency'])}") for x in [a, *same]],
                ("Total", money(sum(float(x["purchase_cost"]) for x in [a, *same]), a["currency"]))],
               links=[("asset", x["id"]) for x in [a, *same]], tags=["hardware", str(a["purchase_date"])[:4]], ref=ref, description=f"Purchase from {a['supplier']}")
    covered = [a for a in assets if a.get("warranty_end_date") and date.fromisoformat(str(a["warranty_end_date"])[:10]) > TODAY]
    for i, a in enumerate(sorted(covered, key=lambda a: str(a["warranty_end_date"]))[:9]):
        upload("kyaw.assets", 4 + i * 8, f"Warranty card {device(a)} {a['serial_number']}", "Warranty",
               [("Device", device(a)), ("Serial number", a["serial_number"]), ("Bought", nice(a["purchase_date"])), ("Covered until", nice(a["warranty_end_date"])), ("Seller", a.get("supplier"))],
               ["Covers faults in parts and workmanship. Accidental damage is not included."], links=[("asset", a["id"])], tags=["warranty"], expiry=str(a["warranty_end_date"])[:10])
    repairs = [r for r in (await act("thiri.it", "GET", "/assets/repairs", params={"page_size": 60}))["items"] if r["status"] == "Complete"][:8]
    by_id = {a["id"]: a for a in assets}
    for i, r in enumerate(repairs):
        a = by_id.get(r["asset_id"])
        if a:
            upload("thiri.it", 3 + i * 6, f"Repair report {device(a)} {a['serial_number']}", "Repair Record",
                   [("Device", device(a)), ("Serial number", a["serial_number"]), ("Repair shop", r.get("vendor")), ("Date", nice(r["repair_date"])), ("Problem", r["issue"]),
                    ("Cost", money(r.get("cost"), r.get("currency") or "MMK")), ("Warranty on the repair", r.get("warranty"))], links=[("asset", a["id"])], tags=["repair"])
    for i, r in enumerate(subs[:6]):
        until = str(r["reminder_date"])[:10] if r.get("reminder_date") else None
        soon = until and date.fromisoformat(until) >= TODAY
        upload("may.records", 5 + i * 11, f"Agreement {r['name']}", "Contract", [("Service", r["name"]), ("Current term ends", nice(until) if until else None)],
               ["Order form and terms of service for the current term. Notice to cancel must be given before the term ends."],
               links=[("record", r["id"])], tags=["software", "agreement"], ref=f"AGR-{TODAY.year}-{110 + i}", expiry=until if soon else None)
    for i, r in enumerate(domains[:4]):
        upload("may.records", 9 + i * 13, f"Domain registration {r['name']}", "License", [("Domain", r["name"]), ("Paid until", nice(r["reminder_date"]) if r.get("reminder_date") else None)],
               links=[("record", r["id"])], tags=["domain"])
    for i, a in enumerate([a for a in assets if a.get("employee")][:8]):
        e = a["employee"]
        upload("nandar.hr", 1.5 + i * 7, f"Hand-over form {e['name']}", "Other", [("Employee", e["name"]), ("Device", device(a)), ("Serial number", a["serial_number"]), ("Received on", nice(a["assigned_from"]) if a.get("assigned_from") else None)],
               ["I have received the device above in working order and will return it when I leave the company or when IT asks for it."],
               links=[("employee", e["id"]), ("asset", a["id"])], tags=["hand-over"])

    async def ask_policy(d):
        c = await act("aye.finance", "POST", "/comments", json={"entity_type": "document", "entity_id": d["id"],
                      "body": f"{at(boss)} this is the new version. Please read section 2 before we send it to everyone."})
        await act("aye.finance", "POST", "/tasks", json={"title": "Approve the new policy", "action": "review", "entity_type": "document", "entity_id": d["id"],
                  "assignee_user_id": boss["id"], "due_date": (TODAY + timedelta(days=5)).isoformat()})
        return c
    policies = [("IT acceptable use policy", ["1. Company devices are for work. Reasonable personal use is fine.", "2. Report a lost or stolen device to IT support the same day.", "3. Do not share passwords or access cards."], ask_policy),
                ("Borrowing equipment: the rules", ["1. Ask IT support to log every loan before you take an item.", "2. Return it by the agreed date, or ask for more time."], None),
                ("Software purchase procedure", ["1. Check whether we already have a licence.", "2. Purchasing asks for a quote.", "3. Finance approves the cost before the order."], None)]
    for i, (title, lines, talk) in enumerate(policies):
        upload("nandar.hr", [0.9, 30, 55][i], title, "Policy", [("Version", f"{TODAY.year}.{3 - i}"), ("Applies to", "All staff")], lines, tags=["policy"], expiry=(TODAY + timedelta(days=[365, 200, 45][i])).isoformat(), talk=talk)
    for i in range(3):
        upload("aye.finance", 8 + i * 30, f"Quarterly stock count {3 - i}", "Report", [("Devices counted", str(len(assets) - i * 6)), ("Not found", str(i))], ["Counted by IT support with the QR labels."], tags=["stock count"])
    for i, a in enumerate(bought[14:17]):
        upload("may.records", 6 + i * 4, f"Invoice copy {device(a)} (uploaded twice)", "Invoice", [("Device", device(a)), ("Serial number", a["serial_number"])], links=[("asset", a["id"])], trash=True)
    print(f"{files} documents")
