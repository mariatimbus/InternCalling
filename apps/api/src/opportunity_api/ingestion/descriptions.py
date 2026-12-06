"""Load posting descriptions in one query, only for rows that still need them.

Descriptions are about 95% of a posting's size, so ingestion reads rows without
them (see "Keeping database reads small" in services/ingestion/README.md) and
fills them in only where a run really uses them.
"""

from collections.abc import Iterable

from sqlalchemy import ColumnElement, inspect, select
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import set_committed_value

from opportunity_api.models import Opportunity


def load_missing_descriptions(
    session: Session, rows: Iterable[Opportunity], *conditions: ColumnElement[bool]
) -> None:
    """Fill in the description of each row in ``rows`` that has not loaded it yet.

    ``conditions`` limit the query (for example to live postings of one source), so
    a single read covers all of them instead of one read per row.

    A row whose description is already in memory is left alone, including one
    with an edit that is not saved yet: that edit must not be overwritten.
    """
    waiting = {row.id: row for row in rows if "description" in inspect(row).unloaded}
    if not waiting:
        return  # Everything needed is already loaded: no read at all.
    query = select(Opportunity.id, Opportunity.description).where(*conditions)
    with session.no_autoflush:
        for row_id, description in session.execute(query):
            if (row := waiting.get(row_id)) is not None:
                set_committed_value(row, "description", description)
