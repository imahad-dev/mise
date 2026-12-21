"""Fixed waiter texts, allergen names and the question keyword checks (voice waiter spec)."""

import re

import pytest

from src.services.waiter_text import (
    ALLERGEN_NAMES,
    TEXT,
    allergen_list,
    asks_for_list,
    asks_own_order,
    has_allergen_claim,
    has_spelled_number,
    is_allergy_question,
    is_best_question,
    is_ready_question,
    is_spice_group,
    is_spice_question,
    is_wifi_question,
    party_size,
    say,
    serves_phrase,
    spice_word,
    wants_mild,
)

EU14 = {
    "gluten",
    "milk",
    "eggs",
    "fish",
    "crustaceans",
    "molluscs",
    "tree_nuts",
    "peanuts",
    "soy",
    "celery",
    "mustard",
    "sesame",
    "sulphites",
    "lupin",
}


@pytest.mark.parametrize(
    "q",
    [
        "Is the karahi safe for a nut allergy?",
        "does it have gluten",
        "I'm allergic to sesame",
        "کیا اس میں مونگ پھلی ہے؟",
        "مجھے الرجی ہے",
        "هل يحتوي على مكسرات؟",
        "عندي حساسية",
        "does it have milk?",
        "is there egg in it",
        "دودھ ہے؟",
        "هل فيه حليب؟",
        "هل فيه بيض؟",
    ],
)
def test_allergy_questions(q):
    assert is_allergy_question(q)


@pytest.mark.parametrize(
    "q",
    [
        "What's your best dish?",
        "how many people does the karahi feed",
        "ready in a minute?",
        "کتنے لوگوں کے لیے کافی ہے؟",
        "ما هو أفضل طبق؟",
    ],
)
def test_not_allergy_questions(q):
    assert not is_allergy_question(q)


@pytest.mark.parametrize(
    "q",
    [
        "What's your best dish?",
        "what do you recommend",
        "most popular?",
        "سب سے بہترین ڈش کون سی ہے؟",
        "ما هو أفضل طبق؟",
        "بماذا تنصح؟",
    ],
)
def test_best_questions(q):
    assert is_best_question(q)


def test_every_language_has_every_text_and_placeholder():
    assert set(TEXT) == {"en", "ur", "ar"}
    for lang, texts in TEXT.items():
        assert set(texts) == set(TEXT["en"]), lang
        for key, value in TEXT["en"].items():
            for hole in re.findall(r"\{\w+\}", value):
                assert hole in texts[key], (lang, key, hole)


def test_arabic_never_says_invoice():
    assert all("فاتورة" not in v for v in TEXT["ar"].values())


def test_allergen_names_cover_the_eu14():
    for lang in ("en", "ur", "ar"):
        assert set(ALLERGEN_NAMES[lang]) == EU14


def test_allergen_list_is_in_the_language():
    assert allergen_list(["gluten", "milk"], "en") == "Gluten, Milk"
    assert allergen_list(["gluten", "milk"], "ar") == "الغلوتين، الحليب"


@pytest.mark.parametrize(
    "reply",
    [
        "The Lamb Chops are nut-free.",
        "Our Fish Tikka is gluten free.",
        "It has no dairy.",
        "Totally safe for you.",
        "اس میں مونگ پھلی نہیں ہے",
        "هذا الطبق خالٍ من المكسرات.",
    ],
)
def test_allergen_claims(reply):
    assert has_allergen_claim(reply)


@pytest.mark.parametrize(
    "reply",
    [
        "Our Fish Tikka is £8.",
        "Our Milk Cake is the kitchen's signature.",
        "The Chicken Karahi serves 2.",
        "ہماری خاص ڈش بریانی ہے",
        "طبقنا المميز هو الكباب.",
    ],
)
def test_no_allergen_claim(reply):
    assert not has_allergen_claim(reply)


