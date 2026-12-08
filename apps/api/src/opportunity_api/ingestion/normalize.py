"""Deterministic, offline cleanup. Unknown source facts are never inferred."""

import html
import re
from datetime import UTC, date, datetime
from html.parser import HTMLParser
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from .models import RawOpportunity
from .report import Notice

TRACKING_PARAMS = frozenset(
    {
        "utm_source",
        "utm_medium",
        "utm_campaign",
        "utm_term",
        "utm_content",
        "utm_id",
        "gclid",
        "dclid",
        "fbclid",
        "msclkid",
        "mc_cid",
        "mc_eid",
        "igshid",
        "_ga",
        "_gl",
        "gh_src",
    }
)
MONTHS = {
    name: n
    for n, name in enumerate(
        (
            "january",
            "february",
            "march",
            "april",
            "may",
            "june",
            "july",
            "august",
            "september",
            "october",
            "november",
            "december",
        ),
        1,
    )
}
MONTHS.update({name[:3]: n for name, n in tuple(MONTHS.items())})


def clean_text(value: str | None) -> str | None:
    """Collapse all whitespace to single spaces; an empty result becomes ``None``."""
    return " ".join(value.split()) or None if value is not None else None


# The official spelling of company legal forms, keyed by their lower-case form.
# "&" and "Co." only count inside a longer legal form ("GmbH & Co. KG").
LEGAL_FORMS = {
    form.casefold(): form
    for form in (
        "GmbH", "mbH", "AG", "SE", "KG", "KGaA", "UG", "OHG", "e.V.",
        "BV", "B.V.", "NV", "N.V.", "SA", "S.A.", "SAS", "SARL", "SRL", "S.R.L.",
        "Ltd", "Ltd.", "Inc", "Inc.", "LLC", "Oy", "AB", "Co", "Co.", "&",
    )
}  # fmt: skip
_JOINERS = {"&", "co", "co."}


def clean_company(value: str | None) -> str | None:
    """Fix how a company's legal form is written, and nothing else.

    Arbeitnow sends names as employers typed them: "ofinto ag", "sportglobe gmbh",
    "Promos Consult Gmbh", sometimes with a counter ("Imap Gmbh 1"). Only the legal
    form at the end is corrected ("ofinto AG", "Imap GmbH"). The brand itself is
    kept exactly: lower-case brands such as "cureVision" or "getolo" are real
    spellings, and capitals ("ICEYE") may be too, so guessing would make them worse.
    """
    name = clean_text(value)
    if name is None:
        return None
    words = name.split(" ")
    # A short number right after a legal form is a counter, never part of the name.
    counter = words[-1].isdigit() and len(words[-1]) <= 2
    if len(words) > 2 and counter and words[-2].casefold() in LEGAL_FORMS:
        words.pop()
    start = len(words)
    while start > 1 and words[start - 1].casefold() in LEGAL_FORMS:
        start -= 1
    tail = words[start:]
    if all(word.casefold() in _JOINERS for word in tail):
        return " ".join(words)  # "Smith & Co" has no legal form to fix
    words[start:] = [LEGAL_FORMS[word.casefold()] for word in tail]
    return " ".join(words)


BLOCK_TAGS = frozenset({"p", "div", "li", "tr", "ul", "ol", "section", "h1", "h2", "h3", "h4"})
# Greenhouse and Arbeitnow send HTML escaped once ("&lt;p&gt;"); parsing that as-is
# would turn the markup into visible text instead of removing it.
ESCAPED_TAG = re.compile(r"&lt;/?[a-zA-Z][a-zA-Z0-9]*(?:\s[^&]*)?&gt;")


