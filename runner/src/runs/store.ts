import { randomUUID } from 'node:crypto';
import type { AgentRef, MainFolderState, QaReport, QaVerdict, Run, RunMode, RunRequest, RunStatus, RunWithTicket } from '../../../shared/runner';
import { db } from '../db';
import { emit } from '../events';
import { HttpError } from '../http';

interface RunRow {
  id: string;
  ticket_id: string;
  agency_id: string;
  project_id: string | null;
  role: string;
  status: RunStatus;
  session_id: string | null;
  worktree: string | null;
  branch: string | null;
  base_branch: string | null;
  summary: string;
  error: string | null;
  cost_usd: number;
  num_turns: number;
  input_tokens: number;
  output_tokens: number;
  api_ms: number;
  workspace: string | null;
  verdict: QaVerdict | null;
  qa_report: string | null;
  head_sha: string | null;
  mode: RunMode | null;
  agent_id: string | null;
  model: string | null;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
  updated_at: string;
}

const PHASE: Partial<Record<RunStatus, 'queued' | 'working' | 'waiting'>> = {
  queued: 'queued',
  starting: 'working',
  running: 'working',
  waiting: 'waiting',
};

function segmentTotals(runId: string) {
  const rows = db.prepare('SELECT phase, started_at, ended_at FROM run_segments WHERE run_id = ?').all(runId) as {
    phase: string;
    started_at: string;
    ended_at: string | null;
  }[];
  let workingMs = 0;
  let waitingMs = 0;
  for (const r of rows) {
    const ms = Date.parse(r.ended_at ?? new Date().toISOString()) - Date.parse(r.started_at);
    if (r.phase === 'working') workingMs += ms;
    if (r.phase === 'waiting') waitingMs += ms;
  }
  return { workingMs, waitingMs };
}

function agentFor(id: string | null): AgentRef | null {
  if (!id) return null;
  const a = db.prepare('SELECT id, name, role, avatar, color FROM agents WHERE id = ?').get(id) as AgentRef | undefined;
  return a ?? null;
}

function toRun(r: RunRow): Run {
  const { n } = db.prepare("SELECT COUNT(*) AS n FROM run_requests WHERE run_id = ? AND status = 'pending'").get(r.id) as { n: number };
  return {
    id: r.id,
    ticketId: r.ticket_id,
    agencyId: r.agency_id,
    projectId: r.project_id,
    role: r.role,
    status: r.status,
    sessionId: r.session_id,
    worktree: r.worktree,
    branch: r.branch,
    baseBranch: r.base_branch,
    summary: r.summary,
    error: r.error,
    costUsd: r.cost_usd,
    numTurns: r.num_turns,
    inputTokens: r.input_tokens,
    outputTokens: r.output_tokens,
    apiMs: r.api_ms,
    ...segmentTotals(r.id),
    pendingRequests: n,
    workspace: r.workspace ? (JSON.parse(r.workspace) as MainFolderState) : null,
    verdict: r.verdict,
    qaReport: r.qa_report ? (JSON.parse(r.qa_report) as QaReport) : null,
    headSha: r.head_sha,
    mode: r.mode,
    agent: agentFor(r.agent_id),
    model: r.model,
    createdAt: r.created_at,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    updatedAt: r.updated_at,
  };
}

export function getRun(id: string): Run {
  const row = db.prepare('SELECT * FROM runs WHERE id = ?').get(id) as RunRow | undefined;
  if (!row) throw new HttpError(404, 'Run not found');
  return toRun(row);
}

