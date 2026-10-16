import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { NormalizedTicket } from '../src/tickets/normalize';

// Point the runner at a throwaway data dir before anything opens the database.
const root = mkdtempSync(join(tmpdir(), 'agent-dashboard-test-'));
process.env.AGENT_DASHBOARD_DIR = join(root, 'data');
const profileDir = join(root, '.claude-test');
mkdirSync(profileDir);
writeFileSync(join(profileDir, 'AGENCY.md'), '---\nroles: [qa, dev]\n---\n');

const { db } = await import('../src/db');
const store = await import('../src/tickets/store');

const now = new Date().toISOString();
db.prepare('INSERT INTO agencies (id, name, color, profile_dir, ticket_source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
  'test', 'Test', '#000', profileDir, 'clickup', now, now
);
db.prepare('INSERT INTO agencies (id, name, color, profile_dir, ticket_source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
  'other', 'Other', '#000', join(root, '.claude-other'), 'jira', now, now
);
const addProject = (id: string, agency: string, name: string, type = 'theme') =>
  db.prepare(
    "INSERT INTO projects (id, agency_id, name, repo_path, type, kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'retainer', ?, ?)"
  ).run(id, agency, name, join(root, id), type, now, now);
addProject('sofa-club', 'test', 'sofaclub');
addProject('upcircle-uk', 'test', 'upcircle-uk');
addProject('upcircle-us', 'test', 'upcircle-us');
addProject('elsewhere', 'other', 'elsewhere');

const ticket = (id: string, over: Partial<NormalizedTicket> = {}): NormalizedTicket => ({
  source: 'clickup',
  externalId: id,
  key: `DEV-${id}`,
  title: `Ticket ${id}`,
  description: '',
  status: 'In Progress',
  statusCategory: 'in_progress',
  priority: 'normal',
  issueType: '',
  assignees: [],
  tags: [],
  container: '',
  url: '',
  dueAt: null,
  figmaLinks: [],
  sourceUpdatedAt: now,
  ...over,
});

test('project guess: unique container match wins, ties give nothing', () => {
  assert.equal(store.guessProject('test', { container: 'Sofa Club / Sprint 4', title: 'x', description: '' }), 'sofa-club');
  assert.equal(store.guessProject('test', { container: 'Upcircle', title: 'x', description: '' }), null, 'uk and us tie');
  assert.equal(store.guessProject('test', { container: 'Upcircle', title: 'upcircle-us footer', description: '' }), 'upcircle-us');
  assert.equal(store.guessProject('test', { container: 'Elsewhere', title: 'x', description: '' }), null, 'other agency');
});

test('sync inserts, uses the default role, links projects and flags attention', () => {
  store.applySync('test', 'clickup', [ticket('1', { container: 'Sofa Club' }), ticket('2')]);
  const t1 = store.getTicket('clickup:1');
  assert.equal(t1.role, 'dev', 'dev is enabled for this agency');
  assert.equal(t1.projectId, 'sofa-club');
  assert.equal(t1.projectSource, 'auto');
  assert.deepEqual(t1.attention, ['no_figma', 'thin_brief']);
  assert.ok(store.getTicket('clickup:2').attention.includes('no_project'));
});

test('local fields survive re-syncs; manual project links are never overwritten', () => {
  store.updateTicket('clickup:1', { role: 'qa', brief: 'Match the Figma exactly on mobile; carousel autoplay off.', projectId: 'upcircle-uk' });
  store.applySync('test', 'clickup', [ticket('1', { container: 'Sofa Club', title: 'Renamed upstream' }), ticket('2')]);
  const t1 = store.getTicket('clickup:1');
  assert.equal(t1.title, 'Renamed upstream', 'source fields update');
  assert.equal(t1.role, 'qa');
  assert.equal(t1.projectId, 'upcircle-uk');
  assert.equal(t1.projectSource, 'manual');
});

test('tickets that leave the queue become inactive, and come back when they return', () => {
  store.applySync('test', 'clickup', [ticket('2')]);
  assert.equal(store.getTicket('clickup:1').active, false);
  assert.equal(store.listTickets({ agencyId: 'test' }).length, 1);
  assert.equal(store.listTickets({ agencyId: 'test', includeInactive: true }).length, 2);
  store.applySync('test', 'clickup', [ticket('1'), ticket('2')]);
  assert.equal(store.getTicket('clickup:1').active, true);
  assert.equal(store.getTicket('clickup:1').brief.length > 0, true, 'brief kept');
});

