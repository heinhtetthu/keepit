"""Fill a workspace with realistic sample data for demos and testing.

Everything goes through the real API in-process (same validation, history and
audit trail as the app), acting as a sample "IT Helpdesk" user that is made a
regular Assets editor afterwards. A last pass fills the columns the API never
sets on its own (import ids from the old apps, employee avatars, seat
history notes, record-type help text), so every column of every table has data
to look at. Colleagues, teams, comments, tasks and documents are in app.sample_teamwork.

The data is consistent: every person is a Myanmar name; brands, models and
specs match real products at realistic prices; serials follow each maker's
format; licences belong to real employees with their own email and business
unit; BitLocker keys cover the Windows laptops that exist; repairs go to the
maker's service centre or a local repair shop that fixes that kind of device.
Emails use example.com so nothing can reach a real inbox.

Run inside the backend container:
    python -m app.sample_data            # fill the demo workspace (must have no sample data yet)
    python -m app.sample_data --add      # add teams, comments, tasks and documents to a filled one; removes nothing
    python -m app.sample_data --reset    # clear the demo workspace's sample data first, then fill it
"""
import asyncio
import random
import secrets
import string
import sys
from datetime import date, timedelta

import httpx
from sqlalchemy import select, text
from sqlalchemy.orm import selectinload

from app.db.session import AsyncSessionLocal
from app.main import app
from app.core.security import hash_password
from app.models.settings import SystemSetting
from app.models.user import Role, User
from app.services.auth import start_session
from app.services.clock import today as local_today

rng = random.Random(20261219)
TODAY = local_today()
HELPER = "it.helpdesk"


def ago(days: int) -> str:
    return (TODAY - timedelta(days=days)).isoformat()


def ahead(days: int) -> str:
    return (TODAY + timedelta(days=days)).isoformat()


def add_months(d: date, months: int) -> date:
    y, m = divmod(d.month - 1 + months, 12)
    return date(d.year + y, m + 1, min(d.day, 28))


def next_anniversary(start: date, months: int) -> date:
    """The first renewal date of a ``months`` cycle on or after a little before today."""
    d = start
    while d < TODAY - timedelta(days=25):
        d = add_months(d, months)
    return d


# ---------------------------------------------------------------- people
# Myanmar names have no family name: a person has two to four words. These are
# common given-name words, split by gender, with endings both genders use.
MALE_START = ["Aung Ko", "Kyaw Zin", "Min Thant", "Htet Aung", "Zaw Min", "Thu Rein", "Hein Htet", "Myo Min", "Win Naing", "Soe Moe",
              "Phyo Wai", "Ye Yint", "Khant Zaw", "Wai Yan", "Pyae Sone", "Si Thu", "Thura", "Nay Lin", "Kaung Myat", "Bo Bo",
              "Zin Ko", "Arkar", "Nyi Nyi", "Ko Ko", "Tun Tun", "Than Htike", "Yan Naing", "Lin Htet", "Myat Min", "Aung Myo",
              "Chan Myae", "Tin Maung", "Hla Myint", "Zay Yar", "Htoo Aung", "Thant Zin", "Kyaw Swar", "Sai Htun", "Saw Eh", "Myo Thant"]
MALE_END = ["Aung", "Kyaw", "Oo", "Htun", "Naing", "Lin", "Hlaing", "Myint", "Soe", "Win", "Zaw", "Thu", "Htet", "Paing", "Min", "Tun", "Khant", "Phyo", "Moe", "Thant"]
FEMALE_START = ["Thandar", "Su Myat", "Hnin Wai", "Ei Mon", "Phyu Phyu", "Zun Pwint", "Nandar", "Khin Myat", "Wint Yee", "Thiri",
                "Yamin", "Shwe Sin", "Hla Hla", "Cho Mar", "Nwe Ni", "Moe Moe", "Thet Hnin", "Yoon Nadi", "May Thu", "Thazin",
                "Hsu Yee", "Aye Chan", "Myat Noe", "Pwint Phyu", "Yadanar", "Htet Htet", "Ei Ei", "Khaing Zar", "Nilar", "Su Su",
                "Chaw Su", "May Zin", "Wai Wai", "San San", "Thuzar", "Ingyin", "Lae Lae", "Kay Thi", "Zin Mar", "Sandar"]
FEMALE_END = ["Win", "Aung", "Hlaing", "Kyaw", "Oo", "Thwe", "Htwe", "Phyo", "Lwin", "Myint", "Khaing", "Mon", "Noe", "Zin", "Soe", "Aye", "Nwe", "Thant", "Moe", "San"]

DEPARTMENTS = ["Accounts", "Administration", "Customer Care", "Entomology", "Human Resources", "IT & Digital", "Logistics", "M & E",
               "Management", "Operations", "Quality Assurance", "Sales", "Field Services", "Training"]
BUSINESS_UNITS = ["Northwind", "Harbor", "Summit", "Lotus Offices", "FieldPro"]
# Region -> (country, office the region's spare stock sits in)
REGIONS = {"Yangon": ("Myanmar", "Yangon Head Office"), "Mandalay": ("Myanmar", "Mandalay Branch"), "Naypyitaw": ("Myanmar", "Naypyitaw Branch"),
           "Bago": ("Myanmar", "Yangon Head Office"), "Mawlamyine": ("Myanmar", "Mawlamyine Branch"), "Taunggyi": ("Myanmar", "Taunggyi Branch"),
           "Pathein": ("Myanmar", "Ngwe Saung Base"), "Ngwe Saung": ("Myanmar", "Ngwe Saung Base"), "Chaung Thar": ("Myanmar", "Chaung Thar Base"),
           "Bangkok": ("Thailand", "Bangkok Office")}
REGION_WEIGHTS = [40, 16, 8, 5, 6, 6, 4, 4, 4, 7]
LOCATIONS = ["IT Store Room", "Yangon Head Office", "Mandalay Branch", "Naypyitaw Branch", "Mawlamyine Branch", "Taunggyi Branch",
             "Ngwe Saung Base", "Chaung Thar Base", "Bangkok Office"]
# What is inside some of the locations; lists keep them as layers.
PLACES_INSIDE = {0: ["Laptop shelf", "Monitor rack", "Cabinet A > First drawer", "Cabinet A > Second drawer", "Spare parts box"],
                 1: ["IT Cabinet", "Filing Cabinet > First drawer", "Filing Cabinet > Second drawer", "Meeting room"],
                 2: ["IT Cabinet", "Storage"], 3: ["Storage"]}
WRITE_OFFS = [("Broken", "Repair would cost more than a new one"), ("Broken", "Liquid damage, board is dead"), ("Lost", "Went missing during the office move"),
              ("Given away", "Donated to a local school"), ("Traded in", "Handed in for a discount on the new laptops"),
              ("Sold", "Sold to a member of staff"), ("Recycled", "Collected by the e-waste company"), ("Too old", "No longer gets security updates")]
TITLES = {
    "Accounts": ["Accountant", "Senior Accountant (Billing)", "Accounts Assistant", "Finance Manager"],
    "Administration": ["Administration Officer", "Senior Administration Officer", "Receptionist"],
    "Customer Care": ["Customer Care Executive", "Customer Care Officer", "CRM Executive"],
    "Entomology": ["Entomologist", "Field Entomologist"], "Human Resources": ["HR Coordinator", "HR Executive", "Head of Group HR"],
    "IT & Digital": ["IT Support Engineer", "System Administrator", "Digital Marketing Executive", "IT Manager"],
    "Logistics": ["Logistics Coordinator", "Driver", "Store Keeper"], "M & E": ["M & E Officer", "Data Analyst"],
    "Management": ["General Manager", "Operations Director", "Country Manager"],
    "Operations": ["Operations Executive", "Scheduling Assistant", "Supervisor"], "Quality Assurance": ["QA Officer", "QA Inspector"],
    "Sales": ["Sales Surveyor", "Senior Sales Surveyor", "Sales Manager"], "Field Services": ["Technician", "Senior Technician", "Team Leader"],
    "Training": ["Trainer", "Training Coordinator"],
}
DEPT_WEIGHTS = [6, 6, 6, 4, 4, 5, 6, 3, 3, 8, 4, 10, 30, 3]
SENIOR = ("Manager", "Director", "Head of", "Country")
PHONE_PREFIXES = ["250", "254", "260", "420", "421", "450", "451", "730", "760", "770", "790", "960", "970", "980", "690", "680"]


def person_names(n: int) -> list[tuple[str, str]]:
    seen: set[str] = set()
    out: list[tuple[str, str]] = []
    while len(out) < n:
        gender = rng.choice(["Male", "Female"])
        start, end = (MALE_START, MALE_END) if gender == "Male" else (FEMALE_START, FEMALE_END)
        name = f"{rng.choice(start)} {rng.choice(end)}"
        words = name.split()
        if name not in seen and words[-1] not in words[:-1]:
            seen.add(name)
            out.append((name, gender))
    return out


def phone() -> str:
    digits = f"{rng.choice(PHONE_PREFIXES)}{rng.randint(100000, 999999)}"
    return f"+95 9 {digits[:3]} {digits[3:6]} {digits[6:]}"


AVATAR_COLOURS = ["#2563eb", "#7c3aed", "#db2777", "#ea580c", "#16a34a", "#0891b2", "#4f46e5", "#ca8a04"]


def avatar(name: str) -> str:
    """A small initials picture as a data URL, so no avatar service ever sees the name."""
    initials = "".join(w[0] for w in name.split()[:2]).upper()
    colour = rng.choice(AVATAR_COLOURS).replace("#", "%23")
    return ("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'>"
            f"<rect width='64' height='64' rx='32' fill='{colour}'/><text x='32' y='41' font-family='Arial' font-size='24' "
            f"font-weight='700' text-anchor='middle' fill='white'>{initials}</text></svg>")