@pytest.mark.parametrize(
    "reply",
    [
        "It serves four.",
        "Feeds a couple of people.",
        "Half a dozen.",
        "یہ چار افراد کے لیے ہے",
        "يكفي ثلاثة أشخاص",
        "serves ٤",
        "serves ۴",
    ],
)
def test_spelled_or_non_latin_numbers(reply):
    assert has_spelled_number(reply)


@pytest.mark.parametrize(
    "reply",
    [
        "Ask someone, or phone us.",
        "Our Lamb Chops are £8.",
        "ہماری خاص ڈش",
        "یہ ایک مزیدار ڈش ہے",  # ایک is also the article "a"
        "طبقنا المميز",
    ],
)
def test_no_spelled_number(reply):
    assert not has_spelled_number(reply)


def test_serves_phrase_uses_the_urdu_singular_for_one():
    assert serves_phrase("ur", "1") == "1 فرد کے لیے"
    assert serves_phrase("ur", "2") == "2 افراد کے لیے"
    # a range, written with an en dash as serves_text writes it
    assert serves_phrase("ur", "3\u20134") == "3\u20134 افراد کے لیے"
    assert serves_phrase("en", "1") == "serves 1"
    assert serves_phrase("ar", "1") == "يكفي 1"


@pytest.mark.parametrize(
    ("text", "n"),
    [
        ("we are 5", 5),
        ("table for 4 people", 4),
        ("for four people please", 4),
        ("ہم \u06f5 افراد ہیں", 5),
        ("ہم تین لوگ ہیں", 3),
        ("نحن أربعة أشخاص", 4),
        ("نحن 6", 6),
        ("what's your best dish", None),
        ("how many people does it serve", None),
        ("we are 99 people", None),  # outside 1..20
        ("we are ordering 2 naan", None),
        ("ہم 2 روٹی لیں گے", None),
        ("ہم ایک پلیٹ لیں گے", None),
        ("one of us is vegan", None),
        ("we are looking for one dish", None),
        ("we are 4, what should we order?", 4),
        ("we are 4 people, what should we order?", 4),
        ("ہم 4 ہیں", 4),
        ("the 3 of us", 3),
        ("table for 2", 2),
    ],
)
def test_party_size(text, n):
    assert party_size(text) == n


@pytest.mark.parametrize(
    "text", ["is it spicy?", "how hot is the karahi", "کیا یہ تیکھا ہے؟", "هل هو حار؟", "mild?"]
)
def test_spice_questions(text):
    assert is_spice_question(text)


@pytest.mark.parametrize("text", ["what's your best dish", "any hot drinks?", "a hot chai please"])
def test_not_spice_questions(text):
    assert not is_spice_question(text)


@pytest.mark.parametrize(
    "text", ["something not spicy", "any mild dishes?", "کم مرچ والی ڈش", "شيء غير حار"]
)
def test_wants_mild(text):
    assert wants_mild(text)


@pytest.mark.parametrize("text", ["anything not spicy?", "any mild dishes?", "شيء غير حار"])
def test_asks_for_a_list(text):
    assert asks_for_list(text)


@pytest.mark.parametrize("text", ["is it mild?", "کیا یہ ہلکا ہے؟", "هل هو خفيف؟"])
def test_asks_about_one_dish(text):
    assert not asks_for_list(text)


def test_spice_words_in_each_language():
    assert spice_word("en", "mild") == "mildly spicy"
    assert spice_word("ur", "hot") == "کافی تیکھا"
    assert spice_word("ar", "none") == "غير حار"


def test_new_templates_exist_in_every_language():
    keys = {
        "spice_level",
        "spice_unknown",
        "spice_mild_list",
        "spice_no_mild",
        "spice_choice",
        "group",
        "group_none",
    }
    for lang in ("en", "ur", "ar"):
        assert keys <= TEXT[lang].keys(), lang


def test_party_size_ignores_a_huge_digit_string():
    assert party_size("table for " + "9" * 5000) is None


@pytest.mark.parametrize(
    ("label", "translations", "kind"),
    [("Spice", {}, "pick"), ("Heat", {"ur": "مرچ"}, "pick"), ("Level", {"ar": "الحرارة"}, "pick")],
)
def test_spice_groups(label, translations, kind):
    assert is_spice_group(label, translations, kind)


