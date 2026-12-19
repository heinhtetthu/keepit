"""Fill an empty workspace with realistic sample data for testing.

Everything goes through the real API in-process (same validation, history and
audit trail as the app), acting as a sample "IT Helpdesk" user that is made a
regular Assets editor afterwards. Names, emails and serials are made up; emails
use example.com so nothing can reach a real inbox.

Run inside the backend container, on a workspace whose data was cleared first:
    python -m app.sample_data
"""
import asyncio
import random
import secrets
import string
from datetime import date, timedelta

import httpx
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.db.session import AsyncSessionLocal
from app.main import app
from app.core.security import hash_password
from app.models.settings import SystemSetting
from app.models.user import Role, User
from app.services.auth import start_session
from app.services.clock import today as local_today

rng = random.Random(20261218)
TODAY = local_today()


def ago(days: int) -> str:
    return (TODAY - timedelta(days=days)).isoformat()


def ahead(days: int) -> str:
    return (TODAY + timedelta(days=days)).isoformat()


# ---------------------------------------------------------------- people
MM_MALE = ["Aung", "Kyaw", "Min", "Htet", "Zaw", "Thu", "Hein", "Myo", "Win", "Naing", "Soe", "Thant", "Phyo", "Ye", "Khant", "Wai", "Yan", "Pyae", "Sithu", "Thura"]
MM_FEMALE = ["May", "Thandar", "Su", "Hnin", "Ei", "Phyu", "Zun", "Nandar", "Khin", "Wint", "Thiri", "Yamin", "Shwe", "Hla", "Cho", "Nwe", "Moe", "Thet", "Yoon", "Lwin"]
INTL_FIRST = [("Oliver", "Male"), ("Amelia", "Female"), ("James", "Male"), ("Sophie", "Female"), ("Daniel", "Male"), ("Chloe", "Female"),
              ("Lucas", "Male"), ("Grace", "Female"), ("Henry", "Male"), ("Isla", "Female"), ("Arjun", "Male"), ("Priya", "Female")]
INTL_LAST = ["Lawson", "Carter", "Hughes", "Bennett", "Reid", "Foster", "Hayes", "Morgan", "Sharma", "Patel", "Wells", "Turner"]
DEPARTMENTS = ["Accounts", "Administration", "CRM", "Entomology", "Human Resources", "IT & Digital", "Logistics", "M & E",
               "Management", "Operations", "Quality Assurance", "Sales Surveyor", "Field Services", "Training"]
BUSINESS_UNITS = ["Northwind", "Harbor", "Summit", "Lotus Offices", "FieldPro"]
REGIONS = ["Yangon", "Mandalay", "Naypyitaw", "Bagan", "Ngwe Saung", "Chaung Thar", "Ngapali", "Inle", "Taunggyi", "Mawlamyaing", "Kolkata - India"]
TITLES = {
    "Accounts": ["Accountant", "Senior Accountant (Billing)", "Accounts Assistant"], "Administration": ["Administration Officer", "Senior Administration Officer", "Receptionist"],
    "CRM": ["CRM Executive", "Customer Care Officer"], "Entomology": ["Entomologist", "Field Entomologist"], "Human Resources": ["HR Coordinator", "HR Executive", "Head of Group HR"],
    "IT & Digital": ["IT Support Engineer", "System Administrator", "Digital Marketing Executive"], "Logistics": ["Logistics Coordinator", "Driver", "Store Keeper"],
    "M & E": ["M & E Officer", "Data Analyst"], "Management": ["General Manager", "Operations Director", "Country Manager"], "Operations": ["Operations Executive", "Scheduling Assistant", "Supervisor"],
    "Quality Assurance": ["QA Officer", "QA Inspector"], "Sales Surveyor": ["Sales Surveyor", "Senior Sales Surveyor"], "Field Services": ["Technician", "Senior Technician", "Team Leader"],
    "Training": ["Trainer", "Training Coordinator"],
}


