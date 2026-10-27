import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  query,
  type CanUseTool,
  type HookCallback,
  type PermissionResult,
  type Query,
  type SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { resolveModel, ROLE_LABELS, RUN_MODE_LABEL, type MainFolderState, type QaReport, type Run, type RunLogPayload, type RunMode } from '../../../shared/runner';
import type { PermissionMode } from '@anthropic-ai/claude-agent-sdk';
import { isRunMode } from '../modes';
import { getAgency } from '../agencies';
import { identityEnv, resolveIdentity } from '../identity';
import { capacityFor, pickAgent } from '../team';
import { usableModel } from '../models';
import { DATA_DIR, VERSION } from '../config';
import { db } from '../db';
import { emit } from '../events';
import { HttpError } from '../http';
import { profileEnv } from '../paths';
import { readProfile } from '../profiles';
import { getProject } from '../projects';
import { qaSettings, readRules } from '../rules';
import { bumpQaRounds, clearLocalStatus, getTicket } from '../tickets/store';
import { tools, toolsReady } from '../tools';
import { checkTool, modeDecision, type GuardContext } from './guards';
import { agencyProse, roleDefinition, systemAppend, ticketPrompt } from './prompt';
import { createRequest, createRun, getRequest, getRun, resolveRequest, updateRun } from './store';
import { toLogEntries } from './transcript';
import { prepareMainFolder, restoreMainFolder } from './mainfolder';
import { devFixMessage, parseQaReport, prepareQaWorkspace, removeQaWorkspace, type QaWorkspace } from './qa';
import { baseRef, gitConfigProblem, prepareWorktree, tryGit } from './worktree';

/** Push-based async iterable feeding user messages into a streaming-input session. */
class InputQueue implements AsyncIterable<SDKUserMessage> {
  private buffer: SDKUserMessage[] = [];
  private waiting: ((r: IteratorResult<SDKUserMessage>) => void) | null = null;
  private closed = false;

  push(text: string, priority?: SDKUserMessage['priority']) {
    if (this.closed) return;
    const msg: SDKUserMessage = { type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null, ...(priority ? { priority } : {}) };
    if (this.waiting) {
      this.waiting({ value: msg, done: false });
      this.waiting = null;
    } else {
      this.buffer.push(msg);
    }
  }

  close() {
    this.closed = true;
    this.waiting?.({ value: undefined, done: true });
    this.waiting = null;
  }

  [Symbol.asyncIterator](): AsyncIterator<SDKUserMessage> {
    return {
      next: () => {
        const next = this.buffer.shift();
        if (next) return Promise.resolve({ value: next, done: false });
        if (this.closed) return Promise.resolve({ value: undefined, done: true });
        return new Promise((resolve) => (this.waiting = resolve));
      },
    };
  }
}

interface ActiveRun {
  runId: string;
  query: Query | null;
  input: InputQueue;
  abort: AbortController;
  pending: Map<string, (result: PermissionResult) => void>;
  stopped: boolean;
  /** Current agent mode; can change while the run is live. */
  mode: RunMode;
}

/** Claude Code permission mode behind each dashboard mode (the rest is decided in canUseTool). */
const SDK_MODE: Record<RunMode, PermissionMode> = {
  auto: 'default',
  accept_edits: 'acceptEdits',
  manual: 'default',
  plan: 'plan',
  chat: 'default',
};


const active = new Map<string, ActiveRun>();
/** Message to open a queued run with: the developer's note for a fresh run, or the follow-up for a resumed one. */
const queuedMessages = new Map<string, string | undefined>();
let shuttingDown = false;

const log = (runId: string, payload: RunLogPayload) => emit('run.log', payload as unknown as Record<string, unknown>, runId);

function concurrencyFor(agencyId: string): number {
  return readRules(getAgency(agencyId).profileDir).rules?.concurrency ?? 1;
}

/** Free capacity: one ticket per active team agent with the role (or AGENCY.md concurrency when there are none). */
function capacity(agencyId: string, role: string): number {
  return capacityFor(agencyId, role, concurrencyFor(agencyId));
}

function busySlots(agencyId: string, role: string): number {
  const { n } = db
    .prepare("SELECT COUNT(*) AS n FROM runs WHERE agency_id = ? AND role = ? AND status IN ('starting', 'running', 'waiting')")
    .get(agencyId, role) as { n: number };
  return n;
}

/**
 * Main-folder projects have one folder, so only one editing run (Dev) can use it at a time.
 * Review roles (QA…) work in their own temporary checkout and never wait for it.
 */
