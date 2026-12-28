"""The waiter's fixed sentences and the keyword checks that route a question to code.

Urdu and Arabic texts are draft translations, like the guest dictionaries. Allergen names
match apps/guest-web/src/i18n/{en,ur,ar}.ts.
"""

from __future__ import annotations

import re

TEXT: dict[str, dict[str, str]] = {
    "en": {
        "allergy_named": "I can't confirm a dish is safe for an allergy. {dish} lists: "
        "{allergens}. Please check with staff.",
        "allergy_none_listed": "I can't confirm a dish is safe for an allergy. {dish} lists no "
        "allergens, but please check with staff.",
        "allergy_plain": "I can't confirm a dish is safe for an allergy. Please check with staff.",
        "allergy_unverified": "I can't confirm a dish is safe for an allergy. "
        "{dish}'s allergens haven't been confirmed by the venue. "
        "Please check with staff.",
        "unavailable": "Your waiter can't answer that right now — please ask a member of staff.",
        "signature": "The kitchen's signature: {dishes}.",
        "most_ordered": "Guests order these most: {dishes}.",
        "serves": "serves {n}",
        "serves_one": "serves {n}",
        "spice_level": "{dish} is {level}.",
        "spice_unknown": "The venue hasn't said how spicy {dish} is — please ask a member of "
        "staff.",
        "spice_mild_list": "Not spicy or mild: {dishes}.",
        "spice_no_mild": "I don't have mild dishes listed — please ask a member of staff.",
        "spice_choice": "{dish}: you choose how spicy — {choices}.",
        "group": "For {n} people: {dishes}.",
        "group_none": "I can't plan for your group from the menu details I have — please ask "
        "a member of staff.",
        "wifi": "Wi-Fi: {name} · password: {password}",
        "wifi_open": "Wi-Fi: {name} — no password needed.",
        "wifi_ask_staff": "Please ask a member of staff for the Wi-Fi.",
        "wifi_none": "This venue hasn't added its Wi-Fi here — please ask staff.",
        "ready_cooking": "Your order went to the kitchen {n} min ago; it usually takes "
        "about {m} min.",
        "ready_cooking_plain": "Your order went to the kitchen {n} min ago.",
        "ready_pay": "Your order goes to the kitchen once staff confirm your payment.",
        "ready_waiting": "Your first order is waiting for staff to approve it.",
        "ready_done": "Your order is ready.",
        "ready_none": "You haven't ordered yet.",
        "sold_out": "{dish} is sold out today.",
        "sold_out_alts": "From the same section: {dishes}.",
    },
    # draft translation
    "ur": {
        "allergy_named": "میں کسی ڈش کے الرجی کے لیے محفوظ ہونے کی تصدیق نہیں کر سکتا۔ {dish} میں "
        "یہ درج ہیں: {allergens}۔ براہِ کرم عملے سے تصدیق کریں۔",
        "allergy_none_listed": "میں کسی ڈش کے الرجی کے لیے محفوظ ہونے کی تصدیق نہیں کر سکتا۔ "
        "{dish} میں کوئی الرجن درج نہیں، پھر بھی براہِ کرم عملے سے تصدیق کریں۔",
        "allergy_plain": "میں کسی ڈش کے الرجی کے لیے محفوظ ہونے کی تصدیق نہیں کر سکتا۔ "
        "براہِ کرم عملے سے تصدیق کریں۔",
        "allergy_unverified": "میں کسی ڈش کے الرجی کے لیے محفوظ ہونے کی تصدیق نہیں کر سکتا۔ "
        "{dish} کے الرجن کی ریستوران نے ابھی تصدیق نہیں کی۔ "
        "براہِ کرم عملے سے پوچھ لیں۔",
        "unavailable": "آپ کا ویٹر ابھی اس کا جواب نہیں دے سکتا — براہِ کرم عملے کے کسی رکن "
        "سے پوچھیں۔",
        "signature": "باورچی خانے کی خاص ڈشیں: {dishes}۔",
        "most_ordered": "مہمان سب سے زیادہ یہ منگواتے ہیں: {dishes}۔",
        "serves": "{n} افراد کے لیے",
        "serves_one": "{n} فرد کے لیے",
        "spice_level": "{dish} {level} ہے۔",
        "spice_unknown": "ریستوران نے نہیں بتایا کہ {dish} کتنا تیکھا ہے — براہِ کرم عملے سے "
        "پوچھیں۔",
        "spice_mild_list": "کم تیکھی یا بغیر تیکھی ڈشیں: {dishes}۔",
        "spice_no_mild": "میرے پاس کم تیکھی ڈشوں کی فہرست نہیں — براہِ کرم عملے سے پوچھیں۔",
        "spice_choice": "{dish} میں تیکھا پن آپ خود چنیں: {choices}۔",
        "group": "{n} افراد کے لیے: {dishes}۔",
        "group_none": "مینو کی معلومات سے میں آپ کے گروپ کے لیے تجویز نہیں دے سکتا — براہِ کرم "
        "عملے سے پوچھیں۔",
        "wifi": "وائی فائی: {name} · پاس ورڈ: {password}",
        "wifi_open": "وائی فائی: {name} — پاس ورڈ کی ضرورت نہیں۔",
        "wifi_ask_staff": "وائی فائی کے لیے براہِ کرم عملے کے کسی رکن سے پوچھیں۔",
        "wifi_none": "اس جگہ نے یہاں اپنا وائی فائی شامل نہیں کیا — براہِ کرم عملے سے پوچھیں۔",
        "ready_cooking": "آپ کا آرڈر {n} منٹ پہلے کچن میں گیا؛ عام طور پر تقریباً {m} منٹ لگتے ہیں۔",
        "ready_cooking_plain": "آپ کا آرڈر {n} منٹ پہلے کچن میں گیا۔",
        "ready_pay": "عملے کی طرف سے ادائیگی کی تصدیق کے بعد آپ کا آرڈر کچن میں جائے گا۔",
        "ready_waiting": "آپ کا پہلا آرڈر عملے کی منظوری کا انتظار کر رہا ہے۔",
        "ready_done": "آپ کا آرڈر تیار ہے۔",
        "ready_none": "آپ نے ابھی آرڈر نہیں کیا۔",
        "sold_out": "{dish} آج ختم ہو گیا ہے۔",
        "sold_out_alts": "اسی حصے سے: {dishes}۔",
    },
    # draft translation
    "ar": {
        "allergy_named": "لا أستطيع تأكيد أن طبقًا آمن لمن لديه حساسية. {dish} يحتوي على: "
        "{allergens}. يُرجى التأكد من الموظفين.",
        "allergy_none_listed": "لا أستطيع تأكيد أن طبقًا آمن لمن لديه حساسية. لا توجد مسببات "
        "حساسية مُدرجة لـ{dish}، لكن يُرجى التأكد من الموظفين.",
        "allergy_plain": "لا أستطيع تأكيد أن طبقًا آمن لمن لديه حساسية. يُرجى التأكد من الموظفين.",
        "allergy_unverified": "لا أستطيع تأكيد أن طبقًا آمن لمن لديه حساسية. "
        "لم يتم تأكيد مسببات الحساسية في {dish} من قِبل المطعم. "
        "يُرجى التأكد من الموظفين.",
        "unavailable": "لا يستطيع النادل الإجابة عن ذلك الآن — يُرجى سؤال أحد الموظفين.",
        "signature": "أطباق المطبخ المميزة: {dishes}.",
        "most_ordered": "الأكثر طلبًا لدى ضيوفنا: {dishes}.",
        "serves": "يكفي {n}",
        "serves_one": "يكفي {n}",
        "spice_level": "{dish} {level}.",
        "spice_unknown": "لم يحدد المطعم مدى حرارة {dish} — يُرجى سؤال أحد الموظفين.",
        "spice_mild_list": "أطباق غير حارة أو خفيفة: {dishes}.",
        "spice_no_mild": "لا توجد لدي أطباق خفيفة مُدرجة — يُرجى سؤال أحد الموظفين.",
        "spice_choice": "{dish}: اختر درجة الحرارة بنفسك — {choices}.",
        "group": "لـ{n} أشخاص: {dishes}.",
        "group_none": "لا أستطيع اقتراح طلب لمجموعتكم من معلومات القائمة — يُرجى سؤال أحد الموظفين.",
        "wifi": "الواي فاي: {name} · كلمة المرور: {password}",
        "wifi_open": "الواي فاي: {name} — لا حاجة لكلمة مرور.",
        "wifi_ask_staff": "يُرجى سؤال أحد الموظفين عن الواي فاي.",
        "wifi_none": "لم يُضف هذا المكان الواي فاي هنا — يُرجى سؤال الموظفين.",
        "ready_cooking": "وصل طلبك إلى المطبخ قبل {n} دقيقة؛ يستغرق عادةً حوالي {m} دقيقة.",
        "ready_cooking_plain": "وصل طلبك إلى المطبخ قبل {n} دقيقة.",
        "ready_pay": "يصل طلبك إلى المطبخ بعد أن يؤكد الموظفون الدفع.",
        "ready_waiting": "طلبك الأول بانتظار موافقة الموظفين.",
        "ready_done": "طلبك جاهز.",
        "ready_none": "لم تطلب بعد.",
        "sold_out": "{dish} نفد اليوم.",
        "sold_out_alts": "من القسم نفسه: {dishes}.",
    },
}

