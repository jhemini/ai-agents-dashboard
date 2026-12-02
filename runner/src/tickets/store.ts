import type { AttentionReason, BoardColumn, BoardReason, RunMode, StatusCategory, Ticket, TicketOrigin, TicketPriority } from '../../../shared/runner';
import { defaultRunMode, isRunMode } from '../modes';
import { getAgency } from '../agencies';
import { db } from '../db';
import { emit } from '../events';
import { HttpError } from '../http';
import { listProjects } from '../projects';
import { qaSettings, readRules } from '../rules';
import { latestRunsByTicket } from '../runs/store';
import { extractFigmaLinks, type NormalizedTicket } from './normalize';

interface TicketRow {
  id: string;
  agency_id: string;
  source: TicketOrigin;
  external_id: string;
  key: string;
  title: string;
  description: string;
  status: string;
  status_category: StatusCategory;
  priority: TicketPriority;
  issue_type: string;
  assignees: string;
  tags: string;
  container: string;
  url: string;
  due_at: string | null;
  figma_links: string;
  source_updated_at: string | null;
  active: number;
  synced_at: string | null;
  project_id: string | null;
  project_source: Ticket['projectSource'];
  role: string;
  brief: string;
  plan_review: number;
  local_status: StatusCategory | null;
  qa_rounds: number;
  run_mode: RunMode | null;
  model: string | null;
  created_at: string;
  updated_at: string;
  project_type: string | null;
}

type LatestRuns = ReturnType<typeof latestRunsByTicket>;

function attention(r: TicketRow, figma: string[], run: ReturnType<LatestRuns['get']>): AttentionReason[] {
  const reasons: AttentionReason[] = [];
  if (run && run.role === 'qa' && run.status === 'completed' && run.verdict !== 'pass') reasons.push('qa_failed');
  if (run && (run.status === 'waiting' || run.pending > 0)) reasons.push('waiting_on_you');
  if (run && (run.status === 'failed' || run.status === 'interrupted')) reasons.push('run_failed');
  if (!r.project_id) reasons.push('no_project');
  if ((r.role === 'dev' || r.role === 'qa') && r.project_type !== 'app' && figma.length === 0) reasons.push('no_figma');
  if (r.description.trim().length + r.brief.trim().length < 80) reasons.push('thin_brief');
  return reasons;
}

const ACTIVE_RUN = new Set(['queued', 'starting', 'running', 'waiting']);

/** Live agent run > your override > finished Dev run > the ClickUp/Jira status. */
export function boardPlacement(
  sourceCategory: StatusCategory,
  localStatus: StatusCategory | null,
  run: { role: string; status: string; verdict?: string | null } | undefined,
  autoQa = false
): { board: BoardColumn; boardReason: BoardReason } {
  if (run && ACTIVE_RUN.has(run.status)) return { board: 'running', boardReason: 'agent_running' };
  if (localStatus) return { board: localStatus, boardReason: 'override' };
  if (run && run.status === 'completed') {
    if (run.role === 'qa') {
      return run.verdict === 'pass' ? { board: 'done', boardReason: 'qa_passed' } : { board: 'review', boardReason: 'qa_failed' };
    }
    if (run.role === 'dev') return autoQa ? { board: 'review', boardReason: 'awaiting_qa' } : { board: 'done', boardReason: 'agent_done' };
  }
  return { board: sourceCategory, boardReason: 'source' };
}

type AgencyQa = Map<string, boolean>;

function autoQaFor(agencyId: string, cache: AgencyQa): boolean {
  if (!cache.has(agencyId)) cache.set(agencyId, qaSettings(readRules(getAgency(agencyId).profileDir).rules).auto);
  return cache.get(agencyId)!;
}

