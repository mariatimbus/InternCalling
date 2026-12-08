"""Second round of Arbeitnow employers read from their own boards (8 Dec 2026).

Every Arbeitnow employer with a live posting and no configured board was checked
against the public Greenhouse, Lever and Ashby APIs. A dry run of the real pipeline
into an empty test database published 45 postings from these 16 boards, among them
Keyrock 8, Sereact 7, Ekimetrics 5 and The Exploration Company 4.

Not added: MESH, Sonio and Gravis Robotics (no posting passed the filters; the "mesh"
boards belong to another company than MESH AG), Waymo (US only) and Teza (one posting,
held for review). Pennylane was already configured: its Arbeitnow copy "Pennylane SAS"
was missed because of the legal form, which company_key now ignores.
"""

import pytest

from opportunity_api.ingestion.official_coverage import covered_by_official_source
from opportunity_api.ingestion.sources.employers import Employer, load_employers

NEW_BOARDS = {
    "ashby.prosus": "Prosus",
    "ashby.sereact": "Sereact",
    "ashby.bitstack": "Bitstack",
    "ashby.the-exploration-company": "The Exploration Company",
    "ashby.vesoma": "Vesoma",
    "ashby.keyrock": "Keyrock",
    "ashby.taktile": "Taktile",
    "ashby.bliro": "Bliro",
    "ashby.cynlr": "CynLr",
    "ashby.hawkeyeinnovations": "Hawk-Eye Innovations",
    "greenhouse.imc": "IMC",
    "greenhouse.optiverus": "Optiver",
    "greenhouse.epicgames": "Epic Games",
    "greenhouse.axon": "Axon",
    "lever.ekimetrics": "Ekimetrics",
    "lever.woven-by-toyota": "Woven by Toyota",
}


def test_the_boards_are_configured_and_switched_on():
    employers = {e.source_name: e for e in load_employers() if isinstance(e, Employer)}
    for source, name in NEW_BOARDS.items():
        assert employers[source].name == name
        assert employers[source].enabled


@pytest.mark.parametrize(
    "organization",
    # Spelled as Arbeitnow sends them.
    [
        "Prosus", "Sereact GmbH", "Bitstack", "The Exploration Company", "Vesoma",
        "Keyrock", "Taktile", "Bliro", "CynLr", "Hawkeyeinnovations", "Imc",
        "Optiverus", "Epicgames", "Axon", "Ekimetrics", "Woven By Toyota",
    ],
)  # fmt: skip
def test_arbeitnow_copies_of_these_employers_are_hidden(organization):
    assert covered_by_official_source("arbeitnow.board", organization)


@pytest.mark.parametrize("organization", ["MESH AG", "Sonio", "Gravis Robotics", "Waymo"])
def test_employers_left_out_stay_on_arbeitnow(organization):
    assert not covered_by_official_source("arbeitnow.board", organization)
