"""The C2 seed refuses inconsistent input instead of importing it (gaps left by test_seed.py).

Each guard below protects the audited seed: a wrong audit status, a contradictory
current-source review, a malformed file or an unsupported database must stop the
import with a clear reason, never write a half-checked row.
"""

import copy
import json

import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

import opportunity_api.ingestion.seed as importer
from opportunity_api.core.database import Base
from opportunity_api.ingestion.seed import (
    AUDIT,
    SEED,
    VERIFICATION,
    apply_seed,
    fingerprint,
    literal,
    load_verification,
    main,
    normalize,
    prepare,
)
from opportunity_api.models import Opportunity


@pytest.fixture()
def files():
    """Copies of the real seed, academic audit and current-source review."""
    rows = json.loads(SEED.read_text(encoding="utf-8"))
    audit = json.loads(AUDIT.read_text(encoding="utf-8"))["rows"]
    review = json.loads(VERIFICATION.read_text(encoding="utf-8"))["rows"]
    return rows, audit, review


def write(tmp_path, rows, audit, review):
    seed, academic, live = (tmp_path / n for n in ("seed.json", "audit.json", "live.json"))
    seed.write_text(json.dumps(rows))
    academic.write_text(json.dumps({"version": 1, "rows": audit}))
    live.write_text(json.dumps({"version": 1, "rows": review}))
    return seed, academic, live


# --- normalize: the academic audit must agree with the row ---------------------------


def refreshed(row, evidence):
    evidence["record_sha256"] = fingerprint(row)
    return row, evidence


def test_date_must_be_written_as_yyyy_mm_dd(files):
    rows, audit, _ = files
    row, evidence = copy.deepcopy(rows[0]), copy.deepcopy(audit[0])
    row["date_checked"] = "2026-1-5"
    with pytest.raises(ValueError, match="YYYY-MM-DD"):
        normalize(*refreshed(row, evidence))


def test_unknown_audit_status_is_refused(files):
    rows, audit, _ = files
    evidence = copy.deepcopy(audit[0])
    evidence["status"] = "pending"
    with pytest.raises(ValueError, match="invalid academic audit status"):
        normalize(rows[0], evidence)


def test_academic_fields_must_match_the_audit(files):
    rows, audit, _ = files
    evidence = copy.deepcopy(audit[1])
    evidence["degree_level"] = "master"  # The row says "both".
    with pytest.raises(ValueError, match="disagree with audit"):
        normalize(rows[1], evidence)


def test_degree_level_needs_confirmed_evidence(files):
    rows, audit, _ = files
    row, evidence = copy.deepcopy(rows[2]), copy.deepcopy(audit[2])
    assert evidence["status"] == "unknown"
    row["degree_level"] = evidence["degree_level"] = "both"
    with pytest.raises(ValueError, match="degree level requires confirmed evidence"):
        normalize(*refreshed(row, evidence))


def test_audit_dated_in_the_future_is_refused(files):
    rows, audit, _ = files
    evidence = copy.deepcopy(audit[0])
    evidence["checked_on"] = "2999-01-01"
    with pytest.raises(ValueError, match="in the future"):
        normalize(rows[0], evidence)


# --- load_verification: the current-source review file ------------------------------


@pytest.mark.parametrize(
    ("change", "reason"),
    [
        ({"outcome": "maybe"}, "invalid source verification outcome"),
        ({"availability": "soon"}, "invalid source availability"),
        ({"eligible_for_import": "yes"}, "eligible_for_import must be a boolean"),
        ({"publication_approved": 1}, "publication_approved must be a boolean"),
        ({"outcome": "flagged", "eligible_for_import": True}, "cannot be import-eligible"),
        ({"checked_on": "2999-01-01"}, "source check date is in the future"),
    ],
)
def test_contradictory_review_entry_is_refused(files, tmp_path, change, reason):
    _, _, review = files
    review[0].update(change)
    path = tmp_path / "live.json"
    path.write_text(json.dumps({"version": 1, "rows": review}))
    with pytest.raises(ValueError, match=reason):
        load_verification(path)


def test_review_file_needs_version_1_and_unique_urls(files, tmp_path):
    _, _, review = files
    path = tmp_path / "live.json"
    path.write_text(json.dumps({"version": 2, "rows": review}))
    with pytest.raises(ValueError, match="unsupported current-source verification format"):
        load_verification(path)
    path.write_text(json.dumps({"version": 1, "rows": [review[0], review[0]]}))
    with pytest.raises(ValueError, match="duplicate current-source verification URL"):
        load_verification(path)


# --- prepare: file formats and per-row rejections -----------------------------------


def test_seed_must_be_a_list(files, tmp_path):
    rows, audit, review = files
    seed, academic, live = write(tmp_path, rows, audit, review)
    seed.write_text(json.dumps({"rows": rows}))
    with pytest.raises(ValueError, match="top-level JSON array"):
        prepare(seed, academic, live)


