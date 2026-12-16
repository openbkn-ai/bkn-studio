# Agent GitHub workflow

Rules for agents that pick up or create Issues, open PRs, branch, or commit. The rules every task needs stay in [AGENTS.md](../../AGENTS.md).

## Issues

- **Only pick up Issues labeled `agent-ready`** (acceptance criteria complete + independently doable) that are unassigned. Self-assign to lock.
- **Acceptance criteria**: a human approves them (label `ac-approved`) before an Issue becomes `agent-ready`. You may _draft_ them for human approval.
- **Issue templates**: Before creating an Issue, select the matching template under [`.github/ISSUE_TEMPLATE/`](../../.github/ISSUE_TEMPLATE/) and preserve its structure when filling in all applicable sections.
- **Stuck / off-track / tests won't pass** → comment the blocker, return the Issue to triage, clear your assignee, label `needs-human`.

## Pull requests

- **PR template**: Before creating or updating a PR, read and fully complete [`.github/pull_request_template.md`](../../.github/pull_request_template.md). Do not delete required sections; mark non-applicable items explicitly with a brief reason.
- **Open PRs with `Closes #<issue>`** and write back progress as Issue/PR comments. Label your PRs `by-agent`.
- **Merging is human-only.** The only approval that is not a human's is the automated review workflow ([`automation-claude-review.yml`](../../.github/workflows/automation-claude-review.yml)); it is a signal and never merges.

## Landing in EE

EE picks up landed Studio changes through its daily repin: the `Repin Studio main` workflow in `openbkn-ee` opens or updates a PR moving the `studio/bkn-studio` pin on `main` once a day (12:17 Asia/Shanghai). EE release branches are not repinned automatically. Do not open repin PRs yourself. When a change must reach EE sooner, ask the requester to run that workflow, or run it with their approval. Report the EE repin status in the handoff.

## Risky operations

Risky operations: deploy, deleting or modifying data, schema migrations, prod config, secrets or permissions, major dependency bumps, and breaking cross-service changes. Do **not** execute them. Post the three-part confirmation (what / blast radius / rollback), apply label `awaiting-confirmation`, and wait for an Owner to apply `owner-confirmed`.

## Commits & branches

- Conventional Commits: `type(scope): subject` (`feat` / `fix` / `chore` / `refactor` / `docs` / `test`; scope = service name).
- Branch from the Issue's "Create a branch"; one PR per Issue, kept small.
- Branch names must use a valid type prefix and at most two path segments after it: `<type>/<description>`, `<type>/<issue-number>-<description>`, or `<type>/<module>/<description>`; segments start with lowercase letters or digits and may contain `-`, `.`, or `_`.