export function listRuns(filter: { ticketId?: string; active?: boolean; limit?: number } = {}): RunWithTicket[] {
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (filter.ticketId) {
    where.push('r.ticket_id = ?');
    args.push(filter.ticketId);
  }
  if (filter.active) where.push("r.status IN ('queued', 'starting', 'running', 'waiting')");
  args.push(filter.limit ?? 100);
  const rows = db
    .prepare(
      `SELECT r.*, t.key AS t_key, t.title AS t_title, t.url AS t_url FROM runs r JOIN tickets t ON t.id = r.ticket_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY r.created_at DESC LIMIT ?`
    )
    .all(...args) as unknown as (RunRow & { t_key: string; t_title: string; t_url: string })[];
  return rows.map((r) => ({ ...toRun(r), ticket: { key: r.t_key, title: r.t_title, url: r.t_url } }));
}

export function createRun(opts: { ticketId: string; agencyId: string; projectId: string | null; role: string; mode: RunMode }): Run {
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO runs (id, ticket_id, agency_id, project_id, role, mode, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?)`
  ).run(id, opts.ticketId, opts.agencyId, opts.projectId, opts.role, opts.mode, now, now);
  db.prepare("INSERT INTO run_segments (run_id, phase, started_at) VALUES (?, 'queued', ?)").run(id, now);
  emit('run.status', { status: 'queued', ticketId: opts.ticketId }, id);
  return getRun(id);
}

type RunPatch = Partial<{
  status: RunStatus;
  sessionId: string;
  worktree: string;
  branch: string;
  baseBranch: string;
  summary: string;
  error: string | null;
  costUsd: number;
  numTurns: number;
  inputTokens: number;
  outputTokens: number;
  apiMs: number;
  workspace: MainFolderState | null;
  verdict: QaVerdict | null;
  qaReport: QaReport | null;
  headSha: string | null;
  mode: RunMode | null;
  agentId: string | null;
  model: string | null;
}>;

const COLUMNS: Record<keyof RunPatch, string> = {
  status: 'status',
  sessionId: 'session_id',
  worktree: 'worktree',
  branch: 'branch',
  baseBranch: 'base_branch',
  summary: 'summary',
  error: 'error',
  costUsd: 'cost_usd',
  numTurns: 'num_turns',
  inputTokens: 'input_tokens',
  outputTokens: 'output_tokens',
  apiMs: 'api_ms',
  workspace: 'workspace',
  verdict: 'verdict',
  qaReport: 'qa_report',
  headSha: 'head_sha',
  mode: 'mode',
  agentId: 'agent_id',
  model: 'model',
};

const ACTIVE = new Set<RunStatus>(['queued', 'starting', 'running', 'waiting']);

/** Updates a run; status changes also close/open time segments and notify the UI. */
export function updateRun(id: string, patch: RunPatch): Run {
  const before = getRun(id);
  const now = new Date().toISOString();
  const entries = Object.entries(patch).filter(([, v]) => v !== undefined) as [keyof RunPatch, unknown][];
  const sets = entries.map(([k]) => `${COLUMNS[k]} = ?`);
  const values = entries.map(([k, v]) =>
    (k === 'workspace' || k === 'qaReport') && v !== null ? JSON.stringify(v) : (v as string | number | null)
  );

  if (patch.status && patch.status !== before.status) {
    if (!before.startedAt && patch.status === 'starting') {
      sets.push('started_at = ?');
      values.push(now);
    }
    if (!ACTIVE.has(patch.status)) {
      sets.push('ended_at = ?');
      values.push(now);
    } else if (before.endedAt) {
      sets.push('ended_at = NULL');
    }
    const phase = PHASE[patch.status];
    const prevPhase = PHASE[before.status];
    if (phase !== prevPhase) {
      db.prepare('UPDATE run_segments SET ended_at = ? WHERE run_id = ? AND ended_at IS NULL').run(now, id);
      if (phase) db.prepare('INSERT INTO run_segments (run_id, phase, started_at) VALUES (?, ?, ?)').run(id, phase, now);
    }
  }
  if (!sets.length) return before;
  db.prepare(`UPDATE runs SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).run(...values, now, id);
  const after = getRun(id);
  if (patch.status && patch.status !== before.status) {
    emit('run.status', { status: after.status, ticketId: after.ticketId, error: after.error }, id);
  }
  return after;
}

