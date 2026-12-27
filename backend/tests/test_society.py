"""Cleaning and grouping housing society names."""

import pytest

from app.services.society import clean_society, group_societies, same_society, society_key


@pytest.mark.parametrize(
    "typed",
    [
        "palm grove hts.",
        "Palm Grove Heights Apartments",
        "The Palm Grove Heights CHS Ltd",
        "Palm Grove Heights, Sector 9",
        "PalmGrove Heights",
        "Palm Groove Heights",
    ],
)
def test_spellings_of_one_society_match(typed: str):
    assert same_society(society_key("Palm Grove Heights"), society_key(typed))


@pytest.mark.parametrize(
    ("one", "other"),
    [
        ("Sunrise Park Phase 1", "Sunrise Park Phase 2"),
        ("Sunrise Park East", "Sunrise Park West"),
        ("Sunrise Park I", "Sunrise Park II"),
        ("Palm Grove Heights", "Lotus Heights"),
        ("Rose", "Ross"),
    ],
)
def test_different_societies_do_not_match(one: str, other: str):
    assert not same_society(society_key(one), society_key(other))


def test_hindi_names_keep_their_vowel_signs():
    assert society_key("कमल कुंज") != society_key("कमल कंज")
    assert clean_society(" कमल  कुंज ") == "कमल कुंज"


def test_a_name_made_of_filler_words_still_has_a_key():
    assert society_key("Cooperative Housing Society") == "cooperative housing society"


@pytest.mark.parametrize("name", ["", "   ", None, " , "])
def test_blank_is_no_society(name: str | None):
    assert clean_society(name) is None


@pytest.mark.parametrize(
    "name",
    [
        "Palm Grove Heights, Tower 4",
        "Tower B Palm Grove Heights",
        "Flat no. 1203, Palm Grove Heights",
        "Palm Grove Heights B-1203",
        "Palm Grove Heights 3rd floor",
        "Palm Grove Heights 9876543210",
        "https://example.com",
        "12",
    ],
)
def test_home_details_and_non_names_are_refused(name: str):
    with pytest.raises(ValueError):
        clean_society(name)


@pytest.mark.parametrize("name", ["Ivory Towers", "House of Lotus", "Lotus 101", "Block Print Residency", "3C Lotus"])
def test_names_that_only_look_like_home_details_are_kept(name: str):
    assert clean_society(name) == name


def test_groups_show_the_most_used_spelling_busiest_first():
    rows = [
        (name, society_key(name), count)
        for name, count in [("Lotus Court", 2), ("Palm Groove Heights", 1), ("palm grove heights", 1)]
    ] + [("Palm Grove Heights", society_key("Palm Grove Heights"), 3)]
    groups = group_societies(rows)
    assert [(g.name, g.count) for g in groups] == [("Palm Grove Heights", 5), ("Lotus Court", 2)]