class _Text(HTMLParser):
    """Collects the visible text of an HTML description.

    Block tags become line breaks and list items keep a bullet, so the plain text
    still reads like the original posting. Script and style content is dropped.
    """

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.hidden: list[str] = []

    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style", "noscript", "template"}:
            self.hidden.append(tag)
        if not self.hidden and tag in BLOCK_TAGS | {"br"}:
            self.parts.append("\n")
        if not self.hidden and tag == "li":
            self.parts.append("• ")  # keeps lists recognisable in the plain-text description

    def handle_endtag(self, tag):
        if self.hidden:
            if tag == self.hidden[-1]:
                self.hidden.pop()
        elif tag in BLOCK_TAGS:
            self.parts.append("\n")

    def handle_data(self, data):
        if not self.hidden:
            self.parts.append(data)


def clean_html(value: str | None) -> str | None:
    """Turn an HTML job description into readable plain text, one paragraph per line.

    Descriptions are stored and shown as text, so markup from the source never
    reaches the page.
    """
    if value is None:
        return None
    if ESCAPED_TAG.search(value):
        value = html.unescape(value)
    parser = _Text()
    parser.feed(value)
    parser.close()
    return (
        "\n".join(filter(None, (clean_text(line) for line in "".join(parser.parts).splitlines())))
        or None
    )


def canonical_url(value: str) -> str:
    """Do not discard arbitrary query keys, fragments (SPA IDs) or path components."""
    value = value.strip()
    parts = urlsplit(value)
    if (
        parts.scheme.lower() not in {"http", "https"}
        or not parts.hostname
        or parts.username is not None
        or parts.password is not None
        or any(c.isspace() or ord(c) < 32 for c in value)
        or parts.port not in {None, 80, 443}
    ):
        raise ValueError("Expected a public HTTP(S) posting URL without credentials")
    pairs = parse_qsl(parts.query, keep_blank_values=True)
    if any(k.lower() in {"access_token", "api_key", "password", "client_secret"} for k, _ in pairs):
        raise ValueError("Credential-bearing URLs are not official public posting URLs")
    host = parts.hostname.encode("idna").decode().lower()
    if ":" in host:
        host = f"[{host}]"
    if parts.port and (parts.scheme.lower(), parts.port) not in {("http", 80), ("https", 443)}:
        host += f":{parts.port}"
    query = urlencode([(k, v) for k, v in pairs if k.lower() not in TRACKING_PARAMS])
    return urlunsplit((parts.scheme.lower(), host, parts.path or "/", query, parts.fragment))


def parse_deadline(value: str | None) -> datetime | None:
    """Read an explicit deadline as a UTC datetime, or ``None``.

    Only unambiguous formats are accepted: ``2026-12-31``, an ISO timestamp with a
    timezone, or ``31 December 2026``. Anything else (``12/01/2026`` could be either
    day or month first) stays unknown rather than guessed.
    """
    if not value:
        return None
    value = value.strip()
    try:
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
            return datetime.combine(date.fromisoformat(value), datetime.min.time(), UTC)
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}[Tt ]\d{2}:\d{2}.*", value):
            result = datetime.fromisoformat(value)
            return result.astimezone(UTC) if result.tzinfo else None
        if match := re.fullmatch(r"(\d{1,2}) ([A-Za-z]+) (\d{4})", value):
            day, month, year = match.groups()
            if month.lower() in MONTHS:
                return datetime(int(year), MONTHS[month.lower()], int(day), tzinfo=UTC)
    except ValueError:
        pass
    return None


