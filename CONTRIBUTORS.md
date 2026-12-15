# Contributors

Credit follows the original Git authorship, not the person who merged a release.
This record was checked against `main` at `0961731` on 10 December 2026.
It lists non-merge author commits, including original feature commits and their
squash integrations where both are reachable. Counts are not counts of unique
tasks, PRs, or GitHub contributions.

- **Maria Alexandra Timbuș** ([mariatimbus](https://github.com/mariatimbus)): project lead, architecture, backend, security, AI/matching, integration and releases.
- **Bianca Nan** ([biancanan](https://github.com/biancanan)): frontend and UX; original work below includes CV parsing and integration tests.
- **Dalia-Teodora Petrovici** ([daliaptv7](https://github.com/daliaptv7)): ingestion, source discovery, data quality, opportunity data pipelines and Supabase foundation.

Ownership is shared through later changes; a commit below credits its original
implementation and does not claim that every current line belongs to that author.
See [release attribution](docs/contributing.md#contributor-credit-and-releases)
for the history repair and GitHub email limitations.

## Bianca Nan

| Original commit | Work |
| --- | --- |
| [`348e824`](https://github.com/mariatimbus/InternCalling/commit/348e824032e2f2d7ad1e66130c917cb030f4bf5a) | feat(web): bootstrap nextjs frontend (#27) |
| [`92093db`](https://github.com/mariatimbus/InternCalling/commit/92093db423735c90cbf43f44625595d45f463277) | feat(web): deliver full InternCalling interface with Supabase auth and recovery |
| [`b657334`](https://github.com/mariatimbus/InternCalling/commit/b6573342989a6fb45da6de430985ee120656c302) | feat(web): deliver full InternCalling interface with Supabase auth and recovery (#42) |
| [`f88f6e5`](https://github.com/mariatimbus/InternCalling/commit/f88f6e51afbde73a6611ea28b91e5acdfea5ef21) | feat(web): deliver expanded B4 profile and resume hub |
| [`fd9056c`](https://github.com/mariatimbus/InternCalling/commit/fd9056c02912257f7d01be10e25735b2fb8eb1c6) | docs(web): record B4 commit scope and develop integration |
| [`d9cc2e2`](https://github.com/mariatimbus/InternCalling/commit/d9cc2e2ce4d5104dd2884c6a3fc9a37e068438af) | feat(web): add profile and resume hub with CV workflow interfaces (#44) |
| [`b488d11`](https://github.com/mariatimbus/InternCalling/commit/b488d114033f6b5e3be1fa4feb404f25f88d5e4a) | feat(web): deliver the B5 Jobs workspace and refresh platform typography |
| [`0eede5b`](https://github.com/mariatimbus/InternCalling/commit/0eede5b79ca69a5296cc65797534266c9fedf577) | feat(web): deliver the B5 Jobs workspace and refresh platform typography (#46) |
| [`02021eb`](https://github.com/mariatimbus/InternCalling/commit/02021ebc5d29942a8cb824d73d43e3bb3a73ff73) | feat(web): explain match and eligibility in opportunity details |
| [`ff8db40`](https://github.com/mariatimbus/InternCalling/commit/ff8db4024d115001bfdd9e3c3f8e034824a08027) | test(e2e): verify B6 match and eligibility disclosures |
| [`2e91666`](https://github.com/mariatimbus/InternCalling/commit/2e91666bb917bb911071e45310a6e0f3a11071c3) | test(e2e): isolate the SQLite fixture across concurrent requests |
| [`0d878cf`](https://github.com/mariatimbus/InternCalling/commit/0d878cf07f1f9f05d378920d9c8a611f2ca7dd1c) | feat(web): add exact status filters and counts to Applications (#67) |
| [`313a654`](https://github.com/mariatimbus/InternCalling/commit/313a6547bd251bb138789c8c61a74f4cd0c4426a) | feat(web): guide CV onboarding through profile steps (#119) |
| [`3ba2490`](https://github.com/mariatimbus/InternCalling/commit/3ba24907e3c11306795a4454bea4b877654b6ddb) | feat(backend): recognize more CV section layouts (#120) |
| [`e2bbc1c`](https://github.com/mariatimbus/InternCalling/commit/e2bbc1c2a1fd1577d301cbf60af31c8f1296093b) | docs: audit CV to jobs product goal gaps (#112) |
| [`d78ec6a`](https://github.com/mariatimbus/InternCalling/commit/d78ec6a91e4b50b88d18063afcf2cd351b5a3501) | fix(web): remove profile import section from Resumes (#111) |
| [`f1bad42`](https://github.com/mariatimbus/InternCalling/commit/f1bad42d4a4a830dc638814056a989ecd1c98745) | feat(web): move opportunity Save to top-right with bookmark (#110) |
| [`30624ae`](https://github.com/mariatimbus/InternCalling/commit/30624ae0eaecf27316c8acf242db7e4f5da5313d) | fix(web): show company logos when hosted API omits domains (#113) |
| [`668cc91`](https://github.com/mariatimbus/InternCalling/commit/668cc91fe3276c7cd74ac9ccb6180e6a8703aa0f) | feat(web): keep profile links and remove preferences (#109) |

## Dalia-Teodora Petrovici

| Original commit | Work |
| --- | --- |
| [`68b96b7`](https://github.com/mariatimbus/InternCalling/commit/68b96b76df58fa595738a6478752e67a5651c76f) | feat(data): create opportunity seed dataset format (#14) |
| [`8e5c757`](https://github.com/mariatimbus/InternCalling/commit/8e5c757c74a73666e293dcc8d76c75a533e558e4) | Feature/opportunity seed (#18) |
| [`f777226`](https://github.com/mariatimbus/InternCalling/commit/f777226bb31c12d0b32e1cb84ac6dac97658c5ae) | Feature/dalia supabase foundation (#20) |
| [`164ed34`](https://github.com/mariatimbus/InternCalling/commit/164ed34fb5bee351b12e8b27b36a7a57a133baa7) | feat(data): implement repeatable Supabase opportunity seeds |
| [`cd92468`](https://github.com/mariatimbus/InternCalling/commit/cd92468213ef76535ca50c13cdfc8ffed72358cf) | feat(data): verify C2 sources and complete seed safeguards |
| [`8a60a6c`](https://github.com/mariatimbus/InternCalling/commit/8a60a6c21f68d2513feb4b80cf208f2742b5a7c5) | feat(ingestion): normalize and validate opportunities before persistence |
| [`b3da374`](https://github.com/mariatimbus/InternCalling/commit/b3da374545289e11c3a19072a22e599a40984436) | feat(ingestion): add public ATS connectors and employer registry (machine-local email; see below) |
| [`9311f22`](https://github.com/mariatimbus/InternCalling/commit/9311f2258af52a9742582da42914f1e9ce9a8e20) | Ingestion pipeline integration ATS (machine-local email; see below) |
| [`4b28c5d`](https://github.com/mariatimbus/InternCalling/commit/4b28c5da033a6d4f51e75124a975ba93f3c6b3e9) | fix(deps): update dnspython to 2.9.2 (machine-local email; see below) |
| [`0a68b30`](https://github.com/mariatimbus/InternCalling/commit/0a68b308b1a7456b1d8671391d8fa852d6c19bcd) | feat(ingestion): implement C6 extended source discovery |
| [`80d07ac`](https://github.com/mariatimbus/InternCalling/commit/80d07ace4ae48b3867a7544acd6f98341150d38e) | fix: fix source alias test for CI |
| [`92965b4`](https://github.com/mariatimbus/InternCalling/commit/92965b4bcb62627cd97af52a09526b03283da631) | feat(ingestion): add C7 AI fallback for messy postings |
| [`19a579d`](https://github.com/mariatimbus/InternCalling/commit/19a579d413d7914f23f296221c478674c75389fa) | fix: C7 bug from review and frontend security check |
| [`675b93c`](https://github.com/mariatimbus/InternCalling/commit/675b93c66c6eebc434bd4d45d6ee1368b7dc33ce) | fix(ingestion): data quality fixes and report |
| [`6dfd358`](https://github.com/mariatimbus/InternCalling/commit/6dfd35899af47a8dd9965f2aeb6efab0a07c81ed) | fix(ingestion): read fewer descriptions to cut Supabase egress |
| [`76de9fd`](https://github.com/mariatimbus/InternCalling/commit/76de9fd602a12f24e6c9b1176cc4fb14d3cb737b) | fix(ingestion): load descriptions in one query and keep unsaved edits |

## Historical email limitation

Dalia's `b3da374`, `9311f22` and `4b28c5d` were authored with a
machine-local email. They remain credited to Dalia here and are normalized by
`.mailmap` in local Git reports. Their immutable commit email is unchanged;
this documentation does not claim GitHub profile credit has been fixed for them.
