import { randomUUID } from 'node:crypto';
import type { AgentRef, TeamAgent } from '../../shared/runner';
import { getAgency, listAgencies } from './agencies';
import { db } from './db';
import { emit } from './events';
import { HttpError } from './http';
import { readRules } from './rules';

/**
 * The team. Each named agent belongs to one agency, has one role and works one ticket at a time:
 * the number of active agents with a role is how many tickets that agency runs in parallel for it.
 * (With no agents for a role, AGENCY.md `concurrency` still applies.)
 */

interface AgentRow {
  id: string;
  agency_id: string;
  name: string;
  role: string;
  avatar: string;
  color: string;
  instructions: string;
  model: string;
  active: number;
  created_at: string;
  updated_at: string;
}

const toAgent = (r: AgentRow): TeamAgent => ({
  id: r.id,
  agencyId: r.agency_id,
  name: r.name,
  role: r.role,
  avatar: r.avatar,
  color: r.color,
  instructions: r.instructions,
  model: r.model,
  active: Boolean(r.active),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const agentRef = (a: Pick<TeamAgent, 'id' | 'name' | 'role' | 'avatar' | 'color'>): AgentRef => ({
  id: a.id,
  name: a.name,
  role: a.role,
  avatar: a.avatar,
  color: a.color,
});

const ROLE_DEFAULTS: Record<string, { avatar: string; color: string; names: string[] }> = {
  dev: { avatar: '💻', color: '#7c3aed', names: ['Devon', 'Riley', 'Kai', 'Noah', 'Ezra'] },
  qa: { avatar: '🔍', color: '#d97706', names: ['Quinn', 'Sage', 'Avery', 'Iris', 'Rowan'] },
  coo: { avatar: '🧠', color: '#2563eb', names: ['Alex', 'Morgan', 'Jordan'] },
  client: { avatar: '🤝', color: '#059669', names: ['Maya', 'Elena', 'Priya'] },
  growth: { avatar: '📈', color: '#e11d48', names: ['Grant', 'Leo', 'Nina'] },
};

export function listTeam(agencyId?: string): TeamAgent[] {
  const rows = agencyId
    ? db.prepare('SELECT * FROM agents WHERE agency_id = ? ORDER BY role, name').all(agencyId)
    : db.prepare('SELECT * FROM agents ORDER BY agency_id, role, name').all();
  return (rows as unknown as AgentRow[]).map(toAgent);
}

export function getTeamAgent(id: string): TeamAgent {
  const row = db.prepare('SELECT * FROM agents WHERE id = ?').get(id) as AgentRow | undefined;
  if (!row) throw new HttpError(404, 'Agent not found');
  return toAgent(row);
}

export interface TeamAgentInput {
  agencyId?: string;
  name?: string;
  role?: string;
  avatar?: string;
  color?: string;
  instructions?: string;
  model?: string;
  active?: boolean;
}

const ROLE_ID = /^[a-z][a-z0-9_-]{0,23}$/;

export function createTeamAgent(input: TeamAgentInput): TeamAgent {
  if (!input.agencyId) throw new HttpError(400, 'Agency is required');
  getAgency(input.agencyId);
  const name = input.name?.trim();
  if (!name) throw new HttpError(400, 'Name is required');
  const role = (input.role ?? '').trim().toLowerCase();
  if (!ROLE_ID.test(role)) throw new HttpError(400, 'Role must be a short lowercase id like dev, qa, coo');
  const defaults = ROLE_DEFAULTS[role] ?? { avatar: '🤖', color: '#64748b' };
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO agents (id, agency_id, name, role, avatar, color, instructions, model, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.agencyId,
    name,
    role,
    input.avatar || defaults.avatar,
    input.color || defaults.color,
    input.instructions ?? '',
    input.model?.trim() ?? '',
    input.active === false ? 0 : 1,
    now,
    now
  );
  emit('team.saved', { agentId: id });
  return getTeamAgent(id);
}

export function updateTeamAgent(id: string, input: TeamAgentInput): TeamAgent {
  const a = getTeamAgent(id);
  const role = input.role !== undefined ? input.role.trim().toLowerCase() : a.role;
  if (!ROLE_ID.test(role)) throw new HttpError(400, 'Role must be a short lowercase id like dev, qa, coo');
  db.prepare('UPDATE agents SET name = ?, role = ?, avatar = ?, color = ?, instructions = ?, model = ?, active = ?, updated_at = ? WHERE id = ?').run(
    input.name?.trim() || a.name,
    role,
    input.avatar ?? a.avatar,
    input.color || a.color,
    input.instructions ?? a.instructions,
    input.model !== undefined ? input.model.trim() : a.model,
    (input.active ?? a.active) ? 1 : 0,
    new Date().toISOString(),
    id
  );
  emit('team.saved', { agentId: id });
  return getTeamAgent(id);
}

export function deleteTeamAgent(id: string) {
  getTeamAgent(id);
  const busy = db.prepare("SELECT 1 FROM runs WHERE agent_id = ? AND status IN ('starting', 'running', 'waiting')").get(id);
  if (busy) throw new HttpError(409, "This agent is working on a ticket — stop that run or wait for it to finish");
  db.prepare('DELETE FROM agents WHERE id = ?').run(id);
  emit('team.saved', { agentId: id, deleted: true });
}

/** First start: give every agency without a team one agent per enabled role among Dev and QA. */
export function seedTeam() {
  listAgencies().forEach((agency, index) => {
    if (listTeam(agency.id).length) return;
    const roles = readRules(agency.profileDir).rules?.roles ?? ['dev', 'qa'];
    for (const role of ['dev', 'qa'].filter((r) => roles.includes(r))) {
      const d = ROLE_DEFAULTS[role];
      createTeamAgent({ agencyId: agency.id, role, name: d.names[index % d.names.length] });
    }
  });
}

const ACTIVE_STATUSES = "('starting', 'running', 'waiting')";

/** How many tickets the agency can run at once for a role: its active agents, or AGENCY.md concurrency if it has none. */
export function capacityFor(agencyId: string, role: string, fallback: number): number {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM agents WHERE agency_id = ? AND role = ? AND active = 1').get(agencyId, role) as { n: number };
  return n > 0 ? n : fallback;
}

/**
 * A free agent for the run: the one that worked on it before if it's free (keeps the same face on a ticket),
 * otherwise the free agent who has been idle longest. Null when the agency has no agents for the role.
 */
export function pickAgent(agencyId: string, role: string, preferId: string | null): TeamAgent | null {
  const free = db
    .prepare(
      `SELECT a.*, (SELECT MAX(updated_at) FROM runs r WHERE r.agent_id = a.id) AS last_run
       FROM agents a
       WHERE a.agency_id = ? AND a.role = ? AND a.active = 1
         AND NOT EXISTS (SELECT 1 FROM runs r WHERE r.agent_id = a.id AND r.status IN ${ACTIVE_STATUSES})
       ORDER BY COALESCE(last_run, '') ASC`
    )
    .all(agencyId, role) as unknown as (AgentRow & { last_run: string | null })[];
  if (!free.length) return null;
  return toAgent(free.find((a) => a.id === preferId) ?? free[0]);
}
