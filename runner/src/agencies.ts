import { existsSync, mkdirSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import type {
  Agency,
  AgencyWithProfile,
  IntegrationField,
  IntegrationKind,
  IntegrationState,
  IntegrationTestResult,
  TicketSource,
} from '../../shared/runner';
import { db } from './db';
import { emit } from './events';
import { HttpError } from './http';
import { validateIdentity } from './identity';
import { DEFAULT_PROFILE_DIR, expandHome, HOME } from './paths';
import { discoverProfileDirs, readProfile } from './profiles';
import { readRules } from './rules';
import { deleteSecret, getSecret, listSecrets, setSecret } from './secrets';

interface AgencyRow {
  id: string;
  name: string;
  color: string;
  profile_dir: string;
  ticket_source: TicketSource;
  git_name: string;
  git_email: string;
  created_at: string;
  updated_at: string;
}

const toAgency = (r: AgencyRow): Agency => ({
  id: r.id,
  name: r.name,
  color: r.color,
  profileDir: r.profile_dir,
  ticketSource: r.ticket_source,
  gitName: r.git_name,
  gitEmail: r.git_email,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const AGENCY_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const COLORS = ['#0f766e', '#7c3aed', '#e11d48', '#2563eb', '#d97706', '#0891b2', '#65a30d', '#c026d3'];

// --- Integrations ------------------------------------------------------------

export const INTEGRATIONS: Record<IntegrationKind, IntegrationField[]> = {
  clickup: [{ key: 'token', label: 'Personal API token', secret: true, placeholder: 'pk_…' }],
  jira: [
    { key: 'site', label: 'Site', secret: false, placeholder: 'yourcompany.atlassian.net' },
    { key: 'email', label: 'Atlassian email', secret: false, placeholder: 'you@company.com' },
    { key: 'token', label: 'API token', secret: true },
  ],
  slack: [{ key: 'token', label: 'User token', secret: true, placeholder: 'xoxp-…' }],
};

const secretName = (agencyId: string, kind: IntegrationKind, key: string) => `agency:${agencyId}:${kind}-${key}`;

function settingValue(agencyId: string, key: string): string | null {
  const row = db.prepare('SELECT value FROM integration_settings WHERE agency_id = ? AND key = ?').get(agencyId, key) as
    | { value: string }
    | undefined;
  return row?.value ?? null;
}

export function integrationStates(agencyId: string): IntegrationState[] {
  const secrets = new Set(listSecrets().map((s) => s.name));
  return (Object.keys(INTEGRATIONS) as IntegrationKind[]).map((kind) => {
    const fields = INTEGRATIONS[kind].map((f) => ({
      ...f,
      set: f.secret ? secrets.has(secretName(agencyId, kind, f.key)) : settingValue(agencyId, `${kind}.${f.key}`) !== null,
    }));
    return { kind, fields, configured: fields.every((f) => f.set) };
  });
}

/** Non-secret values are safe to show in the UI (Jira site/email). */
export function integrationSettings(agencyId: string): Record<string, string> {
  const rows = db.prepare('SELECT key, value FROM integration_settings WHERE agency_id = ?').all(agencyId) as unknown as {
    key: string;
    value: string;
  }[];
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export async function saveIntegration(agencyId: string, kind: IntegrationKind, values: Record<string, string>) {
  getAgency(agencyId);
  const fields = INTEGRATIONS[kind];
  if (!fields) throw new HttpError(400, 'Unknown integration');
  for (const f of fields) {
    const value = values[f.key]?.trim();
    if (!value) continue; // blank = keep the current value
    if (f.secret) {
      await setSecret(secretName(agencyId, kind, f.key), value, `${agencyId} ${kind} ${f.label}`);
    } else {
      db.prepare(
        `INSERT INTO integration_settings (agency_id, key, value) VALUES (?, ?, ?)
         ON CONFLICT(agency_id, key) DO UPDATE SET value = excluded.value`
      ).run(agencyId, `${kind}.${f.key}`, kind === 'jira' && f.key === 'site' ? value.replace(/^https?:\/\//, '').replace(/\/.*$/, '') : value);
    }
  }
}

export async function clearIntegration(agencyId: string, kind: IntegrationKind) {
  for (const f of INTEGRATIONS[kind] ?? []) {
    if (f.secret) await deleteSecret(secretName(agencyId, kind, f.key));
    else db.prepare('DELETE FROM integration_settings WHERE agency_id = ? AND key = ?').run(agencyId, `${kind}.${f.key}`);
  }
}

/** Runner-internal: credentials for an integration, or null when incomplete. */
export async function integrationCredentials(agencyId: string, kind: IntegrationKind): Promise<Record<string, string> | null> {
  const out: Record<string, string> = {};
  for (const f of INTEGRATIONS[kind]) {
    const v = f.secret ? await getSecret(secretName(agencyId, kind, f.key)) : settingValue(agencyId, `${kind}.${f.key}`);
    if (!v) return null;
    out[f.key] = v;
  }
  return out;
}

async function getJson(url: string, headers: Record<string, string>, init: RequestInit = {}) {
  const res = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(15_000) });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body: body as Record<string, unknown> };
}

export async function testIntegration(agencyId: string, kind: IntegrationKind): Promise<IntegrationTestResult> {
  const creds = await integrationCredentials(agencyId, kind);
  if (!creds) return { ok: false, message: 'Not fully configured yet' };
  try {
    if (kind === 'clickup') {
      const r = await getJson('https://api.clickup.com/api/v2/user', { Authorization: creds.token });
      const user = r.body.user as { username?: string; email?: string } | undefined;
      return r.ok
        ? { ok: true, message: `Connected as ${user?.username ?? user?.email ?? 'unknown user'}` }
        : { ok: false, message: `ClickUp rejected the token (HTTP ${r.status})` };
    }
    if (kind === 'jira') {
      const auth = Buffer.from(`${creds.email}:${creds.token}`).toString('base64');
      const r = await getJson(`https://${creds.site}/rest/api/3/myself`, { Authorization: `Basic ${auth}`, Accept: 'application/json' });
      return r.ok
        ? { ok: true, message: `Connected as ${String(r.body.displayName ?? r.body.emailAddress ?? 'unknown user')}` }
        : { ok: false, message: `Jira rejected the credentials (HTTP ${r.status})` };
    }
    const r = await getJson('https://slack.com/api/auth.test', { Authorization: `Bearer ${creds.token}` }, { method: 'POST' });
    return r.body.ok
      ? { ok: true, message: `Connected to ${String(r.body.team)} as ${String(r.body.user)}` }
      : { ok: false, message: `Slack: ${String(r.body.error ?? `HTTP ${r.status}`)}` };
  } catch (err) {
    return { ok: false, message: `Request failed: ${(err as Error).message}` };
  }
}

// --- Agencies ----------------------------------------------------------------

export function listAgencies(): Agency[] {
  return (db.prepare('SELECT * FROM agencies ORDER BY name').all() as unknown as AgencyRow[]).map(toAgency);
}

export function getAgency(id: string): Agency {
  const row = db.prepare('SELECT * FROM agencies WHERE id = ?').get(id) as AgencyRow | undefined;
  if (!row) throw new HttpError(404, `Agency "${id}" not found`);
  return toAgency(row);
}

export function withProfile(agency: Agency): AgencyWithProfile {
  const { count } = db.prepare('SELECT COUNT(*) AS count FROM projects WHERE agency_id = ?').get(agency.id) as { count: number };
  return {
    ...agency,
    profile: readProfile(agency.profileDir),
    rules: readRules(agency.profileDir),
    integrations: integrationStates(agency.id),
    projectCount: count,
  };
}

/** Profile dirs must be ~/.claude or ~/.claude-<name>, so the dashboard never writes elsewhere. */
export function validateProfileDir(input: string): string {
  const dir = expandHome(input.trim()).replace(/\/+$/, '');
  const name = basename(dir);
  if (dirname(dir) !== HOME || !(name === '.claude' || /^\.claude-[a-z0-9-]+$/.test(name))) {
    throw new HttpError(400, 'Profile folder must be ~/.claude or ~/.claude-<name> (lowercase letters, numbers, dashes)');
  }
  return dir;
}

export interface AgencyInput {
  id?: string;
  name?: string;
  color?: string;
  profileDir?: string;
  ticketSource?: TicketSource;
  createProfileDir?: boolean;
  gitName?: string;
  gitEmail?: string;
}

export function createAgency(input: AgencyInput): { agency: Agency; createdProfileDir: boolean } {
  const name = input.name?.trim();
  if (!name) throw new HttpError(400, 'Name is required');
  const id = input.id?.trim() || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!AGENCY_ID.test(id)) throw new HttpError(400, 'ID must be lowercase letters, numbers and dashes');
  if (db.prepare('SELECT 1 FROM agencies WHERE id = ?').get(id)) throw new HttpError(409, `Agency "${id}" already exists`);

  const profileDir = validateProfileDir(input.profileDir || `~/.claude-${id}`);
  if (db.prepare('SELECT 1 FROM agencies WHERE profile_dir = ?').get(profileDir)) {
    throw new HttpError(409, 'Another agency already uses that profile');
  }

  let createdProfileDir = false;
  if (!existsSync(profileDir)) {
    if (!input.createProfileDir) throw new HttpError(400, `${profileDir} doesn't exist. Tick "create it" to make a new profile.`);
    mkdirSync(profileDir, { recursive: true, mode: 0o700 });
    createdProfileDir = true;
  }

  const ticketSource = input.ticketSource ?? 'none';
  const color = input.color || COLORS[listAgencies().length % COLORS.length];
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO agencies (id, name, color, profile_dir, ticket_source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(id, name, color, profileDir, ticketSource, now, now);
  emit('agency.saved', { id, created: true });
  return { agency: getAgency(id), createdProfileDir };
}

export function updateAgency(id: string, input: AgencyInput): Agency {
  const current = getAgency(id);
  const name = input.name?.trim() || current.name;
  const color = input.color || current.color;
  const ticketSource = input.ticketSource ?? current.ticketSource;
  const identity =
    input.gitEmail !== undefined || input.gitName !== undefined
      ? validateIdentity({ name: input.gitName ?? current.gitName, email: input.gitEmail ?? current.gitEmail }, 'Commit identity')
      : { name: current.gitName, email: current.gitEmail };
  db.prepare('UPDATE agencies SET name = ?, color = ?, ticket_source = ?, git_name = ?, git_email = ?, updated_at = ? WHERE id = ?').run(
    name,
    color,
    ticketSource,
    identity?.name ?? '',
    identity?.email ?? '',
    new Date().toISOString(),
    id
  );
  emit('agency.saved', { id });
  return getAgency(id);
}

/** Removes the agency and its projects from the dashboard. The Claude profile folder is left untouched. */
export async function deleteAgency(id: string) {
  getAgency(id);
  for (const kind of Object.keys(INTEGRATIONS) as IntegrationKind[]) await clearIntegration(id, kind);
  db.prepare('DELETE FROM agencies WHERE id = ?').run(id);
  emit('agency.deleted', { id });
}

const KNOWN: Record<string, { id: string; name: string }> = {
  '.claude': { id: 'personal', name: 'Personal' },
  '.claude-bedfordlane': { id: 'bedfordlane', name: 'Bedford Lane' },
  '.claude-thatworks': { id: 'thatworks', name: 'That Works' },
  '.claude-superco': { id: 'superco', name: 'SuperCo' },
};

function guessTicketSource(everConnected: string[]): TicketSource {
  if (everConnected.some((n) => /atlassian|jira/i.test(n))) return 'jira';
  if (everConnected.some((n) => /clickup/i.test(n))) return 'clickup';
  return 'none';
}

/** First run only: create one agency per Claude profile found in $HOME. */
export function seedAgencies() {
  if (listAgencies().length) return;
  for (const dir of discoverProfileDirs()) {
    const known = KNOWN[basename(dir)];
    const slug = basename(dir).replace(/^\.claude-?/, '') || 'personal';
    const profile = readProfile(dir);
    const ticketSource = dir === DEFAULT_PROFILE_DIR ? 'none' : guessTicketSource(profile.everConnected);
    createAgency({
      id: known?.id ?? slug,
      name: known?.name ?? slug.replace(/(^|-)(\w)/g, (_, sep, c) => (sep ? ' ' : '') + c.toUpperCase()),
      profileDir: dir,
      ticketSource,
    });
  }
}

/** Profile dirs on disk that no agency uses yet — offered in the "add agency" form. */
export function unassignedProfiles(): string[] {
  const used = new Set(listAgencies().map((a) => a.profileDir));
  return discoverProfileDirs().filter((d) => !used.has(d));
}
