"""Validate local search imports without fetching their candidate URLs."""

import json
from datetime import UTC, datetime

import pytest

from opportunity_api.ingestion.discovery import MAX_CANDIDATES
from opportunity_api.ingestion.discovery_import import (
    MAX_INPUT_BYTES,
    ImportIssue,
    load_candidates,
)

URL = "https://careers.example/jobs/intern"


def test_imports_csv_with_optional_provenance_and_ignores_search_text(tmp_path):
    path = tmp_path / "candidates.csv"
    path.write_text(
        "url,query,source,discovered_at,employer_hint,title,snippet\n"
        f'{URL},"stage robotique, France",manual,2026-11-20T16:00:00+01:00,'
        'Acme,"Offre, non vérifiée","Un extrait ignoré"\n'
        f"{URL}-2,,,,,,\n",
        encoding="utf-8-sig",
    )

    result = load_candidates(path)

    assert result.issues == ()
    first, second = result.candidates
    assert first.url == URL
    assert first.source == "manual"
    assert first.query == "stage robotique, France"
    assert first.discovered_at == datetime(2026, 11, 20, 15, tzinfo=UTC)
    assert first.employer_hint == "Acme"
    assert second.employer_hint is None
    assert {"title", "snippet"}.isdisjoint(first.model_dump())


def test_imports_json_and_keeps_only_candidate_provenance(tmp_path):
    path = tmp_path / "candidates.JSON"
    path.write_text(
        json.dumps(
            [
                {
                    "url": URL,
                    "query": "Werkstudent Robotik",
                    "employer_hint": "Search hint",
                    "title": "Misleading result",
                    "snippet": "An invented description",
                }
            ]
        )
    )

    result = load_candidates(path)

    assert result.issues == ()
    (candidate,) = result.candidates
    assert candidate.url == URL
    assert candidate.query == "Werkstudent Robotik"
    assert candidate.employer_hint == "Search hint"
    assert candidate.source == "manual"
    assert candidate.discovered_at.utcoffset().total_seconds() == 0
    assert {"title", "snippet"}.isdisjoint(candidate.model_dump())


@pytest.mark.parametrize("extension", ["csv", "json"])
def test_normalizes_and_deduplicates_urls_preserving_first_provenance(tmp_path, extension):
    path = tmp_path / f"candidates.{extension}"
    variant = "https://CAREERS.EXAMPLE:443/jobs/intern"
    if extension == "csv":
        path.write_text(f"url,query\n{variant},first\n{URL},second\n")
    else:
        path.write_text(json.dumps([{"url": variant, "query": "first"}, {"url": URL}]))

    result = load_candidates(path)

    (candidate,) = result.candidates
    assert candidate.url == URL
    assert candidate.query == "first"
    assert result.issues == (ImportIssue(2, "duplicate_url"),)


def test_import_reports_invalid_entries_safely_and_preserves_valid_siblings(tmp_path):
    path = tmp_path / "candidates.json"
    path.write_text(
        json.dumps(
            [
                {"url": f"{URL}-1"},
                ["not a candidate"],
                {"url": URL, "verified": True},
                {"url": "https://user:sensitive@careers.example/jobs/intern"},
                {"url": URL, "snippet": {"description": "unexpected object"}},
                {"url": "http://careers.example/jobs/intern"},
                {"url": URL, "discovered_at": "not-a-time"},
                {"url": URL, "discovered_at": "2026-11-20T16:00:00"},
                {"url": URL, "discovered_at": 1767300000},
                {"source": "manual"},
                {"url": f"{URL}-2"},
            ]
        )
    )

    result = load_candidates(path)

    assert [entry.url for entry in result.candidates] == [f"{URL}-1", f"{URL}-2"]
    assert result.issues == tuple(ImportIssue(row, "invalid_candidate") for row in range(2, 11))
    assert "sensitive" not in repr(result.issues)


def test_duplicate_json_keys_reject_ambiguous_entry(tmp_path):
    path = tmp_path / "candidates.json"
    path.write_text(f'[{{"url":"{URL}", "url":"{URL}-2"}},{{"url":"{URL}-3"}}]')

    result = load_candidates(path)

    assert [entry.url for entry in result.candidates] == [f"{URL}-3"]
    assert result.issues == (ImportIssue(1, "invalid_candidate"),)


def test_wrong_csv_record_length_does_not_stop_other_candidates(tmp_path):
    path = tmp_path / "candidates.csv"
    path.write_text(f"url,query\n{URL}-1\n{URL}-2,query,extra\n{URL}-3,query\n")

    result = load_candidates(path)

    assert [entry.url for entry in result.candidates] == [f"{URL}-3"]
    assert result.issues == (
        ImportIssue(1, "invalid_candidate"),
        ImportIssue(2, "invalid_candidate"),
    )


@pytest.mark.parametrize(
    ("extension", "content"),
    [
        ("csv", b"query\nstage robotique\n"),
        ("csv", b"url,url\n"),
        ("csv", b"url,verified\n"),
        ("csv", b'url\n"unterminated'),
        ("json", b'{"url":"https://careers.example/jobs/intern"}'),
        ("json", b"["),
        ("json", b"[NaN]"),
        ("json", b"\xff"),
    ],
)
def test_rejects_malformed_documents(tmp_path, extension, content):
    path = tmp_path / f"candidates.{extension}"
    path.write_bytes(content)

    result = load_candidates(path)

    assert result.candidates == ()
    assert result.issues == (ImportIssue(None, "invalid_document"),)


@pytest.mark.parametrize("extension", ["csv", "json"])
def test_rejects_input_size_and_record_overflow(tmp_path, extension):
    path = tmp_path / f"candidates.{extension}"
    path.write_bytes(b" " * (MAX_INPUT_BYTES + 1))
    oversized = load_candidates(path)
    assert oversized.candidates == ()
    assert oversized.issues == (ImportIssue(None, "file_too_large"),)

    urls = [f"{URL}-{index}" for index in range(MAX_CANDIDATES + 1)]
    content = (
        "url\n" + "\n".join(urls)
        if extension == "csv"
        else json.dumps([{"url": url} for url in urls])
    )
    path.write_text(content)
    overflow = load_candidates(path)
    assert overflow.candidates == ()
    assert overflow.issues == (ImportIssue(None, "too_many_entries"),)


def test_unreadable_and_unsupported_paths_have_safe_file_diagnostics(tmp_path):
    assert load_candidates(tmp_path / "missing.csv").issues == (
        ImportIssue(None, "unreadable_file"),
    )
    assert load_candidates(tmp_path / "unknown.xml").issues == (
        ImportIssue(None, "unsupported_format"),
    )