def person_names(n: int) -> list[tuple[str, str]]:
    seen: set[str] = set()
    out: list[tuple[str, str]] = []
    while len(out) < n:
        if rng.random() < 0.12:
            first, gender = rng.choice(INTL_FIRST)
            name = f"{first} {rng.choice(INTL_LAST)}"
        else:
            gender = rng.choice(["Male", "Female"])
            pool = MM_MALE if gender == "Male" else MM_FEMALE
            name = " ".join(rng.sample(pool, rng.choice([2, 3, 3])))
        if name not in seen:
            seen.add(name)
            out.append((name, gender))
    return out


# ---------------------------------------------------------------- assets
LISTS = {
    "asset_type": ["Laptop", "PC", "Monitor", "Mobile", "Tablet", "Keyboard", "Mouse", "Power Adapter", "UPS", "Camera", "Speaker", "Peripheral Device"],
    "brand": ["Dell", "HP", "Lenovo", "Asus", "Acer", "Apple", "MSI", "Samsung", "Redmi", "Vivo", "Huawei", "Logitech", "Fantech", "UGREEN", "APC", "Canon", "Sandisk", "No Brand"],
    "location": ["IT Filing Cabinet", "IT Store Room", "Yangon Head Office", "Mandalay Base", "Ngwe Saung Base", "Chaung Thar Base", "Nay Pyi Taw Base", "Written Off"],
    "region": REGIONS,
}
VENDORS = [("Smart Computer Technology", ["seller"]), ("Technoland", ["seller", "distributor"]), ("Golden Byte Computers", ["seller"]),
           ("Mobile Plaza", ["seller"]), ("Yangon Mobile Store", ["seller", "repair_shop"]), ("M89 Extreme", ["repair_shop"]),
           ("FixPoint Services", ["repair_shop"]), ("RH & RV Mobile", ["repair_shop"]), ("Dell Service Center", ["service_center", "manufacturer"]),
           ("Lenovo Care", ["service_center"]), ("Cloud 9 Distribution", ["distributor"])]
