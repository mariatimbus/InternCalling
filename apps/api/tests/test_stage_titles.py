"""French and Dutch "stage" means internship; "Growth-Stage" does not (13 Dec 2026).

Two Arbeitnow postings, "Senior Product Manager (gn) @ Growth-Stage Fintech Venture,
Berlin (hybrid)" and its PropTech twin, were published as internships: the role rule
read the "Stage" of "Growth-Stage" as the French word. Checked against all 1163
stored titles: the new rule drops only these two and two already hidden non-student
roles ("Account Executive, Early Stage", "Early Stage Histopathology Manager"), and
keeps every real internship, including Dutch "hbo-stage" and "Stage- ..." titles.
"""

import pytest

from opportunity_api.ingestion.scope import assess_scope

TECH = "Python, data engineering and cloud for our software platform."


@pytest.mark.parametrize(
    "title",
    [
        # Live cases.
        "Senior Product Manager (gn) @ Growth-Stage Fintech Venture, Berlin (hybrid)",
        "Senior Product Manager (gn) @ Growth-Stage PropTech-Fintech Venture, Berlin (hybrid)",
        # Stored, already hidden for other reasons.
        "Account Executive, Early Stage - UK&I",
        "Early Stage Histopathology Manager H/F",
        # Same company-phase wording.
        "Backend Engineer at a Seed Stage Startup",
        "Data Engineer, Late-Stage Scale-up",
        "Software Engineer (multi-stage pipelines)",
    ],
)
def test_a_company_phase_is_not_an_internship(title):
    decision = assess_scope(title, TECH, "Berlin, Germany")
    assert not decision.accepted
    assert decision.code == "not_student_role"


@pytest.mark.parametrize(
    "title",
    [
        # Stored titles the rule must keep.
        "hbo-stage Analyseren kwaliteit bouwvergunningen BAG",
        "wo-stage statistiek: onderzoek naar de betrouwbaarheid van productiestatistieken",
        "Stage- Cybersécurité opérationnelle & sensibilisation (F/H)",
        "STAGE - Data Engineer / IA F/H- Janvier 2027",
        "Stage de fin d'études - AI Engineer H/F - Paris",
        "Stages Data Science 2027",
        # A real internship at a company described by its phase.
        "Data Engineering Intern @ Growth-Stage Fintech",
        "Stage Data Engineer - early stage startup",
    ],
)
def test_real_internships_stay_student_roles(title):
    decision = assess_scope(title, TECH, "Paris, France")
    assert decision.code != "not_student_role", decision.reason
