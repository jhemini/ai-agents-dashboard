# Agent Dashboard v2 — Plan (draft, under review)

Source requirements: [build-agent-instructions.md](../build-agent-instructions.md)
Status: **round 2 answered (2026-10-06). Ready to start Phase 0 once approved.**

---

## 1. What exists on this machine today (discovered 2026-10-06)

| Profile dir | Account | MCPs / connectors | Profile skills & commands | Known repos (from history) |
|---|---|---|---|---|
| `~/.claude-bedfordlane` | jeremiah@bedfordlane.co (Bedford Lane) | claude.ai: ClickUp, Figma, Notion, Granola, Drive, Docs · local: clickup, figma, github, notion, shopify-dev-mcp · plugin: shopify-ai-toolkit | `dev-workflow`, `theme-catalogs`, `kickoff-project`, `perf-audit`, `shopify-checkout-branding` · `/start-task`, `/summarize-branch`, `/theme-clean` | bedfordlane/arms-of-eve, basecamp-theme, canada-goose, Chaptr/tco-shopify-theme |
| `~/.claude-thatworks` | jeremiah@thatworks.agency (That Works) | claude.ai: ClickUp, Figma, Shopify, Docs · local: github | `dev-workflow`, `theme-approach`, `theme-audit` · same 3 commands | ~15 thatworks/* stores |
| `~/.claude-superco` | jhem.ferrer@gmail.com (personal org) | claude.ai: Atlassian Rovo (Jira), Shopify, Figma, Canva, Drive, Docs · plugin: figma | `dev-workflow`, `theme-approach`, `theme-audit` · same 3 commands | superco/folio-society, sanne-shopify-theme |
| `~/.claude` (default) | personal | claude.ai: ClickUp, Slack, Notion, Gmail, Calendar, Fathom, Miro, n8n, Figma… | commands only | — |

Tooling: Claude Code 2.1.290, Shopify CLI 3.88.0.

**Problems I found in the existing skills (these affect automation):**
1. `/start-task` says to read `~/.claude/skills/dev-workflow/SKILL.md`. That path **doesn't exist**: `~/.claude/skills` is empty. The real file is at `~/.claude-<profile>/skills/dev-workflow/`. It probably works today because Claude finds the profile's own copy. When the dashboard runs headless, it should point there explicitly (`${CLAUDE_CONFIG_DIR}`).
2. SuperCo's `dev-workflow` is a copy of That Works' and talks only about **ClickUp**, but SuperCo uses **Jira** (Atlassian Rovo). It needs its own Jira status and ticket-ID conventions.
3. The skills are interactive: they ask you to confirm the branch name, approve the plan, and pick Refresh or Regenerate. The dashboard has to forward those questions to you (see §3.3), or the rules file has to pre-answer them.
4. `mcp-needs-auth-cache.json` shows several connectors that may need reconnecting (e.g. Bedford Lane ClickUp/Figma, SuperCo figma plugin). The dashboard should show this.

---

## 2. Architecture

```
┌────────────── Next.js UI (localhost:3000) ──────────────┐
│ Tickets hub · Agents/Runs board · Profiles · Projects · │
│ Reports · Run detail (live log, chat input, approvals)  │
└───────────────▲─────────────────────────┬───────────────┘
                │ WebSocket (events)      │ HTTP (commands)
┌───────────────┴─────────────────────────▼───────────────┐
│ Runner (local Node daemon, localhost:3001)               │
│ • Profile registry (reads ~/.claude-*/)                  │
│ • Ticket sync (ClickUp / Jira REST, Slack watch)         │
│ • Dispatcher (rules → queue → concurrency per profile)   │
│ • Run engine: Claude Agent SDK sessions                  │
│     env CLAUDE_CONFIG_DIR=<profile>, cwd=<worktree>      │
│     settingSources user+project → profile skills/MCPs    │
│     canUseTool guard → push/publish/status need approval │
│ • Theme preview manager (shopify theme dev per run)      │
│ • SQLite (tickets, runs, events, time, audit)            │
└──────────────────────────────────────────────────────────┘
```

Why there's a separate runner process: a Next.js hot reload kills child processes, and route handlers can't keep long-running state. The runner is also the piece that will connect out to a hosted UI later (multi-user, planned separately).

**Claude auth:** each run uses that profile's existing **subscription login**, by setting `CLAUDE_CONFIG_DIR` and pointing at your installed `claude`. You're right that this is usually far cheaper than the API for heavy agentic work. The trade-off is the subscription's usage windows. Usage is tracked per profile, and runs pause and queue when a limit is hit.

---

## 3. Domain model

```
Agency            name, color, enabled roles, rules file path
 ├─ ClaudeProfile config dir, account, MCP status, skills (discovered)
 ├─ TicketSource  clickup | jira (+ API token), slack channels (watch-only)
 └─ Project       name, repo path, type (theme|app|extension), store handle(s),
                  theme-access password ref, default branch, kind (build|retainer)
