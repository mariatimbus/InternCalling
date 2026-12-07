"""Explicit employer allowlist; identifiers are data, never arbitrary fetch URLs."""

from collections.abc import Sequence
from datetime import date
from functools import cache
from pathlib import Path
from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    HttpUrl,
    TypeAdapter,
    field_validator,
    model_validator,
)

from ..config import load_config_json
from ..registry import AdapterRegistry
from .ats import (
    ArbeitnowAdapter,
    AshbyAdapter,
    GreenhouseAdapter,
    LeverAdapter,
    SmartRecruitersAdapter,
)
from .http import PublicJSONClient
from .url_verification import CareerURLPolicy

REGISTRY = Path(__file__).with_name("employers.json")
# Websites of companies outside the registry (job boards, manual sources), checked by
# hand against each site's title. Logos only; never fetched by ingestion.
ORGANIZATION_DOMAINS = Path(__file__).with_name("organization_domains.json")


class Employer(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    name: str = Field(min_length=1, max_length=255)
    provider: Literal["greenhouse", "lever", "smartrecruiters", "ashby", "arbeitnow"]
    identifier: str = Field(pattern=r"^[A-Za-z0-9_-]{1,40}$")
    careers_url: HttpUrl
    # The company's own website, for its logo; never fetched by ingestion.
    domain: str | None = Field(
        default=None, min_length=4, max_length=100, pattern=r"^[a-z0-9-]+(?:\.[a-z0-9-]+)+$"
    )
    region: Literal["global", "eu"] = "global"
    enabled: bool = False

    @model_validator(mode="after")
    def valid_config(self):
        if (
            self.careers_url.scheme != "https"
            or self.careers_url.username
            or self.careers_url.password
        ):
            raise ValueError("careers URL must be credential-free HTTPS")
        if self.region == "eu" and self.provider != "lever":
            raise ValueError("EU region is only supported by Lever")
        return self

    @property
    def source_name(self):
        return f"{self.provider}.{self.identifier.lower()}"


class CareerVerification(BaseModel):
    """A recorded human review of the approved careers listing."""

    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)

    official_listing_url: str = Field(min_length=1, max_length=512)
    reviewed_on: str = Field(pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
    reviewed_by: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$")

    @field_validator("reviewed_on")
    @classmethod
    def valid_review_date(cls, value: str) -> str:
        date.fromisoformat(value)
        return value


class CareerEmployer(BaseModel):
    """An explicitly reviewed direct source, eligible only for the offline pilot."""

    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)

    provider: Literal["careers"]
    identifier: str = Field(pattern=r"^[a-z0-9][a-z0-9_-]{0,39}$")
    name: str = Field(min_length=1, max_length=255)
    hostname: str = Field(min_length=1, max_length=253)
    listing_path: str = Field(min_length=1, max_length=512)
    posting_prefix: str = Field(min_length=1, max_length=512)
    verification: CareerVerification
    sector: (
        Literal[
            "big_tech",
            "startup",
            "fintech",
            "quantitative_finance",
            "automotive",
            "aerospace",
            "robotics",
            "semiconductor",
            "biotechnology",
            "engineering",
            "research",
        ]
        | None
    ) = None
    countries: tuple[Annotated[str, Field(pattern=r"^[A-Z]{2}$")], ...] = Field(
        default=(), strict=False, max_length=50
    )
    enabled: bool = False
    # Personio account ID, recorded during the route review. It lets the adapter accept
    # Personio's "<position id>-<account id>" identifier for this one entry only.
    personio_account_id: str | None = Field(default=None, pattern=r"^[0-9]{1,12}$")

    @property
    def source_name(self) -> str:
        return f"{self.provider}.{self.identifier}"

    def policy(self) -> CareerURLPolicy:
        return CareerURLPolicy(self.hostname, self.listing_path, self.posting_prefix)

    @model_validator(mode="after")
    def valid_approval(self):
        from .discovery_ats import ATS_SEARCH_HOSTS

        policy = self.policy()
        if policy.hostname in ATS_SEARCH_HOSTS or policy.hostname in {
            "arbeitnow.com",
            "www.arbeitnow.com",
        }:
            raise ValueError("known provider hosts must use their own registry family")
        if self.verification.official_listing_url != policy.listing_url:
            raise ValueError("career review must cover the exact approved listing")
        if not self.name.isprintable() or self.name != self.name.strip() or not self.name.strip():
            raise ValueError("expected a printable employer name without outer whitespace")
        if len(set(self.countries)) != len(self.countries):
            raise ValueError("duplicate career coverage country")
        if self.personio_account_id is not None and not policy.hostname.endswith(
            ".jobs.personio.de"
        ):
            raise ValueError("a Personio account ID needs a jobs.personio.de hostname")
        return self


EmployerSource = Annotated[Employer | CareerEmployer, Field(discriminator="provider")]
_REGISTRY_ROWS = TypeAdapter(list[EmployerSource])


def load_employers(path: Path = REGISTRY) -> list[EmployerSource]:
    employers = _REGISTRY_ROWS.validate_python(load_config_json(path))
    names = [employer.source_name for employer in employers]
    if len(names) != len(set(names)):
        raise ValueError("duplicate employer source")
    scopes = [
        (entry.hostname, entry.posting_prefix)
        for entry in employers
        if isinstance(entry, CareerEmployer)
    ]
    if len(scopes) != len(set(scopes)):
        raise ValueError("duplicate career posting scope")
    return employers


@cache
def company_domains() -> dict[str, str]:
    """Source name ("greenhouse.stripe") -> company website domain ("stripe.com")."""
    return {
        e.source_name: e.domain for e in load_employers() if isinstance(e, Employer) and e.domain
    }


def employer_registry(
    employers: Sequence[EmployerSource] | None = None, client: PublicJSONClient | None = None
) -> AdapterRegistry:
    """One adapter per company: failures remain isolated by the existing runner.

    Disabled candidates are intentionally excluded until their careers identifiers
    and usage terms are checked. Calling this function never performs network I/O.
    """
    registry = AdapterRegistry()
    client = client or PublicJSONClient()
    adapters = {
        "greenhouse": GreenhouseAdapter,
        "lever": LeverAdapter,
        "smartrecruiters": SmartRecruitersAdapter,
        "ashby": AshbyAdapter,
        "arbeitnow": ArbeitnowAdapter,
    }
    for employer in load_employers() if employers is None else employers:
        if isinstance(employer, Employer) and employer.enabled:
            registry.register(adapters[employer.provider](employer, client))
    return registry


@cache
def organization_domains() -> dict[str, str]:
    """Casefolded organization name ("volcura gmbh") -> website domain ("volcura.de")."""
    return load_config_json(ORGANIZATION_DOMAINS)