function mainFolderBusy(projectId: string | null, role: string): boolean {
  if (!projectId || !roleDefinition(role).canEdit) return false;
  const mode = db.prepare('SELECT workspace_mode FROM projects WHERE id = ?').get(projectId) as { workspace_mode: string } | undefined;
  if (mode?.workspace_mode !== 'main') return false;
  const active = db
    .prepare("SELECT role FROM runs WHERE project_id = ? AND status IN ('starting', 'running', 'waiting')")
    .all(projectId) as { role: string }[];
  return active.some((r) => roleDefinition(r.role).canEdit);
}

/** Starts queued runs whose agency/role has a free slot (AGENCY.md `concurrency`, default 1 per role). */
export function processQueue() {
  const queued = db.prepare("SELECT id, agency_id, role, project_id FROM runs WHERE status = 'queued' ORDER BY created_at").all() as {
    id: string;
    agency_id: string;
    role: string;
    project_id: string | null;
  }[];
  for (const r of queued) {
    if (active.has(r.id)) continue;
    if (mainFolderBusy(r.project_id, r.role)) continue;
    if (busySlots(r.agency_id, r.role) < capacity(r.agency_id, r.role)) void launch(r.id);
  }
}

/** Puts a main-folder project back the way you left it (switch back + pop your stash). Safe to call repeatedly. */
export async function restoreFolder(runId: string): Promise<Run> {
  const run = getRun(runId);
  if (!run.workspace || run.workspace.restored) return run;
  if (active.has(runId)) throw new HttpError(409, 'The run is still active — stop it first');
  const ticket = getTicket(run.ticketId);
  const { state, notes } = await restoreMainFolder(run.workspace, ticket.key);
  for (const note of notes) log(runId, { kind: 'info', text: note });
  if (state.restoreError) log(runId, { kind: 'error', text: `Couldn't fully restore your folder: ${state.restoreError}` });
  return updateRun(runId, { workspace: state });
}

/** After a restart: restore folders of main-folder runs that ended without being put back. */
export async function restorePendingFolders() {
  const rows = db
    .prepare("SELECT id FROM runs WHERE workspace IS NOT NULL AND status NOT IN ('queued', 'starting', 'running', 'waiting')")
    .all() as { id: string }[];
  for (const { id } of rows) {
    const run = getRun(id);
    if (run.workspace && !run.workspace.restored && !run.workspace.restoreError) await restoreFolder(id).catch(() => {});
  }
}

export function startRun(ticketId: string, opts: { role?: string; message?: string; mode?: RunMode } = {}): Run {
  const ticket = getTicket(ticketId);
  const role = opts.role || ticket.role || 'dev';
  if (opts.mode !== undefined && !isRunMode(opts.mode)) throw new HttpError(400, 'Unknown agent mode');
  // Review roles are read-only anyway; the mode only matters for roles that edit.
  const mode: RunMode = roleDefinition(role).canEdit ? (opts.mode ?? ticket.effectiveMode) : 'auto';
  if (roleDefinition(role).canEdit && !ticket.projectId) {
    throw new HttpError(400, 'Link this ticket to a project first — the developer needs a repo to work in.');
  }
  const existing = db
    .prepare("SELECT id FROM runs WHERE ticket_id = ? AND role = ? AND status IN ('queued', 'starting', 'running', 'waiting')")
    .get(ticketId, role) as { id: string } | undefined;
  if (existing) throw new HttpError(409, `A ${role} run is already active for ${ticket.key}`);

  clearLocalStatus(ticketId);
  const run = createRun({ ticketId, agencyId: ticket.agencyId, projectId: ticket.projectId, role, mode });
  queuedMessages.set(run.id, opts.message);
  processQueue();
  return getRun(run.id);
}

/** Auto-answers "shall I proceed with the plan?" in Auto / Accept-edits mode. */
function autoAnswer(input: Record<string, unknown>, mode: RunMode): Record<string, string> | null {
  if (mode !== 'auto' && mode !== 'accept_edits') return null;
  const questions = (input.questions ?? []) as { question: string; options: { label: string }[] }[];
  if (!questions.length) return null;
  const answers: Record<string, string> = {};
  for (const q of questions) {
    if (!/plan|proceed|go ahead|implement|start/i.test(q.question)) return null;
    const option = q.options.find((o) => /^(proceed|yes|continue|go ahead|implement|start)/i.test(o.label));
    if (!option) return null;
    answers[q.question] = option.label;
  }
  return answers;
}

