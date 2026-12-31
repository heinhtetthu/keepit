"""Lets the built-in assistant answer questions typed in Burmese.

The built-in answers match English words, so a Burmese question becomes the English words they look
for ("ဒီနေ့ ဘာတွေ ကုန်မလဲ" → "today expire"). This is not a translation: unknown words are dropped.
Burmese has no spaces between words, so longer phrases are replaced before the shorter ones inside them.
"""
import re

BURMESE = re.compile(r"[\u1000-\u109f]")
_DIGITS = str.maketrans("၀၁၂၃၄၅၆၇၈၉", "0123456789")

# Whole messages.
_EXACT = {
    "hello": ("မင်္ဂလာပါ", "ဟယ်လို", "ဟိုင်း", "နေကောင်းလား", "မင်္ဂလာနံနက်ခင်းပါ", "မင်္ဂလာညနေခင်းပါ"),
    "thanks": ("ကျေးဇူး", "ကျေးဇူးပါ", "ကျေးဇူးတင်ပါတယ်", "ကျေးဇူးတင်ပါသည်", "ကျေးဇူးပဲ", "ကျေးဇူးအများကြီးတင်ပါတယ်"),
    "help": ("အကူအညီ", "လမ်းညွှန်", "ကူညီပါ", "ကူညီပါဦး"),
    "joke": ("ဟာသ", "ဟာသပြောပြပါ", "ဟာသတစ်ခုပြောပြပါ", "ဟာသလေးတစ်ခုလောက်ပြောပြပါ", "ရယ်စရာပြောပြပါ", "ရယ်စရာလေးပြောပြပါ"),
}
_WHOLE = {phrase: english for english, phrases in _EXACT.items() for phrase in phrases}
_ABILITIES = re.compile(r"^(မင်း|သင်|နင်|ဒါက)?(က)?ဘာ(တွေ|များ)?(လုပ်ပေးနိုင်|လုပ်နိုင်|ကူညီနိုင်|ကူညီပေးနိုင်|မေးလို့ရ|မေးနိုင်)(သ)?(မ)?(လဲ|လား|လည်း)?$")