# ---------------------------------------------------------------- assets
# asset type -> [(brand, model, USD price, {spec key: choices})]; specs are the maker's real configurations.
WIN_PRO, WIN_HOME = "Windows 11 Pro", "Windows 11 Home"
IRIS = "Intel Iris Xe Graphics"
MODELS: dict[str, list[tuple[str, str, float, dict[str, list[str]]]]] = {
    "Laptop": [
        ("Dell", "Latitude 3540", 820, {"cpu": ["Intel Core i5-1335U", "Intel Core i7-1355U"], "gpu": [IRIS], "ram": ["8GB", "16GB"], "storage": ["256GB SSD", "512GB SSD"], "screenSize": ['15.6"'], "os": [WIN_PRO]}),
        ("Dell", "Latitude 5440", 1150, {"cpu": ["Intel Core i5-1345U", "Intel Core i7-1365U"], "gpu": [IRIS], "ram": ["16GB"], "storage": ["512GB SSD"], "screenSize": ['14"'], "os": [WIN_PRO]}),
        ("Dell", "Vostro 3520", 640, {"cpu": ["Intel Core i5-1235U"], "gpu": [IRIS], "ram": ["8GB", "16GB"], "storage": ["512GB SSD"], "screenSize": ['15.6"'], "os": [WIN_PRO]}),
        ("HP", "ProBook 440 G10", 880, {"cpu": ["Intel Core i5-1335U", "Intel Core i7-1355U"], "gpu": [IRIS], "ram": ["8GB", "16GB"], "storage": ["512GB SSD"], "screenSize": ['14"'], "os": [WIN_PRO]}),
        ("HP", "EliteBook 840 G10", 1450, {"cpu": ["Intel Core i5-1345U", "Intel Core i7-1365U"], "gpu": [IRIS], "ram": ["16GB", "32GB"], "storage": ["512GB SSD", "1TB SSD"], "screenSize": ['14"'], "os": [WIN_PRO]}),
        ("Lenovo", "ThinkPad E14 Gen 5", 790, {"cpu": ["Intel Core i5-1335U"], "gpu": [IRIS], "ram": ["8GB", "16GB"], "storage": ["512GB SSD"], "screenSize": ['14"'], "os": [WIN_PRO]}),
        ("Lenovo", "ThinkPad T14 Gen 4", 1250, {"cpu": ["Intel Core i5-1345U", "Intel Core i7-1365U"], "gpu": [IRIS], "ram": ["16GB", "32GB"], "storage": ["512GB SSD"], "screenSize": ['14"'], "os": [WIN_PRO]}),
        ("Lenovo", "IdeaPad Slim 5 14ABR8", 650, {"cpu": ["AMD Ryzen 5 7530U"], "gpu": ["AMD Radeon Graphics"], "ram": ["16GB"], "storage": ["512GB SSD"], "screenSize": ['14"'], "os": [WIN_HOME]}),
        ("Asus", "Vivobook 15 X1504VA", 560, {"cpu": ["Intel Core i5-1335U"], "gpu": [IRIS], "ram": ["8GB", "16GB"], "storage": ["512GB SSD"], "screenSize": ['15.6"'], "os": [WIN_HOME]}),
        ("Asus", "ExpertBook B1 B1502CVA", 690, {"cpu": ["Intel Core i5-1335U", "Intel Core i7-1355U"], "gpu": [IRIS], "ram": ["8GB", "16GB"], "storage": ["512GB SSD"], "screenSize": ['15.6"'], "os": [WIN_PRO]}),
        ("Acer", "Aspire 5 A515-58M", 600, {"cpu": ["Intel Core i5-1335U"], "gpu": [IRIS], "ram": ["8GB", "16GB"], "storage": ["512GB SSD"], "screenSize": ['15.6"'], "os": [WIN_HOME]}),
        ("MSI", "Modern 15 B13M", 590, {"cpu": ["Intel Core i5-1335U"], "gpu": [IRIS], "ram": ["8GB", "16GB"], "storage": ["512GB SSD"], "screenSize": ['15.6"'], "os": [WIN_HOME]}),
        ("Apple", "MacBook Air 13 (M3)", 1099, {"cpu": ["Apple M3"], "gpu": ["Apple 8-core GPU"], "ram": ["8GB", "16GB"], "storage": ["256GB SSD", "512GB SSD"], "screenSize": ['13.6"'], "os": ["macOS"]}),
        ("Apple", "MacBook Pro 14 (M4)", 1599, {"cpu": ["Apple M4"], "gpu": ["Apple 10-core GPU"], "ram": ["16GB"], "storage": ["512GB SSD", "1TB SSD"], "screenSize": ['14.2"'], "os": ["macOS"]}),
    ],
    "Desktop": [
        ("Dell", "OptiPlex 7010 SFF", 780, {"cpu": ["Intel Core i5-13500"], "gpu": ["Intel UHD Graphics 770"], "ram": ["8GB", "16GB"], "storage": ["256GB SSD", "512GB SSD"], "os": [WIN_PRO]}),
        ("HP", "ProDesk 400 G9 SFF", 720, {"cpu": ["Intel Core i5-12500"], "gpu": ["Intel UHD Graphics 770"], "ram": ["8GB", "16GB"], "storage": ["512GB SSD"], "os": [WIN_PRO]}),
        ("Lenovo", "ThinkCentre M70s Gen 4", 760, {"cpu": ["Intel Core i5-13400"], "gpu": ["Intel UHD Graphics 730"], "ram": ["16GB"], "storage": ["512GB SSD"], "os": [WIN_PRO]}),
        ("Dell", "Precision 3660 Tower", 1900, {"cpu": ["Intel Core i7-13700"], "gpu": ["NVIDIA RTX A2000 12GB"], "ram": ["32GB"], "storage": ["1TB SSD"], "os": [WIN_PRO]}),
    ],
    "Monitor": [
        ("Dell", "P2422H", 230, {"screenSize": ['23.8"'], "resolution": ["1920 x 1080"], "panelType": ["IPS"]}),
        ("Dell", "SE2422H", 140, {"screenSize": ['23.8"'], "resolution": ["1920 x 1080"], "panelType": ["VA"]}),
        ("HP", "M24f", 150, {"screenSize": ['23.8"'], "resolution": ["1920 x 1080"], "panelType": ["IPS"]}),
        ("Samsung", "S27C330", 180, {"screenSize": ['27"'], "resolution": ["1920 x 1080"], "panelType": ["IPS"]}),
        ("Lenovo", "ThinkVision E24-30", 170, {"screenSize": ['23.8"'], "resolution": ["1920 x 1080"], "panelType": ["IPS"]}),
        ("LG", "27UL500-W", 280, {"screenSize": ['27"'], "resolution": ["3840 x 2160"], "panelType": ["IPS"]}),
    ],
    "Phone": [
        ("Samsung", "Galaxy A15", 199, {"cpu": ["MediaTek Helio G99"], "ram": ["6GB", "8GB"], "storage": ["128GB"], "screenSize": ['6.5"'], "os": ["Android"]}),
        ("Samsung", "Galaxy A25 5G", 279, {"cpu": ["Samsung Exynos 1280"], "ram": ["6GB", "8GB"], "storage": ["128GB", "256GB"], "screenSize": ['6.5"'], "os": ["Android"]}),
        ("Samsung", "Galaxy A05s", 149, {"cpu": ["Qualcomm Snapdragon 680"], "ram": ["4GB"], "storage": ["64GB", "128GB"], "screenSize": ['6.7"'], "os": ["Android"]}),
        ("Redmi", "Note 13", 199, {"cpu": ["Qualcomm Snapdragon 685"], "ram": ["6GB", "8GB"], "storage": ["128GB", "256GB"], "screenSize": ['6.67"'], "os": ["Android"]}),
        ("Redmi", "13C", 119, {"cpu": ["MediaTek Helio G85"], "ram": ["4GB"], "storage": ["128GB"], "screenSize": ['6.74"'], "os": ["Android"]}),
        ("Vivo", "Y17s", 139, {"cpu": ["MediaTek Helio G85"], "ram": ["4GB"], "storage": ["128GB"], "screenSize": ['6.56"'], "os": ["Android"]}),
        ("Apple", "iPhone 13", 599, {"cpu": ["Apple A15 Bionic"], "ram": ["4GB"], "storage": ["128GB"], "screenSize": ['6.1"'], "os": ["iOS"]}),
        ("Apple", "iPhone 15", 799, {"cpu": ["Apple A16 Bionic"], "ram": ["6GB"], "storage": ["128GB"], "screenSize": ['6.1"'], "os": ["iOS"]}),
    ],
    "Tablet": [
        ("Samsung", "Galaxy Tab A9+", 219, {"cpu": ["Qualcomm Snapdragon 695"], "ram": ["4GB", "8GB"], "storage": ["64GB", "128GB"], "screenSize": ['11"'], "os": ["Android"]}),
        ("Apple", "iPad (10th generation)", 349, {"cpu": ["Apple A14 Bionic"], "ram": ["4GB"], "storage": ["64GB"], "screenSize": ['10.9"'], "os": ["iPadOS"]}),
        ("Lenovo", "Tab M10 (3rd Gen)", 159, {"cpu": ["Unisoc T610"], "ram": ["4GB"], "storage": ["64GB"], "screenSize": ['10.1"'], "os": ["Android"]}),
    ],
    "Printer": [
        ("HP", "LaserJet Pro M404dn", 350, {"printType": ["Mono laser"], "connectivity": ["Ethernet / USB"]}),
        ("Canon", "imageCLASS MF445dw", 480, {"printType": ["Mono laser multifunction"], "connectivity": ["Wi-Fi / Ethernet / USB"]}),
        ("Epson", "EcoTank L3250", 190, {"printType": ["Colour ink tank multifunction"], "connectivity": ["Wi-Fi / USB"]}),
        ("Brother", "HL-L2350DW", 150, {"printType": ["Mono laser"], "connectivity": ["Wi-Fi / USB"]}),
    ],
    "Network": [
        ("TP-Link", "Archer AX55", 90, {"deviceType": ["Wi-Fi 6 router"], "ports": ["4 x Gigabit LAN"]}),
        ("Ubiquiti", "UniFi U6 Lite", 110, {"deviceType": ["Wi-Fi 6 access point"], "ports": ["1 x Gigabit PoE"]}),
        ("Cisco", "CBS110-24T", 210, {"deviceType": ["Unmanaged switch"], "ports": ["24 x Gigabit + 2 SFP"]}),
        ("MikroTik", "hEX RB750Gr3", 65, {"deviceType": ["Router"], "ports": ["5 x Gigabit"]}),
        ("TP-Link", "TL-SG1016D", 70, {"deviceType": ["Unmanaged switch"], "ports": ["16 x Gigabit"]}),
    ],
    "UPS": [
        ("APC", "Back-UPS BX650LI-MS", 70, {"capacity": ["650VA"], "outlets": ["4"]}),
        ("APC", "Back-UPS BX1100LI-MS", 125, {"capacity": ["1100VA"], "outlets": ["6"]}),
        ("APC", "Smart-UPS SMT1500I", 520, {"capacity": ["1500VA"], "outlets": ["8"]}),
    ],
    "Keyboard": [
        ("Logitech", "K120", 11, {"connectivity": ["Wired USB"], "layout": ["US English"]}),
        ("Logitech", "K380", 39, {"connectivity": ["Bluetooth"], "layout": ["US English"]}),
        ("Dell", "KB216", 13, {"connectivity": ["Wired USB"], "layout": ["US English"]}),
        ("Fantech", "K511", 15, {"connectivity": ["Wired USB"], "layout": ["US English"]}),
    ],
    "Mouse": [
        ("Logitech", "B100", 7, {"connectivity": ["Wired USB"], "dpi": ["800"]}),
        ("Logitech", "M185", 13, {"connectivity": ["Wireless 2.4GHz"], "dpi": ["1000"]}),
        ("Logitech", "M331 Silent Plus", 22, {"connectivity": ["Wireless 2.4GHz"], "dpi": ["1000"]}),
        ("Dell", "MS116", 8, {"connectivity": ["Wired USB"], "dpi": ["1000"]}),
        ("Fantech", "W188", 9, {"connectivity": ["Wireless 2.4GHz"], "dpi": ["1600"]}),
    ],
    "Power Adapter": [
        ("Dell", "65W USB-C Adapter", 45, {"wattage": ["65W"], "connector": ["USB-C"]}),
        ("HP", "65W Smart AC Adapter", 42, {"wattage": ["65W"], "connector": ["4.5mm barrel"]}),
        ("Lenovo", "65W USB-C Adapter", 40, {"wattage": ["65W"], "connector": ["USB-C"]}),
        ("Apple", "35W Dual USB-C Adapter", 59, {"wattage": ["35W"], "connector": ["USB-C"]}),
        ("UGREEN", "Nexode 100W GaN", 55, {"wattage": ["100W"], "connector": ["USB-C"]}),
    ],
    "Projector": [
        ("Epson", "EB-X51", 520, {"brightness": ["3800 lumens"], "resolution": ["1024 x 768"]}),
        ("BenQ", "MW560", 480, {"brightness": ["4000 lumens"], "resolution": ["1280 x 800"]}),
        ("ViewSonic", "PA503W", 430, {"brightness": ["3800 lumens"], "resolution": ["1280 x 800"]}),
    ],
    "Camera": [
        ("Canon", "EOS 2000D", 450, {"sensor": ["24.1MP APS-C"], "lens": ["EF-S 18-55mm"]}),
        ("Logitech", "C920 HD Pro Webcam", 65, {"sensor": ["1080p Full HD"], "lens": ["78° field of view"]}),
        ("Hikvision", "DS-2CD1043G2-I", 55, {"sensor": ["4MP"], "lens": ["2.8mm fixed"]}),
    ],
    "Speaker": [
        ("Logitech", "Z120", 15, {"connectivity": ["3.5mm / USB power"], "powerOutput": ["1.2W"]}),
        ("Anker", "PowerConf S3", 80, {"connectivity": ["Bluetooth / USB-C"], "powerOutput": ["6W"]}),
        ("JBL", "Flip 6", 130, {"connectivity": ["Bluetooth"], "powerOutput": ["30W"]}),
    ],
    "Other": [
        ("ZKTeco", "K40", 95, {"category": ["Fingerprint attendance terminal"], "connectivity": ["Ethernet / USB"]}),
        ("Zebra", "DS2208", 120, {"category": ["Barcode scanner"], "connectivity": ["Wired USB"]}),
        ("Honeywell", "Voyager 1250g", 110, {"category": ["Barcode scanner"], "connectivity": ["Wired USB"]}),
        ("Xiaomi", "Smart Air Purifier 4", 160, {"category": ["Air purifier"], "connectivity": ["Wi-Fi"]}),
    ],
}
OTHER_NAMES = {"K40": "Fingerprint Scanner", "DS2208": "Barcode Scanner", "Voyager 1250g": "Barcode Scanner", "Smart Air Purifier 4": "Air Purifier"}
TYPE_COUNTS = {"Laptop": 150, "Desktop": 24, "Monitor": 50, "Phone": 55, "Tablet": 15, "Printer": 10, "Network": 12, "UPS": 10,
               "Keyboard": 25, "Mouse": 35, "Power Adapter": 20, "Projector": 5, "Camera": 8, "Speaker": 6, "Other": 8}