SPEC_VALUES = {
    "cpu": ["Intel Core i5 - 8th Gen", "Intel Core i5 - 10th Gen", "Intel Core i5 - 11th Gen", "Intel Core i5 - 12th Gen", "Intel Core i5 - 13th Gen",
            "Intel Core i7 - 12th Gen", "Intel Core i7 - 13th Gen", "Intel Core Ultra 5 125U", "Intel Core Ultra 7 155U", "AMD Ryzen 5 7530U",
            "AMD Ryzen 7 7730U", "Apple M2", "Apple M3", "Apple M4", "MediaTek Helio G85", "Snapdragon 685", "MediaTek Dimensity 7050"],
    "gpu": ["Intel UHD Graphics", "Intel Iris Xe Graphics", "Intel Arc Graphics", "AMD Radeon Graphics", "NVIDIA RTX 3050 4GB", "NVIDIA RTX 4050 6GB", "Apple 10-core GPU", "Mali-G52"],
    "ram": ["3GB", "4GB", "6GB", "8GB", "12GB", "16GB", "24GB", "32GB"],
    "storage": ["32GB", "64GB", "128GB", "256GB", "256GB SSD", "512GB SSD", "1TB SSD"],
    "screenSize": ['6.5"', '6.7"', '11"', '13.3"', '14"', '15.6"', '16"', '22"', '24"', '27"'],
    "os": ["Windows 11 Pro", "Windows 11 Home", "Windows 10 Pro", "macOS", "Android", "Other"],
    "resolution": ["1920 x 1080", "2560 x 1440", "3840 x 2160"],
    "capacity": ["650VA", "1000VA", "1500VA"],
}
TEMPLATES = {
    "Laptop": ["cpu", "gpu", "ram", "storage", "screenSize"], "PC": ["cpu", "gpu", "ram", "storage"], "Mobile": ["cpu", "ram", "storage", "screenSize"],
    "Tablet": ["ram", "storage", "screenSize"], "Monitor": ["screenSize", "resolution"], "UPS": ["capacity"],
    "Keyboard": [], "Mouse": [], "Power Adapter": [], "Camera": [], "Speaker": [], "Peripheral Device": [],
}
SERIALS = {"Mouse": "{MSE}-{YY}-{SEQ:4}", "Keyboard": "{KBD}-{YY}-{SEQ:4}", "Power Adapter": "{ADT}-{YY}-{SEQ:4}", "UPS": "{UPS}-{SEQ:3}"}
MODELS = {
    "Laptop": [("Dell", "Latitude 3520", 1300), ("Dell", "Latitude 3540", 1450), ("Dell", "Latitude 5440", 1900), ("Dell", "Vostro 3530", 1100), ("HP", "ProBook 450 G10", 1350),
               ("HP", "EliteBook 840 G10", 2100), ("Lenovo", "ThinkPad E14 Gen 5", 1250), ("Lenovo", "IdeaPad Slim 5", 1000), ("Asus", "Vivobook 16X", 950),
               ("Acer", "Aspire 5", 850), ("MSI", "Modern 15 B13M", 900), ("Apple", "MacBook Air 13 (M3)", 1700)],
    "PC": [("Dell", "OptiPlex 7010", 1100), ("HP", "ProDesk 400 G9", 950), ("Lenovo", "ThinkCentre M70s", 1000)],
    "Monitor": [("Dell", "P2422H", 260), ("Dell", "SE2422H", 160), ("HP", "M24f", 170), ("Samsung", "S27C330", 210), ("Lenovo", "ThinkVision E24", 190)],
    "Mobile": [("Samsung", "Galaxy A15", 220), ("Samsung", "Galaxy A04e", 120), ("Redmi", "Note 12", 210), ("Redmi", "Note 13", 230), ("Vivo", "Y17s", 150), ("Huawei", "nova Y72", 190)],
    "Tablet": [("Samsung", "Galaxy Tab A9", 210), ("Apple", "iPad 10th Gen", 480), ("Lenovo", "Tab M10", 170)],
    "Keyboard": [("Logitech", "K120", 15), ("Fantech", "K511", 18), ("Dell", "KB216", 17)],
    "Mouse": [("Logitech", "B100", 8), ("Logitech", "M185", 14), ("Fantech", "W188", 9), ("Dell", "MS116", 8)],
    "Power Adapter": [("Dell", "65W USB-C", 45), ("HP", "65W Smart", 40), ("UGREEN", "100W GaN", 55), ("Lenovo", "65W Round Tip", 35)],
    "UPS": [("APC", "Back-UPS 650", 95), ("APC", "Back-UPS 1100", 160)],
    "Camera": [("Canon", "EOS 2000D", 520), ("Logitech", "C920 Webcam", 70)],
    "Speaker": [("Logitech", "Z120", 20), ("No Brand", "Conference Speaker", 60)],
    "Peripheral Device": [("UGREEN", "USB-C Hub 7-in-1", 35), ("Sandisk", "USB Stick 128GB", 14), ("No Brand", "HDMI Cable 2m", 6)],
}
TYPE_COUNTS = {"Laptop": 150, "PC": 20, "Monitor": 45, "Mobile": 55, "Tablet": 15, "Keyboard": 25, "Mouse": 35, "Power Adapter": 25,
               "UPS": 8, "Camera": 6, "Speaker": 6, "Peripheral Device": 15}
SPEC_BY_MODEL = {"MacBook": {"cpu": "Apple M3", "gpu": "Apple 10-core GPU", "ram": "16GB", "storage": "512GB SSD", "screenSize": '13.3"', "os": "macOS"}}
ISSUES = [("Battery replaced", 120000, 260000), ("Screen replacement", 180000, 420000), ("Keyboard replaced", 70000, 150000), ("Charging port repair", 40000, 90000),
          ("Hinge repair", 45000, 90000), ("SSD replacement + data recovery", 150000, 300000), ("Motherboard service", 200000, 500000),
          ("Fan cleaning and thermal paste", 25000, 50000), ("Touchpad not responding", 50000, 120000), ("Water damage check", 60000, 200000)]
COMPONENTS = ["RAM", "Keyboard", "Charging Port", "Ports", "Speaker", "Camera", "TouchPad", "Screen", "Battery", "Hard Drive", "CPU", "GPU"]
TASKS = ["Windows/macOS Updates", "Anti-Virus Scan", "Junk/Temp File Cleanup", "Driver Updates", "Data Backup", "Hard Drive Health Check"]
SMALL_ITEMS = ["HDMI Cable", "USB-C Adapter", "Presentation Clicker", "Extension Cord", "Portable Projector", "Pocket Wi-Fi", "Headset", "USB Stick 64GB"]


