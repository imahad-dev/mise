"""Fixed waiter texts, allergen names and the question keyword checks (voice waiter spec)."""

import re

import pytest

from src.services.waiter_text import (
    ALLERGEN_NAMES,
    TEXT,
    allergen_list,
    has_allergen_claim,
    has_spelled_number,
    is_allergy_question,
    is_best_question,
    serves_phrase,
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
