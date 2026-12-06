"""M2: a failed source turns the scheduled job red instead of hiding in the summary."""

import json

from opportunity_api.ingestion import summary


def write(tmp_path, sources, issues=()):
    path = tmp_path / "report.json"
    path.write_text(json.dumps({"sources": sources, "issues": list(issues)}))
    return path


HEALTHY = {"fetched": 10, "source_failures": 0, "status": "completed"}


def test_a_failed_source_fails_the_strict_summary(tmp_path, capsys):
    report = write(
        tmp_path,
        {"ashby.cursor": {"fetched": 0, "source_failures": 1, "status": "failed"}, "x": HEALTHY},
        [{"source": "ashby.cursor", "stage": "fetch", "code": "fetch_failed", "outcome": "failed"}],
    )
    assert summary.main([str(report), "--fail-on-source-problems"]) == 1
    out = capsys.readouterr()
    assert "ashby.cursor: source failed" in out.out
    assert "::error title=Ingestion source problem::ashby.cursor: fetch_failed" in out.err
    # Without the flag the summary still lists the problem but keeps the exit code.
    assert summary.main([str(report)]) == 0


def test_health_warnings_count_but_info_notes_do_not(tmp_path):
    warning = {"source": "x", "stage": "health", "code": "source_zero", "outcome": "warning"}
    info = {"source": "x", "stage": "freshness", "code": "partial_listing", "outcome": "info"}
    assert (
        summary.main([str(write(tmp_path, {"x": HEALTHY}, [warning])), "--fail-on-source-problems"])
        == 1
    )
    assert (
        summary.main([str(write(tmp_path, {"x": HEALTHY}, [info])), "--fail-on-source-problems"])
        == 0
    )
