"""Refuse abusive language before it is saved.

A short list of slurs and sexual insults, in English and in Hindi as people
type it in Latin and Devanagari letters. It is deliberately narrow: this is a
place where people ask for help, so words someone may need to describe what
happened to them (rape, abuse, suicide, sex) are never on it. Anything subtler
is for the people who vote on new requests, the Report button and moderators.

Apple's App Review Guideline 1.2 requires "a method for filtering objectionable
material from being posted".
"""

import re
import unicodedata

from app.core.exceptions import ValidationException

MESSAGE = "HealAll doesn't allow abusive language. Please reword this."

# Matched as whole words, after ``_plain``, so ordinary words and most names
# never match. Left out on purpose: everyday swearing (people vent when life is
# hard), caste names (people name their own), and words that are also places or
# things, like Katwa or kutiya.
_LISTED = """
    motherfucker motherfuckers cunt cunts whore whores slut sluts faggot faggots nigger niggers nigga niggas
    tranny trannies
    madarchod maderchod madharchod bhenchod behenchod bahenchod benchod bhosdike bhosdiwale bhosadike bhosdi
    chutiya chutiye chutia chutiyapa gandu gaandu randi randikhana lauda lavda lawda lodu
    haramkhor haramzada haramzadi haramzade
    मादरचोद भेनचोद बहनचोद भोसड़ीके भोसडीके चूतिया चुतिया गांडू रंडी लौड़ा हरामखोर हरामज़ादा हरामजादा हरामजादी
"""
_WORDS = frozenset(unicodedata.normalize("NFC", word) for word in _LISTED.split())

_LOOKALIKES = str.maketrans({"0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "@": "a", "$": "s", "!": "i"})
_TOKEN = re.compile(r"[^\W_]+(?:[*@$!][^\W_]+)*", re.UNICODE)


def _plain(word: str) -> set[str]:
    """The ways to read a typed word: as is, with 5lut and sluuut undone."""
    word = unicodedata.normalize("NFC", word).lower()
    if not word.isascii():
        return {word}
    read = word.translate(_LOOKALIKES)
    return {read, re.sub(r"(.)\1+", r"\1", read), re.sub(r"(.)\1{2,}", r"\1\1", read)}


def _starred(word: str) -> bool:
    """Whether ``word`` is a listed one with letters starred out, like sl*t."""
    if "*" not in word or len(word) < 4:
        return False
    pattern = re.compile(re.escape(word.lower()).replace(r"\*", r"\w"))
    return any(pattern.fullmatch(listed) for listed in _WORDS)


def is_abusive(text: str) -> bool:
    """Whether the text holds a word HealAll doesn't allow."""
    words = {unicodedata.normalize("NFC", word) for word in text.split()}
    tokens = {token for word in words for token in _TOKEN.findall(word)}
    # Devanagari vowel signs aren't word characters, so those are compared whole.
    bare = {word.strip(".,!?;:\"'()[]।") for word in words}
    if any(_plain(token) & _WORDS for token in tokens | bare):
        return True
    return any(_starred(word) for word in bare)


def check(*texts: str | None) -> None:
    """Raise a 422 with a message for the member if any of the texts is abusive."""
    if any(text and is_abusive(text) for text in texts):
        raise ValidationException(MESSAGE)
