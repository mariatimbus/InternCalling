"""Non-English postings get stored English text, bound to the exact source."""

import json
from datetime import UTC, datetime

import httpx
import pytest

from opportunity_api.catalog_presentation import source_hash
from opportunity_api.ingestion import translate as translation
from opportunity_api.ingestion.translate import (
    failed_marker,
    source_language,
    translate,
    translate_postings,
)
from opportunity_api.models import Opportunity
from opportunity_api.schemas.opportunity import OpportunityResponse
from tests.test_opportunities import make_opportunity

GERMAN = "Du studierst und willst mit uns echte Werkzeuge bauen. Wir sind ein Team für dich."
ENGLISH = "You will build tools with our team and learn from engineers in the company."


def test_translation_disables_thinking_and_uses_selected_model():
    def answer(request):
        payload = json.loads(request.content)
        assert request.url.path == "/api/chat"
        assert payload["model"] == "qwen3.5:4b"
        assert payload["stream"] is False
        assert payload["think"] is False
        return httpx.Response(
            200,
            json={
                "done": True,
                "message": {"content": "Working Student\n" + ENGLISH},
            },
        )

    with httpx.Client(
        base_url="http://model.test", transport=httpx.MockTransport(answer)
    ) as client:
        title, text = translate(client, "qwen3.5:4b", "Werkstudent", GERMAN, "German")
    assert title == "Working Student"
    assert text == ENGLISH


@pytest.mark.parametrize("status", [200, 401, 503])
def test_model_preflight_uses_environment_without_database(monkeypatch, capsys, status):
    monkeypatch.setenv("OLLAMA_API_URL", "https://synthetic.example.invalid")
    monkeypatch.setenv("OLLAMA_API_KEY", "synthetic-test-key")
    monkeypatch.setenv("TRANSLATE_MODEL", "qwen3.5:4b")

    def forbidden_database():
        pytest.fail("Model preflight must not access the database")

    monkeypatch.setattr(translation, "explicit_database_url", forbidden_database)

    def answer(request):
        assert request.headers["Authorization"] == "Bearer synthetic-test-key"
        assert json.loads(request.content)["model"] == "qwen3.5:4b"
        return httpx.Response(
            status,
            json={
                "done": True,
                "message": {"content": "Software Development Internship\n" + ENGLISH},
            },
        )

    original_client = httpx.Client
    monkeypatch.setattr(
        translation.httpx,
        "Client",
        lambda **kwargs: original_client(**kwargs, transport=httpx.MockTransport(answer)),
    )
    assert translation.main(["--check-model"]) == (0 if status == 200 else 1)
    assert "synthetic-test-key" not in capsys.readouterr().out


def model(calls):
    def answer(request):
        calls.append(request.headers.get("authorization"))
        content = "AI Development Working Student\nYou study and want to build real tools with us."
        return httpx.Response(200, json={"done": True, "message": {"content": content}})

    return httpx.Client(base_url="http://model.test", transport=httpx.MockTransport(answer))


def test_german_postings_are_translated_once_and_english_ones_skipped(db_factory):
    with db_factory() as session:
        session.add_all(
            [
                make_opportunity(title="Werkstudent KI-Entwicklung", description=GERMAN),
                make_opportunity(title="Software Intern", description=ENGLISH),
            ]
        )
        session.commit()
    calls = []
    with db_factory() as session:
        counts = translate_postings(session, model(calls), "qwen2.5:7b", limit=10)
    assert counts == {"translated": 1, "english": 1, "unknown": 0, "failed": 0} and len(calls) == 1
    with db_factory() as session:
        again = translate_postings(session, model(calls), "qwen2.5:7b", limit=10)
        assert (
            again == {"translated": 0, "english": 0, "unknown": 0, "failed": 0} and len(calls) == 1
        )
        german = session.query(Opportunity).filter_by(title="Werkstudent KI-Entwicklung").one()
        shown = OpportunityResponse.model_validate(german)
        assert shown.title == "AI Development Working Student"
        assert shown.description == "You study and want to build real tools with us."
        assert "title_en" not in shown.model_dump()
        # The employer edits the posting: the old translation no longer shows.
        german.description = GERMAN + " Neu: Python."
        session.commit()
        assert OpportunityResponse.model_validate(german).title == "Werkstudent KI-Entwicklung"


def test_a_failed_translation_keeps_the_original(db_factory):
    with db_factory() as session:
        session.add(make_opportunity(title="Werkstudent KI-Entwicklung", description=GERMAN))
        session.commit()
    down = httpx.Client(
        base_url="http://model.test",
        transport=httpx.MockTransport(lambda request: httpx.Response(503)),
    )
    with db_factory() as session:
        assert translate_postings(session, down, "m", limit=10)["failed"] == 1
        row = session.query(Opportunity).one()
        assert row.translated_hash is None
        assert OpportunityResponse.model_validate(row).title == "Werkstudent KI-Entwicklung"


POLISH = "Szukamy studenta do naszego zespołu. Będziesz pracować nad projektami w obszarze danych."


