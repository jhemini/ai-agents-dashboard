import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const root = mkdtempSync(join(tmpdir(), 'agent-dashboard-team-'));
process.env.AGENT_DASHBOARD_DIR = join(root, 'data');
const { db } = await import('../src/db');
const team = await import('../src/team');

const now = new Date().toISOString();
for (const id of ['bl', 'tw']) {
  mkdirSync(join(root, `.claude-${id}`));
  db.prepare('INSERT INTO agencies (id, name, color, profile_dir, ticket_source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    id, id.toUpperCase(), '#000', join(root, `.claude-${id}`), 'none', now, now
  );
}
db.prepare("INSERT INTO tickets (id, agency_id, source, external_id, key, title, created_at, updated_at) VALUES ('t1', 'bl', 'manual', '1', 'M-1', 'x', ?, ?)").run(now, now);
const addRun = (id: string, agentId: string | null, status: string, role = 'dev') =>
  db.prepare("INSERT INTO runs (id, ticket_id, agency_id, role, status, agent_id, created_at, updated_at) VALUES (?, 't1', 'bl', ?, ?, ?, ?, ?)").run(
    id, role, status, agentId, now, new Date().toISOString()
  );

test('seeding gives each agency a Dev and a QA agent with distinct default names', () => {
  team.seedTeam();
  const bl = team.listTeam('bl');
  assert.deepEqual(bl.map((a) => a.role).sort(), ['dev', 'qa']);
  assert.notEqual(team.listTeam('tw').find((a) => a.role === 'dev')!.name, bl.find((a) => a.role === 'dev')!.name);
  team.seedTeam();
  assert.equal(team.listTeam('bl').length, 2, 'seeding never duplicates');
});

test('capacity = active agents with the role, else the AGENCY.md fallback', () => {
  assert.equal(team.capacityFor('bl', 'dev', 1), 1);
  const second = team.createTeamAgent({ agencyId: 'bl', role: 'dev', name: 'Riley' });
  assert.equal(team.capacityFor('bl', 'dev', 1), 2);
  team.updateTeamAgent(second.id, { active: false });
  assert.equal(team.capacityFor('bl', 'dev', 1), 1, 'inactive agents do not count');
  assert.equal(team.capacityFor('bl', 'coo', 3), 3, 'no agents for the role → fallback');
});

test('picks a free agent, preferring the one who worked on the ticket before', () => {
  const devs = team.listTeam('bl').filter((a) => a.role === 'dev');
  const [devon, riley] = devs;
  team.updateTeamAgent(riley.id, { active: true });
  addRun('r1', devon.id, 'running');
  assert.equal(team.pickAgent('bl', 'dev', devon.id)!.id, riley.id, 'Devon is busy');
  db.prepare("UPDATE runs SET status = 'completed' WHERE id = 'r1'").run();
  assert.equal(team.pickAgent('bl', 'dev', devon.id)!.id, devon.id, 'same face on the ticket when free');
  addRun('r2', riley.id, 'waiting');
  addRun('r3', devon.id, 'starting');
  assert.equal(team.pickAgent('bl', 'dev', null), null, 'everyone busy');
  assert.equal(team.pickAgent('bl', 'growth', null), null);
});

test('validation and protecting busy agents', () => {
  assert.throws(() => team.createTeamAgent({ agencyId: 'bl', role: 'Dev Lead!', name: 'x' }), /Role must be/);
  assert.throws(() => team.createTeamAgent({ agencyId: 'bl', role: 'dev', name: ' ' }), /Name is required/);
  const busy = team.listTeam('bl').find((a) => a.name === 'Riley' || a.role === 'dev')!;
  assert.throws(() => team.deleteTeamAgent(busy.id), /working on a ticket/);
  const growth = team.createTeamAgent({ agencyId: 'bl', role: 'growth', name: 'Grant' });
  assert.equal(growth.avatar, '📈');
  team.deleteTeamAgent(growth.id);
  assert.throws(() => team.getTeamAgent(growth.id), /not found/);
});