USEFUL_LIFE = {"Laptop": 48, "Desktop": 60, "Monitor": 72, "Phone": 36, "Tablet": 36, "Printer": 60, "Network": 60, "UPS": 48,
               "Keyboard": 24, "Mouse": 24, "Power Adapter": 36, "Projector": 60, "Camera": 60, "Speaker": 48, "Other": 48}
WARRANTY_MONTHS = {"Laptop": [12, 24, 36], "Desktop": [36], "Monitor": [36], "Phone": [12], "Tablet": [12], "Printer": [12], "Network": [24],
                   "UPS": [24], "Keyboard": [12], "Mouse": [12], "Power Adapter": [12], "Projector": [24], "Camera": [12], "Speaker": [12], "Other": [12]}
PERSONAL = ("Laptop", "Phone", "Tablet", "Desktop", "Monitor")
SERIALS = {"Mouse": "MSE-{YY}-{SEQ:4}", "Keyboard": "KBD-{YY}-{SEQ:4}", "Power Adapter": "ADT-{YY}-{SEQ:4}", "UPS": "UPS-{SEQ:3}"}
SPEC_KEYS = sorted({k for models in MODELS.values() for _, _, _, spec in models for k in spec})
SPEC_VALUES = {k: sorted({v for models in MODELS.values() for _, _, _, spec in models for v in spec.get(k, [])}) for k in SPEC_KEYS}
TEMPLATES = {t: list(dict.fromkeys(k for _, _, _, spec in models for k in spec)) for t, models in MODELS.items()}
BRANDS = sorted({b for models in MODELS.values() for b, _, _, _ in models})
USD_MMK = 4400


def in_local(kyat: float, local: str) -> float:
    """Amounts here are in kyat; a workspace that keeps its books in another currency gets a similar amount in dollars."""
    return kyat if local == "MMK" else round(kyat / USD_MMK)


# Vendors: (name, roles, brands they sell or service, asset types)
VENDORS = [
    ("Technoland", ["seller", "distributor"], None, ("Laptop", "Desktop", "Monitor", "Printer", "UPS", "Projector")),
    ("Smart Computer Technology", ["seller"], None, ("Laptop", "Desktop", "Monitor", "Keyboard", "Mouse", "Power Adapter", "Speaker")),
    ("Golden Byte Computers", ["seller"], None, ("Laptop", "Monitor", "Keyboard", "Mouse", "Power Adapter", "Camera", "Other")),
    ("Cloud 9 Distribution", ["distributor"], None, ("Laptop", "Desktop", "Network", "UPS")),
    ("NetLink Solutions", ["seller"], None, ("Network", "Camera", "Other")),
    ("Mobile Plaza", ["seller"], None, ("Phone", "Tablet")),
    ("Yangon Mobile Store", ["seller", "repair_shop"], None, ("Phone", "Tablet")),
    ("M89 Extreme", ["repair_shop"], None, ("Laptop", "Desktop", "Monitor")),
    ("FixPoint Services", ["repair_shop"], None, ("Laptop", "Desktop", "Printer", "Monitor")),
    ("Dell Service Center", ["service_center", "manufacturer"], ("Dell",), None),
    ("Lenovo Care", ["service_center"], ("Lenovo",), None),
    ("HP Authorised Service Center", ["service_center"], ("HP",), None),
    ("Samsung Service Plaza", ["service_center"], ("Samsung",), None),
]
VENDOR_CONTACTS = ["Ko Zaw Min", "Ma Hnin Wai", "U Kyaw Soe", "Daw Khin Myint", "Ko Aung Paing", "Ma Thuzar", "Ko Wai Yan",
                   "Ma Ei Mon", "U Tin Maung", "Ko Nay Lin", "Ma Su Myat", "Ko Thant Zin", "Daw San San"]


def sellers_for(asset_type: str) -> list[str]:
    return [v for v, roles, _, types in VENDORS if types and asset_type in types and ("seller" in roles or "distributor" in roles)]


def repairers_for(a: dict) -> list[str]:
    centre = [v for v, _, brands, _ in VENDORS if brands and a["brand"] in brands]
    shops = [v for v, roles, _, types in VENDORS if "repair_shop" in roles and types and a["asset_type"] in types]
    return centre + shops or ["FixPoint Services"]


def luhn_imei(tac: str) -> str:
    body = tac + "".join(rng.choices(string.digits, k=14 - len(tac)))
    total = 0
    for i, ch in enumerate(body):
        d = int(ch)
        if i % 2 == 1:
            d *= 2
            d = d - 9 if d > 9 else d
        total += d
    return body + str((10 - total % 10) % 10)


def serial(brand: str, asset_type: str) -> str:
    up, dg = string.ascii_uppercase, string.digits
    pick = lambda pool, k: "".join(rng.choices(pool, k=k))  # noqa: E731
    if asset_type in ("Phone",) or (asset_type == "Tablet" and brand == "Samsung"):
        return luhn_imei(rng.choice(["35", "86", "35"]) + pick(dg, 6))
    if brand == "Dell":
        return pick(up + dg, 7)  # service tag
    if brand == "HP":
        return rng.choice(["5CG", "5CD", "CND", "8CC"]) + pick(dg, 3) + pick(up + dg, 4)
    if brand == "Lenovo":
        return rng.choice(["PF", "PW", "MP", "HA"]) + pick(up + dg, 6)
    if brand == "Apple":
        return pick(up.replace("O", "").replace("I", "") + dg, 10)
    if brand in ("Asus", "Acer", "MSI"):
        return pick(up, 1) + pick(dg, 1) + pick(up + dg, 10)
    if brand == "Logitech":
        return pick(dg, 4) + "LZ" + pick(up + dg, 4)
    return pick(up, 2) + pick(dg, 8)


def specs_for(spec: dict[str, list[str]]) -> dict:
    return {k: rng.choice(v) for k, v in spec.items()}


ISSUES = {
    "Laptop": [("Battery not holding charge - battery replaced", 120000, 260000), ("Cracked screen - panel replaced", 180000, 420000),
               ("Keyboard keys not working - keyboard replaced", 70000, 150000), ("Charging port loose - port repaired", 40000, 90000),
               ("Broken hinge - hinge and cover repaired", 45000, 90000), ("SSD failure - SSD replaced and data recovered", 150000, 300000),
               ("No power - motherboard serviced", 200000, 500000), ("Overheating - fan cleaned and thermal paste replaced", 25000, 50000),
               ("Touchpad not responding - touchpad replaced", 50000, 120000), ("Water damage - cleaned and checked", 60000, 200000)],
    "Desktop": [("Power supply failure - PSU replaced", 80000, 160000), ("Random restarts - RAM module replaced", 60000, 120000),
                ("Slow boot - SSD replaced", 120000, 220000)],
    "Monitor": [("No display - backlight repaired", 70000, 150000), ("Power board failure - board replaced", 60000, 120000)],
    "Phone": [("Cracked screen - display replaced", 90000, 350000), ("Battery swelling - battery replaced", 50000, 120000),
              ("Charging port not working - port replaced", 30000, 70000), ("Back glass broken - back cover replaced", 40000, 90000)],
    "Tablet": [("Cracked screen - digitiser replaced", 120000, 300000), ("Battery draining fast - battery replaced", 70000, 150000)],
    "Printer": [("Paper jams - pickup roller replaced", 40000, 90000), ("Faded prints - fuser unit replaced", 120000, 250000)],
}
MAINT_LAPTOP = ["RAM", "Keyboard", "Charging Port", "Ports", "Speaker", "Camera", "TouchPad", "Screen", "Battery", "Hard Drive", "CPU", "GPU"]
MAINT_PC = ["RAM", "Ports", "Speaker", "Hard Drive", "CPU", "GPU", "Power Supply"]
MAINT_TASKS = ["OS Updates", "Anti-Virus Scan", "Junk/Temp File Cleanup", "Disk Health Check"]
MAINT_NOTES = ["Battery health {b}% - fine for now", "Cleaned dust from vents and fan", "Advised the user to bring the charger for checking",
               "Updated BIOS to the latest version", "Disk 71% full - cleaned temp files", "All checks passed", "Re-applied thermal paste",
               "Removed unlicensed software", "Windows activation verified", "Replaced worn keyboard keycaps"]
