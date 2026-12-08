"""Public ATS parsers. All roles go to C3; no eligibility inference or writes."""

import re
from collections.abc import Iterator
from datetime import UTC, datetime
from urllib.parse import quote, urlencode, urlsplit

from ..models import RawOpportunity
from ..normalize import clean_html
from ..scope import maybe_student_title
from .base import SourceAdapter
from .http import PublicJSONClient

PAGE_SIZE = 100
MAX_PAGES = 100
COUNTRIES = dict(
    zip(
        (
            "at be bg ch cy cz de dk ee es fi fr gb gr hr hu ie is it lt lu lv mt "
            "nl no pl pt ro se si sk us in ca"
        ).split(),
        [
            "Austria",
            "Belgium",
            "Bulgaria",
            "Switzerland",
            "Cyprus",
            "Czechia",
            "Germany",
            "Denmark",
            "Estonia",
            "Spain",
            "Finland",
            "France",
            "United Kingdom",
            "Greece",
            "Croatia",
            "Hungary",
            "Ireland",
            "Iceland",
            "Italy",
            "Lithuania",
            "Luxembourg",
            "Latvia",
            "Malta",
            "Netherlands",
            "Norway",
            "Poland",
            "Portugal",
            "Romania",
            "Sweden",
            "Slovenia",
            "Slovakia",
            "United States",
            "India",
            "Canada",
        ],
        strict=True,
    )
)


def text(value: object) -> str:
    """Return a required source field, or raise ``ValueError`` when it is missing or blank."""
    if not isinstance(value, str) or not value.strip():
        raise ValueError("expected nonblank source text")
    return value


def identity(value: object) -> str:
    """Return the source's job id as text; boards send it as a string or a number.

    ``True``/``False`` are rejected even though Python treats them as numbers.
    """
    if isinstance(value, bool) or not isinstance(value, (str, int)):
        raise ValueError("invalid posting identifier")
    return text(str(value))


def published(value: object) -> datetime | None:
    """Source publication time from ISO text or Unix seconds/milliseconds; else unknown."""
    try:
        if isinstance(value, bool):
            return None
        if isinstance(value, (int, float)):
            seconds = value / 1000 if value > 100_000_000_000 else value
            return datetime.fromtimestamp(seconds, UTC)
        if isinstance(value, str) and value.strip():
            parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
            return parsed.astimezone(UTC) if parsed.tzinfo else None
    except (ValueError, OverflowError, OSError):
        pass
    return None


def application_url(value: object) -> str:
    """Return the posting's HTTPS link, or raise ``ValueError``.

    Students are sent to this link, so plain HTTP and links with embedded
    credentials are refused.
    """
    value = text(value)
    parts = urlsplit(value)
    if parts.scheme != "https" or not parts.hostname or parts.username or parts.password:
        raise ValueError("expected official HTTPS application URL")
    return value


class ATSAdapter(SourceAdapter):
    """Shared code for one employer's public job board on one ATS platform.

    Each platform subclass knows its ``endpoint``, how to page through ``records``
    and how to ``parse_record`` its JSON. This class turns every posting into a
    ``RawOpportunity``; deciding whether it is a student role happens later, in scope.
    """

    provider: str
    official_postings = True

    def __init__(self, employer, client: PublicJSONClient | None = None):
        if employer.provider != self.provider:
            raise ValueError("employer/provider mismatch")
        self.employer = employer
        self.client = client or PublicJSONClient()
        self.source_name = employer.source_name

    def raw(self, row, *, title, url, location=None, description=None, posted=None):
        """Build the ``RawOpportunity`` every platform produces, with shared field checks."""
        if isinstance(location, str) and len(location) > 255:
            # Some boards list dozens of cities; keep the posting with a shortened list.
            location = location[:252].rsplit(",", 1)[0].rsplit(";", 1)[0] + "..."
        return RawOpportunity(
            source=self.source_name,
            source_id=identity(row["id"]),
            source_url=application_url(url),
            title=text(title),
            organization=self.employer.name,
            location=location,
            description=description,
            posted_at=published(posted),
            fetched_at=datetime.now(UTC),
        )

    def records(self) -> Iterator[dict]:
        """Yield the board's postings as raw JSON objects (one request per page)."""
        raise NotImplementedError

    def fetch(self):
        """Yield each posting the board publishes, parsed.

        One malformed posting does not stop the others: the valid ones are still
        yielded, then the board is reported as failed so the problem is visible.
        """
        malformed = False
        for row in self.records():
            try:
                yield self.parse_record(row)
            except (ValueError, TypeError, KeyError, AttributeError):
                # Keep valid siblings; fail the company visibly after processing them.
                malformed = True
        if malformed:
            raise ValueError("one or more postings could not be parsed")


