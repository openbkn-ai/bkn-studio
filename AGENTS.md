# AGENTS.md

Entry point for AI agents working in this repo. Also read every `AGENTS.md` between the root and the directory you work in; the deeper file wins.

## Rules for every task

- **Review before external writes**: present the verified working-tree diff and wait for the requester's approval before you commit, push, create or update a PR, or comment on an Issue/PR, unless they direct otherwise.
- **Language**: talk to users in Chinese unless the requester or the artifact needs another language.
- **Clarify material ambiguity**: ask before editing when the answer would change scope, behavior, risk or the solution; otherwise state your assumption and go on.
- **Bug fixes**: add a focused regression test for the reported failure when practical.
- **Local tests**: run only the affected test files (`pnpm exec vitest --run --maxWorkers=50% <files>`), never the whole suite unless asked; CI runs it.
- **Handoff**: report the commands run, edge cases and remaining test gaps.
- **Never** merge or approve a PR, skip CI, or run a [risky operation](docs/agents/github-workflow.md#risky-operations) without its confirmation.

## Read when it applies

- Before **every** commit: [docs/agents/pre-commit-checks.md](docs/agents/pre-commit-checks.md).
- Issues, PRs, branches, commits, and how a landed change reaches EE: [docs/agents/github-workflow.md](docs/agents/github-workflow.md).
- Changing code under `src/` (module boundaries, routes, menus, permissions): [ARCHITECTURE.md](ARCHITECTURE.md), [DEVELOPMENT_GUIDE.md](DEVELOPMENT_GUIDE.md).
- Composing agents or changing a module's public capabilities: [AGENT_COMPOSITION_CHARTER.md](AGENT_COMPOSITION_CHARTER.md).
- Team collaboration and review norms: [CONTRIBUTING.md](CONTRIBUTING.md).