function toTicket(r: TicketRow, runs: LatestRuns, qaCache: AgencyQa = new Map(), globalMode: RunMode = defaultRunMode()): Ticket {
  const figmaLinks = JSON.parse(r.figma_links) as string[];
  const run = runs.get(r.id);
  return {
    id: r.id,
    agencyId: r.agency_id,
    source: r.source,
    externalId: r.external_id,
    key: r.key,
    title: r.title,
    description: r.description,
    status: r.status,
    statusCategory: r.status_category,
    priority: r.priority,
    issueType: r.issue_type,
    assignees: JSON.parse(r.assignees),
    tags: JSON.parse(r.tags),
    container: r.container,
    url: r.url,
    dueAt: r.due_at,
    figmaLinks,
    sourceUpdatedAt: r.source_updated_at,
    active: Boolean(r.active),
    syncedAt: r.synced_at,
    projectId: r.project_id,
    projectSource: r.project_source,
    role: r.role,
    brief: r.brief,
    planReview: Boolean(r.plan_review),
    attention: r.active ? attention(r, figmaLinks, run) : [],
    run: run ? { id: run.id, role: run.role, status: run.status, verdict: run.verdict, agent: run.agent, updatedAt: run.updated_at } : null,
    localStatus: r.local_status,
    ...boardPlacement(r.status_category, r.local_status, run, autoQaFor(r.agency_id, qaCache)),
    qaRounds: r.qa_rounds,
    runMode: r.run_mode,
    effectiveMode: r.run_mode ?? globalMode,
    modeSource: r.run_mode ? 'ticket' : 'global',
    model: r.model,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

const SELECT = 'SELECT t.*, p.type AS project_type FROM tickets t LEFT JOIN projects p ON p.id = t.project_id';

export function listTickets({ agencyId, includeInactive = false }: { agencyId?: string; includeInactive?: boolean } = {}): Ticket[] {
  const where: string[] = [];
  const args: string[] = [];
  if (agencyId) {
    where.push('t.agency_id = ?');
    args.push(agencyId);
  }
  if (!includeInactive) where.push('t.active = 1');
  const sql = `${SELECT}${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY COALESCE(t.source_updated_at, t.updated_at) DESC`;
  const runs = latestRunsByTicket();
  const qaCache: AgencyQa = new Map();
  const globalMode = defaultRunMode();
  return (db.prepare(sql).all(...args) as unknown as TicketRow[]).map((r) => toTicket(r, runs, qaCache, globalMode));
}

export function getTicket(id: string): Ticket {
  const row = db.prepare(`${SELECT} WHERE t.id = ?`).get(id) as TicketRow | undefined;
  if (!row) throw new HttpError(404, 'Ticket not found');
  return toTicket(row, latestRunsByTicket());
}

/** Role a new ticket starts with: dev if the agency has it enabled, else its first enabled role. */
function defaultRole(agencyId: string): string {
  const roles = readRules(getAgency(agencyId).profileDir).rules?.roles ?? ['dev'];
  return roles.includes('dev') ? 'dev' : roles[0] ?? 'dev';
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

/**
 * Best-effort project guess from where the ticket lives (ClickUp list / Jira project) and its text.
 * Only used when you haven't linked one yourself; a single clear winner or nothing.
 */
export function guessProject(agencyId: string, t: Pick<NormalizedTicket, 'container' | 'title' | 'description'>): string | null {
  const container = norm(t.container);
  const title = norm(t.title);
  const description = norm(t.description.slice(0, 3000));
  const scored = listProjects(agencyId)
    .map((p) => {
      const names = [p.name, p.storeHandle, p.repoPath.split('/').pop() ?? '']
        .map(norm)
        .map((n) => n.replace(/(shopify|theme|store)$/g, ''))
        .filter((n) => n.length >= 4);
      const score = Math.max(
        0,
        ...names.map((n) => (container.includes(n) ? 3 : title.includes(n) ? 2 : description.includes(n) ? 1 : 0))
      );
      return { id: p.id, score };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);
  if (!scored.length || (scored[1] && scored[1].score === scored[0].score)) return null;
  return scored[0].id;
}

/** Writes one sync's results. Tickets this source no longer returns become inactive (kept, with your notes). */
export function applySync(agencyId: string, source: 'clickup' | 'jira', tickets: NormalizedTicket[]) {
  const now = new Date().toISOString();
  const role = defaultRole(agencyId);
  const seen = new Set<string>();

  const existing = db.prepare('SELECT project_id, project_source FROM tickets WHERE id = ?');
  const insert = db.prepare(
    `INSERT INTO tickets (id, agency_id, source, external_id, key, title, description, status, status_category, priority,
       issue_type, assignees, tags, container, url, due_at, figma_links, source_updated_at, active, synced_at,
       project_id, project_source, role, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`
  );
  const update = db.prepare(
    `UPDATE tickets SET key = ?, title = ?, description = ?, status = ?, status_category = ?, priority = ?, issue_type = ?,
       assignees = ?, tags = ?, container = ?, url = ?, due_at = ?, figma_links = ?, source_updated_at = ?, active = 1,
       synced_at = ?, project_id = ?, project_source = ?, updated_at = ?
     WHERE id = ?`
  );

  db.exec('BEGIN');
  try {
    for (const t of tickets) {
      const id = `${source}:${t.externalId}`;
      seen.add(id);
      const prev = existing.get(id) as { project_id: string | null; project_source: Ticket['projectSource'] } | undefined;
      const manual = prev?.project_source === 'manual';
      const guess = manual ? null : guessProject(agencyId, t);
      const projectId = manual ? prev!.project_id : guess ?? prev?.project_id ?? null;
      const projectSource = manual ? 'manual' : projectId ? 'auto' : 'none';
      const fields = [
        t.key, t.title, t.description, t.status, t.statusCategory, t.priority, t.issueType,
        JSON.stringify(t.assignees), JSON.stringify(t.tags), t.container, t.url, t.dueAt,
        JSON.stringify(t.figmaLinks), t.sourceUpdatedAt,
      ];
      if (prev) update.run(...fields, now, projectId, projectSource, now, id);
      else insert.run(id, agencyId, source, t.externalId, ...fields, now, projectId, projectSource, role, now, now);
    }
    const stale = db.prepare('SELECT id FROM tickets WHERE agency_id = ? AND source = ? AND active = 1').all(agencyId, source) as { id: string }[];
    const deactivate = db.prepare('UPDATE tickets SET active = 0, updated_at = ? WHERE id = ?');
    for (const { id } of stale) if (!seen.has(id)) deactivate.run(now, id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export interface TicketUpdate {
  projectId?: string | null;
  role?: string;
  brief?: string;
  planReview?: boolean;
  /** Dashboard-only status override; null clears it. */
  localStatus?: StatusCategory | null;
  /** Agent mode for this ticket; null = follow the global default. */
  runMode?: RunMode | null;
  /** Claude model for this ticket; null = the agent's setting / role default. */
  model?: string | null;
  // Manual tickets only:
  title?: string;
  description?: string;
  url?: string;
  statusCategory?: StatusCategory;
  priority?: TicketPriority;
}

const CATEGORY_LABELS: Record<StatusCategory, string> = { todo: 'To Do', in_progress: 'In Progress', review: 'Review', done: 'Done' };
const CATEGORIES = Object.keys(CATEGORY_LABELS) as StatusCategory[];
const PRIORITY_VALUES: TicketPriority[] = ['urgent', 'high', 'normal', 'low', 'none'];

export function updateTicket(id: string, input: TicketUpdate): Ticket {
  const t = getTicket(id);
  if (input.projectId) {
    const project = db.prepare('SELECT agency_id FROM projects WHERE id = ?').get(input.projectId) as { agency_id: string } | undefined;
    if (!project) throw new HttpError(400, 'Unknown project');
    if (project.agency_id !== t.agencyId) throw new HttpError(400, "That project belongs to a different agency");
  }
  if (input.statusCategory && !CATEGORIES.includes(input.statusCategory)) throw new HttpError(400, 'Invalid status');
  if (input.priority && !PRIORITY_VALUES.includes(input.priority)) throw new HttpError(400, 'Invalid priority');
  if (input.localStatus && !CATEGORIES.includes(input.localStatus)) throw new HttpError(400, 'Invalid dashboard status');
  if (input.runMode !== undefined && input.runMode !== null && !isRunMode(input.runMode)) throw new HttpError(400, 'Unknown agent mode');

  const projectChanged = input.projectId !== undefined;
  const manual = t.source === 'manual';
  const description = manual && input.description !== undefined ? input.description : t.description;
  db.prepare(
    `UPDATE tickets SET project_id = ?, project_source = ?, role = ?, brief = ?, plan_review = ?, local_status = ?, run_mode = ?, model = ?,
       title = ?, description = ?, url = ?, status_category = ?, status = ?, priority = ?, figma_links = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    projectChanged ? input.projectId ?? null : t.projectId,
    projectChanged ? 'manual' : t.projectSource,
    input.role ?? t.role,
    input.brief ?? t.brief,
    (input.planReview ?? t.planReview) ? 1 : 0,
    input.localStatus !== undefined ? input.localStatus : t.localStatus,
    input.runMode !== undefined ? input.runMode : t.runMode,
    input.model !== undefined ? input.model?.trim() || null : t.model,
    manual && input.title?.trim() ? input.title.trim() : t.title,
    description,
    manual && input.url !== undefined ? input.url : t.url,
    manual && input.statusCategory ? input.statusCategory : t.statusCategory,
    manual && input.statusCategory ? CATEGORY_LABELS[input.statusCategory] : t.status,
    manual && input.priority ? input.priority : t.priority,
    JSON.stringify(extractLinks(description, input.brief ?? t.brief, t.figmaLinks)),
    new Date().toISOString(),
    id
  );
  emit('ticket.saved', { id });
  return getTicket(id);
}

// Figma links can also come from your brief, not just the source description.
function extractLinks(description: string, brief: string, existing: string[]) {
  return [...new Set([...existing, ...extractFigmaLinks(description, brief)])];
}

export interface ManualTicketInput {
  agencyId?: string;
  title?: string;
  description?: string;
  url?: string;
  projectId?: string | null;
  role?: string;
  priority?: TicketPriority;
}

/** For work that arrives outside ClickUp/Jira (Slack, email, a call). */
export function createManualTicket(input: ManualTicketInput): Ticket {
  if (!input.agencyId) throw new HttpError(400, 'Agency is required');
  getAgency(input.agencyId);
  const title = input.title?.trim();
  if (!title) throw new HttpError(400, 'Title is required');

  // Highest number + 1, so deleting an older manual ticket never hands its number to a new one.
  const { n } = db.prepare("SELECT COALESCE(MAX(CAST(external_id AS INTEGER)), 0) + 1 AS n FROM tickets WHERE source = 'manual'").get() as { n: number };
  const seq = n;
  const now = new Date().toISOString();
  const description = input.description ?? '';
  db.prepare(
    `INSERT INTO tickets (id, agency_id, source, external_id, key, title, description, status, status_category, priority,
       url, figma_links, active, project_source, role, created_at, updated_at)
     VALUES (?, ?, 'manual', ?, ?, ?, ?, 'To Do', 'todo', ?, ?, ?, 1, 'none', ?, ?, ?)`
  ).run(
    `manual:${seq}`,
    input.agencyId,
    String(seq),
    `M-${seq}`,
    title,
    description,
    input.priority ?? 'normal',
    input.url ?? '',
    JSON.stringify(extractFigmaLinks(description)),
    input.role || defaultRole(input.agencyId),
    now,
    now
  );
  const id = `manual:${seq}`;
  if (input.projectId) return updateTicket(id, { projectId: input.projectId });
  emit('ticket.saved', { id, created: true });
  return getTicket(id);
}

export function deleteTicket(id: string) {
  const t = getTicket(id);
  if (t.source !== 'manual') throw new HttpError(400, 'Only manual tickets can be deleted; synced ones disappear when they leave your queue');
  db.prepare('DELETE FROM tickets WHERE id = ?').run(id);
  emit('ticket.deleted', { id });
}

/** A new agent run supersedes your manual placement: the board goes back to following the agent. */
export function clearLocalStatus(id: string) {
  db.prepare('UPDATE tickets SET local_status = NULL WHERE id = ? AND local_status IS NOT NULL').run(id);
}

/** Failed QA rounds in a row: +1 on a failed QA, back to 0 when QA passes. Returns the new count. */
export function bumpQaRounds(id: string, passed: boolean): number {
  db.prepare(passed ? 'UPDATE tickets SET qa_rounds = 0 WHERE id = ?' : 'UPDATE tickets SET qa_rounds = qa_rounds + 1 WHERE id = ?').run(id);
  return (db.prepare('SELECT qa_rounds FROM tickets WHERE id = ?').get(id) as { qa_rounds: number }).qa_rounds;
}