async function launch(runId: string) {
  if (active.has(runId) || shuttingDown) return;
  const entry: ActiveRun = {
    runId,
    query: null,
    input: new InputQueue(),
    abort: new AbortController(),
    pending: new Map(),
    stopped: false,
    mode: 'auto',
  };
  active.set(runId, entry);
  const stderrTail: string[] = [];
  let mainFolder: MainFolderState | null = null;
  let qaWorkspace: QaWorkspace | null = null;
  let qaRepo: string | null = null;

  try {
    let run = getRun(runId);
    // A team member picks the run up: the same one as last time if free, else whoever's been idle longest.
    const member = pickAgent(run.agencyId, run.role, run.agent?.id ?? null);
    run = updateRun(runId, { status: 'starting', error: null, agentId: member?.id ?? run.agent?.id ?? null });
    if (member) log(runId, { kind: 'info', text: `${member.avatar} ${member.name} (${ROLE_LABELS[member.role] ?? member.role}) picked this up` });
    const ticket = getTicket(run.ticketId);
    const agency = getAgency(run.agencyId);
    const def = roleDefinition(run.role);
    const rulesState = readRules(agency.profileDir);
    entry.mode = def.canEdit ? (run.mode ?? 'auto') : 'auto';

    // --- Preflight ---------------------------------------------------------------------
    await toolsReady();
    const claude = tools().find((t) => t.name === 'claude' && t.found)?.path;
    if (!claude) throw new Error('The claude CLI was not found on this machine.');
    if (!readProfile(agency.profileDir).account.email) {
      throw new Error(`The ${agency.name} Claude profile isn't logged in. Run: CLAUDE_CONFIG_DIR=${agency.profileDir} claude, then /login.`);
    }
    if (def.canEdit) {
      let gitProblem = await gitConfigProblem();
      if (gitProblem) {
        // GitKraken may have just rewritten ~/.gitconfig; the gitconfig guard fixes it within ~10s.
        log(runId, { kind: 'info', text: 'Git config is temporarily invalid — waiting a few seconds for it to be fixed…' });
        await new Promise((r) => setTimeout(r, 12_000));
        gitProblem = await gitConfigProblem();
      }
      if (gitProblem) throw new Error(gitProblem);
    }

    // --- Workspace ---------------------------------------------------------------------
    const project = run.projectId ? getProject(run.projectId) : null;
    const identity = resolveIdentity(agency, project);
    if (def.canEdit && !identity) {
      throw new Error(`No commit identity for ${agency.name}. Set it on Agencies → ${agency.name} → Overview (or a "Commit as" on the project).`);
    }
    let cwd: string;
    let branch = '';
    let baseBranch = project?.defaultBranch ?? '';
    if (project && !def.canEdit) {
      // Review roles: a temporary checkout of the ticket branch, deleted when the run ends.
      qaWorkspace = await prepareQaWorkspace({
        repoPath: project.repoPath,
        projectId: project.id,
        ticketKey: ticket.key,
        runId,
        baseBranch: project.defaultBranch,
        branch: latestDevRun(ticket.id)?.branch ?? null,
        shareFiles: project.shareFiles,
      });
      qaRepo = project.repoPath;
      cwd = qaWorkspace.path;
      branch = qaWorkspace.branch ?? '';
      log(runId, {
        kind: 'info',
        text: `QA checkout ${cwd} · ${qaWorkspace.branch ?? `${baseBranch} (no ticket branch yet)`} @ ${qaWorkspace.sha.slice(0, 8)}${
          qaWorkspace.linked.length ? ` · shared from your folder: ${qaWorkspace.linked.join(', ')}` : ''
        } (removed when the check finishes)`,
      });
      run = updateRun(runId, { worktree: cwd, branch: branch || undefined, baseBranch, headSha: qaWorkspace.sha });
    } else if (project?.workspaceMode === 'main') {
      const prepared = await prepareMainFolder({
        repoPath: project.repoPath,
        runId,
        ticketKey: ticket.key,
        ticketTitle: ticket.title,
        issueType: ticket.issueType,
        tags: ticket.tags,
        baseBranch: project.defaultBranch,
        branchFormat: rulesState.rules?.branching?.format ?? '{type}/{id}-{slug}',
        keepFiles: project.keepFiles,
      });
      mainFolder = prepared.state;
      cwd = project.repoPath;
      branch = prepared.state.branch;
      const how = { 'already-on-branch': 'already checked out', 'existing-local': 'existing branch', 'existing-remote': 'existing remote branch', new: `new branch from ${baseBranch}` }[prepared.origin];
      log(runId, { kind: 'info', text: `Working in your main folder ${cwd} · ${branch} (${how}); you were on ${prepared.state.originalRef}` });
      if (prepared.stashedYourChanges) log(runId, { kind: 'info', text: 'Stashed your uncommitted changes (not committed); they come back when the run ends.' });
      if (prepared.restoredTicketWip) log(runId, { kind: 'info', text: "Restored the agent's unfinished changes from the previous run on this ticket." });
      if (prepared.fetchError) log(runId, { kind: 'error', text: `git fetch failed, using local refs: ${prepared.fetchError}` });
      run = updateRun(runId, { worktree: cwd, branch, baseBranch, workspace: mainFolder });
    } else if (project) {
      const wt = await prepareWorktree({
        repoPath: project.repoPath,
        projectId: project.id,
        ticketKey: ticket.key,
        ticketTitle: ticket.title,
        issueType: ticket.issueType,
        tags: ticket.tags,
        baseBranch: project.defaultBranch,
        branchFormat: rulesState.rules?.branching?.format ?? '{type}/{id}-{slug}',
      });
      cwd = wt.path;
      branch = wt.branch;
      baseBranch = wt.baseBranch;
      if (!run.worktree) {
        const how = { 'reused-worktree': 'reusing worktree', 'existing-local': 'existing branch', 'existing-remote': 'existing remote branch', new: `new branch from ${baseBranch}` }[wt.origin];
        log(runId, { kind: 'info', text: `Worktree ${wt.path} · ${branch} (${how})` });
        if (wt.fetchError) log(runId, { kind: 'error', text: `git fetch failed, using local refs: ${wt.fetchError}` });
      }
      run = updateRun(runId, { worktree: cwd, branch, baseBranch });
    } else {
      cwd = join(DATA_DIR, 'scratch', ticket.key.replace(/[^A-Za-z0-9_-]/g, '-'));
      mkdirSync(cwd, { recursive: true });
    }

    const plansDir = join(agency.profileDir, 'plans');
    const guardCtx: GuardContext = {
      branch,
      baseBranch,
      worktree: cwd,
      canEdit: def.canEdit && Boolean(project),
      mainFolder: Boolean(mainFolder),
      // Plan mode writes its plan into the profile's plans/ folder.
      extraWritePaths: [plansDir],
    };
    let planFile: string | null = null;

    // --- Permissions -------------------------------------------------------------------
    const ask = (kind: 'approval' | 'question', toolName: string, input: Record<string, unknown>, reason: string, signal: AbortSignal) =>
      new Promise<PermissionResult>((resolve) => {
        const request = createRequest(runId, kind, toolName, input, reason);
        entry.pending.set(request.id, resolve);
        updateRun(runId, { status: 'waiting' });
        signal.addEventListener('abort', () => {
          if (!entry.pending.has(request.id)) return;
          entry.pending.delete(request.id);
          resolveRequest(request.id, 'expired');
          resolve({ behavior: 'deny', message: 'The run was stopped.', interrupt: true });
        });
      });

    const canUseTool: CanUseTool = async (toolName, input, { signal, title, displayName, decisionReason, blockedPath }) => {
      if (toolName === 'AskUserQuestion') {
        const auto = autoAnswer(input, entry.mode);
        if (auto) {
          const request = createRequest(runId, 'question', toolName, input, `Auto-answered (${RUN_MODE_LABEL[entry.mode]} mode)`);
          resolveRequest(request.id, 'auto', { answers: auto });
          log(runId, { kind: 'guard', text: `Auto-answered: ${Object.values(auto).join(', ')}` });
          return { behavior: 'allow', updatedInput: { ...input, answers: auto } };
        }
        return ask('question', toolName, input, 'The agent has a question', signal);
      }
      if (toolName === 'ExitPlanMode') {
        // Show the plan itself on the card: from the tool input, or the plan file Claude Code just wrote.
        let plan = typeof input.plan === 'string' ? input.plan : null;
        if (!plan && planFile) plan = await readFile(planFile, 'utf8').catch(() => null);
        return ask('approval', toolName, plan ? { ...input, plan } : input, 'Plan ready — approve it to start coding (the run continues in Auto)', signal);
      }
      const verdict = checkTool(toolName, input, guardCtx);
      if (verdict.decision === 'deny') return { behavior: 'deny', message: verdict.reason };
      const byMode = modeDecision(entry.mode, toolName);
      if (byMode === 'deny') {
        return { behavior: 'deny', message: "Chat mode: discuss and answer only. Don't change files — describe the change instead." };
      }
      if (verdict.decision === 'approval' || blockedPath) {
        const reason = verdict.decision === 'approval' ? verdict.reason : title || decisionReason || `Access ${blockedPath}`;
        return ask('approval', toolName, input, reason, signal);
      }
      if (byMode === 'ask') return ask('approval', toolName, input, `${RUN_MODE_LABEL[entry.mode]} mode: ${title || displayName || toolName}`, signal);
      return { behavior: 'allow', updatedInput: input };
    };

    // Runs before Claude Code's own permission rules, so a profile's "allow git push" setting can't skip approval.
    const guardHook: HookCallback = async (hookInput) => {
      if (hookInput.hook_event_name !== 'PreToolUse') return {};
      const filePath = String((hookInput.tool_input as { file_path?: string } | undefined)?.file_path ?? '');
      if ((hookInput.tool_name === 'Write' || hookInput.tool_name === 'Edit') && filePath.startsWith(`${plansDir}/`)) planFile = filePath;
      const verdict = checkTool(hookInput.tool_name, (hookInput.tool_input ?? {}) as Record<string, unknown>, guardCtx);
      if (verdict.decision === 'deny') {
        log(runId, { kind: 'guard', text: `Blocked ${hookInput.tool_name}: ${verdict.reason}` });
        return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: verdict.reason } };
      }
      // The agent mode's own rules — also enforced here so profile allow-rules can't skip an approval card.
      const byMode = modeDecision(entry.mode, hookInput.tool_name);
      if (byMode === 'deny') {
        const reason = "Chat mode: discuss and answer only. Don't change files — describe the change instead.";
        return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } };
      }
      if (byMode === 'ask') {
        return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: `${RUN_MODE_LABEL[entry.mode]} mode` } };
      }
      if (verdict.decision === 'approval') {
        return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: verdict.reason } };
      }
      return {};
    };

    // --- Model: ticket override > agent setting > role default (Dev → Opus, QA → Sonnet) --------------
    const resolved = run.model && run.sessionId ? { model: run.model, source: 'ticket' as const } : resolveModel(run.role, member?.model ?? null, ticket.model);
    const usable = await usableModel(agency.id, resolved.model);
    if (usable.note) log(runId, { kind: 'error', text: usable.note });
    const modelChoice = {
      model: usable.model,
      why: run.model && run.sessionId ? 'kept from this run' : resolved.source === 'ticket' ? 'ticket setting' : resolved.source === 'agent' ? `${member?.name}'s setting` : `${ROLE_LABELS[run.role] ?? run.role} default`,
    };
    if (usable.model && usable.model !== run.model) updateRun(runId, { model: usable.model });

    // --- Session -----------------------------------------------------------------------
    const message = queuedMessages.get(runId);
    queuedMessages.delete(runId);
    const qaRules = qaSettings(rulesState.rules);
    const qaContext =
      run.role === 'qa'
        ? { devSummary: latestDevRun(ticket.id)?.summary ?? '', previous: previousQaReport(ticket.id, runId), round: ticket.qaRounds + 1, maxRounds: qaRules.maxRounds }
        : undefined;
    const prompt = run.sessionId
      ? message ?? 'Continue where you left off.'
      : [ticketPrompt({ ticket, project, planReview: false, qa: qaContext }), message ? `\n\n## Note from the developer\n${message}` : ''].join('');
    entry.input.push(prompt);

    const q = query({
      prompt: entry.input,
      options: {
        cwd,
        ...(modelChoice.model ? { model: modelChoice.model } : {}),
        env: {
          ...profileEnv(agency.profileDir),
          ...(identity ? identityEnv(identity) : {}),
          CLAUDE_AGENT_SDK_CLIENT_APP: `agent-dashboard/${VERSION}`,
        },
        pathToClaudeCodeExecutable: claude,
        settingSources: ['user', 'project', 'local'],
        systemPrompt: {
          type: 'preset',
          preset: 'claude_code',
          append: systemAppend({
            role: run.role,
            agency,
            agencyRules: agencyProse(rulesState.raw),
            branch,
            baseBranch,
            worktree: cwd,
            mainFolder: mainFolder ? { keepFiles: mainFolder.keepFiles } : undefined,
            qa: qaWorkspace ? { branch: qaWorkspace.branch, sha: qaWorkspace.sha, linked: qaWorkspace.linked } : undefined,
            mode: entry.mode,
            agent: member ? { name: member.name, instructions: member.instructions } : undefined,
          }),
        },
        permissionMode: SDK_MODE[entry.mode],
        canUseTool,
        hooks: { PreToolUse: [{ hooks: [guardHook] }] },
        abortController: entry.abort,
        ...(run.sessionId ? { resume: run.sessionId } : {}),
        stderr: (data) => {
          stderrTail.push(...data.split('\n').filter(Boolean));
          stderrTail.splice(0, Math.max(0, stderrTail.length - 20));
        },
      },
    });
    entry.query = q;
    updateRun(runId, { status: 'running' });
    if (def.canEdit) log(runId, { kind: 'info', text: `Mode: ${RUN_MODE_LABEL[entry.mode]}` });
    log(runId, { kind: 'info', text: `Model: ${modelChoice.model ?? 'account default'} (${modelChoice.why})` });
    if (identity && def.canEdit) {
      const why = identity.source === 'project' ? 'project setting' : identity.source === 'folder' ? `folder rule ${identity.folder}` : `${agency.name} identity`;
      log(runId, { kind: 'info', text: `Commits as ${identity.name} <${identity.email}> (${why})` });
    }

    let finalError: string | null = null;
    for await (const msg of q) {
      if (!getRun(runId).sessionId && 'session_id' in msg && msg.session_id) updateRun(runId, { sessionId: msg.session_id });
      if (entry.stopped && msg.type === 'result') continue; // the interrupt's error result is expected noise
      for (const line of toLogEntries(msg, cwd)) log(runId, line);
      if (msg.type === 'result') {
        updateRun(runId, {
          costUsd: msg.total_cost_usd,
          numTurns: msg.num_turns,
          inputTokens: msg.usage.input_tokens + (msg.usage.cache_read_input_tokens ?? 0) + (msg.usage.cache_creation_input_tokens ?? 0),
          outputTokens: msg.usage.output_tokens,
          apiMs: msg.duration_api_ms,
          ...(msg.subtype === 'success' && !msg.is_error ? { summary: msg.result } : {}),
        });
        if (run.role === 'qa' && msg.subtype === 'success' && !msg.is_error) {
          const report = parseQaReport(msg.result);
          updateRun(runId, { verdict: report?.verdict ?? 'unclear', qaReport: report });
        }
        // A "success" result can still carry is_error (e.g. an expired login) — treat that as a failure.
        if (msg.subtype !== 'success') finalError = `${msg.subtype}${msg.errors?.length ? `: ${msg.errors.join('; ')}` : ''}`;
        else finalError = msg.is_error ? msg.result || 'Claude Code reported an error' : null;
        if (finalError && /authenticat|oauth|log ?in|401/i.test(finalError)) {
          const cmd = agency.profileDir.endsWith('/.claude') ? 'claude' : `CLAUDE_CONFIG_DIR=${agency.profileDir} claude`;
          finalError = `${agency.name}'s Claude login has expired or is invalid. Log in again: run "${cmd}" in a terminal, then /login. (${finalError})`;
        }
        // One turn per launch; follow-up messages resume the session.
        entry.input.close();
      }
    }

    if (shuttingDown) return; // abortAll() already marked it interrupted
    if (entry.stopped) updateRun(runId, { status: 'stopped' });
    else if (finalError) updateRun(runId, { status: 'failed', error: finalError });
    else updateRun(runId, { status: 'completed', error: null });
  } catch (err) {
    const message = (err as Error).message;
    if (shuttingDown) return;
    if (entry.stopped) {
      updateRun(runId, { status: 'stopped' });
    } else {
      const detail = stderrTail.length ? `${message}\n${stderrTail.slice(-5).join('\n')}` : message;
      log(runId, { kind: 'error', text: detail });
      updateRun(runId, { status: 'failed', error: detail });
    }
  } finally {
    for (const [requestId, resolve] of entry.pending) {
      resolveRequest(requestId, 'expired');
      resolve({ behavior: 'deny', message: 'The run ended.' });
    }
    active.delete(runId);
    // Main-folder mode: put your folder back (on shutdown this happens on the next start instead).
    if (mainFolder && !shuttingDown) await restoreFolder(runId).catch((err: Error) => log(runId, { kind: 'error', text: err.message }));
    // QA checkouts are temporary: delete as soon as the check is over.
    if (qaWorkspace && qaRepo) {
      await removeQaWorkspace(qaRepo, qaWorkspace.path)
        .then(() => log(runId, { kind: 'info', text: 'Removed the QA checkout.' }))
        .catch((err: Error) => log(runId, { kind: 'error', text: `Couldn't remove the QA checkout: ${err.message}` }));
    }
    if (!shuttingDown) {
      await afterRun(runId).catch((err: Error) => log(runId, { kind: 'error', text: `QA pipeline: ${err.message}` }));
      processQueue();
    }
  }
}