class GreenhouseAdapter(ATSAdapter):
    """Greenhouse: one request returns every job with its description."""

    provider = "greenhouse"

    @property
    def endpoint(self):
        return f"https://boards-api.greenhouse.io/v1/boards/{self.employer.identifier}/jobs"

    def records(self):
        payload = self.client.get(self.endpoint + "?content=true")
        rows = payload["jobs"]
        if not isinstance(rows, list):
            raise ValueError("expected jobs array")
        yield from rows

    def parse_record(self, raw):
        return self.raw(
            raw,
            title=raw["title"],
            url=raw["absolute_url"],
            location=raw.get("location", {}).get("name"),
            description=raw.get("content"),
            posted=raw.get("first_published"),
        )


class LeverAdapter(ATSAdapter):
    """Lever: paged in steps of ``PAGE_SIZE``; EU employers use the EU API host.

    A page identical to an earlier one stops the run instead of looping forever.
    """

    provider = "lever"

    @property
    def endpoint(self):
        host = "api.eu.lever.co" if self.employer.region == "eu" else "api.lever.co"
        return f"https://{host}/v0/postings/{self.employer.identifier}"

    def records(self):
        seen = set()
        for page in range(MAX_PAGES):
            params = urlencode({"mode": "json", "skip": page * PAGE_SIZE, "limit": PAGE_SIZE})
            rows = self.client.get(self.endpoint + "?" + params)
            if not isinstance(rows, list):
                raise ValueError("expected postings array")
            signature = repr(rows)
            if rows and signature in seen:
                raise ValueError("repeated page")
            seen.add(signature)
            yield from rows
            if len(rows) < PAGE_SIZE:
                return
        raise ValueError("pagination limit reached")

    def parse_record(self, raw):
        description = raw.get("descriptionPlain") or raw.get("description") or ""
        for section in raw.get("lists", []):
            description += "\n" + text(section["text"]) + "\n" + text(section["content"])
        description += "\n" + (raw.get("additional") or "")
        return self.raw(
            raw,
            title=raw["text"],
            url=raw.get("applyUrl") or raw.get("hostedUrl"),
            location=raw.get("categories", {}).get("location"),
            description=description or None,
            posted=raw.get("createdAt"),
        )


class SmartRecruitersAdapter(ATSAdapter):
    """SmartRecruiters: paged list, plus one detail request per posting for its text.

    Detail requests are skipped for titles that cannot be student roles, which keeps
    large boards fast.
    """

    provider = "smartrecruiters"

    @property
    def endpoint(self):
        return f"https://api.smartrecruiters.com/v1/companies/{self.employer.identifier}/postings"

    def records(self):
        offset = 0
        seen = set()
        for _ in range(MAX_PAGES):
            payload = self.client.get(
                self.endpoint + "?" + urlencode({"offset": offset, "limit": PAGE_SIZE})
            )
            rows, total = payload["content"], payload["totalFound"]
            if not isinstance(rows, list) or type(total) is not int or total < 0:
                raise ValueError("invalid postings page")
            if not rows and offset < total:
                raise ValueError("truncated postings page")
            for row in rows:
                # Construct a trusted endpoint; never follow source-supplied refs.
                posting_id = quote(identity(row["id"]), safe="")
                if posting_id in seen:
                    raise ValueError("repeated posting across pages")
                seen.add(posting_id)
                name = row.get("name")
                if isinstance(name, str) and name.strip() and not maybe_student_title(name):
                    # One detail request per posting is too slow for large boards; a
                    # non-student title is out of scope, so the list row is enough.
                    yield dict(row, applyUrl=self.public_url(posting_id))
                    continue
                yield self.client.get(self.endpoint + "/" + posting_id)
            offset += len(rows)
            if offset >= total:
                return
        raise ValueError("pagination limit reached")

    def public_url(self, posting_id):
        return f"https://jobs.smartrecruiters.com/{quote(self.employer.identifier)}/{posting_id}"

    def parse_record(self, raw):
        location = raw.get("location", {})
        country = location.get("country", "")
        country = COUNTRIES.get(country.lower(), country)
        place = ", ".join(filter(None, [location.get("city"), location.get("region"), country]))
        if location.get("remote"):
            place = ", ".join(filter(None, [place, "Remote"]))
        sections = raw.get("jobAd", {}).get("sections", {})
        description = "\n".join(
            text(section["text"]) for section in sections.values() if section.get("text")
        )
        return self.raw(
            raw,
            title=raw["name"],
            url=raw["applyUrl"],
            location=place or None,
            description=description or None,
            posted=raw.get("releasedDate"),
        )


class AshbyAdapter(ATSAdapter):
    """Ashby: one request; unlisted jobs are skipped and secondary locations are joined."""

    provider = "ashby"

    @property
    def endpoint(self):
        return f"https://api.ashbyhq.com/posting-api/job-board/{self.employer.identifier}"

    def records(self):
        rows = self.client.get(self.endpoint)["jobs"]
        if not isinstance(rows, list):
            raise ValueError("expected jobs array")
        yield from (row for row in rows if row.get("isListed", True))

    def parse_record(self, raw):
        places = [raw.get("location")]
        places += [row.get("location") for row in raw.get("secondaryLocations") or []]
        country = (raw.get("address") or {}).get("postalAddress", {}).get("addressCountry")
        if isinstance(country, str) and not any(
            isinstance(p, str) and country.lower() in p.lower() for p in places
        ):
            places.append(country)  # "Paris, France" already names the country
        if raw.get("isRemote") or raw.get("workplaceType") == "Remote":
            places.append("Remote")
        place = ", ".join(dict.fromkeys(p for p in places if isinstance(p, str) and p.strip()))
        return self.raw(
            raw,
            title=raw["title"],
            url=raw.get("jobUrl") or raw.get("applyUrl"),
            location=place or None,
            description=raw.get("descriptionPlain"),
            posted=raw.get("publishedAt"),
        )