test('cannot link a project from another agency', () => {
  assert.throws(() => store.updateTicket('clickup:2', { projectId: 'elsewhere' }), /different agency/);
});

test('manual tickets: create, edit source-ish fields, Figma from brief, delete', () => {
  const m = store.createManualTicket({ agencyId: 'test', title: 'Slack: hero tweak', projectId: 'sofa-club' });
  assert.equal(m.key, 'M-1');
  assert.equal(m.projectSource, 'manual');
  const edited = store.updateTicket(m.id, {
    statusCategory: 'in_progress',
    brief: 'Frame: https://www.figma.com/design/Z/Hero?node-id=1-1',
  });
  assert.equal(edited.status, 'In Progress');
  assert.equal(edited.figmaLinks.length, 1);
  store.deleteTicket(m.id);
  assert.throws(() => store.getTicket(m.id), /not found/);
  assert.throws(() => store.deleteTicket('clickup:2'), /Only manual/);
});

test('board placement: live run > your override > finished dev run > source status', () => {
  const { boardPlacement } = store;
  assert.deepEqual(boardPlacement('todo', 'done', { role: 'dev', status: 'running' }), { board: 'running', boardReason: 'agent_running' });
  assert.deepEqual(boardPlacement('todo', 'done', { role: 'qa', status: 'waiting' }), { board: 'running', boardReason: 'agent_running' });
  assert.deepEqual(boardPlacement('todo', 'review', { role: 'dev', status: 'completed' }), { board: 'review', boardReason: 'override' });
  assert.deepEqual(boardPlacement('in_progress', null, { role: 'dev', status: 'completed' }), { board: 'done', boardReason: 'agent_done' });
  assert.deepEqual(boardPlacement('in_progress', null, { role: 'coo', status: 'completed' }), { board: 'in_progress', boardReason: 'source' }, 'only dev runs finish a ticket');
  assert.deepEqual(boardPlacement('todo', null, { role: 'dev', status: 'failed' }), { board: 'todo', boardReason: 'source' });
  assert.deepEqual(boardPlacement('review', null, undefined), { board: 'review', boardReason: 'source' });
});

test('dashboard status override is stored locally, survives syncs, and can be cleared', () => {
  const t = store.updateTicket('clickup:2', { localStatus: 'done' });
  assert.equal(t.localStatus, 'done');
  assert.equal(t.board, 'done');
  assert.equal(t.statusCategory, 'in_progress', 'source status untouched');
  store.applySync('test', 'clickup', [ticket('1'), ticket('2', { status: 'Dev' })]);
  assert.equal(store.getTicket('clickup:2').board, 'done', 'override survives a sync');
  assert.throws(() => store.updateTicket('clickup:2', { localStatus: 'running' as never }), /Invalid dashboard status/);
  const cleared = store.updateTicket('clickup:2', { localStatus: null });
  assert.equal(cleared.localStatus, null);
  assert.equal(cleared.board, 'in_progress');
  store.updateTicket('clickup:2', { localStatus: 'review' });
  store.clearLocalStatus('clickup:2');
  assert.equal(store.getTicket('clickup:2').localStatus, null, 'a new run clears it');
});

test('board placement with QA: dev done awaits QA, QA pass is done, QA fail goes to review', () => {
  const { boardPlacement } = store;
  assert.deepEqual(boardPlacement('in_progress', null, { role: 'dev', status: 'completed' }, true), { board: 'review', boardReason: 'awaiting_qa' });
  assert.deepEqual(boardPlacement('in_progress', null, { role: 'qa', status: 'completed', verdict: 'pass' }, true), { board: 'done', boardReason: 'qa_passed' });
  assert.deepEqual(boardPlacement('in_progress', null, { role: 'qa', status: 'completed', verdict: 'fail' }, true), { board: 'review', boardReason: 'qa_failed' });
  assert.deepEqual(boardPlacement('in_progress', null, { role: 'qa', status: 'completed', verdict: 'unclear' }, true), { board: 'review', boardReason: 'qa_failed' });
  assert.deepEqual(boardPlacement('in_progress', 'todo', { role: 'qa', status: 'completed', verdict: 'pass' }, true), { board: 'todo', boardReason: 'override' });
});

test('QA round counter: +1 per failure, reset on pass', () => {
  assert.equal(store.bumpQaRounds('clickup:1', false), 1);
  assert.equal(store.bumpQaRounds('clickup:1', false), 2);
  assert.equal(store.getTicket('clickup:1').qaRounds, 2);
  assert.equal(store.bumpQaRounds('clickup:1', true), 0);
});