ALLERGEN_NAMES: dict[str, dict[str, str]] = {
    "en": {
        "gluten": "Gluten",
        "milk": "Milk",
        "eggs": "Eggs",
        "fish": "Fish",
        "crustaceans": "Crustaceans",
        "molluscs": "Molluscs",
        "tree_nuts": "Tree Nuts",
        "peanuts": "Peanuts",
        "soy": "Soy",
        "celery": "Celery",
        "mustard": "Mustard",
        "sesame": "Sesame",
        "sulphites": "Sulphites",
        "lupin": "Lupin",
    },
    "ur": {
        "gluten": "گلوٹن",
        "milk": "دودھ",
        "eggs": "انڈے",
        "fish": "مچھلی",
        "crustaceans": "جھینگا، کیکڑا اور دیگر خول دار جانور",
        "molluscs": "سیپی، گھونگا، اسکوئڈ وغیرہ",
        "tree_nuts": "گری دار میوے (بادام، اخروٹ، کاجو وغیرہ)",
        "peanuts": "مونگ پھلی",
        "soy": "سویا",
        "celery": "سیلری (اجمود)",
        "mustard": "سرسوں",
        "sesame": "تل",
        "sulphites": "سلفائٹس",
        "lupin": "لیوپن",
    },
    "ar": {
        "gluten": "الغلوتين",
        "milk": "الحليب",
        "eggs": "البيض",
        "fish": "السمك",
        "crustaceans": "القشريات (روبيان، سلطعون، كركند)",
        "molluscs": "الرخويات (محار، حبار، بلح البحر)",
        "tree_nuts": "المكسرات (لوز، جوز، كاجو وغيرها)",
        "peanuts": "الفول السوداني",
        "soy": "الصويا",
        "celery": "الكرفس",
        "mustard": "الخردل",
        "sesame": "السمسم",
        "sulphites": "الكبريتيت",
        "lupin": "الترمس",
    },
}