# Newest first; ten pages (~2,500 postings) stay well inside the board's rate limit.
ARBEITNOW_PAGES = 10


# Arbeitnow appends a link back to its own listings ("Find more English Speaking Jobs in
# Germany on Arbeitnow"). It is site navigation, not part of the posting.
ARBEITNOW_FOOTER = re.compile(
    r"(?:<p>)?\s*Find\s+(?:more\s+)?<a\b[^>]*>[^<]{0,80}</a>\s*on\s+Arbeitnow(?:\s*</a>)?(?:\s*</p>)?",
    re.I,
)


# Arbeitnow sometimes puts a job title in company_name ("Signal Processing Engineer (f/m/d)").
JOB_TITLE_WORDS = re.compile(
    r"[()]|\b(?:engineer|developer|intern(?:ship)?|manager|scientist|analyst|specialist|"
    r"consultant|designer|researcher|architect|assistant|trainee|werkstudent\w*|praktik\w*|"
    r"working\s+student|m/w/d|f/m/d|w/m/d)\b",
    re.I,
)
ARBEITNOW_COMPANY_SLUG = re.compile(r"/companies/([a-z0-9]+(?:-[a-z0-9]+)*)/", re.I)
# "Harmattan AI is a next-generation ...", "At Harmattan AI, we ..." near the top of the text.
STATED_COMPANY = re.compile(
    r"(?:^|\n)(?:At )?([A-Z][\w&.'-]*(?: [A-Z][\w&.'-]*){0,3})(?: is (?:a|an|the)\b|, we\b)"
)


def _capitals(value: str) -> int:
    return sum(char.isupper() for char in value)


def _slugify(value: str) -> str:
    return "-".join(re.findall(r"[a-z0-9]+", value.lower()))


def arbeitnow_company(name: str, url: str, description: str | None) -> str:
    """The real company when Arbeitnow's company_name is a job title; else the feed's name.

    Order: the company slug in the posting URL (unless the slug is just the job title),
    then the company the description names in its opening lines. Nothing found: unchanged.
    """
    text_ = clean_html(description) or ""
    if not JOB_TITLE_WORDS.search(name):
        # Arbeitnow title-cases names ("Harmattan Ai"); restore capitals the text uses.
        found = re.search(r"\b" + re.escape(name) + r"\b", text_, re.I)
        spelled = found.group(0) if found else name
        return spelled if not spelled.isupper() and _capitals(spelled) > _capitals(name) else name
    slug = ARBEITNOW_COMPANY_SLUG.search(url)
    if slug and slug.group(1).lower() != _slugify(name):
        words = slug.group(1).split("-")
        spelled = re.search(r"\b" + r"[\s-]+".join(map(re.escape, words)) + r"\b", text_, re.I)
        return spelled.group(0) if spelled else " ".join(word.capitalize() for word in words)
    stated = STATED_COMPANY.search(text_[:600])
    if stated and not JOB_TITLE_WORDS.search(stated.group(1)):
        return stated.group(1)
    return name


class ArbeitnowAdapter(ATSAdapter):
    """Public multi-company board (free API; postings link back to Arbeitnow)."""

    provider = "arbeitnow"
    official_postings = False
    # The public feed is a limited, changing window of the newest postings. In the
    # launch data review (Dec 2026) 48 of 55 postings missing from it were still open, so a
    # posting's absence must not hide it.
    complete_listing = False
    endpoint = "https://www.arbeitnow.com/api/job-board-api"
    # The board only lists jobs in Europe; small towns rarely carry a country name.
    european_source = True

    def records(self):
        seen = set()
        for page in range(1, ARBEITNOW_PAGES + 1):
            payload = self.client.get(f"{self.endpoint}?page={page}")
            rows = payload["data"]
            if not isinstance(rows, list):
                raise ValueError("expected data array")
            for row in rows:
                if row.get("slug") not in seen:
                    seen.add(row.get("slug"))
                    yield row
            if not rows or not (payload.get("links") or {}).get("next"):
                return

    def parse_record(self, raw):
        place = raw.get("location") or ""
        if raw.get("remote"):
            place = ", ".join(filter(None, [place, "Remote"]))
        record = self.raw(
            dict(raw, id=raw["slug"]),
            title=raw["title"],
            url=raw["url"],
            location=place or None,
            description=ARBEITNOW_FOOTER.sub("", raw.get("description") or "") or None,
            posted=raw.get("created_at"),
        )
        company = arbeitnow_company(text(raw["company_name"]), raw["url"], raw.get("description"))
        return record.model_copy(update={"organization": company[:255]})