function latestDevRun(ticketId: string): Run | null {
  const row = db
    .prepare("SELECT id FROM runs WHERE ticket_id = ? AND role = 'dev' ORDER BY updated_at DESC LIMIT 1")
    .get(ticketId) as { id: string } | undefined;
  return row ? getRun(row.id) : null;
}

function previousQaReport(ticketId: string, excludeRunId: string): QaReport | null {
  const row = db
    .prepare("SELECT id FROM runs WHERE ticket_id = ? AND role = 'qa' AND id != ? AND qa_report IS NOT NULL ORDER BY updated_at DESC LIMIT 1")
    .get(ticketId, excludeRunId) as { id: string } | undefined;
  return row ? getRun(row.id).qaReport : null;
}

/**
 * The Dev ⇄ QA loop.
 *  - Dev finished with commits QA hasn't checked yet → queue a QA run (if the agency has auto QA).
 *  - QA passed → reset the round counter (the ticket shows as Done).
 *  - QA failed → send the findings back to the Dev session as a queued follow-up, up to max_rounds;
 *    after that it stops and the ticket is flagged for you.
 */
async function afterRun(runId: string) {
  const run = getRun(runId);
  if (run.status !== 'completed' || !run.projectId) return;
  const ticket = getTicket(run.ticketId);
  const agency = getAgency(run.agencyId);
  const qa = qaSettings(readRules(agency.profileDir).rules);
  const project = getProject(run.projectId);

  if (run.role === 'dev') {
    if (!run.branch || !ticket.active) return;
    const head = await tryGit(project.repoPath, ['rev-parse', '--verify', '--quiet', `refs/heads/${run.branch}`]);
    if (!head) return;
    updateRun(runId, { headSha: head });
    if (!qa.auto) return;
    const ahead = await tryGit(project.repoPath, ['rev-list', '--count', `${await baseRef(project.repoPath, project.defaultBranch)}..${head}`]);
    if (!ahead || Number(ahead) === 0) return; // nothing committed for QA to check
    const lastChecked = db
      .prepare("SELECT head_sha FROM runs WHERE ticket_id = ? AND role = 'qa' AND status = 'completed' ORDER BY updated_at DESC LIMIT 1")
      .get(ticket.id) as { head_sha: string | null } | undefined;
    if (lastChecked?.head_sha === head) return; // QA already checked exactly this commit
    try {
      const qaRun = startRun(ticket.id, { role: 'qa' });
      log(runId, { kind: 'info', text: `Queued QA to double-check ${run.branch} @ ${head.slice(0, 8)}.` });
      log(qaRun.id, { kind: 'info', text: `Started automatically after the Dev run finished ${run.branch}.` });
    } catch (err) {
      log(runId, { kind: 'info', text: `QA not queued: ${(err as Error).message}` });
    }
    return;
  }

  if (run.role === 'qa') {
    const report = run.qaReport;
    if (!report) {
      log(runId, { kind: 'error', text: "QA didn't end with a qa-report verdict. Read its summary and decide, or resume it and ask for the verdict." });
      return;
    }
    if (report.verdict === 'pass') {
      bumpQaRounds(ticket.id, true);
      log(runId, { kind: 'info', text: `QA passed${report.issues.length ? ` with ${report.issues.length} minor note(s)` : ''}. Ticket marked Done on the dashboard.` });
      return;
    }
    const rounds = bumpQaRounds(ticket.id, false);
    if (rounds >= qa.maxRounds) {
      log(runId, { kind: 'error', text: `QA failed ${rounds} round(s) in a row — not sending it back to Dev again. Over to you.` });
      return;
    }
    const message = devFixMessage(report, rounds, qa.maxRounds, run.branch);
    const dev = latestDevRun(ticket.id);
    if (dev && !active.has(dev.id) && dev.status !== 'queued') {
      sendMessage(dev.id, message);
      log(runId, { kind: 'info', text: `QA failed (${report.issues.length} issue(s)). Sent the findings back to the Dev queue (round ${rounds} of ${qa.maxRounds}).` });
    } else {
      const devRun = startRun(ticket.id, { role: 'dev', message });
      log(runId, { kind: 'info', text: `QA failed (${report.issues.length} issue(s)). Queued a Dev run with the findings (round ${rounds} of ${qa.maxRounds}).` });
      log(devRun.id, { kind: 'info', text: 'Started automatically with QA findings.' });
    }
  }
}