SEPARATOR = {"en": ", ", "ur": "، ", "ar": "، "}

# Deliberately broad: a false match only means the guest gets the safe, fixed answer.
_ALLERGY_EN = re.compile(
    r"\b(allerg\w*|intoleran\w*|safe|nuts?|peanuts?|gluten|coeliac|celiac|dairy|lactose|"
    r"shellfish|sesame|soy|soya|milk|eggs?|fish|shrimps?|prawns?|crab|lobster|wheat|mustard|"
    r"celery|lupin|sulphites?)\b",
    re.IGNORECASE,
)
_ALLERGY_WORDS = (
    "الرجی",
    "الرجک",
    "میوے",
    "مونگ پھلی",
    "گلوٹن",
    "محفوظ",
    "حساسية",
    "مكسرات",
    "فول سوداني",
    "غلوتين",
    "جلوتين",
    "لاكتوز",
    "آمن",
    "سمسم",
)
_GENERIC = {"اور", "دیگر", "وغیرہ", "خول", "دار", "جانور", "وغيرها", "سوداني"}


def _fragments(language: str) -> tuple[set[str], set[str]]:
    """Meaningful words of each allergen name: (substrings of 3+ letters, short whole tokens)."""
    long_, short = set(), set()
    for name in ALLERGEN_NAMES[language].values():
        for word in re.split(r"[\s,،()]+", name):
            if language == "ar" and word.startswith("ال"):
                word = word[2:]
            if not word or word in _GENERIC:
                continue
            (long_ if len(word) >= 3 else short).add(word)
    return long_, short


