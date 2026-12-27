"""Compare the name on a member's account with the name on their ID."""

import re
import unicodedata

_TITLES = {"mr", "mrs", "ms", "dr", "shri", "smt", "kumari"}


def _words(name: str) -> list[str]:
    plain = "".join(c for c in unicodedata.normalize("NFKD", name) if not unicodedata.combining(c))
    words = re.findall(r"[^\W\d_]+", plain.casefold())
    # Drop titles only in front, and never the whole name.
    while len(words) > 1 and words[0] in _TITLES:
        words = words[1:]
    return words


def names_match(account_name: str, id_name: str) -> bool:
    """True when every word of the account name is on the ID, in any order.

    An initial ("R Kumar") counts for a word that starts with it. At least one
    word must match in full, and when the ID has two words or more the account
    must show at least two, so "Anil" alone can't borrow any Anil's ID.
    """
    account, on_id = _words(account_name), _words(id_name)
    if not account or not on_id or len(account) < min(2, len(on_id)):
        return False
    left = list(on_id)
    full_matches = 0
    # Longest first, so an initial never takes the word a full match needs.
    for word in sorted(account, key=len, reverse=True):
        if word in left:
            left.remove(word)
            full_matches += len(word) > 1
            continue
        hit = next((w for w in left if len(word) == 1 or len(w) == 1 if w[0] == word[0]), None)
        if hit is None:
            return False
        left.remove(hit)
    return full_matches > 0
