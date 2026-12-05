"""Common interface for opportunity source adapters.

Every source (Greenhouse, Lever, SmartRecruiters, ...) implements
``SourceAdapter``. The A15 runner iterates registered adapters, calls
``fetch()`` and passes the emitted ``RawOpportunity`` records through the
scope/normalize/dedupe/validate/persistence stages. Adapters must be
idempotent: re-running ``fetch()`` must yield the same ``source_id`` /
``source_url`` identities so downstream dedupe can drop duplicates.
"""

from abc import ABC, abstractmethod
from collections.abc import Iterable
from typing import Any

from ..models import RawOpportunity


class SourceAdapter(ABC):
    """Fetches raw postings from one opportunity source."""

    official_postings = False
    #: True when the feed lists every live posting, so a missing posting has closed.
    #: Set it to False for feeds that only show a window of their postings.
    complete_listing = True

    #: Stable source key, stored on ``RawOpportunity.source`` (e.g. "greenhouse").
    source_name: str

    @abstractmethod
    def fetch(self) -> Iterable[RawOpportunity]:
        """Yield raw postings for this source.

        Implementations should tolerate individual malformed records by
        yielding valid siblings and then raising a safe parse failure.
        Fetch retries belong to the adapter transport. Exhausted failures
        must reach the runner, which records a source failure and continues
        with the next adapter. Use one adapter per company for isolation.
        """

    def parse_record(self, raw: dict[str, Any]) -> RawOpportunity:
        """Map one source payload dict to a ``RawOpportunity``.

        Adapters with a structured API typically override this to extract
        fields; the default requires an already-valid record.
        """
        return RawOpportunity(source=self.source_name, **raw)