_NAME_PARTS = [_fragments(lang) for lang in ("ur", "ar")]
_NAME_SUBSTRINGS = tuple(w for long_, _ in _NAME_PARTS for w in long_)
_NAME_TOKENS = {w for _, short in _NAME_PARTS for w in short}
_BEST_EN = re.compile(
    r"\b(best|recommend\w*|popular|signature|special\w*|favou?rite)\b", re.IGNORECASE
)
_BEST_WORDS = ("بہترین", "مشہور", "خاص", "سفارش", "أفضل", "أشهر", "تنصح", "توصي", "مميز")


def is_allergy_question(text: str) -> bool:
    return (
        bool(_ALLERGY_EN.search(text))
        or any(w in text for w in _ALLERGY_WORDS + _NAME_SUBSTRINGS)
        or not _NAME_TOKENS.isdisjoint(re.findall(r"\w+", text))
    )


# A reply that talks about an allergen AND says free / no / safe is a status claim; only data
# may make one. Dish names alone ("Fish Tikka") are not claims.
_CLAIM_EN = re.compile(
    r"\b(allerg\w*|intoleran\w*|safe|free|without|no|contains?|containing)\b", re.IGNORECASE
)
_CLAIM_WORDS = ("الرجی", "محفوظ", "نہیں", "پاک", "بغیر", "حساسية", "آمن", "خال", "بدون", "يحتوي")


def has_allergen_claim(text: str) -> bool:
    return is_allergy_question(text) and (
        bool(_CLAIM_EN.search(text)) or any(w in text for w in _CLAIM_WORDS)
    )


# Replies are spoken, so "serves four" must not slip past the digit check. Whole tokens only:
# "one" must not match inside "someone".
_WORDS = (
    "one two three four five six seven eight nine ten eleven twelve half dozen couple "
    "thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty "
    "seventy eighty ninety hundred thousand million twice doubled tripled "
    "دو تین چار پانچ چھ سات آٹھ نو دس گیارہ بارہ آدھا درجن "
    "بیس تیس چالیس پچاس ہزار "
    "واحد اثنان اثنين ثلاثة أربعة خمسة ستة سبعة ثمانية تسعة عشرة نصف دزينة "
    "عشرون عشرين ثلاثون ثلاثين خمسون خمسين مئة مائة ألف"
)
_NUMBER_WORDS = frozenset(_WORDS.split())


def has_spelled_number(text: str) -> bool:
    """A number word, or a non-ASCII digit (Arabic-Indic, Extended) the number check can't read."""
    return any(c.isdigit() and not c.isascii() for c in text) or not _NUMBER_WORDS.isdisjoint(
        w.casefold() for w in re.findall(r"\w+", text)
    )


