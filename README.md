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
| `npm run lint` | ESLint |

Environment overrides (all optional): `AGENT_DASHBOARD_DIR` (data folder), `RUNNER_PORT`, `RUNNER_ALLOWED_ORIGINS`, `NEXT_PUBLIC_RUNNER_URL`.

## Status

| Phase | Scope | State |
|---|---|---|
| 0 | Runner, SQLite, live events, Keychain secrets | ✅ done |
| 1 | Profiles & Projects | next |
| 2 | Ticket hub (ClickUp + Jira) | |
| 3 | Agent runs (Claude Agent SDK) | |
| 4 | QA + theme previews | |
| 5 | Auto-dispatch | |
| 6 | Reports + audit | |
| 7 | Slack watch | |