def serial(brand: str) -> str:
    if brand == "Dell":
        return "".join(rng.choices(string.ascii_uppercase + string.digits, k=7))
    if brand in ("Samsung", "Redmi", "Vivo", "Huawei"):
        return "".join(rng.choices(string.digits, k=15))  # IMEI-like
    return "".join(rng.choices(string.ascii_uppercase + string.digits, k=rng.choice([10, 12])))


def specs_for(asset_type: str, model: str) -> dict:
    keys = TEMPLATES.get(asset_type, [])
    for marker, fixed in SPEC_BY_MODEL.items():
        if marker in model:
            return {k: fixed[k] for k in keys if k in fixed}
    out = {}
    for k in keys:
        pool = SPEC_VALUES[k]
        if k == "cpu":
            pool = [v for v in pool if (("Apple" in v) == ("Apple" in model)) and (("Snapdragon" in v or "MediaTek" in v) == (asset_type == "Mobile"))] or pool
        if k == "screenSize":
            pool = {"Mobile": ['6.5"', '6.7"'], "Tablet": ['11"'], "Monitor": ['22"', '24"', '27"']}.get(asset_type, ['14"', '15.6"', '16"'])
        if k == "gpu" and asset_type == "Mobile":
            pool = ["Mali-G52"]
        if k == "ram" and asset_type in ("Laptop", "PC"):
            pool = ["8GB", "16GB", "16GB", "32GB"]
        if k == "storage" and asset_type in ("Laptop", "PC"):
            pool = ["256GB SSD", "512GB SSD", "512GB SSD", "1TB SSD"]
        if rng.random() < 0.95:
            out[k] = rng.choice(pool)
    return out


# ---------------------------------------------------------------- records
SUBSCRIPTIONS = [("Microsoft 365 Business", "Microsoft", "Software"), ("Zoom Pro", "Zoom", "Video Conferencing SaaS"), ("Canva Teams", "Canva", "Creative Platform"),
                 ("ChatGPT Team", "OpenAI", "Artificial Intelligence (AI)/ LLM"), ("Claude Team", "Anthropic", "Artificial Intelligence (AI)/ LLM"),
                 ("Adobe Creative Cloud", "Adobe", "Creative Platform"), ("Google Workspace", "Google", "Software"), ("Slack Pro", "Slack", "Software"),
                 ("Dropbox Business", "Dropbox", "Software"), ("Notion Plus", "Notion", "Software"), ("1Password Business", "1Password", "Software"),
                 ("Figma Professional", "Figma", "Creative Platform"), ("Grammarly Business", "Grammarly", "Software"), ("Miro Starter", "Miro", "Software"),
                 ("Jira Software", "Atlassian", "Software"), ("Cloudflare Pro", "Cloudflare", "Other"), ("GitHub Team", "GitHub", "Software"),
                 ("Mailchimp Standard", "Intuit", "Other"), ("QuickBooks Online", "Intuit", "Software"), ("Loom Business", "Loom", "Video Conferencing SaaS")]
DOMAIN_WORDS = ["northwind", "harborgroup", "summitpest", "lotusoffices", "fieldpro", "keepclean", "safehome", "greenleaf", "bluewave", "goldenland"]
TLDS = [".com", ".com.mm", ".net", ".org", ".asia", ".co"]