def test_audit_needs_version_1_and_unique_urls(files, tmp_path):
    rows, audit, review = files
    seed, academic, live = write(tmp_path, rows, audit, review)
    academic.write_text(json.dumps({"version": 2, "rows": audit}))
    with pytest.raises(ValueError, match="unsupported audit format"):
        prepare(seed, academic, live)
    academic.write_text(json.dumps({"version": 1, "rows": [audit[0], audit[0]]}))
    with pytest.raises(ValueError, match="duplicate audit source URL"):
        prepare(seed, academic, live)


def test_row_without_an_audit_is_rejected(files, tmp_path):
    rows, audit, review = files
    paths = write(tmp_path, rows[:2], audit[1:2], review)
    prepared, rejected = prepare(*paths)
    assert len(prepared) == 1
    assert rejected == [{"row": 1, "reason": "record has no academic audit"}]


def test_row_changed_after_its_source_review_is_rejected(files, tmp_path):
    rows, audit, review = files
    review[0]["record_sha256"] = "0" * 64
    prepared, rejected = prepare(*write(tmp_path, rows[:1], audit[:1], review))
    assert prepared == []
    assert rejected == [{"row": 1, "reason": "record requires a refreshed current-source review"}]


@pytest.mark.parametrize("native", ["Blackstone:45529", "blackstone:45 529", 45529])
def test_malformed_official_identifier_is_rejected(files, tmp_path, native):
    rows, audit, review = files
    review[0]["official_source_id"] = native
    prepared, rejected = prepare(*write(tmp_path, rows[:1], audit[:1], review))
    assert prepared == []
    assert rejected == [{"row": 1, "reason": "invalid official source identifier"}]


# --- SQL export and database guard --------------------------------------------------


def test_nul_byte_never_reaches_sql():
    with pytest.raises(ValueError, match="NUL"):
        literal("Intern\x00ship")


def test_unsupported_database_is_refused_and_closed(monkeypatch):
    disposed = []

    class Engine:
        class dialect:
            name = "mysql"

        def dispose(self):
            disposed.append(True)

    monkeypatch.setattr(importer, "create_engine", lambda *args, **kwargs: Engine())
    with pytest.raises(ValueError, match="only PostgreSQL and SQLite"):
        apply_seed([], "mysql://invalid.invalid/db")
    assert disposed == [True]


# --- command line -------------------------------------------------------------------


def test_missing_input_file_exits_with_code_2(tmp_path, capsys):
    assert main(["--seed", str(tmp_path / "missing.json")]) == 2
    assert "could not be loaded" in capsys.readouterr().out


@pytest.fixture()
def approved(files, tmp_path):
    """One synthetic, publication-approved row (local fixture, never production approval)."""
    rows, audit, review = files
    target = rows[3]
    target["deadline"] = "2099-12-31"
    target["ready_for_public_seed"] = True
    target["current_source_review"] = "verified"
    audit[3]["record_sha256"] = fingerprint(target)
    entry = next(r for r in review if r["source_url"] == target["source_url"])
    entry["record_sha256"] = fingerprint(target)
    entry["publication_approved"] = True
    seed, academic, live = write(tmp_path, rows, audit, review)
    report = tmp_path / "report.json"
    args = ["--seed", str(seed), "--audit", str(academic), "--verification", str(live)]
    return [*args, "--apply", "--report", str(report)], report, entry


def test_apply_without_database_url_writes_nothing(approved, monkeypatch):
    args, report, _ = approved
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setattr(importer, "apply_seed", lambda *a: pytest.fail("must not connect"))
    assert main(args) == 1
    assert json.loads(report.read_text())["error"] == (
        "set DATABASE_URL explicitly for the approved target"
    )


def test_apply_imports_only_the_approved_row(approved, monkeypatch, tmp_path):
    args, report, entry = approved
    url = f"sqlite:///{tmp_path / 'seed.db'}"
    engine = create_engine(url)
    Base.metadata.create_all(engine)
    monkeypatch.setenv("DATABASE_URL", url)
    assert main(args) == 0
    result = json.loads(report.read_text())
    assert (result["selected"], result["inserted"]) == (1, 1)
    with Session(engine) as session:
        row = session.scalars(select(Opportunity)).one()
        assert row.url == entry["source_url"]
        assert row.is_active is (entry["availability"] in {"open", "rolling"})
    engine.dispose()


def test_failed_import_is_reported_without_details(approved, monkeypatch, capsys):
    args, report, _ = approved
    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg://invalid.invalid/unreachable")

    def fail(*args):
        raise RuntimeError("connection to private-host refused")

    monkeypatch.setattr(importer, "apply_seed", fail)
    assert main(args) == 1
    assert json.loads(report.read_text())["error"] == (
        "database import failed; transaction rolled back"
    )
    assert "private-host" not in capsys.readouterr().out