export function respondToRequest(requestId: string, body: { decision?: 'approve' | 'deny'; note?: string; answers?: Record<string, string> }) {
  const request = getRequest(requestId);
  if (request.status !== 'pending') throw new HttpError(409, 'This request was already handled');
  const entry = active.get(request.runId);
  const resolve = entry?.pending.get(requestId);
  if (!entry || !resolve) {
    resolveRequest(requestId, 'expired');
    throw new HttpError(410, 'The run is no longer waiting for this — resume it to continue');
  }
  entry.pending.delete(requestId);

  if (request.kind === 'question') {
    if (!body.answers || !Object.keys(body.answers).length) throw new HttpError(400, 'Answer the question first');
    resolveRequest(requestId, 'answered', { answers: body.answers, note: body.note });
    log(request.runId, { kind: 'user', text: `Answered: ${Object.values(body.answers).join(', ')}${body.note ? ` — ${body.note}` : ''}` });
    resolve({ behavior: 'allow', updatedInput: { ...request.input, answers: body.answers } });
  } else if (body.decision === 'approve') {
    resolveRequest(requestId, 'approved', { note: body.note });
    log(request.runId, { kind: 'guard', text: `Approved: ${request.reason}` });
    resolve({ behavior: 'allow', updatedInput: request.input });
    // An approved plan leaves plan mode: carry on implementing in Auto.
    if (request.toolName === 'ExitPlanMode') void setRunMode(request.runId, 'auto').catch(() => {});
  } else {
    resolveRequest(requestId, 'denied', { note: body.note });
    log(request.runId, { kind: 'guard', text: `Denied: ${request.reason}${body.note ? ` — ${body.note}` : ''}` });
    resolve({
      behavior: 'deny',
      message:
        request.toolName === 'ExitPlanMode'
          ? `The developer wants changes to the plan before you start.${body.note ? ` Their note: ${body.note}` : ''} Revise the plan and present it again.`
          : `The developer declined this.${body.note ? ` Their note: ${body.note}` : ''} Continue without it.`,
    });
  }
  if (!entry.pending.size) updateRun(request.runId, { status: 'running' });
  return getRequest(requestId);
}

