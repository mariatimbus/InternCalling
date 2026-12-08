# Contributors

Credit follows the original Git authorship, not the person who merged a release.
This record was checked against `develop` at `39395a9` on 7 December 2026.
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
| [`f91eaf7`](https://github.com/mariatimbus/InternCalling/commit/f91eaf79f2f745ddf036801b8648422dd15e1216) | feat(web): deliver full InternCalling interface with Supabase auth and recovery (#42) |
| [`f88f6e5`](https://github.com/mariatimbus/InternCalling/commit/f88f6e51afbde73a6611ea28b91e5acdfea5ef21) | feat(web): deliver expanded B4 profile and resume hub |
| [`48bd590`](https://github.com/mariatimbus/InternCalling/commit/48bd5903aa94febe5a1992522e5af5e3ed70722a) | docs(web): record B4 commit scope and develop integration |
| [`9c96b03`](https://github.com/mariatimbus/InternCalling/commit/9c96b038ccf81bde2291ce4ae988905260fe234c) | feat(web): add profile and resume hub with CV workflow interfaces (#44) |
| [`41f5763`](https://github.com/mariatimbus/InternCalling/commit/41f5763496575d616098055514a4fede49ddcee4) | feat(web): deliver the B5 Jobs workspace and refresh platform typography |
| [`f17e3b3`](https://github.com/mariatimbus/InternCalling/commit/f17e3b3c93fa3e7a322d27f3e77b462a69c4ae42) | feat(web): deliver the B5 Jobs workspace and refresh platform typography (#46) |
| [`875b64c`](https://github.com/mariatimbus/InternCalling/commit/875b64c9d78ca7c16d0f2378b4c22d6f14076e34) | feat(web): explain match and eligibility in opportunity details |
| [`2581a53`](https://github.com/mariatimbus/InternCalling/commit/2581a5387fa5d3ddaf5c27a2e756e0cf93b35e1c) | test(e2e): verify B6 match and eligibility disclosures |
| [`7c08e87`](https://github.com/mariatimbus/InternCalling/commit/7c08e873903900851b236300458a299b69ceb7a9) | test(e2e): isolate the SQLite fixture across concurrent requests |
| [`d19ee52`](https://github.com/mariatimbus/InternCalling/commit/d19ee523b4519f01ca132718fd94be5fde083b8f) | feat(web): add exact status filters and counts to Applications (#67) |
| [`038496b`](https://github.com/mariatimbus/InternCalling/commit/038496b0dfdd5ec2f27c027454d54fd344dbc463) | feat(web): guide CV onboarding through profile steps (#119) |
| [`7a9fac3`](https://github.com/mariatimbus/InternCalling/commit/7a9fac33f04cff25e36d64a79090fa7ee1ab2405) | feat(backend): recognize more CV section layouts (#120) |
| [`bbc260b`](https://github.com/mariatimbus/InternCalling/commit/bbc260b0c75533ea716df39497e72e5bc2c6aa57) | docs: audit CV to jobs product goal gaps (#112) |
| [`a38535e`](https://github.com/mariatimbus/InternCalling/commit/a38535ea49345f0b31e13ce803c588164c3ceb04) | fix(web): remove profile import section from Resumes (#111) |
| [`a7b11aa`](https://github.com/mariatimbus/InternCalling/commit/a7b11aa6ae24ad8514f2a4673487a0d33de2d6fe) | feat(web): move opportunity Save to top-right with bookmark (#110) |
| [`f0ba05b`](https://github.com/mariatimbus/InternCalling/commit/f0ba05bc63cdb8ce39d2dd8539f007532f8d5abf) | fix(web): show company logos when hosted API omits domains (#113) |
| [`f11d28e`](https://github.com/mariatimbus/InternCalling/commit/f11d28e289b180a0b204e0903828221db803da92) | feat(web): keep profile links and remove preferences (#109) |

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
