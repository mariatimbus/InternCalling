"""Opportunity response schemas."""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, computed_field, model_validator

from opportunity_api.catalog_presentation import english_text
from opportunity_api.ingestion.sources.employers import company_domains, organization_domains
from opportunity_api.models.opportunity import OpportunityDegreeLevel, OpportunityType

from .skill import SkillResponse


class OpportunityResponse(BaseModel):
    """Full opportunity representation returned by the API."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    description: str | None
    organization: str | None
    opportunity_type: OpportunityType
    location: str | None
    # ISO 3166-1 alpha-2, derived from location; null when unknown or several countries.
    country: str | None = None
    city: str | None = None
    is_remote: bool = False
    url: str
    source: str
    source_id: str
    deadline: datetime | None
    posted_at: datetime | None
    is_active: bool
    degree_level: OpportunityDegreeLevel | None
    study_year: list[int] | None
    skills: list[SkillResponse]
    # Stored English translation; read here, never sent (title/description carry it).
    title_en: str | None = Field(default=None, exclude=True)
    description_en: str | None = Field(default=None, exclude=True)
    translated_hash: str | None = Field(default=None, exclude=True)

    @model_validator(mode="after")
    def display_in_english(self):
        stored = (self.translated_hash, self.title_en, self.description_en)
        self.title, self.description = english_text(self.title, self.description, stored)
        return self

    @computed_field
    @property
    def company_domain(self) -> str | None:
        """The employer's website domain (for its logo), when the source registry knows it."""
        return company_domains().get(self.source.lower()) or organization_domains().get(
            (self.organization or "").casefold()
        )


class PaginatedOpportunityResponse(BaseModel):
    items: list[OpportunityResponse]
    page: int
    page_size: int
    total: int


class OpportunityCounts(BaseModel):
    """Active postings per opportunity type and per ISO country code (unknown omitted)."""

    types: dict[str, int]
    countries: dict[str, int]
    remote: int


class OrganizationSummary(BaseModel):
    """One employer with active postings: what a company directory needs, without the postings."""

    name: str
    roles: int
    # ISO 3166-1 alpha-2 codes and city names, most postings first.
    countries: list[str]
    cities: list[str]
    latest_posted_at: datetime | None
    company_domain: str | None
