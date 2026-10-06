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
