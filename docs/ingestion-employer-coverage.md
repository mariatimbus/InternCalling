# Employer coverage inventory (C6.4)

A snapshot of the checked-in registry on 30 November 2026. Counts are
configured source entries. A source runs in the scheduled ingestion only when
both its own entry and its provider are switched on. Sources:
[employer registry](../apps/api/src/opportunity_api/ingestion/sources/employers.json) ·
[provider switches](../apps/api/src/opportunity_api/ingestion/sources/providers.json).
Regenerate the numbers with
`uv run --locked python -m opportunity_api.ingestion.coverage_inventory` from `apps/api`.

| Source family | Configured entries | Entry switch on | Provider switch | Scheduled |
| --- | ---: | ---: | --- | ---: |
| Greenhouse | 95 | 95 | On | 95 |
| Lever | 14 | 10 | On | 10 |
| SmartRecruiters | 8 | 8 | Off | 0 |
| Ashby | 63 | 63 | On | 63 |
| Arbeitnow | 1 | 1 | On | 1 |
| Direct career pages | 0 | 0 | Off | 0 |
| **Total** | **181** | **177** | | **169** |

The four ATS families name **180 employer boards**, and **168** of them are
scheduled. The extra entry is the Arbeitnow feed, which covers many employers.
Search discovery adds no scheduled sources. It works on candidate URLs that
people supply to the offline pilot.

## What the evidence shows

| Evidence | What we know |
| --- | --- |
| Configured ATS route | The registry names a company and its ATS tenant. The logo domain and careers URL are separate metadata. |
| Checked ATS endpoints | On 9 November 2026 the C4 check found valid responses for 20 endpoints and HTTP errors for four. Twelve of the valid ones are scheduled today. The other eight are SmartRecruiters, which is switched off. The remaining 156 routes were not part of that check. [C4 evidence](../apps/api/tests/fixtures/ats/registry_verification.json) |
| Approved direct career sites | None in the checked-in registry. |
| Proposed employers | Listed below, each with its own reference. None is approved yet. |
| Employers with a valid posting seen | Unknown. Counting them needs a dated run where specific postings were verified at the official source and passed C3. This inventory used only the registry, saved evidence and public reference pages. |

The ATS rows carry no sector or verified country tags. Lever's `eu` setting
only picks the API endpoint. The sector review below is an editorial reading of
the roster. In structured reports, sector and country stay unknown until there
is evidence.

## Sector review

| Area | Examples already configured | Gap to investigate |
| --- | --- | --- |
| Big tech | Databricks and Cloudflare (Greenhouse), OpenAI (Ashby) | Large employers with their own student portals, such as Microsoft. |
| Startups and scaleups | Sentry, n8n and DeepL (Ashby) | More startups with their own boards. We have no data on company size, age or location. |
| Fintech and quantitative finance | Stripe and Adyen (Greenhouse), Qonto (Ashby), Zopa (Lever). Visa is on SmartRecruiters, switched off. | Dedicated quantitative trading, research and engineering programs. |
| Automotive | Wayve (Ashby), Zoox (Lever). Bosch is on SmartRecruiters, switched off. | Manufacturer programs in production, vehicle engineering and mobility R&D. |
| Aerospace | Isar Aerospace (Greenhouse), ICEYE (Ashby) | Large manufacturers and their student portals. |
| Robotics | UiPath (Ashby) for software automation. Wayve and Zoox are close through autonomous systems. | Industrial robotics, mechatronics and factory automation. |
| Semiconductor | Graphcore (Greenhouse), Cerebras (Ashby). Western Digital (storage) is on SmartRecruiters, switched off. | Chip manufacturing and equipment engineering. |
| Biotechnology | Health technology only: Doctolib and Oura (Ashby). | Lab, biotechnology and pharmaceutical R&D programs. |
| Engineering | ZEISS (Lever). Bosch, Ramboll and Sopra Steria are on SmartRecruiters, switched off. | Industrial engineering, working-student and applied R&D programs. |
| Research institutions | CERN is on SmartRecruiters, switched off. | Independent research organizations and institute placements. |

## Proposed employers for human review

None of these is in the current registry. The references were read on
30 November 2026. A location refers to a program described on the linked page.
For every proposal, the ingestion route still needs approval, and its
individual postings still need C3 validation.

| Employer | Why, with reference | Route review on 30 November 2026 |
| --- | --- | --- |
| Microsoft | Big tech and engineering. The internship eligibility page includes UK university engineering roles. [Microsoft Careers](https://careers.microsoft.com/v2/global/en/internship_eligibility) | Excluded: robots.txt answers with a redirect. |
| Optiver | Quantitative research, trading and engineering, with Amsterdam examples. [Optiver internships](https://www.optiver.com/join-us/students/internships/) | Not supported: postings use three path segments and a trailing slash. |
| BMW Group | Automotive production, IT and R&D student internships in Germany. [BMW Group Careers](https://www.bmwgroup.jobs/de/en/students/internship.html/) | Excluded: the host dropped the connection. |
| Airbus | Aerospace and engineering pathways in France, Germany, Spain and the UK, linking to a Workday board. [Airbus internships](https://www.airbus.com/en/careers/students-and-graduates/interns) | Excluded: bot challenge on robots.txt; Workday is not an approved route. |
| KUKA | Industrial robotics and mechatronics working-student roles in Germany. [KUKA Germany](https://www.kuka.com/en-de/company/careers/students/working-students) | Not supported: no posting route found. |
| ASML | Semiconductor equipment internships in Veldhoven, Netherlands. [ASML careers](https://www.asml.com/en/careers/students-new-graduates/netherlands/internships) | Stopped: the route fits, but the terms of use are unclear for automated, platform-related use. |
| Roche | Biotechnology and pharmaceutical R&D programs in Switzerland, including Basel. [Roche programmes](https://careers.roche.com/global/en/student-and-graduate-programs/) | Not supported: postings use two path segments. |
| EMBL | Life-science research at sites in Germany, France, the UK, Italy and Spain. [EMBL undergraduate research](https://www.embl.org/about/info/undergraduates/) | Excluded: jobs redirect to Workday. |

EU Careers was dropped (no `JobPosting` on its pages). A second review found
one compatible source, Synapticon's Personio board (robotics internships in
Schönaich, Germany). Dalia reviewed it on 30 November 2026 for the pilot only;
it stays off in production. Details, evidence and the live pilot results are
on the
[C6 status page](ingestion-c6-status.md#employer-source-review-30-november-2026).

For each proposal, review the exact hostname, listing path, posting prefix or
ATS tenant, one representative posting page, the terms and `robots.txt`. Record
the approval separately from any observed posting. The offline pilot can then
test the route with saved pages. Live access needs team approval of the pinned
HTTPS transport described in the
[ingestion README](../services/ingestion/README.md).

## Measuring coverage (C6.6)

`opportunity_api.ingestion.coverage_report` turns exported run reports into a
coverage summary, or compares a baseline run with an extended run. The README
section "Read the coverage report" explains each number. The only comparison
so far uses
[synthetic fixtures](../apps/api/tests/fixtures/coverage/synthetic_comparison.md).
It shows that the report counts correctly, not that the live catalogue grows.
The supervised live pilot (`python -m opportunity_api.ingestion.pilot --live`)
produces the same reports from real pages. Its first run (Synapticon,
30 November 2026) verified 3 internships, all accepted by C3, and added +3
unique valid opportunities over the C4/C5 baseline. That was a dry run against
an empty local catalogue copy, so it is not a measured change in production.