Role template     dev, qa, coo, client, growth (+ custom); system prompt; tools;
                  can be enabled or disabled per agency
Ticket            source id, custom id (DEV-123 / 869drtppx), title, status,
                  assignee, priority, links, agency, project (manual or rule)
Run               ticket × role × profile × project; session id; branch; worktree;
                  preview port; state; events; time segments
TimeSegment       run, phase (dev | qa | waiting-on-you | queued), start, end
AuditEvent        who/what, tool call, files changed, commands, approvals
```

### 3.1 Agency rules file (your idea: one per profile)
`~/.claude-<profile>/AGENCY.md`. It lives in the profile folder so Claude sessions and the dashboard both read the same source. YAML frontmatter is for the dashboard (machine-readable). The body is plain prose for the agents.

```markdown
---
agency: Bedford Lane
tickets:
  source: clickup
  assignee: me
  pick_statuses: ["In Progress", "Dev", "To Do", "Open"]
  ticket_id_pattern: "[A-Z]+-\\d+"
status_transitions:          # applied only after your approval
  on_dev_start: "In Progress"
  on_ready_for_review: "Internal Review"
  on_pushed: "Code Review"
roles: [dev, qa, coo]        # enabled roles for this agency
concurrency: 1               # tickets in flight per ROLE (dev, qa… run in parallel on different tickets)
branching:
  base: main
  format: "{type}/{id}-{slug}"
