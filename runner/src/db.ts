import { mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR, DB_PATH } from './config';

// Append-only: never edit a shipped migration, add a new one instead.
const MIGRATIONS: string[] = [
  `
  CREATE TABLE events (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    ts      TEXT NOT NULL,
    type    TEXT NOT NULL,
    run_id  TEXT,
    payload TEXT NOT NULL DEFAULT '{}'
  );
  CREATE INDEX events_run_id ON events(run_id);

  -- Names only. Secret values live in the macOS Keychain.
  CREATE TABLE secrets (
    name       TEXT PRIMARY KEY,
    label      TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );
  `,
  `
  -- One agency = one Claude profile (config dir). Workflow rules live in <profileDir>/AGENCY.md.
  CREATE TABLE agencies (
    id            TEXT PRIMARY KEY,
    name          TEXT NOT NULL,
    color         TEXT NOT NULL,
    profile_dir   TEXT NOT NULL UNIQUE,
    ticket_source TEXT NOT NULL DEFAULT 'none',
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL
  );

  CREATE TABLE projects (
    id                    TEXT PRIMARY KEY,
    agency_id             TEXT NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
    name                  TEXT NOT NULL,
    repo_path             TEXT NOT NULL UNIQUE,
    type                  TEXT NOT NULL DEFAULT 'theme',
    kind                  TEXT NOT NULL DEFAULT 'retainer',
    store_handle          TEXT NOT NULL DEFAULT '',
    default_branch        TEXT NOT NULL DEFAULT 'main',
    theme_password_secret TEXT NOT NULL DEFAULT '',
    brief                 TEXT NOT NULL DEFAULT '',
    created_at            TEXT NOT NULL,
    updated_at            TEXT NOT NULL
  );
  CREATE INDEX projects_agency ON projects(agency_id);

  -- Last result of \`claude mcp list\` per profile.
  CREATE TABLE mcp_status (
    profile_dir TEXT NOT NULL,
    name        TEXT NOT NULL,
    target      TEXT NOT NULL,
    state       TEXT NOT NULL,
    kind        TEXT NOT NULL,
    checked_at  TEXT NOT NULL,
    PRIMARY KEY (profile_dir, name)
  );
  `,
  `
  -- Non-secret integration settings (Jira site, email…). Tokens go in the Keychain.
  CREATE TABLE integration_settings (
    agency_id TEXT NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
    key       TEXT NOT NULL,
    value     TEXT NOT NULL,
    PRIMARY KEY (agency_id, key)
  );
  `,
  `
  -- Source fields are overwritten on every sync; local fields (project, role, brief…) never are.
  CREATE TABLE tickets (
    id                TEXT PRIMARY KEY,           -- "<source>:<externalId>" or "manual:<n>"
    agency_id         TEXT NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
    source            TEXT NOT NULL,              -- clickup | jira | manual
    external_id       TEXT NOT NULL,
    key               TEXT NOT NULL,              -- DEV-123, SC-12, 869drtppx…
    title             TEXT NOT NULL,
    description       TEXT NOT NULL DEFAULT '',
    status            TEXT NOT NULL DEFAULT '',
    status_category   TEXT NOT NULL DEFAULT 'todo',
    priority          TEXT NOT NULL DEFAULT 'none',
    issue_type        TEXT NOT NULL DEFAULT '',
    assignees         TEXT NOT NULL DEFAULT '[]',
    tags              TEXT NOT NULL DEFAULT '[]',
    container         TEXT NOT NULL DEFAULT '',   -- ClickUp space/folder/list or Jira project
    url               TEXT NOT NULL DEFAULT '',
    due_at            TEXT,
    figma_links       TEXT NOT NULL DEFAULT '[]',
    source_updated_at TEXT,
    active            INTEGER NOT NULL DEFAULT 1, -- 0 = no longer assigned/in a pick status
    synced_at         TEXT,

    project_id        TEXT REFERENCES projects(id) ON DELETE SET NULL,
    project_source    TEXT NOT NULL DEFAULT 'none', -- none | auto | manual
    role              TEXT NOT NULL DEFAULT '',
    brief             TEXT NOT NULL DEFAULT '',
    plan_review       INTEGER NOT NULL DEFAULT 0,

    created_at        TEXT NOT NULL,
    updated_at        TEXT NOT NULL
  );
  CREATE INDEX tickets_agency ON tickets(agency_id, active);

  CREATE TABLE ticket_sync (
    agency_id      TEXT PRIMARY KEY REFERENCES agencies(id) ON DELETE CASCADE,
    last_synced_at TEXT,
    last_error     TEXT,
    fetched        INTEGER NOT NULL DEFAULT 0,
    matched        INTEGER NOT NULL DEFAULT 0
  );
  `,
  `
  -- One run = one Claude Code session for one ticket in one role. Follow-ups resume the same session.
  CREATE TABLE runs (
    id              TEXT PRIMARY KEY,
    ticket_id       TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    agency_id       TEXT NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
    project_id      TEXT REFERENCES projects(id) ON DELETE SET NULL,
    role            TEXT NOT NULL,
    status          TEXT NOT NULL,     -- queued | starting | running | waiting | completed | failed | stopped | interrupted
    session_id      TEXT,
    worktree        TEXT,
    branch          TEXT,
    base_branch     TEXT,
    summary         TEXT NOT NULL DEFAULT '',
    error           TEXT,
    cost_usd        REAL NOT NULL DEFAULT 0,
    num_turns       INTEGER NOT NULL DEFAULT 0,
    input_tokens    INTEGER NOT NULL DEFAULT 0,
    output_tokens   INTEGER NOT NULL DEFAULT 0,
    api_ms          INTEGER NOT NULL DEFAULT 0,
    created_at      TEXT NOT NULL,
    started_at      TEXT,
    ended_at        TEXT,
    updated_at      TEXT NOT NULL
  );
  CREATE INDEX runs_ticket ON runs(ticket_id);
  CREATE INDEX runs_status ON runs(status);

  -- Approvals (guarded tool calls) and questions (AskUserQuestion) waiting on you.
  CREATE TABLE run_requests (
    id          TEXT PRIMARY KEY,
    run_id      TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    kind        TEXT NOT NULL,         -- approval | question
    tool_name   TEXT NOT NULL,
    input       TEXT NOT NULL,
    reason      TEXT NOT NULL DEFAULT '',
    status      TEXT NOT NULL,         -- pending | approved | denied | answered | expired | auto
    response    TEXT,
    created_at  TEXT NOT NULL,
    resolved_at TEXT
  );
  CREATE INDEX run_requests_run ON run_requests(run_id, status);

  -- Wall-clock time per phase, for the time reports.
  CREATE TABLE run_segments (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id     TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    phase      TEXT NOT NULL,          -- queued | working | waiting
    started_at TEXT NOT NULL,
    ended_at   TEXT
  );
  CREATE INDEX run_segments_run ON run_segments(run_id);
  `,
  `
  -- Your dashboard-only status override (todo | in_progress | review | done). Never sent to ClickUp/Jira.
  ALTER TABLE tickets ADD COLUMN local_status TEXT;
  `,
  `
  -- Where agents work: a separate git worktree (default) or directly in your repo folder.
  ALTER TABLE projects ADD COLUMN workspace_mode TEXT NOT NULL DEFAULT 'worktree';
  -- Main-folder mode: files left in place instead of stashed (newline/comma separated), e.g. agent-instructions.md
  ALTER TABLE projects ADD COLUMN keep_files TEXT NOT NULL DEFAULT '';
  -- Main-folder mode: what was stashed and which branch to return to (JSON MainFolderState).
  ALTER TABLE runs ADD COLUMN workspace TEXT;
  `,
  `
  -- QA pipeline.
  ALTER TABLE runs ADD COLUMN verdict TEXT;          -- QA runs: pass | fail | unclear
  ALTER TABLE runs ADD COLUMN qa_report TEXT;        -- QA runs: JSON QaReport
  ALTER TABLE runs ADD COLUMN head_sha TEXT;         -- commit the run finished on (dev) / checked (qa)
  ALTER TABLE tickets ADD COLUMN qa_rounds INTEGER NOT NULL DEFAULT 0;  -- failed QA rounds in a row
  -- Paths symlinked from your main folder into QA worktrees so nothing is installed per ticket.
  ALTER TABLE projects ADD COLUMN share_files TEXT NOT NULL DEFAULT 'node_modules
config.yml
.env';
  `,
  `
  -- Who agent commits are attributed to: project override > folder rule > agency.
  ALTER TABLE agencies ADD COLUMN git_name TEXT NOT NULL DEFAULT '';
  ALTER TABLE agencies ADD COLUMN git_email TEXT NOT NULL DEFAULT '';
  ALTER TABLE projects ADD COLUMN git_name TEXT NOT NULL DEFAULT '';
  ALTER TABLE projects ADD COLUMN git_email TEXT NOT NULL DEFAULT '';
  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  `
  -- Agent mode (auto | accept_edits | manual | plan | chat). Ticket value overrides the global default.
  ALTER TABLE tickets ADD COLUMN run_mode TEXT;
  ALTER TABLE runs ADD COLUMN mode TEXT;
  -- The old "review Dev's plan first" checkbox becomes Plan mode.
  UPDATE tickets SET run_mode = 'plan' WHERE plan_review = 1;
  `,
  `
  -- The team: named agents per agency. Each works one ticket at a time, so the number of active agents
  -- with a role is that agency's capacity for the role.
  CREATE TABLE agents (
    id           TEXT PRIMARY KEY,
    agency_id    TEXT NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    role         TEXT NOT NULL,
    avatar       TEXT NOT NULL DEFAULT '',
    color        TEXT NOT NULL DEFAULT '#64748b',
    instructions TEXT NOT NULL DEFAULT '',
    active       INTEGER NOT NULL DEFAULT 1,
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL
  );
  CREATE INDEX agents_agency_role ON agents(agency_id, role);
  ALTER TABLE runs ADD COLUMN agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL;
  `,
  `
  -- Claude model: ticket override > agent setting > role default (QA → sonnet, Dev → opus). '' / NULL = automatic.
  ALTER TABLE agents ADD COLUMN model TEXT NOT NULL DEFAULT '';
  ALTER TABLE tickets ADD COLUMN model TEXT;
  ALTER TABLE runs ADD COLUMN model TEXT;
  `,
];

function migrate(db: DatabaseSync) {
  db.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)');
  const row = db.prepare('SELECT version FROM schema_version').get() as { version: number } | undefined;
  let version = row?.version ?? 0;
  if (!row) db.prepare('INSERT INTO schema_version (version) VALUES (0)').run();

  while (version < MIGRATIONS.length) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[version]);
      version += 1;
      db.prepare('UPDATE schema_version SET version = ?').run(version);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}

export function openDb(): DatabaseSync {
  mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  migrate(db);
  return db;
}

export const db = openDb();