async def main(workspace_id: int | None = None, email_domain: str = "example.com") -> None:
    async with AsyncSessionLocal() as db:
        from app.db.session import use_workspace
        from app.models.workspace import DEMO_WORKSPACE_ID
        await use_workspace(db, workspace_id or DEMO_WORKSPACE_ID)  # the demo workspace unless told otherwise
        if (await db.execute(select(User).where(User.username == "it.helpdesk"))).scalar_one_or_none():
            raise SystemExit("Sample data is already there (user it.helpdesk exists).")
        seeder = User(email="it.helpdesk@example.com", username="it.helpdesk", name="IT Helpdesk", is_active=True, is_superuser=True,
                      hashed_password=hash_password(secrets.token_urlsafe(32)))
        db.add(seeder)
        await db.flush()
        tokens = await start_session(db, seeder, method="sample-data")
        currency = (await db.execute(select(SystemSetting.value).where(SystemSetting.key == "default_currency"))).scalar_one_or_none()
        await db.commit()
        seeder_id = seeder.id
    local = (currency or "MMK").upper()
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://keepit/api/v1", headers=headers, timeout=60) as c:
        async def call(method: str, url: str, **kw):
            r = await c.request(method, url, **kw)
            if r.status_code >= 400:
                raise RuntimeError(f"{method} {url} -> {r.status_code}: {r.text[:300]}")
            return r.json() if r.content else None

        # Org structure and people
        for d in DEPARTMENTS:
            await call("POST", "/departments", json={"name": d})
        for b in BUSINESS_UNITS:
            await call("POST", "/business-units", json={"name": b})
        employees = []
        for i, (name, gender) in enumerate(person_names(240)):
            dept = rng.choice(DEPARTMENTS)
            joined = TODAY - timedelta(days=rng.randint(30, 3200))
            left = rng.random() < 0.16
            first = name.split()[0].lower()
            region = rng.choice(REGIONS)
            body = {"name": name, "email": f"{name.lower().replace(' ', '.')}@example.com", "username": f"{first}{i}",
                    "business_units": rng.sample(BUSINESS_UNITS, 2 if rng.random() < 0.15 else 1), "regions": [region],
                    "title": rng.choice(TITLES[dept]), "department": dept, "gender": gender, "country": "India" if "Kolkata" in region else "Myanmar",
                    "phone": f"+95 9 {rng.randint(100, 999)} {rng.randint(100, 999)} {rng.randint(100, 999)}", "join_date": joined.isoformat(),
                    "active": not left, "resignation_date": (joined + timedelta(days=rng.randint(60, max(61, (TODAY - joined).days)))).isoformat() if left else None}
            if body["resignation_date"] and body["resignation_date"] > TODAY.isoformat():
                body["resignation_date"] = ago(5)
            employees.append(await call("POST", "/employees", json=body))
        active = [e for e in employees if e["active"]]
        print(f"{len(employees)} employees")

        # Lists, templates and auto numbers
        for kind, names in LISTS.items():
            await call("POST", f"/reference/{kind}/bulk", json={"names": names})
        for name, roles in VENDORS:
            await call("POST", "/reference/vendor", json={"name": name, "meta": {"roles": roles}})
        for key, names in SPEC_VALUES.items():
            await call("POST", f"/reference/spec:{key}/bulk", json={"names": names})
        for t, attrs in TEMPLATES.items():
            await call("PUT", f"/assets/templates/{t}", json={"attributes": attrs})
        for t, fmt in SERIALS.items():
            await call("PUT", f"/assets/serial-settings/{t}", json={"enabled": True, "format": fmt, "next_number": 1})
        sellers = [v for v, r in VENDORS if "seller" in r or "distributor" in r]
        shops = [v for v, r in VENDORS if "repair_shop" in r or "service_center" in r]

        # Assets, with past holders and current assignment
        assets = []
        for asset_type, count in TYPE_COUNTS.items():
            for _ in range(count):
                brand, model, usd = rng.choice(MODELS[asset_type])
                bought = TODAY - timedelta(days=rng.randint(20, 2200))
                body = {"asset_type": asset_type, "brand": brand, "model": model, "specs": specs_for(asset_type, model),
                        "purchase_date": bought.isoformat(), "supplier": rng.choice(sellers),
                        "purchase_cost": round(usd * rng.uniform(0.9, 1.1), 2), "currency": "USD",
                        "warranty_end_date": (bought + timedelta(days=rng.choice([365, 730, 1095]))).isoformat() if asset_type in ("Laptop", "PC", "Monitor", "Mobile", "Tablet", "UPS") else None}
                if asset_type in SERIALS:
                    body["serial_number"] = (await call("POST", f"/assets/serial-settings/{asset_type}/generate"))["serial"]
                else:
                    body["serial_number"] = serial(brand)
                if rng.random() < 0.08:
                    body["notes"] = rng.choice(["Spare unit", "Came with a carry bag", "Screen protector applied", "Bought for the new office"])
                holder = rng.random() < (0.7 if asset_type in ("Laptop", "Mobile", "PC", "Monitor", "Tablet") else 0.35)
                if holder and active:
                    e = rng.choice(active)
                    body["employee_id"] = e["id"]
                    body["assigned_from"] = max(bought, TODAY - timedelta(days=rng.randint(5, 700))).isoformat()
                else:
                    body["location"] = rng.choice(LISTS["location"][:-1])
                a = await call("POST", "/assets", json=body)
                a["_bought"] = bought
                assets.append(a)
        print(f"{len(assets)} assets")

        # Earlier holders for some assigned assets
        history = []
        for a in rng.sample(assets, 120):
            start = a["_bought"] + timedelta(days=rng.randint(1, 30))
            end_limit = date.fromisoformat(a["assigned_from"]) if a.get("assigned_from") else TODAY - timedelta(days=3)
            if (end_limit - start).days < 40:
                continue
            e = rng.choice(employees)
            end = start + timedelta(days=rng.randint(30, (end_limit - start).days - 1))
            history.append({"asset_id": a["id"], "employee_id": e["id"], "assigned_from": start.isoformat(), "assigned_to": end.isoformat(),
                            "remark": rng.choice([None, "Returned on resignation", "Upgraded to a newer laptop", "Handed over to replacement"])})
        if history:
            await call("POST", "/assets/assignment-history/import", json=history)

        # Repairs (some still open), maintenance checks, retirements
        repairable = [a for a in assets if a["asset_type"] in ("Laptop", "Mobile", "PC", "Tablet", "Monitor")]
        open_repairs = []
        for a in rng.sample(repairable, 110):
            issue, lo, hi = rng.choice(ISSUES)
            days_ago = rng.randint(1, 600)
            done = days_ago > 14 or rng.random() < 0.5
            r = await call("POST", f"/assets/{a['id']}/repairs", json={
                "repair_date": ago(days_ago), "issue": issue, "status": "Complete" if done else "In Progress",
                "cost": rng.randrange(lo, hi, 5000) if rng.random() < 0.9 else None, "currency": local, "vendor": rng.choice(shops),
                "warranty": rng.choice([None, "1 month", "3 months", "6 months"]), "notes": rng.choice([None, None, "Customer data backed up first", "Used original parts"])})
            if not done:
                open_repairs.append((a, r))
        for a in rng.sample([x for x in assets if x["asset_type"] in ("Laptop", "PC")], 90):
            comps = [{"component": c, "status": rng.choices(["Good", "Fair", "Poor"], [85, 12, 3])[0]} for c in COMPONENTS]
            comps += [{"component": t, "status": rng.choices(["Done", "Not Done"], [80, 20])[0]} for t in TASKS]
            await call("POST", f"/assets/{a['id']}/maintenance", json={
                "maintenance_date": ago(rng.randint(1, 500)), "asset_status": "Operational", "operating_system": rng.choice(["Windows 11 Pro", "Windows 11 Pro", "Windows 11 Home", "Windows 10 Pro"]),
                "body_condition": rng.choices(["Good", "Fair", "Needs Repair"], [75, 20, 5])[0], "components": comps,
                "notes": rng.choice([None, None, "Battery health 78%", "Cleaned dust from vents", "Advised to replace charger soon"])})
        for a in rng.sample([x for x in assets if not x.get("employee_id")], 12):
            await call("POST", f"/assets/{a['id']}/retire", json={"reason": rng.choice(["Beyond economical repair", "Lost", "Obsolete"])})
        print("repairs, maintenance and retirements done")

        # Lending: loaners for open repairs, borrows of spare assets and small items
        spares = [a for a in (await call("GET", "/assets", params={"assignment_status": "Unassigned", "condition_status": "Operational", "asset_type": "Laptop", "page_size": 100}))["items"]]
        for (a, r), loaner in zip(open_repairs, spares):
            holder = a.get("employee")
            if not holder:
                continue
            await call("POST", "/borrows", json={"kind": "loaner", "covers_repair_id": r["id"], "asset_id": loaner["id"], "employee_id": holder["id"],
                                                 "borrowed_date": r["repair_date"], "expected_return_date": ahead(rng.randint(3, 14))})
        spares = spares[len(open_repairs):]
        for i in range(70):
            e = rng.choice(active)
            when = TODAY - timedelta(days=rng.randint(0, 300))
            body = {"employee_id": e["id"], "borrowed_date": when.isoformat(), "expected_return_date": (when + timedelta(days=rng.randint(1, 21))).isoformat(),
                    "notes": rng.choice([None, "For the training session", "Field trip", "Client presentation"])}
            if spares and rng.random() < 0.35:
                body["asset_id"] = spares.pop()["id"]
            else:
                body["item_name"] = rng.choice(SMALL_ITEMS)
            b = await call("POST", "/borrows", json=body)
            if when < TODAY - timedelta(days=10) and rng.random() < 0.8:
                ret = min(TODAY, when + timedelta(days=rng.randint(1, 20)))
                await call("POST", f"/borrows/{b['id']}/return", json={"returned_date": ret.isoformat(), "condition": "Good"})
        print("lending done")

        # Records, using the record types already defined in the workspace
        types = {t["slug"]: await call("GET", f"/record-types/{t['id']}") for t in await call("GET", "/record-types")}
        n = 0

        async def record(slug: str, name: str, values: dict, status: str = "active"):
            nonlocal n
            t = types.get(slug)
            if not t:
                return
            fields = {f["slug"]: f for f in t["fields"]}
            vals = [{"field_id": fields[k]["id"], "value": v} for k, v in values.items() if k in fields and v is not None]
            for f in fields.values():  # required fields this script doesn't know about get a plausible value
                if f.get("required") and f["slug"] not in values:
                    vals.append({"field_id": f["id"], "value": filler(f, name)})
            await call("POST", f"/records/by-type/{t['id']}", json={"name": name, "status": status, "values": vals})
            n += 1

        def filler(f: dict, name: str):
            kind, opts = f["field_type"], [o["value"] for o in f.get("options", [])]
            if opts:
                return rng.choice(opts)
            return {"date": ahead(rng.randint(10, 300)), "boolean": False, "number": 1, "currency": round(rng.uniform(10, 500), 2),
                    "email": "it.admin@example.com", "url": "https://example.com", "employee": rng.choice(active)["name"],
                    "business_unit": rng.choice(BUSINESS_UNITS)}.get(kind, name)

        def options(slug: str, field: str) -> list[str]:
            t = types.get(slug)
            f = next((f for f in (t or {}).get("fields", []) if f["slug"] == field), None)
            return [o["value"] if isinstance(o, dict) else o for o in (f or {}).get("options", [])] or ["Other"]

        for name, provider, category in SUBSCRIPTIONS:
            cycle = rng.choice(["Monthly", "Yearly", "Yearly"])
            start = TODAY - timedelta(days=rng.randint(30, 900))
            await record("subscription", name, {"provider": provider, "category": category if category in options("subscription", "category") else "Other",
                                                "account_username": f"it.admin@{rng.choice(DOMAIN_WORDS)}.example.com", "cost": round(rng.uniform(8, 1200), 2), "currency": "USD",
                                                "billing_cycle": cycle, "start_date": start.isoformat(), "renewal_date": ahead(rng.randint(-20, 330)),
                                                "auto_renewal": rng.random() < 0.6, "payment_method": rng.choice(options("subscription", "payment_method")),
                                                "url": f"https://www.{provider.lower().replace(' ', '')}.com"})
        for w in DOMAIN_WORDS:
            for tld in rng.sample(TLDS, rng.choice([1, 2, 2, 3])):
                reg = TODAY - timedelta(days=rng.randint(200, 3000))
                await record("domain", f"{w}{tld}", {"domain_name": f"{w}{tld}", "registrar": rng.choice(options("domain", "registrar")),
                                                      "registration_date": reg.isoformat(), "expiry_date": ahead(rng.randint(-10, 700)),
                                                      "auto_renewal": rng.random() < 0.7, "cost": round(rng.uniform(12, 45), 2), "currency": "USD",
                                                      "domain_privacy": rng.random() < 0.5, "dns_provider": rng.choice(["Cloudflare", "Registrar DNS"]),
                                                      "url": f"https://{w}{tld}"})
        plans = options("license", "license_plan")
        for e in rng.sample(active, min(150, len(active))):
            plan = rng.choices(plans, [6 if "Business Standard" in p else 3 if "Basic" in p else 1 for p in plans])[0]
            await record("license", f"{plan} - {e['name']}", {"license_plan": plan, "reseller": rng.choice(options("license", "reseller")),
                                                              "assigned_to": e["name"], "email_address": e["email"], "business_unit": e["business_units"][0],
                                                              "purchase_date": ago(rng.randint(30, 700)), "expiry_date": ahead(rng.randint(-15, 360)),
                                                              "auto_renewal": rng.random() < 0.8, "cost": rng.choice([6, 12.5, 22, 36]) * (12 if rng.random() < 0.7 else 1),
                                                              "currency": "USD", "billing_cycle": rng.choice(["Yearly", "Monthly"])})
        for a in [x for x in assets if x["asset_type"] == "Laptop"][:110]:
            holder = (a.get("employee") or {}).get("name") or "IT spare"
            await record("bitlocker_keys", f"{a['brand']} {a['model']} ({a['serial_number']})",
                         {"laptop_s_serial_number": a["serial_number"], "who_s_using_the_key": holder})
        for i in range(24):
            plate = f"{rng.choice(['YGN', 'MDY', 'NPT'])} {rng.choice(['1', '2', '3', '4', '5'])}{rng.choice(string.ascii_uppercase)}/{rng.randint(1000, 9999)}"
            await record("vehicle_registration", plate, {"vehicle_number": plate, "expiry_date": ahead(rng.randint(-30, 365)), "auto_renewal": False})
        print(f"{n} records")

        await _accounts(call, email_domain)
    await _retire(seeder_id)


