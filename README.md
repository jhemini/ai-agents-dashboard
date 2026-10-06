# Agent Dashboard

A local control centre for Claude Code agents working across multiple Shopify agencies. It pulls tickets from ClickUp and Jira into one place, runs Dev / QA / other role agents as real Claude Code sessions under each agency's Claude profile, and keeps you in the loop for anything that needs a human. Nothing is pushed to a remote or published without your approval.

The full plan and decisions log is in [docs/plan.md](docs/plan.md). The original requirements are in [build-agent-instructions.md](build-agent-instructions.md).

## Architecture

```
Next.js UI (localhost:3000)  ──HTTP + SSE──▶  Runner (localhost:3001)
                                              ├─ SQLite: ~/.agent-dashboard/dashboard.db
                                              ├─ Secrets: macOS Keychain ("ai-agents-dashboard")
                                              └─ Drives: claude, shopify, git, gh
```

- **`runner/`**: a local Node daemon that owns long-running work (Claude sessions, `shopify theme dev`, ticket sync) and streams events to the UI. It only listens on 127.0.0.1 and only accepts browser requests from the dashboard origin.
- **`src/`**: the Next.js 16 UI.
- **`shared/`**: types used by both.

## Concepts

- **Agency** = one Claude profile (`~/.claude-<name>`, or `~/.claude` for Personal). The first runner start creates one agency per profile it finds.
- **`AGENCY.md`** lives in the profile folder. Its YAML frontmatter configures the dashboard (picked statuses, status transitions, enabled roles, concurrency, branching). The prose below it is given to every agent working for that agency. Edit it on Agencies → (agency) → Rules.
- **Connectors**: the runner runs `claude mcp list` as each profile every 30 minutes and flags anything you'd connected before that now needs re-authenticating.
- **Projects** are local repos linked to an agency, suggested from each profile's Claude history.
- **Integrations**: ClickUp / Jira / Slack tokens per agency, stored in the Keychain and testable from the UI.
- **Tickets**: every 5 minutes (or "Sync now") the runner pulls open tickets assigned to you from each agency's ClickUp/Jira and keeps those whose status is in `AGENCY.md`'s `pick_statuses` (all of them if there's no rules file yet). Tickets that leave your queue become inactive, not deleted. Your own fields (project, AI role, extra brief, plan review) are never overwritten by a sync. Projects are auto-linked when the ClickUp list / Jira project clearly matches one. Manual tickets cover requests from Slack, email or calls.

## Running

Requires Node 22+ (uses the built-in `node:sqlite`) on macOS (uses the Keychain).

```bash
npm install
npm run dev          # UI + runner together
```

Other scripts:

| Script | What it does |
|---|---|
| `npm run dev:ui` | Next.js only |
| `npm run dev:runner` | Runner only, restarts on file changes |
| `npm run runner` | Runner without watch mode |
| `npm run typecheck` | Type-checks UI and runner |
| `npm test` | Runner unit tests (node:test) |
| `npm run lint` | ESLint |

Environment overrides (all optional): `AGENT_DASHBOARD_DIR` (data folder), `RUNNER_PORT`, `RUNNER_ALLOWED_ORIGINS`, `NEXT_PUBLIC_RUNNER_URL`.

## Status

| Phase | Scope | State |
|---|---|---|
| 0 | Runner, SQLite, live events, Keychain secrets | ✅ done |
| 1 | Agencies (Claude profiles), Projects, AGENCY.md rules, integrations | ✅ done |
| 2 | Ticket hub (ClickUp + Jira sync, board/list, manual tickets) | ✅ done |
| 3 | Agent runs (Claude Agent SDK) | next |
| 4 | QA + theme previews | |
| 5 | Auto-dispatch | |
| 6 | Reports + audit | |
| 7 | Slack watch | |