_WORDS = {
    # questions
    "how many": ("ဘယ်နှစ်", "ဘယ်နှ", "ဘယ်လောက်", "စုစုပေါင်း", "အရေအတွက်", "မည်မျှ"),
    "how to": ("ဘယ်လို", "ဘယ်နည်း", "မည်သို့", "ဘာလုပ်ရ", "ဘာတွေ လုပ်ရ", "ဘာတွေလုပ်ရ", "ဘာများ လုပ်ရ", "နည်းလမ်း", "နည်းကို", "လုပ်နည်း"),
    "where": ("ဘယ်မှာ", "ဘယ်နေရာ", "ဘယ်ကနေ", "ဘယ်က", "မည်သည့်နေရာ"),
    "explain": ("ရှင်းပြ", "ဆိုတာ ဘာ", "ဆိုတာဘာ", "ဆိုတာက ဘာ", "ဆိုတာကဘာ"),
    "help": ("အကူအညီ", "ကူညီ"),
    "guide": ("လမ်းညွှန်",),
    # dates
    "overdue": ("ပြန်အပ်ရက် ကျော်", "ပြန်အပ်ရက်ကျော်", "ရက်ကျော်", "ရက် ကျော်", "ရက်လွန်", "ရက် လွန်", "နောက်ကျ", "မပြန်အပ်သေး", "ပြန်မအပ်သေး",
                "သက်တမ်းကုန်သွား", "သက်တမ်း ကုန်သွား", "သက်တမ်းကုန်ပြီး", "သက်တမ်းကုန်နေ", "သက်တမ်းလွန်"),
    "expire": ("သက်တမ်းကုန်", "သက်တမ်း ကုန်", "ကုန်ဆုံး", "ကုန်တော့", "ကုန်မ", "ကုန်ခါနီး", "သက်တမ်းစေ့", "ရက်စေ့", "သက်တမ်းတိုးရမ", "သက်တမ်းတိုးဖို့"),
    "today": ("ဒီနေ့", "ဒီကနေ့", "ယနေ့", "ယခုနေ့"),
    "tomorrow": ("မနက်ဖြန်", "နက်ဖြန်", "မနက်ဖန်"),
    "yesterday": ("မနေ့က", "မနေ့"),
    "next week": ("နောက်အပတ်", "နောက်တစ်ပတ်", "နောက် တစ်ပတ်", "လာမည့်အပတ်", "လာမယ့်အပတ်", "လာမည့် အပတ်", "လာမယ့် အပတ်", "တစ်ပတ်အတွင်း"),
    "this week": ("ဒီအပတ်", "ဒီတစ်ပတ်", "ယခုအပတ်"),
    "this month": ("ဒီလ", "ယခုလ"),
    "next month": ("နောက်လ", "လာမည့်လ", "လာမယ့်လ"),
    "year": ("မနှစ်က", "ဒီနှစ်", "ယခုနှစ်", "နောက်နှစ်", "လာမည့်နှစ်", "လာမယ့်နှစ်"),
    "last": ("ပြီးခဲ့တဲ့", "ပြီးခဲ့သော", "ပြီးခဲ့သည့်", "လွန်ခဲ့တဲ့", "လွန်ခဲ့သော"),
    # things
    "new hire": ("ဝန်ထမ်းသစ်", "ဝန်ထမ်းအသစ်", "ဝန်ထမ်း အသစ်"),
    "offboard": ("အလုပ်ထွက်", "အလုပ် ထွက်", "အလုပ်က ထွက်", "နုတ်ထွက်"),
    "assign": ("ထုတ်ပေး", "တာဝန်ပေး", "ပြောင်းပေး"),
    "borrow": ("ငှားယူ", "ငှားထား", "ငှားသွား", "ချေးယူ", "ချေးထား", "အငှား"),
    "lend": ("ငှားပေး", "ငှားရမ်း", "ချေးပေး", "ငှား", "ချေး"),
    "repair": ("ပြင်ဆင်မှု", "ပြုပြင်", "ပြင်ဆင်ခ", "စက်ပျက်", "ပျက်နေ", "ပျက်သွား"),
    "maintenance": ("ထိန်းသိမ်း",),
    "warranty": ("အာမခံ", "ဝါရန်တီ", "ဝရန်တီ", "ဝမ်ရန်တီ"),
    "laptop": ("လက်ပ်တော့", "လပ်တော့", "လက်တော့"),
    "device": ("ကွန်ပျူတာ", "စက်ပစ္စည်း", "ဖုန်း"),
    "asset": ("ပစ္စည်း", "ပိုင်ဆိုင်မှု"),
    "passkey": ("စကားဝှက် မေ့", "စကားဝှက်မေ့", "စကားဝှက်ကို မေ့"),
    "password": ("စကားဝှက်", "လျှို့ဝှက်နံပါတ်"),
    "document": ("စာရွက်စာတမ်း", "စာချုပ်", "ပြေစာ", "ဘောက်ချာ", "ဖိုင်"),
    "trash": ("အမှိုက်ပုံး", "ပြန်ယူ", "ဖျက်မိ", "ဖျက်ထား"),
    "license": ("လိုင်စင်",),
    "domain": ("ဒိုမိန်း",),
    "subscription": ("စာရင်းသွင်း",),
    "employee directory": ("ဝန်ထမ်းစာရင်း",),
    "audit": ("လုပ်ဆောင်မှု မှတ်တမ်း", "လုပ်ဆောင်မှုမှတ်တမ်း", "ဘယ်သူ ပြင်", "ဘယ်သူပြင်"),
    "reminder": ("သတိပေး",),
    "notification": ("အကြောင်းကြား",),
    "forecast": ("ခန့်မှန်း",),
    "report": ("အစီရင်ခံစာ", "ရီပို့"),
    "record type": ("record အမျိုးအစား", "record အကွက်"),
    "time zone": ("အချိန်ဇုန်",),
    "roles": ("လုပ်ပိုင်ခွင့်", "ဝင်ရောက်ခွင့်", "ခွင့်ပြုချက်"),
    "users": ("အသုံးပြုသူ",),
    "profile": ("ကိုယ်ရေးအချက်အလက်", "ပရိုဖိုင်"),
    "sign out": ("အကောင့်ထွက်", "အကောင့် ထွက်"),
    "import": ("သွင်းရ",),
    "saved view": ("သိမ်းထားတဲ့ view", "သိမ်းထားသော view"),
    "column": ("ကော်လံ",),
    "filter": ("စစ်ထုတ်",),
    "recently viewed": ("မကြာသေးမီက ကြည့်",),
    "get around": ("သွားလာ", "အသုံးပြုနည်း"),
    "theme": ("အရောင်ပြောင်း", "အမှောင်", "ဘာသာစကား"),
    "search": ("ရှာရ", "ရှာမ", "ရှာဖွေ"),
    "cost": ("ကုန်ကျစရိတ်", "စရိတ်", "ဈေးနှုန်း"),
    "archived": ("သိမ်းဆည်းထား",),
}
_PHRASES = sorted(((phrase, english) for english, phrases in _WORDS.items() for phrase in phrases), key=lambda x: -len(x[0]))
_NEXT_DAYS = re.compile(r"(?:ရက်\s*(?:ပေါင်း)?\s*(\d+)(?:\s*ရက်)?|(\d+)\s*ရက်)(?=\s*(အတွင်း)?)")
_SOON = re.compile(r"မကြာခင်|မကြာမီ|မကြာသေးခင်")


def is_burmese(text: str) -> bool:
    return bool(BURMESE.search(text))


def english_words(question: str) -> str:
    """The English words the built-in answers match on; other languages come back unchanged."""
    if not is_burmese(question):
        return question
    q = re.sub(r"[\u200b-\u200d\u2060\ufeff]", "", question).translate(_DIGITS).lower()
    whole = re.sub(r"[\s။၊?!.,\"“”]+", "", q)
    if whole in _WHOLE:
        return "tell me a joke" if _WHOLE[whole] == "joke" else _WHOLE[whole]
    if _ABILITIES.match(whole):
        return "what can you do"
    q = _NEXT_DAYS.sub(lambda m: f" next {m[1] or m[2]} days ", q)
    q = _SOON.sub(" soon ", q)
    for phrase, english in _PHRASES:
        q = q.replace(phrase, f" {english} ")
    return " ".join(BURMESE.sub(" ", q).split())