async def _accounts(call, email_domain: str) -> None:
    """A few sign-in accounts for testing roles (no usable password; set one in Users to try them).
    Their emails use ``email_domain`` (a made-up example.com address), unique per workspace."""
    roles = {r.name: r.id for r in (await _roles())}
    for uname, name, role in [("thiri.it", "Thiri Aung", "Assets manager"), ("kyaw.assets", "Kyaw Zin Htet", "Assets editor"),
                              ("may.records", "May Thu Win", "Records editor"), ("daniel.audit", "Daniel Reid", "Records viewer"),
                              ("su.viewer", "Su Myat Noe", "Assets viewer")]:
        await call("POST", "/users", json={"email": f"{uname}@{email_domain}", "name": name, "username": uname,
                                           "password": secrets.token_urlsafe(24), "role_id": roles.get(role)})


async def finish_accounts(workspace_id: int, email_domain: str) -> None:
    """Add the test accounts and retire the helper, for a run that stopped before them."""
    from app.db.session import use_workspace
    async with AsyncSessionLocal() as db:
        await use_workspace(db, workspace_id)
        seeder = (await db.execute(select(User).where(User.username == "it.helpdesk"))).scalar_one()
        seeder_id = seeder.id
        tokens = await start_session(db, seeder, method="sample-data")
        await db.commit()
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://keepit/api/v1",
                                 headers={"Authorization": f"Bearer {tokens['access_token']}"}, timeout=60) as c:
        async def call(method: str, url: str, **kw):
            r = await c.request(method, url, **kw)
            if r.status_code >= 400:
                raise RuntimeError(f"{method} {url} -> {r.status_code}: {r.text[:300]}")
            return r.json() if r.content else None
        await _accounts(call, email_domain)
    await _retire(seeder_id)


async def _retire(seeder_id: int) -> None:
    """The helper account stays as an ordinary Assets editor and loses its session."""
    async with AsyncSessionLocal() as db:
        seeder = (await db.execute(select(User).options(selectinload(User.roles)).where(User.id == seeder_id))).scalar_one()
        seeder.is_superuser = False
        seeder.session_version += 1
        role = (await db.execute(select(Role).where(Role.name == "Assets editor"))).scalar_one_or_none()
        if role is not None:
            seeder.roles.append(role)
        await db.commit()
    print("done")


async def _roles():
    async with AsyncSessionLocal() as db:
        return list((await db.execute(select(Role))).scalars())  # names and ids only, read before the session closes


if __name__ == "__main__":
    asyncio.run(main())
