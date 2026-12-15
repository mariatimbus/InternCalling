"""A hand-curated posting is hidden when the employer's official feed publishes the same job.

Live case (Dec 2026): the C2 seed row ``stripe:8130807`` and the Greenhouse row
``greenhouse.stripe`` / ``8130807`` were both shown, so the Romania filter listed the
Stripe internship twice. Their URLs differ, so the normal duplicate check could not
match them; the job id is the shared evidence.
"""

from datetime import UTC, datetime

import pytest

from opportunity_api.ingestion.official_coverage import (
    curated_job,
    hide_curated_copies,
    is_official_copy,
)
from opportunity_api.models import Opportunity
from tests.test_opportunities import make_opportunity

CURATED = "maria_europe_master_2026_10_12"
NOW = datetime(2026, 12, 8, tzinfo=UTC)


@pytest.mark.parametrize(
    ("source_id", "expected"),
    [
        ("stripe:8130807", ("stripe", "8130807")),  # employer prefix
        ("greenhouse:4696941101", ("greenhouse", "4696941101")),  # platform prefix
        ("Lever:d69096fa-b673", ("lever", "d69096fa-b673")),  # case does not matter
        ("nxp:R-10062194", ("nxp", "R-10062194")),
        ("0123456789abcdef01234567", None),  # URL hash: no official id
        ("sha256:" + "a" * 64, None),  # legacy URL hash
        ("stripe:", None),
        (":8130807", None),
        ("", None),
        (None, None),
    ],
)
def test_curated_job_reads_only_real_official_ids(source_id, expected):
    assert curated_job(source_id) == expected


@pytest.mark.parametrize(
    ("curated", "source", "source_id", "expected"),
    [
        (("stripe", "8130807"), "greenhouse.stripe", "8130807", True),  # employer named
        (("greenhouse", "8245197"), "greenhouse.anthropic", "8245197", True),  # platform named
        (("stripe", "8130807"), "greenhouse.stripe", "8130867", False),  # another Stripe job
        (("stripe", "8130807"), "greenhouse.figma", "8130807", False),  # same id, other company
        (("lever", "8130807"), "greenhouse.stripe", "8130807", False),  # other platform
        (("stripe", "8130807"), "arbeitnow.de", "8130807", False),  # aggregator is not official
        (("stripe", "8130807"), CURATED, "8130807", False),  # curated is not official
    ],
)
def test_official_copy_needs_the_same_job_at_the_same_company(curated, source, source_id, expected):
    assert is_official_copy(curated, source, source_id) is expected


def store(db_factory, *rows):
    with db_factory() as session:
        session.add_all(rows)
        session.commit()


def states(db_factory, *rows):
    with db_factory() as session:
        found = [session.get(Opportunity, row.id) for row in rows]
        return [(row.is_active, row.inactive_reason) for row in found]


def test_curated_copy_is_hidden_and_the_official_posting_stays(db_factory):
    curated = make_opportunity(source=CURATED, source_id="stripe:8130807")
    official = make_opportunity(source="greenhouse.stripe", source_id="8130807")
    store(db_factory, curated, official)

    with db_factory() as session:
        assert hide_curated_copies(session, NOW) == 1
        session.commit()

    assert states(db_factory, curated, official) == [(False, "official_copy"), (True, None)]
    with db_factory() as session:
        assert session.get(Opportunity, curated.id).updated_at == NOW.replace(tzinfo=None)


def test_running_again_changes_nothing(db_factory):
    curated = make_opportunity(source=CURATED, source_id="stripe:8130807")
    store(db_factory, curated, make_opportunity(source="greenhouse.stripe", source_id="8130807"))
    with db_factory() as session:
        hide_curated_copies(session, NOW)
        session.commit()

    with db_factory() as session:
        assert hide_curated_copies(session, NOW) == 0


def test_curated_rows_without_an_official_copy_stay_live(db_factory):
    other_job = make_opportunity(source=CURATED, source_id="stripe:8097801")
    no_feed = make_opportunity(source=CURATED, source_id="jpmorgan:210795482")
    url_hash = make_opportunity(source=CURATED, source_id="0123456789abcdef01234567")
    store(
        db_factory,
        other_job,
        no_feed,
        url_hash,
        make_opportunity(source="greenhouse.stripe", source_id="8130807"),
    )

    with db_factory() as session:
        assert hide_curated_copies(session, NOW) == 0

    assert states(db_factory, other_job, no_feed, url_hash) == [(True, None)] * 3


def test_a_closed_official_posting_does_not_hide_the_curated_one(db_factory):
    # Only a live official copy replaces the curated row; otherwise students would
    # lose the posting entirely.
    curated = make_opportunity(source=CURATED, source_id="stripe:8130807")
    closed = make_opportunity(
        source="greenhouse.stripe",
        source_id="8130807",
        is_active=False,
        inactive_reason="source_missing",
    )
    store(db_factory, curated, closed)

    with db_factory() as session:
        assert hide_curated_copies(session, NOW) == 0

    assert states(db_factory, curated) == [(True, None)]