SMALL_ITEMS = ["HDMI Cable 2m", "USB-C to HDMI Adapter", "Logitech R400 Presenter", "Extension Cord 5m", "Pocket Wi-Fi (Mytel)", "Jabra Evolve2 30 Headset",
               "SanDisk 64GB USB Stick", "Power Bank 20000mAh", "Portable Hard Drive 1TB", "Conference Microphone"]
BORROW_NOTES = ["For the quarterly training session", "Field trip to the Mandalay branch", "Client presentation", "Board meeting",
                "Customer site survey", "Annual stock count", "Staff orientation day", "Workshop in Naypyitaw"]

# ---------------------------------------------------------------- records
# (name, provider, category, USD per seat per month, seats range, provider URL, allowed cycles)
SUBSCRIPTIONS = [
    ("Zoom Workplace Pro", "Zoom", "Video Conferencing SaaS", 13.33, (3, 8), "https://zoom.us", ["Yearly", "Monthly"]),
    ("Google Workspace Business Starter", "Google", "Software", 7.00, (5, 15), "https://workspace.google.com", ["Yearly"]),
    ("Canva Teams", "Canva", "Creative Platform", 10.00, (3, 10), "https://www.canva.com", ["Yearly"]),
    ("ChatGPT Team", "OpenAI", "Artificial Intelligence (AI)/ LLM", 25.00, (3, 12), "https://chatgpt.com", ["Yearly", "Monthly"]),
    ("Claude Team", "Anthropic", "Artificial Intelligence (AI)/ LLM", 25.00, (5, 10), "https://claude.ai", ["Yearly", "Monthly"]),
    ("Perplexity Pro", "Perplexity AI", "Artificial Intelligence (AI)/ LLM", 20.00, (1, 3), "https://www.perplexity.ai", ["Monthly"]),
    ("Midjourney Standard", "Midjourney", "Artificial Intelligence (AI)/ LLM", 30.00, (1, 1), "https://www.midjourney.com", ["Monthly"]),
    ("Adobe Creative Cloud All Apps", "Adobe", "Creative Platform", 59.99, (1, 3), "https://www.adobe.com/creativecloud.html", ["Yearly"]),
    ("Adobe Acrobat Pro", "Adobe", "Software", 19.99, (2, 6), "https://www.adobe.com/acrobat.html", ["Yearly"]),
    ("Slack Pro", "Salesforce", "Software", 8.75, (10, 40), "https://slack.com", ["Monthly"]),
    ("Dropbox Business Standard", "Dropbox", "Software", 15.00, (3, 8), "https://www.dropbox.com/business", ["Yearly"]),
    ("Notion Plus", "Notion Labs", "Software", 12.00, (4, 12), "https://www.notion.so", ["Yearly", "Monthly"]),
    ("1Password Business", "AgileBits", "Software", 7.99, (5, 20), "https://1password.com", ["Yearly"]),
    ("Figma Professional", "Figma", "Creative Platform", 16.00, (1, 4), "https://www.figma.com", ["Yearly"]),
    ("Grammarly Business", "Grammarly", "Software", 15.00, (3, 10), "https://www.grammarly.com/business", ["Yearly"]),
    ("Miro Starter", "Miro", "Software", 10.00, (3, 8), "https://miro.com", ["Monthly"]),
    ("Jira Standard", "Atlassian", "Software", 8.60, (5, 15), "https://www.atlassian.com/software/jira", ["Monthly"]),
    ("Confluence Standard", "Atlassian", "Software", 6.40, (5, 15), "https://www.atlassian.com/software/confluence", ["Monthly"]),
    ("Trello Standard", "Atlassian", "Software", 5.00, (5, 15), "https://trello.com", ["Yearly"]),
    ("Loom Business", "Atlassian", "Video Conferencing SaaS", 15.00, (2, 6), "https://www.loom.com", ["Yearly"]),
    ("Asana Starter", "Asana", "Software", 10.99, (5, 10), "https://asana.com", ["Yearly"]),
    ("Microsoft Teams Rooms Pro", "Microsoft", "Video Conferencing SaaS", 40.00, (1, 3), "https://www.microsoft.com/microsoft-teams/microsoft-teams-rooms", ["Yearly"]),
    ("Cloudflare Pro", "Cloudflare", "Other", 20.00, (1, 2), "https://www.cloudflare.com", ["Yearly"]),
    ("GitHub Team", "GitHub", "Software", 4.00, (3, 8), "https://github.com", ["Monthly"]),
    ("Mailchimp Standard", "Intuit Mailchimp", "Other", 20.00, (1, 1), "https://mailchimp.com", ["Monthly"]),
    ("QuickBooks Online Essentials", "Intuit", "Software", 60.00, (1, 1), "https://quickbooks.intuit.com", ["Monthly"]),
    ("DocuSign Standard", "Docusign", "Software", 25.00, (1, 3), "https://www.docusign.com", ["Yearly"]),
    ("Calendly Teams", "Calendly", "Software", 16.00, (2, 5), "https://calendly.com", ["Yearly"]),
    ("ESET PROTECT Entry", "ESET", "Software", 3.50, (60, 140), "https://www.eset.com", ["Yearly"]),
    ("AWS Lightsail", "Amazon Web Services", "Other", 12.00, (1, 3), "https://aws.amazon.com/lightsail", ["Monthly"]),
    ("Hostinger Business Web Hosting", "Hostinger", "Other", 3.99, (1, 1), "https://www.hostinger.com", ["Yearly"]),
    ("CapCut Pro", "ByteDance", "Creative Platform", 7.99, (1, 2), "https://www.capcut.com", ["Monthly"]),
]
# Microsoft 365 plan list prices per user per month (annual commitment), USD.
LICENSE_PRICES = {"Exchange Online (Plan 1)": 4.00, "Exchange Online (Plan 2)": 8.00, "Microsoft 365 Business Basic": 6.00,
                  "Microsoft 365 Business Standard": 12.50, "Microsoft 365 Business Standard (no Teams)": 10.25,
                  "OneDrive for business (Plan 2)": 10.00, "Microsoft 365 Business Premium": 22.00, "Microsoft 365 Apps for Business": 8.25,
                  "Office 365 E1": 10.00, "Office 365 E3": 23.00, "Office 365 E5": 38.00, "Microsoft 365 E3": 36.00, "Microsoft 365 E5": 57.00,
                  "OneDrive for Business": 5.00}
DOMAIN_NAMES = {"Northwind": ["northwind-mm.com", "northwindmyanmar.net"], "Harbor": ["harborgroup-mm.com", "harbor-logistics.asia"],
                "Summit": ["summitpestcontrol.com", "summitpest.net", "summit-training.org"], "Lotus Offices": ["lotusoffices-mm.com", "lotusoffices.asia"],
                "FieldPro": ["fieldpro-services.com", "fieldpro.org", "fieldpro-careers.com"]}
REGISTRAR_PRICE = {"GoDaddy": (21.99, 9.99), "IONOS": (20.00, 0.0), "InMotion Hosting": (19.99, 12.99)}
TLD_EXTRA = {".net": 2.0, ".org": 1.0, ".asia": 6.0, ".com": 0.0}
VEHICLES = [("Toyota", "Probox"), ("Toyota", "Hilux Revo"), ("Suzuki", "Carry"), ("Toyota", "HiAce"), ("Mitsubishi", "L200"),
            ("Toyota", "Fortuner"), ("Honda", "Fit"), ("Nissan", "AD Van"), ("Toyota", "Belta"), ("Suzuki", "Ertiga")]
PLATE_REGIONS = {"YGN": 0.6, "MDY": 0.2, "NPT": 0.1, "SHN": 0.1}
RENEW_REFS = {"Card": lambda: f"Visa ending {rng.randint(1000, 9999)}", "KBZPay": lambda: f"KBZPay txn {rng.randint(10**15, 10**16 - 1)}",
              "AYAPay": lambda: f"AYAPay txn {rng.randint(10**11, 10**12 - 1)}", "Mobile Banking": lambda: f"KBZ mBanking ref {rng.randint(10**9, 10**10 - 1)}",
              "Cash": lambda: f"Receipt RC-{TODAY.year}-{rng.randint(1000, 9999)}", "Bank transfer": lambda: f"CB Bank TT {rng.randint(100000, 999999)}"}
FIELD_HELP = {
    "provider": "Company that sells the service", "url": "Sign-in or billing page", "account_username": "Admin account used to manage the subscription",
    "category": "Kind of service", "cost": "Price for one billing cycle", "currency": "Currency the cost is billed in",
    "billing_cycle": "How often it is billed", "start_date": "First day of the first subscription period", "renewal_date": "Next renewal date",
    "auto_renewal": "Renews by itself unless cancelled", "vendor_name_if_any": "Local reseller, if bought through one", "vendor_url": "Reseller's website",
    "payment_method": "How the renewal is usually paid", "notes": "Anything the next person renewing it should know",
    "domain_name": "Domain without https://", "registrar": "Where the domain is registered", "registration_date": "First registered on",
    "expiry_date": "Date it expires unless renewed", "domain_privacy": "WHOIS privacy turned on", "cost_in_usd_domain_privacy": "Yearly privacy add-on price in USD",
    "account": "Registrar account or customer number", "dns_provider": "Where the DNS zone is hosted", "license_plan": "Microsoft 365 plan",
    "reseller": "Partner we buy the licence through", "assigned_to": "Employee or shared account holding the seat", "email_address": "Mailbox the licence is assigned to",
    "business_unit": "Business unit paying for the seat", "purchase_date": "First bought on", "vehicle_number": "Plate number as on the registration book",
    "laptop_s_serial_number": "Service tag or serial of the protected laptop", "who_s_using_the_key": "Person holding the laptop (or the store room)",
}
FIELD_DEFAULTS = {"currency": "USD", "auto_renewal": "false", "billing_cycle": "Yearly", "domain_privacy": "true"}
TYPE_DESCRIPTIONS = {"subscription": "Software and online services the company pays for on a cycle",
                     "domain": "Company domains, their registrars and DNS", "license": "Microsoft 365 seats, one record per person",
                     "vehicle_registration": "Company vehicles' road registration (licence book) renewals",
                     "bitlocker_keys": "Windows laptops protected by BitLocker and who holds each one"}


