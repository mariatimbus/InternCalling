"""Non-English postings get stored English text, bound to the exact source."""

import httpx

from opportunity_api.ingestion.translate import translate_postings
from opportunity_api.models import Opportunity
from opportunity_api.schemas.opportunity import OpportunityResponse
from tests.test_opportunities import make_opportunity

GERMAN = "Du studierst und willst mit uns echte Werkzeuge bauen. Wir sind ein Team für dich."
ENGLISH = "You will build tools with our team and learn from engineers in the company."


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
    assert counts == {"translated": 1, "english": 1, "failed": 0} and len(calls) == 1
    with db_factory() as session:
        again = translate_postings(session, model(calls), "qwen2.5:7b", limit=10)
        assert again == {"translated": 0, "english": 0, "failed": 0} and len(calls) == 1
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