def test_more_catalog_languages_are_not_mistaken_for_english():
    samples = {
        "Italian": "Siamo alla ricerca di uno stagista per il nostro team. Lavorerai con gli "
        "sviluppatori su progetti della nostra azienda.",
        "Spanish": "Buscamos un estudiante en prácticas para nuestro equipo. Trabajarás con los "
        "desarrolladores en proyectos de datos.",
        "Portuguese": "Buscamos um estudante para a nossa equipe. Você vai trabalhar com os "
        "engenheiros em projetos de dados.",
        "Romanian": "Căutăm un student pentru echipa noastră. Vei lucra cu inginerii din "
        "departamentul de date și vei învăța în fiecare zi.",
        "Swedish": "Vi söker en student till vårt team. Du kommer att arbeta med utvecklare "
        "och har stort ansvar för våra projekt.",
        "Polish": POLISH,
    }
    for language, text in samples.items():
        assert source_language("Intern", text) == language
    # No known language's words: not assumed English, so it is never marked done as English.
    assert source_language("Stážista", "Hledáme studenta pro náš tým datové analýzy.") == "Unknown"


def test_unknown_language_is_skipped_without_a_hash(db_factory):
    with db_factory() as session:
        session.add(make_opportunity(title="Stážista", description="Hledáme studenta pro tým."))
        session.commit()
    calls = []
    with db_factory() as session:
        counts = translate_postings(session, model(calls), "m", limit=10)
        assert counts["unknown"] == 1 and not calls
        assert session.query(Opportunity).one().translated_hash is None


def test_a_posting_marked_english_before_its_language_was_known_is_translated(db_factory):
    with db_factory() as session:
        row = make_opportunity(title="Praktykant IT", description=POLISH)
        row.translated_hash = source_hash(row.title, row.description)  # an earlier run's mark
        session.add(row)
        session.commit()
    calls = []
    with db_factory() as session:
        assert translate_postings(session, model(calls), "m", limit=10)["translated"] == 1
        assert session.query(Opportunity).one().title_en == "AI Development Working Student"


def test_failed_postings_are_retried_after_fresh_ones(db_factory):
    with db_factory() as session:
        stale = make_opportunity(title="Werkstudent Alt", description=GERMAN + " Alt.")
        stale.posted_at = datetime(2026, 12, 9, tzinfo=UTC)
        stale.translated_hash = failed_marker(source_hash(stale.title, stale.description))
        fresh = make_opportunity(title="Werkstudent Neu", description=GERMAN + " Neu.")
        fresh.posted_at = datetime(2026, 12, 1, tzinfo=UTC)
        session.add_all([stale, fresh])
        session.commit()
    calls = []
    with db_factory() as session:
        assert translate_postings(session, model(calls), "m", limit=1)["translated"] == 1
        done = {row.title: row.title_en for row in session.query(Opportunity)}
    # The older but never-tried posting goes first, despite the newer failed one.
    assert done["Werkstudent Neu"] and not done["Werkstudent Alt"]


def test_an_unusable_translation_is_marked_but_a_server_error_is_not(db_factory):
    with db_factory() as session:
        session.add(make_opportunity(title="Werkstudent KI-Entwicklung", description=GERMAN))
        session.commit()
    truncated = httpx.Client(
        base_url="http://model.test",
        transport=httpx.MockTransport(
            lambda request: httpx.Response(
                200, json={"done": True, "done_reason": "length", "message": {"content": "x"}}
            )
        ),
    )
    with db_factory() as session:
        assert translate_postings(session, truncated, "m", limit=10)["failed"] == 1
        row = session.query(Opportunity).one()
        assert row.translated_hash == failed_marker(source_hash(row.title, row.description))
        assert OpportunityResponse.model_validate(row).title == "Werkstudent KI-Entwicklung"


def test_postings_without_a_posted_date_are_not_last_in_line(db_factory):
    with db_factory() as session:
        old = make_opportunity(title="Werkstudent Alt", description=GERMAN + " Alt.")
        old.posted_at = datetime(2026, 1, 1, tzinfo=UTC)
        old.created_at = datetime(2026, 1, 1, tzinfo=UTC)
        new = make_opportunity(title="Werkstudent Neu", description=GERMAN + " Neu.")
        new.created_at = datetime(2026, 12, 9, tzinfo=UTC)  # own board: no posted date
        session.add_all([old, new])
        session.commit()
    calls = []
    with db_factory() as session:
        translate_postings(session, model(calls), "m", limit=1)
        done = {row.title: row.title_en for row in session.query(Opportunity)}
    assert done["Werkstudent Neu"] and not done["Werkstudent Alt"]


def test_the_run_stops_once_its_time_budget_is_spent(db_factory):
    with db_factory() as session:
        session.add_all(
            [
                make_opportunity(title=f"Werkstudent {n}", description=f"{GERMAN} {n}.")
                for n in range(3)
            ]
        )
        session.commit()
    ticks = iter([0, 0, 50, 120])  # start, then the check before each model call
    calls = []
    with db_factory() as session:
        counts = translate_postings(
            session, model(calls), "m", limit=10, max_seconds=100, clock=lambda: next(ticks)
        )
    assert counts["translated"] == 2 and len(calls) == 2