async def _helper(db, workspace_id: int) -> User:
    from app.db.session import use_workspace
    await use_workspace(db, workspace_id)
    seeder = (await db.execute(select(User).where(User.username == HELPER))).scalar_one_or_none()
    if seeder is None:
        seeder = User(email=f"{HELPER}@example.com", username=HELPER, name="IT Helpdesk", is_active=True, is_superuser=True,
                      hashed_password=hash_password(secrets.token_urlsafe(32)))
        db.add(seeder)
    seeder.is_superuser = True
    await db.flush()
    return seeder


def _host() -> str:
    """A host name the API accepts: production allows only its own domains (ALLOWED_HOSTS)."""
    from app.core.config import get_settings
    hosts = [h.strip() for h in get_settings().ALLOWED_HOSTS.split(",") if h.strip() and "*" not in h]
    return hosts[0] if hosts else "keepit"


async def main(workspace_id: int | None = None, email_domain: str = "example.com") -> None:
    from app.models.workspace import DEMO_WORKSPACE_ID
    ws_id = workspace_id or DEMO_WORKSPACE_ID
    async with AsyncSessionLocal() as db:
        from app.db.session import use_workspace
        await use_workspace(db, ws_id)
        from app.models.employee import Employee
        if (await db.execute(select(Employee.id).limit(1))).first():
            raise SystemExit("The workspace already has employees. Use --reset to clear the demo workspace's sample data first.")
        seeder = await _helper(db, ws_id)
        tokens = await start_session(db, seeder, method="sample-data")
        currency = (await db.execute(select(SystemSetting.value).where(SystemSetting.key == "default_currency"))).scalar_one_or_none()
        if not currency:
            # The API falls back to USD; the demo company keeps its books in kyat, so say so.
            currency = "MMK"
            db.add(SystemSetting(key="default_currency", value=currency, description="Default currency for costs"))
        await db.commit()
        seeder_id = seeder.id
    local = (currency or "MMK").upper()
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=f"http://{_host()}/api/v1", headers=headers, timeout=120) as c:
        async def call(method: str, url: str, **kw):
            r = await c.request(method, url, **kw)
            if r.status_code >= 400:
                raise RuntimeError(f"{method} {url} -> {r.status_code}: {r.text[:300]}")
            return r.json() if r.content else None

        ctx = await _fill(call, local, email_domain)
    await _finish(ws_id, seeder_id, ctx)
    await _teamwork(ws_id, seeder_id, email_domain)
    print("done")


async def add_teamwork(workspace_id: int) -> None:
    """Add colleagues, teams, comments, tasks and documents to a filled workspace, leaving everything in it as it is."""
    from app.db.session import use_workspace
    from app.sample_teamwork import has_teamwork
    if await has_teamwork(workspace_id):
        raise SystemExit("The workspace already has the sample teams. Nothing was added.")
    async with AsyncSessionLocal() as db:
        await use_workspace(db, workspace_id)
        from app.models.employee import Employee
        if not (await db.execute(select(Employee.id).limit(1))).first():
            raise SystemExit("The workspace is empty. Run without --add to fill it first.")
        seeder_id = (await _helper(db, workspace_id)).id
        await db.commit()
    await _teamwork(workspace_id, seeder_id, "example.com")
    print("done")


async def _teamwork(ws_id: int, seeder_id: int, email_domain: str) -> None:
    from app.sample_teamwork import add
    try:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=f"http://{_host()}/api/v1", timeout=120) as c:
            async def request(method: str, url: str, token: str, **kw):
                r = await c.request(method, url, headers={"Authorization": f"Bearer {token}"}, **kw)
                if r.status_code >= 400:
                    raise RuntimeError(f"{method} {url} -> {r.status_code}: {r.text[:300]}")
                return r.json() if r.content else None
            await add(ws_id, request, email_domain)
    finally:
        await _retire(seeder_id)  # never leave the helper an administrator


