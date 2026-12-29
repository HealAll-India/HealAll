"""Housing society names: cleaning what people type and grouping spellings.

Members type the name themselves, so one society arrives as "Palm Grove
Heights", "palm grove hts." or "Palm Grove Heights Apartments, Sector 9".
``society_key`` strips what doesn't tell societies apart, and ``same_society``
allows for a typo in what is left. No outside places service is involved.
"""

import re
import unicodedata
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from difflib import SequenceMatcher

MAX_LENGTH = 80

# Words that say "this is a housing society" but not which one.
_FILLER = {
    "the", "society", "soc", "housing", "apartment", "apartments", "apt", "apts", "appartment", "appartments",
    "chs", "chsl", "cghs", "cooperative", "coop", "co", "operative", "op", "ltd", "limited", "group", "and",
}  # fmt: skip
_SAME_WORD = {"hts": "heights", "ht": "heights", "height": "heights", "enc": "enclave", "ph": "phase", "gdn": "garden"}

# Parts that make two names different societies, however alike the rest is.
_DISTINCT = {
    "north", "south", "east", "west", "new", "old", "i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x",
}  # fmt: skip
_TYPO_RATIO = 0.88
_TYPO_MIN_LETTERS = 6

_HOME_DETAIL = re.compile(
    r"""\b(?:flat|tower|block|wing|floor|unit|door|house|villa|room|apartment|apt|h)\b
        [\s.:#-]*(?:no\b|number\b)?[\s.:#-]*(?:[a-z]?-?\d+[a-z]?|[a-z])\b
      | \b\d+(?:st|nd|rd|th)\s+floor\b
      | \b[a-z]{1,2}-?\d{3,}\b""",
    re.IGNORECASE | re.VERBOSE,
)
_NOT_A_NAME = re.compile(r"[<>@{}\[\]\\|]|https?:|www\.|\d{5,}", re.IGNORECASE)


def clean_society(value: str | None) -> str | None:
    """Tidy a typed society name. Blank becomes ``None``.

    Raises ``ValueError`` for anything that points at a home rather than a
    society, or that isn't a name at all.
    """
    name = " ".join(unicodedata.normalize("NFKC", value or "").split()).strip(" ,.-")
    if not name:
        return None
    if _HOME_DETAIL.search(name):
        raise ValueError("Add only the society's name, without a tower, block, floor or flat.")
    if _NOT_A_NAME.search(name) or not any(c.isalpha() for c in name):
        raise ValueError("Add only the society's name, without links or phone numbers.")
    return name


def _words(name: str) -> list[str]:
    text = unicodedata.normalize("NFKC", name).casefold().replace("'", "").replace("\u2019", "")
    # Letters, combining marks (Hindi vowel signs) and digits make words.
    spaced = "".join(c if unicodedata.category(c)[0] in "LMN" else " " for c in text)
    return spaced.split()


def society_key(name: str) -> str:
    """The part of a society's name that tells it apart, for grouping."""
    words = _words(name)
    # "Sector 9" places a society; it isn't part of its name.
    area = re.sub(r"\b(?:sector|sec)\s*\d+\s*[a-z]?\b", " ", " ".join(words)).split()
    kept = [_SAME_WORD.get(word, word) for word in area if word not in _FILLER]
    return " ".join(kept or words)[:MAX_LENGTH]


def same_society(a: str, b: str) -> bool:
    """Whether two keys name one society, allowing for spacing and a typo."""
    if a == b:
        return True
    joined_a, joined_b = a.replace(" ", ""), b.replace(" ", "")
    if joined_a == joined_b:
        return True

    def distinct(key: str) -> list[str]:
        return sorted(w for w in key.split() if w in _DISTINCT or len(w) == 1) + re.findall(r"\d+", key)

    if distinct(a) != distinct(b) or min(len(joined_a), len(joined_b)) < _TYPO_MIN_LETTERS:
        return False
    return SequenceMatcher(None, joined_a, joined_b, autojunk=False).ratio() >= _TYPO_RATIO


@dataclass
class SocietyGroup:
    """One society and how many posts name it, under any spelling."""

    name: str
    key: str
    count: int


def group_societies(rows: Iterable[tuple[str, str, int]]) -> list[SocietyGroup]:
    """Group ``(name, key, count)`` rows, showing the most used spelling.

    When two are used as often, one typed with capitals wins.
    """

    def best(spelling: tuple[str, int]) -> tuple[int, bool, str]:
        return (-spelling[1], spelling[0].islower(), spelling[0])

    names: dict[str, Counter[str]] = {}
    for name, key, count in rows:
        names.setdefault(key, Counter())[name] += count

    groups: list[SocietyGroup] = []
    shown = {key: min(spellings.items(), key=best)[0] for key, spellings in names.items()}
    for key, spellings in sorted(names.items(), key=lambda item: best((shown[item[0]], item[1].total()))):
        group = next((g for g in groups if same_society(g.key, key)), None)
        if group:
            group.count += spellings.total()
        else:
            groups.append(SocietyGroup(name=shown[key], key=key, count=spellings.total()))
    return sorted(groups, key=lambda g: (-g.count, g.name.casefold()))