SPICE_WORDS = ("none", "mild", "medium", "hot")  # index = menu_item.spice_level
SPICE: dict[str, dict[str, str]] = {
    "en": {"none": "not spicy", "mild": "mildly spicy", "medium": "medium spicy", "hot": "hot"},
    "ur": {
        "none": "تیکھا نہیں",
        "mild": "ہلکا تیکھا",
        "medium": "درمیانہ تیکھا",
        "hot": "کافی تیکھا",
    },
    "ar": {"none": "غير حار", "mild": "حار قليلاً", "medium": "متوسط الحرارة", "hot": "حار"},
}


def spice_word(language: str, word: str) -> str:
    return SPICE.get(language, SPICE["en"])[word]


_HOT_DRINK = r"(?!\s+(drinks?|tea|chai|coffee|chocolate|water)\b)"  # "hot drinks" is no spice
_SPICE_EN = re.compile(rf"\b(spic\w*|hot{_HOT_DRINK}|mild\w*|chill?i\w*|heat)\b", re.IGNORECASE)
_SPICE_WORDS = (
    "تیکھا",
    "تیکھی",
    "مرچ",
    "مصالحہ",
    "مسالہ",
    "حار",
    "حارة",
    "حراق",
    "حرارة",
    "خفيف",
    "شطة",
)
_MILD_EN = re.compile(
    r"\b(mild\w*|non[- ]?spicy|no spice|less spicy|not (too |very )?(spicy|hot))\b",
    re.IGNORECASE,
)
_MILD_WORDS = ("کم مرچ", "بغیر مرچ", "کم تیکھ", "تیکھا نہ", "ہلکا", "غير حار", "خفيف", "بدون شطة")


def is_spice_question(text: str) -> bool:
    return bool(_SPICE_EN.search(text)) or any(w in text for w in _SPICE_WORDS)


def wants_mild(text: str) -> bool:
    return bool(_MILD_EN.search(text)) or any(w in text for w in _MILD_WORDS)


def is_spice_group(label: str, translations: dict[str, str] | None, kind: str) -> bool:
    """A pick group where the guest chooses the heat, known by its name in any language."""
    names = [label, *(translations or {}).values()]
    return kind == "pick" and any(is_spice_question(n) for n in names)


_LIST_EN = re.compile(r"\b(any\w*|some\w*|which|what|dishes|options)\b", re.IGNORECASE)
_LIST_WORDS = ("کوئی", "کون", "کونسی", "ڈشیں", "أي", "شيء", "ماذا", "أطباق")


def asks_for_list(text: str) -> bool:
    """'Anything not spicy?' asks for dishes; 'is it mild?' asks about one."""
    return bool(_LIST_EN.search(text)) or any(w in text for w in _LIST_WORDS)


_COUNT_WORDS = {
    w: n
    for words in (
        "one two three four five six seven eight nine ten",
        "ایک دو تین چار پانچ چھ سات آٹھ نو دس",
        "واحد اثنان ثلاثة أربعة خمسة ستة سبعة ثمانية تسعة عشرة",
    )
    for n, w in enumerate(words.split(), start=1)
} | {"اثنين": 2, "اربعة": 4}
_N = "(?:\\d{1,3}|" + "|".join(sorted(_COUNT_WORDS, key=len, reverse=True)) + ")"
_PEOPLE_NOUN = "(?:people|persons?|guests|pax|افراد|لوگ|بندے|أشخاص|اشخاص|أفراد|شخص)"
# A size only counts next to a group phrase: "we are 2 naan" is an order, not a party.
_GROUP = re.compile(
    rf"(?<!\w)(?:{_N}\s+{_PEOPLE_NOUN}(?!\w)"
    rf"|(?:the|all)\s+{_N}\s+of\s+us(?!\w)"
    rf"|table\s+for\s+{_N}(?!\w)"
    rf"|(?:we are|we're|ہم|نحن)\s+{_N}(?=\s*(?:$|[,.!?،۔؟]|ہیں(?!\w))))",
    re.IGNORECASE,
)