async def _fill(call, local: str, email_domain: str) -> dict:
    # ---- org structure and people
    for d in DEPARTMENTS:
        await call("POST", "/departments", json={"name": d})
    for b in BUSINESS_UNITS:
        await call("POST", "/business-units", json={"name": b})
    employees = []
    for i, (name, gender) in enumerate(person_names(260)):
        dept = rng.choices(DEPARTMENTS, DEPT_WEIGHTS)[0]
        region = rng.choices(list(REGIONS), REGION_WEIGHTS)[0]
        joined = TODAY - timedelta(days=rng.randint(45, 3400))
        left = rng.random() < 0.15 and (TODAY - joined).days > 200
        title = rng.choice(TITLES[dept])
        handle = name.lower().replace(" ", ".")
        body = {"name": name, "email": f"{handle}@{email_domain}", "username": name.lower().replace(" ", ""),
                "business_units": rng.sample(BUSINESS_UNITS, 2 if rng.random() < 0.12 else 1), "regions": [f"{REGIONS[region][0]} > {region}"],
                "title": title, "department": dept, "gender": gender, "country": REGIONS[region][0], "phone": phone(),
                "avatar_url": avatar(name), "join_date": joined.isoformat(), "active": not left,
                "resignation_date": (joined + timedelta(days=rng.randint(150, (TODAY - joined).days - 5))).isoformat() if left else None}
        e = await call("POST", "/employees", json=body)
        e["_joined"], e["_left"] = joined, date.fromisoformat(body["resignation_date"]) if left else None
        employees.append(e)
    active = [e for e in employees if e["active"]]
    resigned = [e for e in employees if not e["active"]]
    print(f"{len(employees)} employees ({len(resigned)} resigned)")

    # ---- lists, spec templates, spec values and auto numbers
    # New workspaces start with some asset types: give those their useful life, add the rest.
    known = {i["name"]: i["id"] for i in (await call("GET", "/reference")).get("asset_type", [])}
    for t in MODELS:
        body = {"name": t, "meta": {"useful_life_months": USEFUL_LIFE[t]}}
        await (call("PUT", f"/reference/asset_type/{known[t]}", json=body) if t in known else call("POST", "/reference/asset_type", json=body))
    await call("POST", "/reference/brand/bulk", json={"names": BRANDS})
    await call("POST", "/reference/location/bulk", json={"names": [
        *LOCATIONS, *(f"{LOCATIONS[i]} > {spot}" for i, spots in PLACES_INSIDE.items() for spot in spots)]})
    await call("POST", "/reference/region/bulk", json={"names": [f"{country} > {city}" for city, (country, _) in REGIONS.items()]})
    for i, (name, roles, _, _) in enumerate(VENDORS):
        contact = VENDOR_CONTACTS[i % len(VENDOR_CONTACTS)]
        await call("POST", "/reference/vendor", json={"name": name, "meta": {
            "roles": roles, "contact_person": contact, "phone": phone(),
            "email": f"sales@{name.lower().replace(' ', '').replace('&', '')}.example.com"}})
    for key, names in SPEC_VALUES.items():
        await call("POST", f"/reference/spec:{key}/bulk", json={"names": names})
    for t, attrs in TEMPLATES.items():
        await call("PUT", f"/assets/templates/{t}", json={"attributes": attrs})
    for t, fmt in SERIALS.items():
        await call("PUT", f"/assets/serial-settings/{t}", json={"enabled": True, "format": fmt, "next_number": 1})

    # ---- assets with their current holder (an active employee who had joined by then)
    assets = []
    for asset_type, count in TYPE_COUNTS.items():
        for _ in range(count):
            brand, model, usd, spec = rng.choice(MODELS[asset_type])
            if model == "Precision 3660 Tower" and rng.random() < 0.7:
                brand, model, usd, spec = MODELS[asset_type][0]
            bought = TODAY - timedelta(days=rng.randint(20, 2300))
            usd_paid = round(usd * rng.uniform(0.95, 1.12), 2)
            in_usd = usd >= 100
            body = {"asset_type": asset_type, "brand": brand, "model": model, "specs": specs_for(spec),
                    "purchase_date": bought.isoformat(), "supplier": rng.choice(sellers_for(asset_type) or ["Technoland"]),
                    "purchase_cost": usd_paid if in_usd else in_local(round(usd_paid * USD_MMK / 500) * 500, local), "currency": "USD" if in_usd else local,
                    "warranty_end_date": add_months(bought, rng.choice(WARRANTY_MONTHS[asset_type])).isoformat()}
            if asset_type == "Other":
                body["other_type_name"] = OTHER_NAMES[model]
            body["serial_number"] = (await call("POST", f"/assets/serial-settings/{asset_type}/generate"))["serial"] if asset_type in SERIALS else serial(brand, asset_type)
            if rng.random() < 0.55:
                body["notes"] = rng.choice({
                    "Laptop": ["Came with a carry bag and wireless mouse", "Screen protector applied", "Bought for a new joiner",
                               "Battery replaced under warranty once", "Upgraded RAM to 16GB", "Has the company VPN client installed"],
                    "Phone": ["Company SIM (Mytel) inside", "Comes with a case and tempered glass", "Field team handset with GPS tracking app"],
                    "Monitor": ["Comes with an HDMI cable", "Mounted on a monitor arm", "Second screen for accounts work"],
                }.get(asset_type, ["Bought with the office move", "Kept with its original box", "Spare unit for emergencies",
                                    f"Delivered by {body['supplier']}"]))
            holders = [e for e in active if e["_joined"] <= TODAY - timedelta(days=3)]
            if rng.random() < (0.72 if asset_type in PERSONAL else 0.3) and holders:
                e = rng.choice(holders)
                body["employee_id"] = e["id"]
                body["assigned_from"] = max(bought, e["_joined"], TODAY - timedelta(days=rng.randint(5, 900))).isoformat()
            else:
                at = rng.randrange(len(LOCATIONS))
                body["location"] = " > ".join([LOCATIONS[at], *([rng.choice(PLACES_INSIDE[at])] if at in PLACES_INSIDE and rng.random() < 0.8 else [])])
            a = await call("POST", "/assets", json=body)
            a["_bought"] = bought
            assets.append(a)
    print(f"{len(assets)} assets")

    # ---- earlier holders: periods before the current one, ending on resignation where it applies
    history = []
    for a in rng.sample([x for x in assets if x["asset_type"] in PERSONAL], 170):
        start = a["_bought"] + timedelta(days=rng.randint(1, 20))
        end_limit = date.fromisoformat(a["assigned_from"]) - timedelta(days=1) if a.get("assigned_from") else TODAY - timedelta(days=3)
        candidates = [e for e in employees if e["_joined"] <= end_limit - timedelta(days=40)]
        if (end_limit - start).days < 40 or not candidates:
            continue
        e = rng.choice(candidates)
        start = max(start, e["_joined"])
        if (end_limit - start).days < 30:
            continue
        end = start + timedelta(days=rng.randint(30, (end_limit - start).days))
        remark = rng.choice(["Upgraded to a newer device", "Handed over to replacement", "Moved to another department", "Returned for repair"])
        if e["_left"] and e["_left"] >= start:
            end, remark = min(end_limit, e["_left"]), "Returned on resignation"
        history.append({"asset_id": a["id"], "employee_id": e["id"], "assigned_from": start.isoformat(), "assigned_to": end.isoformat(), "remark": remark})
    if history:
        await call("POST", "/assets/assignment-history/import", json=history)
    print(f"{len(history)} earlier holders")

    # ---- repairs (some still open), maintenance checks
    open_repairs = []
    repairable = [a for a in assets if a["asset_type"] in ISSUES]
    for a in rng.sample(repairable, 130):
        issue, lo, hi = rng.choice(ISSUES[a["asset_type"]])
        days_ago = rng.randint(1, min(700, (TODAY - a["_bought"]).days))
        when = TODAY - timedelta(days=days_ago)
        vendor = rng.choice(repairers_for(a))
        warranty_cover = a.get("warranty_end_date") and date.fromisoformat(a["warranty_end_date"]) >= when and vendor.endswith(("Center", "Care", "Plaza"))
        done = days_ago > 14 or rng.random() < 0.4
        r = await call("POST", f"/assets/{a['id']}/repairs", json={
            "repair_date": when.isoformat(), "issue": issue, "status": "Complete" if done else "In Progress",
            "cost": 0 if warranty_cover else in_local(rng.randrange(lo, hi, 5000), local), "currency": local, "vendor": vendor,
            "warranty": "Covered by manufacturer warranty" if warranty_cover else rng.choice(["1 month", "3 months", "6 months"]),
            "notes": rng.choice(["Data backed up before handing over", "Used original parts", "Quotation approved by IT Manager",
                                 "Picked up and delivered by the vendor", "User given a loaner meanwhile", "Tested for a day before return"])})
        if not done:
            open_repairs.append((a, r))
    for a in rng.sample([x for x in assets if x["asset_type"] in ("Laptop", "Desktop")], 110):
        parts = MAINT_LAPTOP if a["asset_type"] == "Laptop" else MAINT_PC
        comps = [{"component": c, "status": rng.choices(["Good", "Fair", "Poor"], [85, 12, 3])[0]} for c in parts]
        comps += [{"component": t, "status": rng.choices(["Done", "Not Done"], [85, 15])[0]} for t in MAINT_TASKS]
        when = TODAY - timedelta(days=rng.randint(1, min(500, (TODAY - a["_bought"]).days)))
        await call("POST", f"/assets/{a['id']}/maintenance", json={
            "maintenance_date": when.isoformat(), "asset_status": "Operational", "operating_system": a["specs"].get("os", WIN_PRO),
            "body_condition": rng.choices(["Good", "Fair", "Needs Repair"], [75, 20, 5])[0], "components": comps,
            "notes": rng.choice(MAINT_NOTES).format(b=rng.randint(68, 96))})
    print("repairs and maintenance done")

    # ---- retirements of old unassigned stock, and a few deleted (in the trash)
    old_spares = [x for x in assets if not x.get("employee_id") and (TODAY - x["_bought"]).days > 1300]
    retired = rng.sample(old_spares, min(14, len(old_spares)))
    for a in retired:
        reason, note = rng.choice(WRITE_OFFS)
        await call("POST", f"/assets/{a['id']}/retire", json={
            "write_off_reason": reason, "write_off_note": note, "written_off_on": (TODAY - timedelta(days=rng.randint(3, 300))).isoformat()})
    retired_ids = {a["id"] for a in retired}

    # ---- lending: loaners for open repairs, borrows of spare assets and small items
    spares = (await call("GET", "/assets", params={"assignment_status": "Unassigned", "condition_status": "Operational", "asset_type": "Laptop", "page_size": 100}))["items"]
    for (a, r), loaner in zip(open_repairs, spares):
        holder = a.get("employee")
        if not holder:
            continue
        await call("POST", "/borrows", json={"kind": "loaner", "covers_repair_id": r["id"], "asset_id": loaner["id"], "employee_id": holder["id"],
                                             "borrowed_date": r["repair_date"], "expected_return_date": ahead(rng.randint(3, 14)),
                                             "notes": f"Loaner while their {a['brand']} {a['model']} is at {r['vendor']}"})
    spares = [s for s in spares[len(open_repairs):] if s["id"] not in retired_ids]
    borrows = []
    for _ in range(90):
        when = TODAY - timedelta(days=rng.randint(0, 330))
        pool = [e for e in active if e["_joined"] < when]
        if not pool:
            continue
        e = rng.choice(pool)
        body = {"employee_id": e["id"], "borrowed_date": when.isoformat(), "expected_return_date": (when + timedelta(days=rng.randint(1, 21))).isoformat(),
                "notes": rng.choice(BORROW_NOTES)}
        if spares and rng.random() < 0.3:
            body["asset_id"] = spares.pop()["id"]
        else:
            body["item_name"] = rng.choice(SMALL_ITEMS)
        b = await call("POST", "/borrows", json=body)
        if when < TODAY - timedelta(days=7) and rng.random() < 0.85:
            ret = min(TODAY, when + timedelta(days=rng.randint(1, 20)))
            await call("POST", f"/borrows/{b['id']}/return", json={"returned_date": ret.isoformat(), "condition": "Good"})
            borrows.append(b)
    for b in borrows[:5]:
        await call("DELETE", f"/borrows/{b['id']}")  # entries logged by mistake, now in the trash
    trash = [x for x in assets if not x.get("employee_id") and x["id"] not in retired_ids and x["asset_type"] in ("Mouse", "Keyboard", "Speaker")]
    for a in rng.sample(trash, min(6, len(trash))):
        await call("DELETE", f"/assets/{a['id']}")
    print("lending, retirements and trash done")

    # ---- records, using the record types already defined in the workspace
    types = {t["slug"]: await call("GET", f"/record-types/{t['id']}") for t in await call("GET", "/record-types")}
    made: list[tuple[str, dict, dict]] = []

    def options(slug: str, field: str) -> list[str]:
        f = next((f for f in (types.get(slug) or {}).get("fields", []) if f["slug"] == field), None)
        return [o["value"] if isinstance(o, dict) else o for o in (f or {}).get("options", [])]

    def pick(slug: str, field: str, wanted: str) -> str:
        opts = options(slug, field)
        return wanted if not opts or wanted in opts else (("Other" if "Other" in opts else opts[0]))

    renewed = 0

    async def record(slug: str, name: str, values: dict, status: str = "active") -> dict | None:
        """Create a record. Some are created with last term's date and then renewed, so they carry a renewal history."""
        nonlocal renewed
        t = types.get(slug)
        if not t:
            return None
        fields = {f["slug"]: f for f in t["fields"]}
        due_key = {"subscription": "renewal_date"}.get(slug, "expiry_date")
        renew_from = None
        if slug != "bitlocker_keys" and values.get(due_key) and rng.random() < 0.45:
            due = date.fromisoformat(values[due_key])
            old = add_months(due, -(1 if values.get("billing_cycle") == "Monthly" else 12))
            if old < TODAY < due:
                renew_from = old
        posted = {**values, due_key: renew_from.isoformat()} if renew_from else values
        vals = [{"field_id": fields[k]["id"], "value": v} for k, v in posted.items() if k in fields and v is not None]
        for f in fields.values():  # fields this script doesn't know about still get a value
            if f["slug"] not in values:
                vals.append({"field_id": f["id"], "value": filler(f, name)})
        r = await call("POST", f"/records/by-type/{t['id']}", json={"name": name, "status": status, "values": vals})
        if renew_from:
            method = (values.get("payment_method") if slug == "subscription" else "Cash" if slug == "vehicle_registration"
                      else rng.choice(["Card", "Bank transfer", "KBZPay"]))
            r = await call("POST", f"/records/{r['id']}/renew", json={
                "new_date": values[due_key], "renewed_on": min(renew_from - timedelta(days=rng.randint(0, 6)), TODAY).isoformat(),
                "cost": values.get("cost") or in_local(rng.choice([45000, 60000, 85000]), local), "currency": values.get("currency") or local,
                "payment_method": method, "payment_reference": RENEW_REFS.get(method, RENEW_REFS["Card"])(),
                "location": "Yangon Regional Transport office (YRTA)" if slug == "vehicle_registration" else rng.choice([LOCATIONS[1], "Online"]),
                "notes": "Road tax paid and licence book stamped" if slug == "vehicle_registration" else rng.choice(
                    ["Renewed for another term", "Invoice filed with Accounts", "Approved by the IT Manager", "Paid before the reminder date"])})
            renewed += 1
        made.append((slug, r, values))
        return r

    def filler(f: dict, name: str):
        opts = [o["value"] if isinstance(o, dict) else o for o in f.get("options", [])]
        if opts:
            return [rng.choice(opts)] if f["field_type"] == "multi_select" else rng.choice(opts)
        return {"date": ahead(rng.randint(10, 300)), "boolean": False, "integer": 1, "number": 1, "currency": round(rng.uniform(10, 500), 2),
                "email": f"it.admin@{email_domain}", "url": "https://example.com", "employee": rng.choice(active)["name"],
                "business_unit": rng.choice(BUSINESS_UNITS), "long_text": f"{name}: added with the sample data"}.get(f["field_type"], name)

    pay_opts = options("subscription", "payment_method") or ["Card"]
    for name, provider, category, per_seat, seats, url, cycles in SUBSCRIPTIONS:
        cycle = rng.choice(cycles)
        n_seats = rng.randint(*seats)
        months = 12 if cycle == "Yearly" else 1
        start = TODAY - timedelta(days=rng.randint(60, 1100))
        renewal = next_anniversary(start, months)
        reseller = rng.random() < 0.3
        usd = round(per_seat * n_seats * months * (1 if cycle == "Yearly" else 1.0), 2)
        cur = local if reseller else "USD"
        cost = in_local(round(usd * USD_MMK / 1000) * 1000, local) if reseller else usd
        auto = not reseller and rng.random() < 0.75
        status = "active" if renewal >= TODAY or auto else rng.choice(["expired", "cancelled"])
        unit = "device" if "ESET" in name else "instance" if "Lightsail" in name else "seat"
        await record("subscription", name, {
            "provider": provider, "category": pick("subscription", "category", category),
            "account_username": f"it.admin@{email_domain}", "cost": cost, "currency": cur, "billing_cycle": cycle,
            "start_date": start.isoformat(), "renewal_date": renewal.isoformat(), "auto_renewal": auto,
            "payment_method": rng.choice([p for p in pay_opts if p != "Card"] or pay_opts) if reseller else ("Card" if "Card" in pay_opts else pay_opts[0]),
            "url": url, "vendor_name_if_any": rng.choice(["BIM", "InyaLand"]) if reseller else "Bought directly from the provider",
            "vendor_url": "https://www.bim.com.mm" if reseller else url,
            "notes": f"{n_seats} {unit}{'s' if n_seats > 1 else ''} at ${per_seat:.2f} per {unit} per month, billed {cycle.lower()}."
                     + (f" Paid in {cur} through the reseller at about {USD_MMK:,} {cur}/USD." if reseller and local == "MMK" else "")}, status=status)

    reg_opts = options("domain", "registrar") or list(REGISTRAR_PRICE)
    for bu, names in DOMAIN_NAMES.items():
        for dn in names:
            registrar = rng.choice(reg_opts)
            base, privacy = REGISTRAR_PRICE.get(registrar, (20.0, 9.99))
            tld = "." + dn.split(".")[-1]
            reg = TODAY - timedelta(days=rng.randint(300, 3300))
            expiry = next_anniversary(reg, 12)
            auto = rng.random() < 0.7
            has_privacy = privacy == 0 or rng.random() < 0.6
            await record("domain", dn, {
                "domain_name": dn, "registrar": registrar, "registration_date": reg.isoformat(), "expiry_date": expiry.isoformat(),
                "auto_renewal": auto, "cost": round(base + TLD_EXTRA.get(tld, 0), 2), "currency": "USD", "domain_privacy": has_privacy,
                "cost_in_usd_domain_privacy": privacy if has_privacy else 0, "account": f"{registrar} customer #{rng.randint(10_000_000, 99_999_999)}",
                "url": f"https://{dn}", "dns_provider": rng.choice(["Cloudflare", "Cloudflare", f"{registrar} DNS", "AWS Route 53"]),
                "notes": f"{bu} website and email." + (" MX records point to Microsoft 365." if tld == ".com" else " Redirects to the main site.")},
                status="active" if expiry >= TODAY or auto else "expired")

    # Licences: one Microsoft 365 seat per person; some first held by someone who later resigned.
    plans = options("license", "license_plan") or list(LICENSE_PRICES)
    resellers = options("license", "reseller") or ["BIM"]
    license_cycles = options("license", "billing_cycle") or ["Yearly", "Monthly"]

    def plan_for(e: dict) -> str:
        t = e.get("title") or ""
        wanted = ("Microsoft 365 Business Premium" if t.startswith(SENIOR) or "Manager" in t
                  else "Microsoft 365 Business Basic" if e.get("department") in ("Field Services", "Logistics")
                  else rng.choice(["Microsoft 365 Business Standard", "Microsoft 365 Business Standard", "Microsoft 365 Apps for Business"]))
        if rng.random() < 0.12:
            wanted = rng.choice(plans)
        return wanted if wanted in plans else rng.choice(plans)

    licence_holders = rng.sample([e for e in active if e["_joined"] < TODAY - timedelta(days=60)], min(170, len(active)))
    transfers, used_originals = [], set()
    for e in licence_holders:
        original = e
        if resigned and rng.random() < 0.18:
            earlier = [r for r in resigned if r["_left"] and r["_left"] < TODAY - timedelta(days=20) and r["id"] not in used_originals]
            if earlier:
                original = rng.choice(earlier)
                used_originals.add(original["id"])
        plan = plan_for(e)
        cycle = "Yearly" if "Yearly" in license_cycles and rng.random() < 0.75 else license_cycles[-1]
        if original is e:
            bought = max(e["_joined"], TODAY - timedelta(days=rng.randint(60, 1400)))
        else:  # bought while the first holder still worked here
            bought = original["_joined"] + timedelta(days=rng.randint(0, max(1, (original["_left"] - original["_joined"]).days - 30)))
        months = 12 if cycle == "Yearly" else 1
        expiry = next_anniversary(bought, months)
        price = LICENSE_PRICES.get(plan, 12.5) * (12 if cycle == "Yearly" else 1.2)
        r = await record("license", f"{plan} - {original['name']}", {
            "license_plan": plan, "reseller": rng.choice(resellers), "assigned_to": original["name"], "email_address": original["email"],
            "business_unit": original["business_units"][0], "purchase_date": bought.isoformat(), "expiry_date": expiry.isoformat(),
            "auto_renewal": rng.random() < 0.85, "cost": round(price, 2), "currency": "USD", "billing_cycle": cycle,
            "notes": f"Seat for {original['title'] or 'staff'} in {original['department']}. Renewed with the {cycle.lower()} Microsoft order."})
        if r and original is not e:
            transfers.append((r, original, e))
    # Shared accounts: some hold a licence of their own, one still needs it, shared mailboxes work without.
    mailbox = next((p for p in ("Microsoft 365 Business Basic", "Exchange Online (Plan 1)") if p in plans), plans[0])
    for i, (name, local, wants, note) in enumerate([
            ("HR", "hr", "has", "Applications and staff questions. Read by the HR team."),
            ("Finance", "finance", "has", "Supplier invoices arrive here."),
            ("Sales", "sales", "has", "Enquiries from the website."),
            ("Events", "events", "needs", "Used for registrations; needs its own calendar and Teams sign-in."),
            ("Hello", "hello", "no", "General enquiries. A shared mailbox, no licence needed."),
            ("Reception", "reception", "no", "Front desk mailbox, opened from the receptionists' own accounts.")]):
        owner = active[i * 3 % len(active)]
        account = await call("POST", "/shared-accounts", json={
            "name": name, "email": f"{local}@{email_domain}", "business_unit": owner["business_units"][0], "responsible_ids": [owner["id"], *([active[i * 3 % len(active) + 1]["id"]] if i % 2 == 0 else [])],
            "needs_license": wants != "no", "notes": note})
        if wants == "has" and types.get("license"):
            bought = TODAY - timedelta(days=200 + i * 40)
            await record("license", f"{mailbox} - {name}", {
                "license_plan": mailbox, "reseller": resellers[0], "assigned_to": name, "email_address": account["email"],
                "business_unit": account["business_unit"], "purchase_date": bought.isoformat(), "expiry_date": next_anniversary(bought, 12).isoformat(),
                "auto_renewal": True, "cost": round(LICENSE_PRICES.get(mailbox, 6) * 12, 2), "currency": "USD", "billing_cycle": "Yearly",
                "notes": f"For the shared account {account['email']}."})
    if (types.get("license") or {}).get("track_ownership"):
        # The seat history's first entry: the person the licence was bought for, from the purchase date.
        for slug, r, v in made:
            if slug != "license" or not r:
                continue
            first = (await call("GET", f"/records/{r['id']}/assignments"))[-1]
            holder = next((e for e in employees if e["name"] == v["assigned_to"]), None)
            await call("PUT", f"/records/{r['id']}/assignments/{first['id']}", json={
                "employee_id": holder["id"] if holder else None, "effective_date": v["purchase_date"],
                "notes": "Seat issued when the licence was bought"})
    else:
        transfers = []  # seat history needs ownership tracking on the licence type
    for r, old, new in transfers:
        when = min(TODAY, old["_left"] + timedelta(days=rng.randint(1, 10)))
        await call("POST", f"/records/{r['id']}/assignments", json={
            "employee_id": new["id"], "business_unit": new["business_units"][0], "effective_date": when.isoformat(), "reason": "Resignation",
            "notes": f"Seat moved from {old['name']} after they left on {old['_left'].isoformat()}; mailbox converted to shared."})
    moved = {r["id"] for r, _, _ in transfers}
    movers = [r for slug, r, v in made if slug == "license" and r and r["id"] not in moved][:12]
    for r in movers if transfers or (types.get("license") or {}).get("track_ownership") else []:
        e = rng.choice(active)
        await call("POST", f"/records/{r['id']}/assignments", json={
            "employee_id": e["id"], "business_unit": e["business_units"][0], "effective_date": ago(rng.randint(1, 90)), "reason": "Transfer",
            "notes": "Reallocated during the department restructure"})
    print(f"{len(transfers)} licence seats moved after resignations")

    # Vehicles: Myanmar plates; yearly road licence renewal.
    plates = set()
    for _ in range(26):
        region = rng.choices(list(PLATE_REGIONS), list(PLATE_REGIONS.values()))[0]
        plate = f"{region} {rng.randint(1, 9)}{rng.choice('ABCDEFGHJKLMNPQRSTUVWXYZ')}/{rng.randint(1000, 9999)}"
        if plate in plates:
            continue
        plates.add(plate)
        make, model = rng.choice(VEHICLES)
        expiry = next_anniversary(TODAY - timedelta(days=rng.randint(30, 1500)), 12)
        await record("vehicle_registration", f"{make} {model} ({plate})", {"vehicle_number": plate, "expiry_date": expiry.isoformat(), "auto_renewal": False},
                     status="active" if expiry >= TODAY else "expired")

    # BitLocker: every Windows laptop that is still in service, with whoever holds it.
    current = {a["id"]: a for a in (await call("GET", "/assets", params={"asset_type": "Laptop", "page_size": 500}))["items"]}
    for a in assets:
        cur = current.get(a["id"])
        if a["asset_type"] != "Laptop" or not cur or not str(a["specs"].get("os", "")).startswith("Windows") or cur["condition_status"] == "Written-Off":
            continue
        holder = (cur.get("employee") or {}).get("name") or cur.get("borrower_name") or f"IT Store Room (spare at {cur.get('location') or 'IT Store Room'})"
        await record("bitlocker_keys", f"{a['brand']} {a['model']} - {a['serial_number']}",
                     {"laptop_s_serial_number": a["serial_number"], "who_s_using_the_key": holder})
    print(f"{len(made)} records")

    # ---- per-record renewal timing, archive and trash
    for slug, r, v in rng.sample(made, 40):
        if r and slug != "bitlocker_keys":
            await call("PUT", f"/records/{r['id']}/renewal-options", json={"renew_before_days": rng.choice([7, 14, 30])})
    cancelled = [r for slug, r, v in made if r and r.get("status") == "cancelled"]
    for r in cancelled:
        await call("POST", f"/records/{r['id']}/archive")
    gone = [r for slug, r, v in made if r and slug == "vehicle_registration" and r.get("status") == "expired"][:3]
    for r in gone:
        await call("DELETE", f"/records/{r['id']}")  # vehicles sold, now in the trash
    print(f"{renewed} renewals recorded")

    # ---- reminders: a message on each rule, a template per type
    for t in types.values():
        if t.get("reminder_field_id"):
            await call("PUT", f"/reminders/types/{t['id']}/message", json={"template": (
                "<b>{record_name}</b> ({record_type}) is due on {renewal_date}: {days_remaining} days left.\n\nView record: {record_url}")})
    for rule in await call("GET", "/reminders/rules"):
        await call("PUT", f"/reminders/rules/{rule['id']}", json={"template": (
            "Reminder ({reminder_name}): <b>{record_name}</b> renews on {renewal_date}, {days_remaining} days from today.\n\n{record_url}")})

    # ---- custom roles, exchange rates, queued reports, one pending auto number
    perms = {p["name"]: p["id"] for p in await call("GET", "/users/permissions")}
    existing_roles = {r["name"] for r in await call("GET", "/users/roles")}
    for name, desc, wanted in [("Finance reviewer", "Reads records and renewal reports for budgeting", ["record.view", "record_type.view", "report.view", "report.export"]),
                               ("Helpdesk intern", "Views assets and logs repairs and borrows", ["asset.view", "employee.view", "itlog.view", "itlog.manage"])]:
        if name not in existing_roles:
            await call("POST", "/users/roles", json={"name": name, "description": desc, "permission_ids": [perms[p] for p in wanted if p in perms]})
    base_rates = {"USD": 4400, "THB": 128, "SGD": 3280, "EUR": 4750, "CNY": 610}
    if local == "MMK":
        for weeks in range(26, -1, -1):
            day = TODAY - timedelta(days=weeks * 7)
            for code, base in base_rates.items():
                drift = 1 + 0.02 * ((26 - weeks) / 26) + rng.uniform(-0.008, 0.008)
                await call("POST", "/settings/exchange-rates", json={"currency": code, "rate": round(base * drift, 2), "rate_date": day.isoformat(),
                                                                     "note": "Bank selling rate, Yangon" if code == "USD" else "Bank counter rate"})
    for t_slug, kind in [("subscription", "excel"), ("domain", "pdf"), ("license", "allocation")]:
        t = types.get(t_slug)
        if t:
            body = {"kind": kind, "record_type_id": t["id"]}
            if kind == "allocation":
                body.update(start=date(TODAY.year, 1, 1).isoformat(), end=date(TODAY.year, 12, 31).isoformat())
            await call("POST", "/reports/jobs", json=body)
    await call("POST", "/assets/serial-settings/Mouse/generate")  # a number handed out but not used yet
    return {"types": {s: t["id"] for s, t in types.items()}}