/** Adds context to a live run, or resumes a finished one with the message. */
export function sendMessage(runId: string, text: string): Run {
  if (!text.trim()) throw new HttpError(400, 'Message is empty');
  const run = getRun(runId);
  const entry = active.get(runId);
  log(runId, { kind: 'user', text });
  if (entry) {
    entry.input.push(text, 'now');
    return run;
  }
  if (run.status === 'queued') throw new HttpError(409, 'The run has not started yet');
  queuedMessages.set(runId, text);
  updateRun(runId, { status: 'queued' });
  processQueue();
  return getRun(runId);
}

export function resumeRun(runId: string): Run {
  const run = getRun(runId);
  if (active.has(runId) || run.status === 'queued') throw new HttpError(409, 'Run is already active or queued');
  queuedMessages.set(runId, undefined);
  updateRun(runId, { status: 'queued' });
  processQueue();
  return getRun(runId);
}

export async function stopRun(runId: string): Promise<Run> {
  const run = getRun(runId);
  const entry = active.get(runId);
  if (!entry) {
    if (run.status === 'queued') return updateRun(runId, { status: 'stopped' });
    throw new HttpError(409, 'Run is not active');
  }
  entry.stopped = true;
  log(runId, { kind: 'info', text: 'Stopped by you' });
  try {
    await entry.query?.interrupt();
  } catch {
    // already finishing
  }
  entry.input.close();
  entry.abort.abort();
  return getRun(runId);
}