def party_size(text: str) -> int | None:
    """How many the guest is ordering for: a number (any script) or a number word right next to
    a group phrase. 1..20 only; anything else is not a group question."""
    m = _GROUP.search(text)
    if not m:
        return None
    token = re.findall(rf"{_N}", m.group(), re.IGNORECASE)[0]
    n = int(token) if token.isdecimal() else _COUNT_WORDS[token.casefold()]
    return n if 1 <= n <= 20 else None


def is_best_question(text: str) -> bool:
    return bool(_BEST_EN.search(text)) or any(w in text for w in _BEST_WORDS)


_WIFI_EN = re.compile(r"\b(wi[- ]?fi|internet|password)\b", re.IGNORECASE)
_WIFI_WORDS = (
    "وائی فائی",
    "انٹرنیٹ",
    "پاس ورڈ",
    "واي فاي",
    "الإنترنت",
    "كلمة المرور",
)


def is_wifi_question(text: str) -> bool:
    return bool(_WIFI_EN.search(text)) or any(w in text for w in _WIFI_WORDS)


# "When": a time word alone may be a menu question, so it also needs a cue below. "Ready to" is
# about ordering or eating, not about the guest's order.
_READY_EN = re.compile(r"\b(how long|when will|ready(?!\s+to\b))\b", re.IGNORECASE)
_READY_PHRASES = ("کتنی دیر", "كم من الوقت")
# Short words match whole words only: "کب" sits inside "کباب" (kebab).
_READY_TOKENS = {"کب", "تیار", "متى", "جاهز", "جاهزا"}
# "What": the guest's own order, then the food or the wait ("لگے" / "ستغرق": "it will take").
_OWN_ORDER = re.compile(
    r"\b(my|our|order|آرڈر|میرا|میری|میرے|ہمارا|ہماری|ہمارے|(ال|لل|ل)?طلب(ي|نا)?)\b",
    re.IGNORECASE,
)
_FOOD_OR_WAIT = re.compile(
    r"\b(food|meal|it|wait|کھانا|کھانے|لگے|(ال|لل|ل)?(طعام|[أا]كل)(ي|نا)?|س?[يت]ستغرق)\b",
    re.IGNORECASE,
)
_OPENING_HOURS = ("کھل", "بند", "فتح", "مفتوح", "غلق")  # a short "when do you open?"


def asks_own_order(text: str) -> bool:
    """The guest means an order of their own ("my biryani"), not a dish on the menu."""
    return bool(_OWN_ORDER.search(text))


def is_ready_question(text: str) -> bool:
    if not (
        _READY_EN.search(text)
        or any(p in text for p in _READY_PHRASES)
        or _READY_TOKENS & set(re.findall(r"\w+", text))
    ):
        return False
    if asks_own_order(text) or _FOOD_OR_WAIT.search(text):
        return True
    # "How long?" on its own can only mean their order.
    return len(text.split()) <= 3 and not any(w in text for w in _OPENING_HOURS)


def say(language: str, key: str, **values: str) -> str:
    return TEXT.get(language, TEXT["en"])[key].format(**values)


def serves_phrase(language: str, n: str) -> str:
    """'serves 2', with Urdu's singular "فرد" when n is exactly 1."""
    return say(language, "serves_one" if n == "1" else "serves", n=n)


def separator(language: str) -> str:
    return SEPARATOR.get(language, ", ")


def allergen_list(codes: list[str], language: str) -> str:
    names = ALLERGEN_NAMES.get(language, ALLERGEN_NAMES["en"])
    return separator(language).join(names.get(c, c) for c in codes)