async def _retire(seeder_id: int) -> None:
    """The helper account stays as an ordinary Assets editor and loses its session."""
    async with AsyncSessionLocal() as db:
        seeder = (await db.execute(select(User).options(selectinload(User.roles)).where(User.id == seeder_id))).scalar_one()
        from app.db.session import use_workspace
        await use_workspace(db, seeder.workspace_id)
        seeder.is_superuser = False
        seeder.session_version += 1
        role = (await db.execute(select(Role).where(Role.name == "Assets editor"))).scalar_one_or_none()
        if role is not None and role not in seeder.roles:
            seeder.roles.append(role)
        await db.commit()


async def _finish(ws_id: int, seeder_id: int, ctx: dict) -> None:
    """Columns the API never sets on its own: ids from the old AssetWise/Renewly imports for older rows,
    notes on seat and assignment history, record-type help text and defaults, saved views for the owner."""
    from app.db.session import use_workspace
    async with AsyncSessionLocal() as db:
        await use_workspace(db, ws_id)
        p = {"ws": ws_id, "helper": seeder_id, "cut": TODAY - timedelta(days=730), "cut_logs": TODAY - timedelta(days=365)}
        for table, prefix in [("employees", "EMP"), ("assets", "AST"), ("asset_repairs", "REP"), ("asset_maintenance", "MNT"),
                              ("asset_assignments", "ASG"), ("asset_borrows", "BRW"), ("reference_items", "REF")]:
            date_col = {"employees": "join_date", "assets": "purchase_date", "asset_repairs": "repair_date", "asset_maintenance": "maintenance_date",
                        "asset_assignments": "assigned_from", "asset_borrows": "borrowed_date"}.get(table)
            cut = ":cut" if table in ("employees", "assets", "asset_assignments") else ":cut_logs"
            cond = f"{date_col} < {cut}" if date_col else "kind IN ('brand', 'location')"
            await db.execute(text(f"UPDATE {table} SET legacy_source = 'assetwise', legacy_id = 'w' || workspace_id || '-{prefix}-' || lpad(id::text, 5, '0') "  # nosec B608 (constants only)
                                  f"WHERE legacy_source IS NULL AND {cond}"), p)
        await db.execute(text("UPDATE records r SET legacy_source = 'renewly', legacy_id = 'w' || r.workspace_id || '-REC-' || lpad(r.id::text, 5, '0') "
                              "FROM record_types t WHERE t.id = r.record_type_id AND t.slug IN ('subscription', 'domain', 'license') "
                              "AND r.legacy_source IS NULL AND r.id % 3 = 0"))
        await db.execute(text("UPDATE asset_assignments SET remark = CASE WHEN assigned_to IS NULL THEN 'Issued by IT on hand-over' ELSE 'Returned to IT' END "
                              "WHERE remark IS NULL"))
        # Seat history: the first entry starts on the purchase date, not on the day the record was entered.
        await db.execute(text("""
            UPDATE record_assignments a SET effective_date = LEAST(a.effective_date, (v.value->>'value')::date),
                   notes = COALESCE(a.notes, 'Seat issued when the licence was bought'), created_by = COALESCE(a.created_by, :helper),
                   employee_id = COALESCE(a.employee_id, (SELECT e.id FROM employees e WHERE e.name = a.employee_name LIMIT 1))
            FROM record_values v JOIN record_fields f ON f.id = v.field_id AND f.slug = 'purchase_date'
            WHERE v.record_id = a.record_id AND a.reason = 'Initial assignment'"""), p)
        for slug, desc in TYPE_DESCRIPTIONS.items():
            await db.execute(text("UPDATE record_types SET description = :d WHERE slug = :s AND (description IS NULL OR description = '')"), {"d": desc, "s": slug})
        await db.execute(text("UPDATE record_types SET description = COALESCE(description, name || ' records'), "
                              "created_by = COALESCE(created_by, (SELECT id FROM users WHERE is_owner LIMIT 1)), "
                              "renew_before_days = COALESCE(renew_before_days, CASE slug WHEN 'license' THEN 30 WHEN 'domain' THEN 14 ELSE 7 END), "
                              "telegram_bot_id = COALESCE(telegram_bot_id, (SELECT id FROM telegram_bots WHERE active ORDER BY id LIMIT 1))"))
        for slug, help_text in FIELD_HELP.items():
            await db.execute(text("UPDATE record_fields SET help_text = :h WHERE slug = :s AND (help_text IS NULL OR help_text = '')"), {"h": help_text, "s": slug})
        for slug, default in FIELD_DEFAULTS.items():
            await db.execute(text("UPDATE record_fields SET default_value = :d WHERE slug = :s AND default_value IS NULL"), {"d": default, "s": slug})
        owner = (await db.execute(text("SELECT id FROM users WHERE is_owner LIMIT 1"))).scalar()
        if owner:
            await db.execute(text("DELETE FROM saved_views WHERE user_id = :o"), {"o": owner})
            views = [("Resigned staff", None, "employees", {"__tab": "resigned"}, {"field": "name", "order": "asc"},
                      ["department", "business_units", "country", "email", "joined", "status"]),
                     ("Licences expiring soon", ctx["types"].get("license"), "records", {"__tab": "expiring"}, {"field": "expiry_date", "order": "asc"},
                      ["license_plan", "assigned_to", "business_unit", "expiry_date", "cost"]),
                     ("Subscriptions not auto-renewing", ctx["types"].get("subscription"), "records", {"__tab": "auto_off"}, {"field": "renewal_date", "order": "asc"},
                      ["provider", "billing_cycle", "renewal_date", "cost", "currency", "payment_method"]),
                     ("Expired domains", ctx["types"].get("domain"), "records", {"__tab": "expired"}, {"field": "name", "order": "asc"},
                      ["registrar", "expiry_date", "auto_renewal", "dns_provider"])]
            import json
            for name, type_id, scope, filters, sort, cols in views:
                await db.execute(text("INSERT INTO saved_views (workspace_id, user_id, name, record_type_id, scope, filters, sort, visible_columns, created_at, updated_at) "
                                      "VALUES (:ws, :u, :n, :t, :s, CAST(:f AS jsonb), CAST(:o AS jsonb), CAST(:c AS jsonb), now(), now())"),
                                 {"ws": ws_id, "u": owner, "n": name, "t": type_id, "s": scope, "f": json.dumps(filters), "o": json.dumps(sort),
                                  "c": json.dumps(cols)})
        await db.commit()


