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
    "دو تین چار پانچ چھ سات آٹھ نو دس گیارہ بارہ آدھا درجن "
    "واحد اثنان اثنين ثلاثة أربعة خمسة ستة سبعة ثمانية تسعة عشرة نصف دزينة"
)
_NUMBER_WORDS = frozenset(_WORDS.split())


def has_spelled_number(text: str) -> bool:
    """A number word, or a non-ASCII digit (Arabic-Indic, Extended) the number check can't read."""
    return any(c.isdigit() and not c.isascii() for c in text) or not _NUMBER_WORDS.isdisjoint(
        w.casefold() for w in re.findall(r"\w+", text)
    )


def is_best_question(text: str) -> bool:
    return bool(_BEST_EN.search(text)) or any(w in text for w in _BEST_WORDS)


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
