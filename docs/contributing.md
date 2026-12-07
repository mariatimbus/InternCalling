# Contributing

## Branch naming

- `chore/...` — repository/maintenance work
- `feat/...` — new features
- `fix/...` — bug fixes
- `docs/...` — documentation only

## Commit conventions

Conventional Commits: `type(scope): summary`, e.g. `feat(backend): design postgresql schema`.

## Pull requests

- Open PRs against `develop`; `main` is only updated from `develop` via release PRs.
- PR titles reference their issue: `type: summary (#N)`.
- PRs require: passing CI (ruff check + pytest), linked issue, and the checklist in the
  PR template completed.
- Do not merge your own PR — a teammate reviews and merges.
- Stacked branches are allowed: base a feature branch on another open feature branch
  and set the PR base accordingly.

## Contributor credit and releases

Task PRs into `develop` may use squash, retaining the task author's identity and
`Co-authored-by` trailers for people who actually contributed. Release PRs into
`main` must use **Create a merge commit**. Squashing a release loses the original
commits from `main`'s ancestry and can hide their authors from GitHub statistics.
Do not rebase releases, force-push shared branches, or create artificial commits
to inflate contribution counts. Human review and passing checks remain required.

The contributor record is in [CONTRIBUTORS.md](../CONTRIBUTORS.md). `.mailmap`
normalizes known aliases for local Git reports without changing existing commits.
It does not guarantee GitHub profile attribution: authors must use an email
connected to their own GitHub account. Each contributor should check
`git config user.email` in their own clone and configure their verified email or
GitHub-provided noreply address there. Do not change another person's global Git
configuration. Machine-local addresses cannot be added to GitHub accounts.

### Historical repair prepared on 7 December 2026

At the verified snapshot, `main` (`526c594`) and `develop` (`39395a9`) have the
same tree (`7c85ca6ec8566a25016ab1e7aca3a48b9bef9e98`) but different ancestry.
A normal merge applies without conflicts and preserves the original hashes.
The prepared release branch starts at `develop` and merges `main`, retaining
both histories. Its PR into `main` must also use **Create a merge commit**;
squashing it would defeat the repair. Only credit documentation and `.mailmap`
are added; application files must remain identical to the verified snapshot.
Recheck if either branch advances before publishing or merging.

This makes 19 Bianca and 15 Dalia non-merge commits newly reachable from `main`.
Three of Dalia's commits use a machine-local email; their original metadata
remains intact and GitHub profile credit for them is not repaired by this merge.
No original author, date, hash, or shared history is rewritten. Do not add
co-author trailers to this maintenance work merely to compensate for old work.

GitHub's [contributor graph](https://docs.github.com/en/repositories/viewing-activity-and-data-for-your-repository/viewing-a-projects-contributors)
requires commits in the default branch and account-linked author emails; merge
commits and empty commits are excluded. The profile graph has its own
[contribution requirements](https://docs.github.com/en/account-and-profile/how-tos/contribution-settings/troubleshooting-missing-contributions).
Publishing this branch alone does not complete the repair: it needs the reviewed
merge into `main` and GitHub's statistics refresh.