/** On shutdown: mark live runs interrupted so they can be resumed after a restart. */
export function abortAll() {
  shuttingDown = true;
  for (const entry of active.values()) {
    entry.abort.abort();
    try {
      updateRun(entry.runId, { status: 'interrupted', error: 'The runner stopped while this run was active. Resume it to continue.' });
    } catch {
      // database may already be closing
    }
  }
}

/** Changes a run's agent mode — applied immediately when the run is live, otherwise from its next launch. */
export async function setRunMode(runId: string, mode: unknown): Promise<Run> {
  if (!isRunMode(mode)) throw new HttpError(400, 'Unknown agent mode');
  const run = getRun(runId);
  if (!roleDefinition(run.role).canEdit && mode !== 'auto') throw new HttpError(400, 'Review roles are read-only and always run in Auto');
  const entry = active.get(runId);
  if (entry) {
    entry.mode = mode;
    await entry.query?.setPermissionMode(SDK_MODE[mode]).catch(() => {});
  }
  log(runId, { kind: 'info', text: `Mode switched to ${RUN_MODE_LABEL[mode]}` });
  return updateRun(runId, { mode });
}

/** Switches the model a run uses — immediately when it's live, otherwise from its next launch. */
export async function setRunModel(runId: string, model: unknown): Promise<Run> {
  if (typeof model !== 'string' || !model.trim()) throw new HttpError(400, 'Choose a model');
  const run = getRun(runId);
  const usable = await usableModel(run.agencyId, model.trim());
  if (!usable.model) throw new HttpError(400, usable.note ?? 'Model not available');
  const entry = active.get(runId);
  if (entry) await entry.query?.setModel(usable.model).catch(() => {});
  log(runId, { kind: 'info', text: `Model switched to ${usable.model}` });
  return updateRun(runId, { model: usable.model });
}