@pytest.mark.parametrize(
    ("label", "translations", "kind"),
    [("Leave out", {}, "leave_out"), ("Extras", {}, "add"), ("Spice", {}, "add")],
)
def test_not_spice_groups(label, translations, kind):
    assert not is_spice_group(label, translations, kind)


@pytest.mark.parametrize(
    "text",
    [
        "what's the wifi?",
        "what's the wi fi",
        "Wi-Fi password please",
        "is there internet",
        "وائی فائی کا پاس ورڈ",
        "ما هي كلمة المرور للواي فاي",
        "واي فاي؟",
    ],
)
def test_wifi_question(text):
    assert is_wifi_question(text)


@pytest.mark.parametrize("text", ["what's your best dish", "is the karahi spicy", "کراہی"])
def test_not_wifi(text):
    assert not is_wifi_question(text)


@pytest.mark.parametrize(
    "text",
    [
        "how long for my food?",
        "is it ready yet",
        "when will it come",
        "how long is the wait",
        "how long?",
        "is my order ready?",
        "is it ready?",
        "is my biryani ready?",
        "when will our food be here?",
        "کھانا کب آئے گا",
        "کتنی دیر لگے گی",
        "متى يكون جاهز",
        "كم من الوقت",
        "کب تک؟",
        "کیا میرا آرڈر تیار ہے؟",
        "ہمارا کھانا کب تک آ جائے گا؟",
        "هل طلبي جاهز؟",
        "متى سيصل طلبنا إلى الطاولة؟",
        "كم من الوقت يستغرق الطعام؟",
        "كم من الوقت سيستغرق ذلك؟",
    ],
)
def test_ready_question(text):
    assert is_ready_question(text)


@pytest.mark.parametrize(
    "text",
    [
        "can I add to my order?",
        "call the waiter",
        "سیخ کباب کیسا ہے",
        "کباب",
        "best dish",
        "hot drinks",
        "is the biryani ready to eat?",
        "what is quick, I can't wait long?",
        "how long does the chicken karahi take to cook?",
        "I'm ready to order",
        "are you ready to order?",
        "how long are you open?",
        "when do you open?",
        "آپ کب کھلتے ہیں؟",
        "کب کھلتے ہیں؟",
        "متى تفتحون؟",
        "متى يفتح المطعم؟",
        "یہ کیسے تیار ہوتا ہے؟",
        "چکن کڑاہی کتنی دیر میں پکتی ہے؟",
        "كيف يكون البرياني جاهز بسرعة؟",
    ],
)
def test_not_ready(text):
    assert not is_ready_question(text)


@pytest.mark.parametrize(
    "text", ["is my biryani ready?", "our order", "میرا آرڈر", "هل طلبي جاهز؟", "أين الطلب"]
)
def test_own_order(text):
    assert asks_own_order(text)


@pytest.mark.parametrize(
    "text", ["how long does it take?", "food in no time", "border", "کھانا کب آئے گا", "متى الطعام"]
)
def test_not_own_order(text):
    assert not asks_own_order(text)


@pytest.mark.parametrize("lang", ["en", "ur", "ar"])
def test_extras_sentences_exist(lang):
    assert "Net" in say(lang, "wifi", name="Net", password="pw")
    assert "Net" in say(lang, "wifi_open", name="Net")
    say(lang, "wifi_ask_staff")
    say(lang, "wifi_none")
    assert "6" in say(lang, "ready_cooking", n="6", m="15")
    assert "15" in say(lang, "ready_cooking", n="6", m="15")
    assert "6" in say(lang, "ready_cooking_plain", n="6")
    say(lang, "ready_pay")
    say(lang, "ready_waiting")
    say(lang, "ready_done")
    say(lang, "ready_none")
    assert "Karahi" in say(lang, "sold_out", dish="Karahi")
    assert "Handi" in say(lang, "sold_out_alts", dishes="Handi")
