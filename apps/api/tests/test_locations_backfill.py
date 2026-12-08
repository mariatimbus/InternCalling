"""The location backfill command (``python -m opportunity_api.ingestion.locations``).

It rewrites country, city and is_remote of stored postings from their location text,
including rows their feed no longer sends. On the hosted database that is a write to
shared data, so the command must refuse to write by accident and must read as little
as possible (no descriptions: Supabase egress).
"""

from datetime import UTC, datetime

import pytest
from sqlalchemy import event, select
from sqlalchemy.orm import Session

from opportunity_api.ingestion import locations
from opportunity_api.ingestion.locations import backfill, main
from opportunity_api.models import Opportunity
from tests.ingestion_helpers import local_database
from tests.test_opportunities import make_opportunity

ARBEITNOW_CH = "https://www.arbeitnow.ch/jobs/companies/mesh-ag/internship"


def stored(engine):
    with Session(engine) as session:
        return {
            row.source_id: (row.country, row.city, row.is_remote)
            for row in session.scalars(select(Opportunity))
        }


@pytest.fixture
def catalogue(tmp_path, monkeypatch):
    """A local catalogue with one stale row and one that is already right."""
    engine, url = local_database(tmp_path)
    with Session(engine) as session:
        session.add(make_opportunity(source_id="stale", location="Birr", url=ARBEITNOW_CH))
        session.add(
            make_opportunity(source_id="fine", location="Paris, France", country="FR", city="Paris")
        )
        session.commit()
    monkeypatch.setenv("DATABASE_URL", url)
    return engine


def test_dry_run_counts_and_writes_nothing(catalogue, capsys):
    assert main(["--dry-run"]) == 0
    assert capsys.readouterr().out.strip() == "would update 1 postings"
    assert stored(catalogue)["stale"] == (None, None, False)


def test_apply_writes_once_and_a_second_run_finds_nothing(catalogue, capsys):
    assert main(["--apply"]) == 0
    assert capsys.readouterr().out.strip() == "updated 1 postings"
    assert stored(catalogue) == {"stale": ("CH", "Birr", False), "fine": ("FR", "Paris", False)}

    assert main(["--apply"]) == 0
    assert capsys.readouterr().out.strip() == "updated 0 postings"


@pytest.mark.parametrize("args", [[], ["--dry-run", "--apply"]])
def test_a_mode_must_be_chosen(args):
    with pytest.raises(SystemExit) as exc:
        main(args)
    assert exc.value.code == 2


def test_hosted_apply_needs_the_explicit_flag(monkeypatch):
    # Same fake target as the C5 CLI tests: never a real host or password.
    hosted = "postgresql+psycopg://invalid:private-sentinel@remote.invalid/db"
    monkeypatch.setattr(locations, "explicit_database_url", lambda: hosted)
    with pytest.raises(ValueError, match="acknowledgement") as exc:
        main(["--apply"])
    assert "private-sentinel" not in str(exc.value)


def test_a_missing_local_file_is_not_created(tmp_path, monkeypatch):
    missing = tmp_path / "must-not-create.sqlite"
    monkeypatch.setenv("DATABASE_URL", "sqlite:///" + str(missing))
    with pytest.raises(FileNotFoundError):
        main(["--apply"])
    assert not missing.exists()


def test_a_cleared_location_clears_the_derived_columns(db_factory):
    with db_factory() as session:
        session.add(make_opportunity(source_id="a", location=None, country="DE", city="Berlin"))
        session.commit()
        assert backfill(session) == 1
        row = session.scalars(select(Opportunity)).one()
        assert (row.country, row.city, row.is_remote) == (None, None, False)


def test_only_the_place_columns_change_and_the_row_is_marked_updated(db_factory):
    # updated_at moves on purpose: the /recommended cache (api/candidates.py) re-reads
    # a posting when its updated_at changes, and country/city feed its filters.
    long_ago = datetime(2026, 1, 1, tzinfo=UTC)
    with db_factory() as session:
        row = make_opportunity(
            source_id="a", location="Kassel, Hesse", title="Data Intern", updated_at=long_ago
        )
        session.add(row)
        session.commit()
        backfill(session)
        session.refresh(row)
        assert (row.country, row.city) == ("DE", "Kassel")
        assert (row.title, row.is_active) == ("Data Intern", True)
        assert row.updated_at.replace(tzinfo=UTC) > long_ago


def test_descriptions_are_never_read(db_factory):
    # Every query of the backfill: descriptions are most of a row's size (egress).
    with db_factory() as session:
        session.add(make_opportunity(source_id="a", location="Birr", description="x" * 5000))
        session.commit()
        statements = []
        engine = session.get_bind()
        listener = lambda *args: statements.append(args[2])  # noqa: E731
        event.listen(engine, "before_cursor_execute", listener)
        try:
            backfill(session)
        finally:
            event.remove(engine, "before_cursor_execute", listener)
        assert statements
        assert not any("description" in sql for sql in statements)
