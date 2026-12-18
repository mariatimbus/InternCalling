"""File names for tailored documents, identical to apps/web/src/lib/document-filename.ts.

"CV - <Full name> - <Company> - <Job title>.pdf" (or "Cover letter - ..."). Both sides are tested
against the same cases in tests/fixtures/document_filenames.json, so keep them in step.
"""

import re
import unicodedata
from typing import Literal
from urllib.parse import quote

Kind = Literal["resume", "cover-letter"]

MAX_DOCUMENT_FILENAME = 120  # the longest name, ".pdf" included
PREFIX: dict[str, str] = {"resume": "CV", "cover-letter": "Cover letter"}
SEPARATOR = " - "
EXTENSION = ".pdf"
_EDGES = re.compile(r"^[.\s]+|[.\s]+$")
_TRAILING = re.compile(r"[\s.-]+$")


def _kept(char: str) -> bool:
    # JavaScript's [\p{L}\p{M}\p{N} ._-]: letters, marks and numbers of any script, space, . _ -
    return char in " ._-" or unicodedata.category(char)[0] in "LMN"


def clean_filename_part(value: str | None) -> str:
    """Keeps letters (with diacritics), digits, spaces and . _ -; anything else becomes a space."""
    text = "".join(c if _kept(c) else " " for c in unicodedata.normalize("NFC", value or ""))
    text = re.sub(r"\s+", " ", text).strip()
    # A leading or trailing dot would hide the file or be dropped by some systems.
    return _EDGES.sub("", text)


def _cut(value: str, length: int) -> str:
    """Cuts to `length` characters, without a trailing space, dot or hyphen."""
    return _TRAILING.sub("", value[: max(0, length)])


def document_filename(
    kind: Kind = "resume",
    full_name: str | None = None,
    company: str | None = None,
    title: str | None = None,
) -> str:
    """A missing part drops its segment; the job title is shortened first to stay within 120."""
    limit = MAX_DOCUMENT_FILENAME - len(EXTENSION)
    head = [
        p for p in (PREFIX[kind], clean_filename_part(full_name), clean_filename_part(company)) if p
    ]
    job = clean_filename_part(title)

    def size(parts: list[str]) -> int:
        return len(SEPARATOR.join(parts))

    if job and size([*head, job]) > limit:
        job = _cut(job, limit - size(head) - len(SEPARATOR))
    name = [p for p in (*head, job) if p]
    # A very long name or company: the title is gone, so shorten the whole name instead.
    return _cut(SEPARATOR.join(name), limit) + EXTENSION


def content_disposition(filename: str, kind: Literal["inline", "attachment"] = "attachment") -> str:
    """An ASCII filename for older clients and the exact UTF-8 name in filename* (RFC 6266/5987)."""
    base = clean_filename_part(re.sub(r"\.pdf$", "", filename, flags=re.IGNORECASE)) or "CV"
    exact = base + EXTENSION
    folded = "".join(
        c
        for c in unicodedata.normalize("NFKD", base)
        if not unicodedata.category(c).startswith("M")
    )
    ascii_name = re.sub(r'["\\]', "_", re.sub(r"[^\x20-\x7e]", "_", folded)) or "CV"
    # encodeURIComponent keeps A-Z a-z 0-9 - _ . ! ~; the web side also encodes ' ( ) *.
    encoded = quote(exact, safe="-_.!~")
    return f"{kind}; filename=\"{ascii_name}{EXTENSION}\"; filename*=UTF-8''{encoded}"