// --- Requests (approvals / questions) -------------------------------------------------

interface RequestRow {
  id: string;
  run_id: string;
  kind: RunRequest['kind'];
  tool_name: string;
  input: string;
  reason: string;
  status: RunRequest['status'];
  response: string | null;
  created_at: string;
  resolved_at: string | null;
}

const toRequest = (r: RequestRow): RunRequest => ({
  id: r.id,
  runId: r.run_id,
  kind: r.kind,
  toolName: r.tool_name,
  input: JSON.parse(r.input),
  reason: r.reason,
  status: r.status,
  response: r.response ? JSON.parse(r.response) : null,
  createdAt: r.created_at,
  resolvedAt: r.resolved_at,
});

export function createRequest(runId: string, kind: RunRequest['kind'], toolName: string, input: unknown, reason: string): RunRequest {
  const id = randomUUID();
  db.prepare(
    "INSERT INTO run_requests (id, run_id, kind, tool_name, input, reason, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)"
  ).run(id, runId, kind, toolName, JSON.stringify(input ?? {}), reason, new Date().toISOString());
  const request = getRequest(id);
  emit('run.request', { requestId: id, kind, toolName, reason }, runId);
  return request;
}

export function getRequest(id: string): RunRequest {
  const row = db.prepare('SELECT * FROM run_requests WHERE id = ?').get(id) as RequestRow | undefined;
  if (!row) throw new HttpError(404, 'Request not found');
  return toRequest(row);
}

export function listRequests(runId: string): RunRequest[] {
  return (db.prepare('SELECT * FROM run_requests WHERE run_id = ? ORDER BY created_at').all(runId) as unknown as RequestRow[]).map(toRequest);
}

export function resolveRequest(id: string, status: Exclude<RunRequest['status'], 'pending'>, response: unknown = null): RunRequest {
  db.prepare('UPDATE run_requests SET status = ?, response = ?, resolved_at = ? WHERE id = ?').run(
    status,
    response === null ? null : JSON.stringify(response),
    new Date().toISOString(),
    id
  );
  const request = getRequest(id);
  emit('run.request_resolved', { requestId: id, status }, request.runId);
  return request;
}

/** After a runner restart nothing is waiting on old prompts any more. */
export function expireStaleRuns() {
  const now = new Date().toISOString();
  db.prepare("UPDATE run_requests SET status = 'expired', resolved_at = ? WHERE status = 'pending'").run(now);
  const stale = db.prepare("SELECT id FROM runs WHERE status IN ('starting', 'running', 'waiting')").all() as { id: string }[];
  for (const { id } of stale) {
    updateRun(id, { status: 'interrupted', error: 'The runner restarted while this run was active. Resume it to continue where it left off.' });
  }
}

/** Ticket-level view used by the ticket list: latest run per ticket. */
export function latestRunsByTicket(): Map<
  string,
  { id: string; role: string; status: RunStatus; verdict: QaVerdict | null; updated_at: string; pending: number; agent: AgentRef | null }
> {
  const rows = db
    .prepare(
      `SELECT r.ticket_id, r.id, r.role, r.status, r.verdict, r.updated_at, r.agent_id,
         (SELECT COUNT(*) FROM run_requests q WHERE q.run_id = r.id AND q.status = 'pending') AS pending
       FROM runs r
       WHERE r.id = (SELECT r2.id FROM runs r2 WHERE r2.ticket_id = r.ticket_id ORDER BY r2.updated_at DESC, r2.created_at DESC LIMIT 1)`
    )
    .all() as { ticket_id: string; id: string; role: string; status: RunStatus; verdict: QaVerdict | null; updated_at: string; pending: number; agent_id: string | null }[];
  return new Map(rows.map((r) => [r.ticket_id, { ...r, agent: agentFor(r.agent_id) }]));
}
