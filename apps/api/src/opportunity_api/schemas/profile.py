"""Profile request/response schemas with Bachelor/Master field validation."""

import re
from datetime import datetime
from typing import Annotated
from urllib.parse import urlsplit
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from opportunity_api.models.profile import DegreeLevel, StudyYear

Preference = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
FullName = Annotated[str, StringConstraints(strip_whitespace=True, max_length=255)]

GRADUATION_YEAR_MIN = 1900
GRADUATION_YEAR_MAX = 2100


def _validate_degree_level(value: str | None) -> str | None:
    if value is not None and value not in DegreeLevel.__members__:
        allowed = ", ".join(DegreeLevel.__members__)
        raise ValueError(f"degree_level must be one of: {allowed}")
    return value


def _validate_graduation_year(value: int | None) -> int | None:
    if value is not None and not (GRADUATION_YEAR_MIN <= value <= GRADUATION_YEAR_MAX):
        raise ValueError(
            f"graduation_year must be between {GRADUATION_YEAR_MIN} and {GRADUATION_YEAR_MAX}"
        )
    return value


PHONE = re.compile(r"^\+?[0-9][0-9 ()./-]{4,30}$")
GITHUB_USER = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$")
LINK_MAX = 255


def _blank_to_none(value: str | None) -> str | None:
    value = (value or "").strip()
    return value or None


def _validate_phone(value: str | None) -> str | None:
    """A phone number as the student writes it: 6-15 digits, optional +, spaces, - . ( )."""
    value = _blank_to_none(value)
    if value is None:
        return None
    value = " ".join(value.split())
    digits = sum(char.isdigit() for char in value)
    if not PHONE.match(value) or not 6 <= digits <= 15:
        raise ValueError("phone must have 6-15 digits, with an optional +, spaces, - . or ( )")
    return value


def _split_link(value: str, name: str):
    """Parse a link typed with or without https://; only https is stored."""
    if len(value) > LINK_MAX or any(char.isspace() for char in value):
        raise ValueError(f"{name} must be a single link of at most {LINK_MAX} characters")
    if "://" not in value:
        value = "https://" + value
    parts = urlsplit(value)
    if parts.scheme.lower() != "https":
        raise ValueError(f"{name} must be an https:// link")
    host = (parts.hostname or "").lower()
    if "." not in host or parts.username or parts.password or parts.port:
        raise ValueError(f"{name} must be a link to a website")
    return host, parts.path


def _bounded(link: str, name: str) -> str:
    """The stored (normalized) link must fit the varchar(255) column, not only the input."""
    if len(link) > LINK_MAX:
        raise ValueError(f"{name} must be a link of at most {LINK_MAX} characters")
    return link


def _validate_linkedin(value: str | None) -> str | None:
    """linkedin.com/in/ana-pop, with or without https:// or www., stored as https."""
    value = _blank_to_none(value)
    if value is None:
        return None
    host, path = _split_link(value, "linkedin_url")
    if not (host == "linkedin.com" or host.endswith(".linkedin.com")) or path.strip("/") == "":
        raise ValueError("linkedin_url must be a linkedin.com profile link")
    return _bounded(f"https://{host}{path}", "linkedin_url")  # query, fragment dropped


def _validate_github(value: str | None) -> str | None:
    """A GitHub profile: "ana-pop", "github.com/ana-pop" or the full https link."""
    value = _blank_to_none(value)
    if value is None:
        return None
    if GITHUB_USER.match(value):
        user = value
    else:
        host, path = _split_link(value, "github_url")
        user = path.strip("/")
        if host not in ("github.com", "www.github.com") or not GITHUB_USER.match(user):
            raise ValueError("github_url must be a GitHub profile, github.com/<username>")
    return f"https://github.com/{user}"


def _validate_website(value: str | None) -> str | None:
    """Any https website; a link typed without https:// gets it."""
    value = _blank_to_none(value)
    if value is None:
        return None
    host, path = _split_link(value, "website_url")
    query = urlsplit(value if "://" in value else "https://" + value).query
    link = f"https://{host}{path}" + (f"?{query}" if query else "")
    return _bounded(link, "website_url")


class ContactLinks(BaseModel):
    """Phone and links for application forms; empty clears, links are stored as https."""

    phone: str | None = None
    linkedin_url: str | None = None
    github_url: str | None = None
    website_url: str | None = None

    _v_phone = field_validator("phone")(_validate_phone)
    _v_linkedin = field_validator("linkedin_url")(_validate_linkedin)
    _v_github = field_validator("github_url")(_validate_github)
    _v_website = field_validator("website_url")(_validate_website)


class ProfileResponse(BaseModel):
    """Full profile representation returned by the API."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    full_name: str = ""
    study_year: StudyYear | None = None
    interests: list[Preference] | None = Field(default=None, max_length=50)
    preferred_tech_domains: list[Preference] | None = Field(default=None, max_length=50)
    preferred_locations: list[Preference] | None = Field(default=None, max_length=50)
    remote_preferred: bool | None = None
    open_to_relocation: bool = False

    headline: str | None
    bio: str | None
    location: str | None
    resume_url: str | None
    degree_level: str | None
    field_of_study: str | None
    university: str | None
    graduation_year: int | None
    phone: str | None = None
    linkedin_url: str | None = None
    github_url: str | None = None
    website_url: str | None = None
    created_at: datetime
    updated_at: datetime


class ProfileUpsert(ContactLinks):
    """Full replacement payload for PUT /profile. Omitted fields are cleared."""

    study_year: StudyYear | None = None
    interests: list[Preference] | None = Field(default=None, max_length=50)
    preferred_tech_domains: list[Preference] | None = Field(default=None, max_length=50)
    preferred_locations: list[Preference] | None = Field(default=None, max_length=50)
    remote_preferred: bool | None = None
    open_to_relocation: bool = False

    headline: str | None = Field(default=None, max_length=255)
    bio: str | None = None
    location: str | None = Field(default=None, max_length=255)
    resume_url: str | None = Field(default=None, max_length=512)
    degree_level: str | None = None
    field_of_study: str | None = Field(default=None, max_length=255)
    university: str | None = Field(default=None, max_length=255)
    graduation_year: int | None = None

    _v_degree = field_validator("degree_level")(_validate_degree_level)
    _v_year = field_validator("graduation_year")(_validate_graduation_year)


class ProfilePatch(ContactLinks):
    """Partial update payload for PATCH /profile. Only sent fields change."""

    # Trimmed; may be empty (clears the name). Null is treated as empty.
    full_name: FullName | None = None
    study_year: StudyYear | None = None
    interests: list[Preference] | None = Field(default=None, max_length=50)
    preferred_tech_domains: list[Preference] | None = Field(default=None, max_length=50)
    preferred_locations: list[Preference] | None = Field(default=None, max_length=50)
    remote_preferred: bool | None = None
    open_to_relocation: bool = False  # PATCH: only when sent; null is rejected

    headline: str | None = Field(default=None, max_length=255)
    bio: str | None = None
    location: str | None = Field(default=None, max_length=255)
    resume_url: str | None = Field(default=None, max_length=512)
    degree_level: str | None = None
    field_of_study: str | None = Field(default=None, max_length=255)
    university: str | None = Field(default=None, max_length=255)
    graduation_year: int | None = None

    _v_degree = field_validator("degree_level")(_validate_degree_level)
    _v_year = field_validator("graduation_year")(_validate_graduation_year)
