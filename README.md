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
- **Runs**: "Run" on a ticket starts a real Claude Code session (Claude Agent SDK) as that agency's profile, so its login, skills, MCPs, CLAUDE.md and settings all apply. Each ticket gets its own git worktree under `~/.agent-dashboard/worktrees/` on the ticket's branch (an existing branch with the ticket ID, or a new one from the fetched base branch), so your own checkout is never touched. You can add context while it runs, answer its questions, and approve or deny guarded actions; follow-ups resume the same session. Each role runs one ticket at a time per agency (`concurrency` in AGENCY.md); extra runs queue.
- **Main-folder mode** (per project, Projects → edit → "Where agents work"): agents work directly in your repo folder instead of a worktree. Before a run, your unrelated uncommitted changes (tracked and untracked, never gitignored files or the project's "leave in place" list) are stashed — never committed — and the folder switches to the ticket branch. When the run ends, anything the agent left uncommitted is stashed under the ticket's label (the next run on that ticket picks it up), the folder switches back to the branch you were on, and your stash is popped there. One run at a time per main-folder project. If a restore can't complete (e.g. a stash conflict), the run page shows it with a "Restore my folder" button; your changes stay safe in `git stash list`.
- **QA pipeline**: when a Dev run finishes with new commits, a QA run is queued automatically (AGENCY.md `qa.auto`, on by default when "qa" is an enabled role). QA works in a temporary checkout of the ticket branch's latest commit (detached, so it runs in parallel with Dev, even in main-folder mode), with `node_modules` and gitignored config symlinked from your folder (project setting "Shared into QA checkouts") so nothing is installed; the checkout is deleted when the check finishes. QA ends with a structured `qa-report` verdict: **pass** → ticket shows Done; **fail** → the findings go back to the Dev session as a queued follow-up, then QA re-checks; after `qa.max_rounds` (default 2) failed rounds it stops and flags the ticket for you.
- **Commit identity**: agent commits are attributed to (1) the project's own "Commit as", else (2) the most specific folder rule (Settings, e.g. `~/Chaptr` → personal email), else (3) the agency's identity (Agencies → agency → Overview). The runner passes it as `GIT_AUTHOR_*`/`GIT_COMMITTER_*`, so it doesn't depend on the active GitKraken profile; agents can't change it (`git config user.*` / `-c user.*` are refused). Dev runs won't start without one.
- **Agent modes** (ticket drawer → Agent mode; global default in Settings; a ticket's own mode overrides the default; can be switched live on the run page): **Auto** works without asking (only guarded actions need you), **Accept edits** edits freely but asks before commands, **Manual** asks before every edit/command/tool action, **Plan** stays read-only and shows its plan as an approval card, then continues in Auto once approved, **Chat** only discusses and never changes files. Guardrails apply in every mode; QA and other review roles always run read-only. Mode rules live in `modeDecision()` (guards.ts) and are enforced in the PreToolUse hook as well as canUseTool.
- **Team** (Agents page): named agents per agency with a role, avatar, colour and personal working notes. Each agent works one ticket at a time, so the number of active agents with a role is the agency's capacity for it (AGENCY.md `concurrency` only applies to roles with no agents). Runs are picked up by a free agent, preferring whoever worked on the ticket before. The Agents page shows the team (who's on what, who's waiting for you) and one card per ticket, with its Dev ⇄ QA history inside the card.
- **Claude model per agent**: ticket override > the agent's setting > role default (Dev → `opus`, QA and other roles → `sonnet`). The dropdowns list exactly what each agency's Claude Code offers (`supportedModels()`, the same list as `/model` in the terminal for that account), refreshed every 6 hours or on demand; a model the account doesn't offer falls back to its default. The model can also be switched on a live run.
- **Guardrails** (`runner/src/runs/guards.ts`, enforced in a PreToolUse hook so profile allow-rules can't skip them): `git push`, `gh pr create`, `shopify theme push/share`, destructive git and MCP writes to ClickUp/Jira/Slack/Shopify/Figma need your approval. Pushing to main/base, publishing or deleting themes, app deploys, merging PRs, committing on protected branches, switching branches inside a worktree and global git config changes are refused outright. Review roles (QA, COO, Client, Growth) can't edit or commit.
- **Tickets**: every 5 minutes (or "Sync now") the runner pulls open tickets assigned to you from each agency's ClickUp/Jira and keeps those whose status is in `AGENCY.md`'s `pick_statuses` (all of them if there's no rules file yet). Tickets that leave your queue become inactive, not deleted. Your own fields (project, AI role, extra brief, plan review) are never overwritten by a sync. Projects are auto-linked when the ClickUp list / Jira project clearly matches one. Manual tickets cover requests from Slack, email or calls. The board has a **Running** column for tickets an agent is working on right now, and puts a ticket in **Done** once a Dev agent finishes it locally. You can override any ticket's dashboard status from its drawer; that only moves it on this dashboard and is never sent to ClickUp/Jira (starting a new run switches it back to automatic).
- **Agents page**: board (Queued / Running / Waiting for you / Done / Failed-stopped), tile and list views, filterable by agency, status and role.

## Running

Requires Node 22+ (uses the built-in `node:sqlite`) on macOS (uses the Keychain).

```bash
npm install
npm run dev          # UI + runner together (use this day to day)
```

`npm run dev:watch` restarts the runner whenever its code changes. Only use it when working on the dashboard itself: a restart interrupts any agent runs in progress (you can resume them).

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
| 3 | Agent runs (Claude Agent SDK, worktrees, guardrails, approvals) | ✅ done |
| 4 | QA + theme previews | next |
| 5 | Auto-dispatch | |
| 6 | Reports + audit | |
| 7 | Slack watch | |