---
Prose rules: QA expectations, client quirks, who to ping, etc.
```

### 3.2 Ticket flow (option B: draft branch + QA, no push)
1. **Intake.** Sync pulls tickets that are assigned to you and in a pick status. Each is matched to an agency and project (by your brief, a list-to-project map, or you choose). Slack only *flags* ticket links and priority changes; it never creates work by itself.
2. **Dispatch.** Each role in each agency works on one ticket at a time. Roles run in parallel (e.g. Dev on ticket B while QA checks ticket A). Each ticket gets its own **git worktree**, so runs never touch your working folder.
3. **Dev run.** Runs the profile's `/start-task` flow headless: fetch the ticket, check out the existing branch for that ticket ID or branch from a freshly fetched `main` (in the worktree), **write a plan and proceed straight to code**. It only waits on the plan if you tick "review plan first" on the ticket. Commits locally. The project's `.claude/docs` catalogs and CLAUDE.md conventions are followed (`/theme-catalogs` or `/theme-approach`).
4. **Preview.** Starts `shopify theme dev` on its own port. This creates a hidden development theme and never touches the live theme.
5. **QA run.** Quinn, on the same profile: Figma (desktop and mobile frames) vs the preview, plus interactions (carousel, hover, animations, form submit) via a browser MCP. Produces a pass/fail report with screenshots. If it fails, the ticket goes back to Dev with the report, up to N loops, then waits for you.
6. **Ready for you.** You get a summary, diff, preview link, QA report and time breakdown. You click **Push + PR** (explicit approval), or push yourself.
7. **Status write-back.** Proposed according to `status_transitions` and applied only after you approve it.

### 3.3 Guardrails (enforced in the runner, not just in prompts)
- Blocked unless you approve: `git push`, `gh pr create`, any commit on `main`/`master`, `shopify theme publish`, `shopify theme push` without `--unpublished`/dev target, deleting branches or files outside the repo.
- Always approval: MCP writes to clients (ClickUp/Jira comments or status, Slack messages).
- When a skill asks a question (branch name, plan approval), it shows up as a question card in the run view. You can choose to auto-answer it per agency in `AGENCY.md`.
- You can type into any running session at any time (extra context, corrections).

---

## 4. Phases

| # | Phase | Scope | Done when |
|---|---|---|---|
| 0 ✅ | Foundation | Runner process, SQLite (built-in node:sqlite), SSE event stream, `npm run dev` starts both, secrets in macOS Keychain, old board removed | UI shows runner health + live events |
| 1 ✅ | Profiles & Projects | Detect `~/.claude-*`, show account / MCPs / skills / needs-auth, add a profile, register repos (with suggestions from each profile's history), `AGENCY.md` editor | All 4 profiles and their repos listed and editable |
| 2 ✅ | **Ticket hub** | ClickUp + Jira sync, unified Tickets page (filter by agency, status, assignee, role, agent), manual assign, edit brief, map to project | All your assigned tickets in one view |
| 3 ✅ | Runs | Agent SDK sessions, live log, input box, question and approval cards, branch/worktree handling, guardrails | One ticket goes from Dev to local commit end to end |
| 4 | QA + previews | Theme dev manager, Quinn Figma-vs-preview QA, Dev↔QA loop | Ticket reaches "ready for you" with a QA report |
| 5 | Auto-dispatch | Rules + COO triage, queue, concurrency, usage-limit pause | Hands-off pickup per agency |
| 6 | Reports + audit | Time per ticket / agent / phase, CSV export, audit log | Hours report per agency |
| 7 | Slack watch | Flag priority changes and ticket links | Flags appear on tickets |
| — | Hosted / multi-user | Planned separately | — |

---

### 3.4 Needs-attention state
Any run can raise a **needs-attention** flag. The ticket card gets a distinct style, and there's a filter for flagged tickets. Reasons:
- unclear brief / missing requirements
- Figma link missing or not specific enough (desktop + mobile frames)
- store or storefront password needed
- QA still failing after **2** Dev↔QA rounds
- a question or approval is waiting for you
- an MCP connector needs reconnecting, or a usage limit was hit

### 3.5 Secrets
Entered in the dashboard (Settings → Agency → Integrations) and stored by the runner in the **macOS Keychain**. Never stored in the repo or in localStorage. Per agency: ClickUp token, or Jira email + token + site; Slack user token (optional); Theme Access passwords per store.

### 3.6 QA browser
**Playwright MCP** (`@playwright/mcp`, Microsoft). The runner starts it per QA run with `--isolated --headless`, at a desktop viewport and a mobile device size. No per-profile setup needed. Chrome MCP is kept for pages that need your logged-in sessions.

---

## 5. Decisions log

| Topic | Decision |
|---|---|
| Agencies | 4 initially: Bedford Lane, That Works, SuperCo, Personal (`~/.claude`, your own subscription, general work + other clients). More can be added in the UI. |
| Claude auth | Each profile's subscription login (not API keys) |
| Ticket reading | ClickUp / Jira REST with your personal tokens; agents still use MCPs while working |
| Slack | Watch-only, using a free internal Slack app per workspace; flags priority changes and ticket links |
| Concurrency | 1 ticket per role per agency; roles run in parallel |
| Repo isolation | Git worktree per ticket |
| Plan | Dev plans and proceeds; plan review only on request |
| Push / PR / theme publish / client posts | Only by you, or with your explicit approval |
| Status write-back | Per `AGENCY.md` transitions, approval required |
| QA | Figma vs preview, desktop + mobile + interactions, Playwright MCP, max 2 rounds then needs-attention |
| Project mapping | You set it in the brief / ticket; one repo per store; apps and extensions in separate repos |
| Board | Tickets hub as its own page (filter by status, assignee, role) alongside the agents board |
| Hosted / multi-user | Planned separately |
| Agency = profile | One agency per Claude profile dir; seeded from `~/.claude*` on first run; new agencies can create `~/.claude-<name>` (login once via terminal) |
| MCP status | `claude mcp list` per profile every 30 min; "needs reconnect" = needs auth AND previously connected (or local/plugin) |
| Ticket sync | REST, assigned-to-me + unresolved, filtered locally by `pick_statuses` (avoids JQL failures on unknown statuses); every 5 min; inactive instead of deleted |
| Ticket attention (Phase 2) | no project linked, no Figma link (dev/qa on non-app projects), thin brief; run-based reasons arrive in Phase 3 |
| Run engine | Claude Agent SDK `query()` with streaming input, the user's installed `claude`, profile env (CLAUDE_CONFIG_DIR, unset for ~/.claude), settingSources user+project+local, preset system prompt + appended role/agency rules; one turn per launch, follow-ups `resume` the session |
| Guardrails | PreToolUse hook (`ask`/`deny`) + canUseTool; approvals/questions persisted in run_requests; "proceed with plan?" auto-answered unless the ticket has plan review on |
| Dev preflight | Dev runs refuse to start while git can't commit (empty gpg.format) or the profile isn't logged in |
| SuperCo skills | `dev-workflow`, `/start-task` and `/summarize-branch` switched from ClickUp to Jira (2026-10-06) |