# Month names as they appear in descriptions: English (full and short, from MONTHS)
# and German, since many Arbeitnow postings are written in German.
DESCRIPTION_MONTHS = {
    **MONTHS,
    "sept": 9,
    "januar": 1,
    "februar": 2,
    "märz": 3,
    "maerz": 3,
    "mai": 5,
    "juni": 6,
    "juli": 7,
    "oktober": 10,
    "dezember": 12,
}
# Phrases that announce the deadline for applying. A bare "deadline" is not enough:
# descriptions also mention offer deadlines and task deadlines.
DEADLINE_CUE = re.compile(
    r"\b(?:application deadline|deadline for applications|applications? close[sd]?"
    r"|apply (?:by|before)|closing date|submit your application (?:by|before)"
    r"|bewerbungsschluss|bewerbungsfrist|bewerbungen bis)\b",
    re.IGNORECASE,
)
# What may sit between the phrase and the date: punctuation, a few linking words and
# a weekday ("Applications close on Friday, 20.12.2026").
_DEADLINE_GAP = (
    r"[\s:,–-]*(?:(?:is|on|by|until|am|bis|zum)\s+)*"
    r"(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day,?\s+"
    r"|(?:montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag),?\s+)?"
)
# Only dates that carry a year and cannot be read two ways. "10/12/2026" is left out
# on purpose (10 December or October 12?); dotted dates are always day first.
_DEADLINE_DATES = (
    re.compile(r"(?P<year>\d{4})-(?P<month>\d{2})-(?P<day>\d{2})\b"),
    re.compile(r"(?P<day>\d{1,2})\.(?P<month>\d{1,2})\.(?P<year>\d{4})\b"),
    re.compile(
        r"(?P<day>\d{1,2})(?:st|nd|rd|th|\.)?\s+(?:of\s+)?(?P<name>[^\W\d_]+)\.?,?\s+(?P<year>\d{4})\b"
    ),
    re.compile(r"(?P<name>[^\W\d_]+)\.?\s+(?P<day>\d{1,2})(?:st|nd|rd|th)?,?\s+(?P<year>\d{4})\b"),
)


# Any date with a year, in any of the forms above or with slashes. Used to notice a
# second date in the deadline's sentence ("... 15 January 2027 (or 20 January 2027
# for late entries)"), where the deadline is no longer clear.
_ANY_DATE = re.compile(
    r"\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}[./]\d{1,2}[./]\d{4}\b"
    r"|\b\d{1,2}(?:st|nd|rd|th|\.)?\s+(?:of\s+)?[^\W\d_]+\.?,?\s+\d{4}\b"
    r"|\b[^\W\d_]+\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}\b"
)
# The end of a sentence: a line break, a semicolon, or a full stop before a space.
_SENTENCE_END = re.compile(r"[\n;]|\.(?:\s|$)")


def _date_after_cue(text: str) -> tuple[datetime | None, int]:
    """Read the date that starts ``text``: the date (None if there is no complete,
    real date) and where it ends in ``text``."""
    gap = re.match(_DEADLINE_GAP, text, re.IGNORECASE)
    start = gap.end() if gap else 0
    for pattern in _DEADLINE_DATES:
        match = pattern.match(text, start)
        if match is None:
            continue
        parts = match.groupdict()
        if "name" in parts:
            month = DESCRIPTION_MONTHS.get(parts["name"].casefold())
            if month is None:
                continue
        else:
            month = int(parts["month"])
        try:
            return datetime(int(parts["year"]), month, int(parts["day"]), tzinfo=UTC), match.end()
        except ValueError:
            return None, 0  # e.g. 31.02.2027: written like a date, but not a real day
    return None, 0


def deadline_in_text(text: str | None) -> datetime | None:
    """The application deadline a description states explicitly, else None.

    Most feeds (Greenhouse, Lever, Ashby, Arbeitnow) have no deadline field, but some
    descriptions say it plainly: "Applications close on 20.12.2026". A date is taken
    only right after an application-deadline phrase and only with its year. If the
    text names two different deadlines (one per region, say), none is taken: picking
    one would be a guess, and a wrong deadline hides a posting that is still open.
    The same holds when the deadline's sentence goes on to name a second date.
    """
    if not text:
        return None
    found = set()
    for cue in DEADLINE_CUE.finditer(text):
        rest = text[cue.end() :]
        deadline, end = _date_after_cue(rest)
        if deadline is None:
            continue
        rest_of_sentence = _SENTENCE_END.split(rest[end:], maxsplit=1)[0]
        if _ANY_DATE.search(rest_of_sentence):
            return None  # "15 January 2027 (or 20 January 2027 for late entries)"
        found.add(deadline)
    return found.pop() if len(found) == 1 else None


