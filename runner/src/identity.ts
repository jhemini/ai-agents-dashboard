import type { Agency, GitIdentity, IdentityRule, Project, ResolvedIdentity } from '../../shared/runner';
import { db } from './db';
import { HttpError } from './http';
import { expandHome, HOME } from './paths';

/**
 * Who agent commits are attributed to. First match wins:
 *   1. the project's own override (Projects → edit → "Commit as")
 *   2. a folder rule (e.g. everything under ~/Chaptr commits as the personal email)
 *   3. the agency's identity (Agencies → agency → Overview)
 * The run manager passes the result to Claude Code as GIT_AUTHOR_* / GIT_COMMITTER_*, so the identity doesn't
 * depend on which GitKraken profile happens to be active in ~/.gitconfig.
 */

const RULES_KEY = 'identity_rules';
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

/** First-run defaults for the agencies and folders on this machine (mirrors the GitKraken profiles). */
const DEFAULT_AGENCY_EMAILS: Record<string, string> = {
  bedfordlane: 'jeremiah@bedfordlane.co',
  thatworks: 'jeremiah@thatworks.agency',
  superco: 'jhem@superco.io',
  personal: 'jhem.ferrer@gmail.com',
};
const DEFAULT_NAME = 'Jhem Ferrer';
const DEFAULT_RULES: IdentityRule[] = [
  { folder: '~/Chaptr', name: DEFAULT_NAME, email: 'jhem.ferrer@gmail.com' },
  { folder: '~/DotCollective', name: DEFAULT_NAME, email: 'jhem@dotcollective.com.au' },
];

export function validateIdentity(identity: Partial<GitIdentity>, label: string): GitIdentity | null {
  const name = identity.name?.trim() ?? '';
  const email = identity.email?.trim() ?? '';
  if (!name && !email) return null;
  if (!EMAIL.test(email)) throw new HttpError(400, `${label}: "${email}" isn't a valid email`);
  if (!name) throw new HttpError(400, `${label}: a name is required with the email`);
  return { name, email };
}

const normFolder = (folder: string) => expandHome(folder.trim()).replace(/\/+$/, '');
const display = (path: string) => (path.startsWith(HOME) ? `~${path.slice(HOME.length)}` : path);

export function identityRules(): IdentityRule[] {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(RULES_KEY) as { value: string } | undefined;
  return row ? (JSON.parse(row.value) as IdentityRule[]) : [];
}

export function setIdentityRules(rules: IdentityRule[]): IdentityRule[] {
  const clean = rules.map((r, i) => {
    const folder = normFolder(r.folder ?? '');
    if (!folder.startsWith('/')) throw new HttpError(400, `Rule ${i + 1}: folder must be absolute or start with ~/`);
    const identity = validateIdentity(r, `Rule ${i + 1}`);
    if (!identity) throw new HttpError(400, `Rule ${i + 1}: name and email are required`);
    return { folder: display(folder), ...identity };
  });
  db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(
    RULES_KEY,
    JSON.stringify(clean)
  );
  return clean;
}

export function resolveIdentity(agency: Agency, project: Project | null): ResolvedIdentity | null {
  if (project?.gitEmail) return { name: project.gitName || agency.gitName || DEFAULT_NAME, email: project.gitEmail, source: 'project' };
  if (project) {
    // Longest matching folder wins, so ~/Chaptr/special can override ~/Chaptr.
    const repo = project.repoPath;
    const rule = identityRules()
      .filter((r) => {
        const folder = normFolder(r.folder);
        return repo === folder || repo.startsWith(`${folder}/`);
      })
      .sort((a, b) => normFolder(b.folder).length - normFolder(a.folder).length)[0];
    if (rule) return { name: rule.name, email: rule.email, source: 'folder', folder: rule.folder };
  }
  if (agency.gitEmail) return { name: agency.gitName || DEFAULT_NAME, email: agency.gitEmail, source: 'agency' };
  return null;
}

/** Git env for a run: author and committer both set, overriding whatever ~/.gitconfig says. */
export function identityEnv(identity: GitIdentity): Record<string, string> {
  return {
    GIT_AUTHOR_NAME: identity.name,
    GIT_AUTHOR_EMAIL: identity.email,
    GIT_COMMITTER_NAME: identity.name,
    GIT_COMMITTER_EMAIL: identity.email,
  };
}

/** First start after this feature: fill in known agency emails and folder rules (never overwrites your edits). */
export function seedIdentities() {
  const blank = db.prepare("SELECT id FROM agencies WHERE git_email = ''").all() as { id: string }[];
  const set = db.prepare("UPDATE agencies SET git_name = ?, git_email = ? WHERE id = ? AND git_email = ''");
  for (const { id } of blank) if (DEFAULT_AGENCY_EMAILS[id]) set.run(DEFAULT_NAME, DEFAULT_AGENCY_EMAILS[id], id);
  if (!db.prepare('SELECT 1 FROM settings WHERE key = ?').get(RULES_KEY)) setIdentityRules(DEFAULT_RULES);
}
