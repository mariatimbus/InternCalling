"""Read bounded local CSV or JSON files containing unverified search candidates."""

import csv
import io
import json
from dataclasses import dataclass
from itertools import islice
from pathlib import Path

from .discovery import MAX_CANDIDATES, SearchCandidate

MAX_INPUT_BYTES = 256_000
_METADATA_COLUMNS = {"title", "snippet"}
_ALLOWED_COLUMNS = {"url", "query", "source", "discovered_at", "employer_hint"} | _METADATA_COLUMNS


@dataclass(frozen=True)
class ImportIssue:
    """Safe diagnostic with a one-based data record index, if applicable."""

    row: int | None
    code: str


@dataclass(frozen=True)
class ImportResult:
    candidates: tuple[SearchCandidate, ...]
    issues: tuple[ImportIssue, ...]


def _csv_entries(data: str) -> list[dict[str, str] | None]:
    reader = csv.reader(io.StringIO(data, newline=""), strict=True)
    headers = next(reader, [])
    if "url" not in headers or len(set(headers)) != len(headers):
        raise ValueError("invalid CSV header")
    if set(headers) - _ALLOWED_COLUMNS:
        raise ValueError("unsupported CSV column")
    return [
        {key: value for key, value in zip(headers, values, strict=True) if value or key == "url"}
        if len(values) == len(headers)
        else None
        for values in islice(reader, MAX_CANDIDATES + 1)
    ]


def _unique_keys(pairs: list[tuple[str, object]]) -> object:
    values = dict(pairs)
    # Give an ambiguous record an invalid type so valid siblings can still be imported.
    return values if len(values) == len(pairs) else object()


def _reject_json_constant(_value: str) -> None:
    raise ValueError("non-JSON numeric constant")


def _json_entries(data: str) -> list:
    rows = json.loads(data, object_pairs_hook=_unique_keys, parse_constant=_reject_json_constant)
    if not isinstance(rows, list):
        raise ValueError("expected a JSON array")
    return rows


def _candidate(entry: object) -> SearchCandidate:
    if not isinstance(entry, dict) or entry.keys() - _ALLOWED_COLUMNS:
        raise ValueError("unsupported candidate record")
    for field in _METADATA_COLUMNS:
        value = entry.get(field)
        if value is not None and not isinstance(value, str):
            raise ValueError("expected text search metadata")
    data = {key: value for key, value in entry.items() if key not in _METADATA_COLUMNS}
    return SearchCandidate.model_validate(data)


def load_candidates(path: str | Path) -> ImportResult:
    """Import the first occurrence of each valid URL, without contacting the source."""
    path = Path(path)
    parser = {".csv": _csv_entries, ".json": _json_entries}.get(path.suffix.lower())
    if parser is None:
        return ImportResult((), (ImportIssue(None, "unsupported_format"),))
    try:
        if not path.is_file():
            return ImportResult((), (ImportIssue(None, "unreadable_file"),))
        with path.open("rb") as stream:
            data = stream.read(MAX_INPUT_BYTES + 1)
    except (OSError, ValueError):
        return ImportResult((), (ImportIssue(None, "unreadable_file"),))
    if len(data) > MAX_INPUT_BYTES:
        return ImportResult((), (ImportIssue(None, "file_too_large"),))
    try:
        entries = parser(data.decode("utf-8-sig"))
    except (ValueError, csv.Error, RecursionError):
        return ImportResult((), (ImportIssue(None, "invalid_document"),))
    if len(entries) > MAX_CANDIDATES:
        return ImportResult((), (ImportIssue(None, "too_many_entries"),))

    candidates: dict[str, SearchCandidate] = {}
    issues = []
    for row, entry in enumerate(entries, start=1):
        try:
            candidate = _candidate(entry)
        except (ValueError, OverflowError):
            issues.append(ImportIssue(row, "invalid_candidate"))
            continue
        if candidate.url in candidates:
            issues.append(ImportIssue(row, "duplicate_url"))
            continue
        candidates[candidate.url] = candidate
    return ImportResult(tuple(candidates.values()), tuple(issues))
