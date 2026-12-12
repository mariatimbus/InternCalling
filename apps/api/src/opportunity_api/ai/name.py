"""The student's name from a CV header: the first line, before contact details.

Deterministic and conservative: a value is proposed only when the first meaningful
line reads as a personal name (two to five capitalised words, no digits, no job or
section words). Anything less certain returns None, so the student types it instead.
Nothing is invented: the value is taken from the header line, at most re-cased when
the CV writes it in capitals.
"""

import re

from .rules import CITIES

# Lines some CVs put above the name.
_DOCUMENT_TITLE = re.compile(
    r"^(?:curriculum\s+vitae|cv|resume|r[eé]sum[eé]|europass(?:\s+cv)?)\s*[:.]?$", re.I
)
_SEPARATORS = re.compile(r"\s*(?:\||•|·|–|—|\t|\s-\s|,|;|⋄|✉|☎)\s*")
# Where contact details start on a line written without separators.
_CONTACT = re.compile(r"\S*@\S*|\S*(?:https?:|www\.|\.com\b|\.ro\b|/)\S*|\+?\d[\d\s().-]{5,}", re.I)
_PARTICLES = {"van", "von", "der", "den", "de", "da", "di", "del", "della", "la", "le", "du"}
_WORD = re.compile(r"^[^\W\d_]+(?:[-'’][^\W\d_]+)*\.?$")
_NOT_NAME = re.compile(
    r"\b(?:student|studentă|studenta|intern|engineer|developer|inginer|programator|analyst|"
    r"designer|manager|researcher|scientist|candidate|graduate|absolvent|absolventă|"
    r"university|universitatea|faculty|facultatea|college|school|liceul|"
    r"contact|profile|profil|summary|education|educație|educatie|experience|experiență|"
    r"experienta|skills|competențe|competente|projects|proiecte|email|phone|telefon|"
    r"address|adresa|adresă|linkedin|github|portfolio|website|science|engineering|"
    r"computer|software|data|informatică|informatica|calculatoare|bachelor|master|licență)\b",
    re.I,
)
_CITIES = {city.casefold() for city in CITIES}


def _recase(word: str) -> str:
    return "".join(
        part[:1].upper() + part[1:].lower() if part.isalpha() else part
        for part in re.split(r"([-'’])", word)
    )


def _candidate(line: str) -> str | None:
    segment = _SEPARATORS.split(line, maxsplit=1)[0]
    contact = _CONTACT.search(segment)
    if contact:
        segment = segment[: contact.start()]
    segment = segment.strip(" :")
    words = segment.split()
    if not 2 <= len(words) <= 5 or len(segment) > 255 or _NOT_NAME.search(segment):
        return None
    if any(word.casefold() in _CITIES for word in words) or segment.casefold() in _CITIES:
        return None
    for index, word in enumerate(words):
        if not _WORD.match(word):
            return None
        if word.casefold() in _PARTICLES and 0 < index < len(words) - 1:
            continue
        if not word[:1].isupper():
            return None
        if word.endswith(".") and len(word) > 2:  # only initials end with a dot
            return None
    if sum(len(word.rstrip(".")) > 1 for word in words) < 2:
        return None
    if segment.isupper():
        return " ".join(_recase(word) for word in words)
    return " ".join(words)


def header_name(text: str) -> dict | None:
    """`{"value", "evidence"}` for the name at the top of the CV, or None when unsure."""
    lines = [re.sub(r"\s+", " ", line).strip() for line in text.splitlines()]
    lines = [line for line in lines if line and not _DOCUMENT_TITLE.match(line)]
    if not lines:
        return None
    # The name is the first thing on the page; a CV that starts otherwise gets no proposal.
    value = _candidate(lines[0])
    return {"value": value, "evidence": lines[0][:500]} if value else None
