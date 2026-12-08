"""Employers that Arbeitnow republished, now read from their own job boards (8 Dec 2026).

Arbeitnow was 102 of 196 live postings (52%), and its links point to arbeitnow.com, not
to the employer. These six companies posted there often and have a public Greenhouse,
Lever or Ashby board. A dry run on 8 Dec found 29 postings on those boards that our
filters publish (Harmattan AI 14, Picnic 7, SkyNRG 2, Voodoo 2, Doctrine 2, Kickmaker 2).
With the official board configured, official_coverage hides the Arbeitnow copies.

Not added: Decathlon Digital (no posting passed the filters) and Veepee (nothing
published, and one fetch failed during the check).
"""

import pytest

from opportunity_api.ingestion.official_coverage import covered_by_official_source
from opportunity_api.ingestion.sources.employers import Employer, load_employers

NEW_BOARDS = {
    "ashby.harmattan-ai": "Harmattan AI",
    "ashby.skynrg": "SkyNRG",
    "ashby.voodoo": "Voodoo",
    "greenhouse.teampicnic": "Picnic",
    "lever.doctrine": "Doctrine",
    "lever.kickmaker": "Kickmaker",
}


def test_the_boards_are_configured_and_switched_on():
    employers = {e.source_name: e for e in load_employers() if isinstance(e, Employer)}
    for source, name in NEW_BOARDS.items():
        assert employers[source].name == name
        assert employers[source].enabled


@pytest.mark.parametrize(
    "organization",
    # Spelled as Arbeitnow sends them.
    ["Harmattan AI", "Skynrg", "Voodoo", "Teampicnic", "Doctrine", "Kickmaker"],
)
def test_arbeitnow_copies_of_these_employers_are_hidden(organization):
    assert covered_by_official_source("arbeitnow.board", organization)


@pytest.mark.parametrize("organization", ["Veepee", "Decathlontechnology", "DPG Media"])
def test_employers_without_a_configured_board_stay_on_arbeitnow(organization):
    assert not covered_by_official_source("arbeitnow.board", organization)