def test_curated_copy_stays_hidden_after_the_official_posting_closes(db_factory):
    # Reviewer question on #186: should the curated copy come back? No. Both rows
    # are the same job; the employer's feed closing it means the job is closed.
    curated = make_opportunity(source=CURATED, source_id="stripe:8130807")
    official = make_opportunity(source="greenhouse.stripe", source_id="8130807")
    store(db_factory, curated, official)
    with db_factory() as session:
        hide_curated_copies(session, NOW)
        row = session.get(Opportunity, official.id)
        row.is_active, row.inactive_reason = False, "source_missing"  # Stripe closed it
        session.commit()

    with db_factory() as session:
        assert hide_curated_copies(session, NOW) == 0

    assert states(db_factory, curated, official) == [
        (False, "official_copy"),
        (False, "source_missing"),
    ]


def test_an_aggregator_copy_never_hides_a_curated_posting(db_factory):
    curated = make_opportunity(source=CURATED, source_id="stripe:8130807")
    store(db_factory, curated, make_opportunity(source="arbeitnow.de", source_id="8130807"))

    with db_factory() as session:
        assert hide_curated_copies(session, NOW) == 0

    assert states(db_factory, curated) == [(True, None)]


def test_postings_from_feeds_are_never_hidden_by_this_rule(db_factory):
    # Two official rows with the same id at different companies: neither is curated.
    stripe = make_opportunity(source="greenhouse.stripe", source_id="8130807")
    figma = make_opportunity(source="greenhouse.figma", source_id="8130807")
    store(db_factory, stripe, figma)

    with db_factory() as session:
        assert hide_curated_copies(session, NOW) == 0

    assert states(db_factory, stripe, figma) == [(True, None), (True, None)]


def test_empty_catalogue(db_factory):
    with db_factory() as session:
        assert hide_curated_copies(session, NOW) == 0


# Curated rows without a job id (Dec 2026 live case): Optiver's "Software Engineer
# Internship (2027 Start)" in Amsterdam was curated from optiver.com on 19 Oct and is
# also published by the greenhouse.optiverus board, so it was listed twice.
OPTIVER = "Software Engineer Internship (2027 Start)"


def optiver(source, source_id, city, **fields):
    values = dict(organization="Optiver", title=OPTIVER, city=city) | fields
    return make_opportunity(source=source, source_id=source_id, **values)


def test_a_curated_row_without_an_id_is_hidden_by_the_same_job_in_the_same_city(db_factory):
    curated = optiver("official_review_2026_10_19", "d370c20a27f90b857098fa87", "Amsterdam")
    amsterdam = optiver("greenhouse.optiverus", "8713409002", "Amsterdam")
    london = optiver("greenhouse.optiverus", "8713435002", "London")
    store(db_factory, curated, amsterdam, london)

    with db_factory() as session:
        assert hide_curated_copies(session, NOW) == 1
        session.commit()

    assert states(db_factory, curated, amsterdam, london) == [
        (False, "official_copy"),
        (True, None),
        (True, None),
    ]
    with db_factory() as session:
        assert hide_curated_copies(session, NOW) == 0  # a second run changes nothing


@pytest.mark.parametrize(
    ("official", "why"),
    [
        (optiver("greenhouse.optiverus", "1", "London"), "another city"),
        (optiver("greenhouse.optiverus", "1", None), "no city"),
        (optiver("greenhouse.optiverus", "1", "Amsterdam", title="Quant Intern"), "another job"),
        (optiver("greenhouse.imc", "1", "Amsterdam", organization="IMC"), "another company"),
        (optiver("arbeitnow.board", "1", "Amsterdam"), "an aggregator is not official"),
        (optiver(CURATED, "1", "Amsterdam"), "another curated row is not official"),
        (optiver("greenhouse.optiverus", "1", "Amsterdam", is_active=False), "closed"),
    ],
)
def test_a_curated_row_stays_unless_a_live_official_row_matches_all_three(
    db_factory, official, why
):
    curated = optiver("official_review_2026_10_19", "d370c20a27f90b857098fa87", "Amsterdam")
    store(db_factory, curated, official)

    with db_factory() as session:
        assert hide_curated_copies(session, NOW) == 0, why

    assert states(db_factory, curated) == [(True, None)]


def test_a_curated_row_without_a_city_is_never_matched_by_title(db_factory):
    curated = optiver(CURATED, "0123456789abcdef01234567", None)
    store(db_factory, curated, optiver("greenhouse.optiverus", "8713409002", None))

    with db_factory() as session:
        assert hide_curated_copies(session, NOW) == 0

    assert states(db_factory, curated) == [(True, None)]


def test_company_names_are_compared_loosely(db_factory):
    curated = optiver(CURATED, "0123456789abcdef01234567", "Amsterdam", organization="optiver")
    official = optiver("greenhouse.optiverus", "8713409002", "amsterdam")
    store(db_factory, curated, official)

    with db_factory() as session:
        assert hide_curated_copies(session, NOW) == 1