def parse_degree(value: str | None) -> str | None:
    """Map a degree requirement to ``bachelor``, ``master`` or ``both``, or ``None``.

    Only exact degree words and joiners are recognised. Phrases like "Master's
    preferred" or "no Bachelor's" stay unknown, because guessing eligibility would
    hide postings from students who can apply.
    """
    if not value:
        return None
    text = value.lower().strip()
    if text in {"both", "bachelor", "master"}:
        return text
    # Exact vocabulary and joiners only: preferences/negations/conditions stay unknown.
    text = re.sub(r"\bbachelor(?:'s)?\b|\bb\.?sc\.?\b|\bundergraduate\b", "B", text)
    text = re.sub(r"\bmaster(?:'s)?\b|\bm\.?sc\.?\b", "M", text)
    text = re.sub(r"\b(?:or|and|degree|degrees|student|students|programme|program)\b", "", text)
    text = re.sub(r"[\s/&,.'-]+", "", text)
    return {"B": "bachelor", "M": "master", "BM": "both", "MB": "both"}.get(text)


def parse_years(value: str | None) -> list[int] | None:
    """Read the allowed study years (1 to 6) from "2nd year", "1-3" or "2, 3", or ``None``.

    A reversed range or any other wording returns ``None``: an unknown year means
    "not stated", never "open to everyone".
    """
    if not value:
        return None
    text = value.lower().strip()
    text = re.sub(r"^study years?\s+|^years?\s+", "", text)
    if match := re.fullmatch(r"([1-6])(?:st|nd|rd|th) year", text):
        return [int(match[1])]
    if match := re.fullmatch(r"([1-6])\s*(?:-|–|to)\s*([1-6])", text):
        start, end = map(int, match.groups())
        return list(range(start, end + 1)) if start <= end else None
    if re.fullmatch(r"[1-6](?:\s*(?:,|/|or|and)\s*[1-6])*", text):
        return sorted({int(n) for n in re.findall(r"\d", text)})
    return None


def normalize(raw: RawOpportunity) -> dict[str, object]:
    """Clean one raw posting into the field mapping that validation expects.

    Facts the source states but that cannot be mapped safely are left empty and
    recorded as notices for the report. An invalid URL is passed through unchanged so
    the validator can reject it with a stable reason.
    """
    notices = []
    description = clean_html(raw.description)
    deadline = parse_deadline(raw.deadline_raw)
    if deadline is None and not raw.deadline_raw:
        # The feed has no deadline field; use one the description states explicitly.
        deadline = deadline_in_text(description)
        if deadline is not None:
            notices.append(
                Notice(
                    "deadline_from_description",
                    "Deadline taken from an explicit statement in the description.",
                    review=False,
                )
            )
    degree = parse_degree(raw.degree_level_raw)
    years = parse_years(raw.study_year_raw)
    for name, original, parsed in (
        ("deadline", raw.deadline_raw, deadline),
        ("degree_level", raw.degree_level_raw, degree),
        ("study_year", raw.study_year_raw, years),
    ):
        if original and parsed is None:
            notices.append(
                Notice(
                    f"{name}_unresolved",
                    f"Explicit {name} could not be mapped without assumptions.",
                )
            )
    # Validation happens after scope. No fabricated URN; publication date only as sourced.
    url = raw.source_url
    if url:
        try:
            url = canonical_url(url)
        except ValueError:
            pass  # validator reports a safe, stable reason, without echoing this URL
    return {
        "source": raw.source,
        "source_id": raw.source_id,
        "url": url,
        "title": clean_text(raw.title),
        "organization": clean_company(raw.organization),
        "description": description,
        "location": clean_text(raw.location),
        "deadline": deadline,
        "posted_at": raw.posted_at,
        "degree_level": degree,
        "study_year": years,
        "opportunity_type": (raw.model_extra or {}).get("opportunity_type", "internship"),
        "_notices": notices,
    }
