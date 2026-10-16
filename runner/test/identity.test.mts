import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Agency, Project } from '../../shared/runner';

process.env.AGENT_DASHBOARD_DIR = join(mkdtempSync(join(tmpdir(), 'agent-dashboard-id-')), 'data');
const { db } = await import('../src/db');
const id = await import('../src/identity');

const now = new Date().toISOString();
db.prepare('INSERT INTO agencies (id, name, color, profile_dir, ticket_source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
  'bedfordlane', 'Bedford Lane', '#000', '/x/.claude-bl', 'clickup', now, now
);
db.prepare('INSERT INTO agencies (id, name, color, profile_dir, ticket_source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
  'acme', 'Acme', '#000', '/x/.claude-acme', 'none', now, now
);
id.seedIdentities();

const agency = (aid: string) => {
  const r = db.prepare('SELECT * FROM agencies WHERE id = ?').get(aid) as Record<string, string>;
  return { id: r.id, name: r.name, gitName: r.git_name, gitEmail: r.git_email } as Agency;
};
const project = (repoPath: string, over: Partial<Project> = {}) => ({ repoPath, gitName: '', gitEmail: '', ...over }) as Project;
const home = homedir();

test('known agencies are seeded; unknown ones are left blank', () => {
  assert.equal(agency('bedfordlane').gitEmail, 'jeremiah@bedfordlane.co');
  assert.equal(agency('acme').gitEmail, '');
  assert.equal(id.resolveIdentity(agency('acme'), project('/somewhere/repo')), null);
});

test('resolution order: project override > folder rule > agency', () => {
  const bl = agency('bedfordlane');
  assert.deepEqual(id.resolveIdentity(bl, project(`${home}/bedfordlane/canada-goose`)), { name: 'Jhem Ferrer', email: 'jeremiah@bedfordlane.co', source: 'agency' });
  const chaptr = id.resolveIdentity(bl, project(`${home}/Chaptr/tco-shopify-theme`))!;
  assert.equal(chaptr.email, 'jhem.ferrer@gmail.com', 'Chaptr repos use the personal email even under Bedford Lane');
  assert.equal(chaptr.source, 'folder');
  assert.equal(id.resolveIdentity(bl, project(`${home}/ChaptrOther/x`))!.source, 'agency', 'prefix must match a whole folder');
  assert.equal(id.resolveIdentity(bl, project(`${home}/Chaptr/x`, { gitEmail: 'p@x.io', gitName: 'P' }))!.email, 'p@x.io');
});

test('the most specific folder rule wins and rules are validated', () => {
  id.setIdentityRules([
    { folder: '~/Chaptr', name: 'Jhem Ferrer', email: 'jhem.ferrer@gmail.com' },
    { folder: '~/Chaptr/special/', name: 'Jhem', email: 'special@x.io' },
  ]);
  assert.equal(id.resolveIdentity(agency('bedfordlane'), project(`${home}/Chaptr/special/repo`))!.email, 'special@x.io');
  assert.equal(id.identityRules()[1].folder, '~/Chaptr/special');
  assert.throws(() => id.setIdentityRules([{ folder: 'relative', name: 'a', email: 'a@b.co' }]), /absolute/);
  assert.throws(() => id.setIdentityRules([{ folder: '~/x', name: 'a', email: 'nope' }]), /valid email/);
});

test('identity env sets author and committer', () => {
  assert.deepEqual(id.identityEnv({ name: 'Jhem Ferrer', email: 'j@x.io' }), {
    GIT_AUTHOR_NAME: 'Jhem Ferrer',
    GIT_AUTHOR_EMAIL: 'j@x.io',
    GIT_COMMITTER_NAME: 'Jhem Ferrer',
    GIT_COMMITTER_EMAIL: 'j@x.io',
  });
});
