"""Shared registries for explicit adapters and configured C4 ATS sources.

``build_registry().resolve()`` is the C5 entry point. It creates a fresh registry
and shared HTTP client, without fetching or opening a database. The legacy
``register``/``resolve`` helpers retain their explicit, initially empty registry.
"""

from collections.abc import Sequence
from pathlib import Path
from typing import TYPE_CHECKING

from .sources.base import SourceAdapter

if TYPE_CHECKING:
    from .sources.http import PublicJSONClient
    from .sources.live_transport import PinnedHTTPSTransport
    from .sources.url_verification import FixtureTransport


class AdapterRegistry:
    """Name → adapter mapping with selection helpers."""

    def __init__(self) -> None:
        self._adapters: dict[str, SourceAdapter] = {}

    def register(self, adapter: SourceAdapter) -> None:
        name = adapter.source_name
        if not name:
            raise ValueError("adapter needs a non-empty source_name")
        if name in self._adapters:
            raise ValueError(f"adapter already registered: {name}")
        self._adapters[name] = adapter

    def get(self, name: str) -> SourceAdapter:
        try:
            return self._adapters[name]
        except KeyError:
            available = ", ".join(self.names()) or "(none)"
            raise KeyError(f"unknown source: {name!r}; available: {available}") from None

    def names(self) -> list[str]:
        return sorted(self._adapters)

    def resolve(self, selection: list[str] | tuple[str, ...] | None = None) -> list[SourceAdapter]:
        """Adapters for ``selection`` (all active sources when ``None``)."""
        if selection is None:
            return [self._adapters[name] for name in self.names()]
        return [self.get(name) for name in selection]


default_registry = AdapterRegistry()


def register(adapter: SourceAdapter) -> None:
    default_registry.register(adapter)


def resolve(selection: list[str] | tuple[str, ...] | None = None) -> list[SourceAdapter]:
    return default_registry.resolve(selection)


def build_registry(
    *,
    providers: Path | None = None,
    employers: Path | None = None,
    client: "PublicJSONClient | None" = None,
    career_selection: Sequence[str] | None = None,
    career_transport: "FixtureTransport | PinnedHTTPSTransport | None" = None,
    live_pilot: bool = False,
) -> AdapterRegistry:
    """Build the ordinary registry or an explicitly selected offline careers registry."""
    # Local imports avoid the employers -> AdapterRegistry import cycle.
    from .config import PROVIDERS, load_providers
    from .sources.employers import REGISTRY, CareerEmployer, employer_registry, load_employers

    config = load_providers(providers if providers is not None else PROVIDERS)
    companies = load_employers(employers if employers is not None else REGISTRY)
    if career_selection is None:
        if career_transport is not None:
            raise ValueError("career fixture transport requires an explicit source selection")
        return employer_registry([e for e in companies if config.enabled(e.provider)], client)

    from .sources.careers import CareerPageAdapter
    from .sources.live_transport import PinnedHTTPSTransport
    from .sources.url_verification import CareerPageFetcher, FixtureTransport

    if not config.careers or not career_selection:
        raise ValueError("the careers provider and explicit source selection are required")
    live = type(career_transport) is PinnedHTTPSTransport
    if not (type(career_transport) is FixtureTransport or (live and live_pilot)):
        raise ValueError("career pages need a fixture transport, or the supervised live pilot")

    approved = {
        employer.source_name: employer
        for employer in companies
        if isinstance(employer, CareerEmployer) and employer.enabled
    }
    registry = AdapterRegistry()
    for name in career_selection:
        employer = approved.get(name)
        if employer is None:
            raise ValueError("the selected career source must be configured and enabled")
        fetcher = CareerPageFetcher(employer.policy(), career_transport, live_pilot=live_pilot)
        registry.register(
            CareerPageAdapter(
                employer.identifier,
                employer.name,
                fetcher,
                personio_account_id=employer.personio_account_id,
            )
        )
    return registry