# ---------------------------------------------------------------- reset
async def reset(workspace_id: int) -> None:
    """Remove the sample data of one workspace: people, assets, records and lists. Users, record types,
    reminder rules, bots and settings stay; so does the audit trail, which can't be edited."""
    from app.db.session import use_workspace
    async with AsyncSessionLocal() as db:
        await use_workspace(db, workspace_id)
        # Documents the sample colleagues uploaded, with their files. Anyone else's stay.
        from app.models.document import Document
        from app.sample_teamwork import COLLEAGUES
        docs = list((await db.execute(select(Document).join(User, User.id == Document.uploaded_by).where(User.username.in_([c[0] for c in COLLEAGUES])))).scalars())
        keys = [d.storage_key for d in docs]
        for d in docs:
            await db.delete(d)
        for stmt in [
            "DELETE FROM comments", "DELETE FROM tasks", "DELETE FROM teams",
            "DELETE FROM user_notifications", "DELETE FROM saved_views", "DELETE FROM report_jobs",
            "DELETE FROM reminder_deliveries", "DELETE FROM reminder_logs",
            "DELETE FROM records", "DELETE FROM shared_accounts", "DELETE FROM asset_borrows", "DELETE FROM assets", "DELETE FROM employees",
            "DELETE FROM reference_items", "DELETE FROM asset_type_templates", "DELETE FROM asset_serial_settings",
            "DELETE FROM departments", "DELETE FROM business_units", "DELETE FROM exchange_rates",
            "DELETE FROM roles WHERE NOT is_system AND workspace_id IS NOT NULL",
            "UPDATE users SET name = 'Zaw Min Oo', username = 'zaw.audit', email = replace(email, 'daniel.audit@', 'zaw.audit@') WHERE username = 'daniel.audit'",
        ]:
            await db.execute(text(stmt))
        await db.commit()
    from app.services.documents.storage import get_storage
    for key in keys:
        await get_storage().delete(key)
    print(f"Sample data cleared from workspace {workspace_id}.")


if __name__ == "__main__":
    from app.models.workspace import DEMO_WORKSPACE_ID

    async def _run():
        if "--add" in sys.argv:
            return await add_teamwork(DEMO_WORKSPACE_ID)
        if "--reset" in sys.argv:
            await reset(DEMO_WORKSPACE_ID)
        await main(DEMO_WORKSPACE_ID)
    asyncio.run(_run())
