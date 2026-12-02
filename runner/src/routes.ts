import type { IdentityRule, IntegrationKind, RunMode, RunnerHealth } from '../../shared/runner';
import { defaultRunMode, setDefaultRunMode } from './modes';
import { createTeamAgent, deleteTeamAgent, listTeam, type TeamAgentInput, updateTeamAgent } from './team';
import { identityRules, resolveIdentity, setIdentityRules } from './identity';
import {
  type AgencyInput,
  clearIntegration,
  createAgency,
  deleteAgency,
  getAgency,
  integrationSettings,
  integrationStates,
  listAgencies,
  saveIntegration,
  testIntegration,
  unassignedProfiles,
  updateAgency,
  withProfile,
} from './agencies';
import { DATA_DIR, DB_PATH, VERSION } from './config';
import { emit, recentEvents, subscribe } from './events';
import { createRouter, HttpError, readJson } from './http';
import { checkMcp } from './mcp';
import { profileEnv } from './paths';
import { readProfile } from './profiles';
import {
  createProject,
  deleteProject,
  detectProject,
  getProject,
  listProjectsWithDetection,
  type ProjectInput,
  projectSuggestions,
  updateProject,
} from './projects';
import { readRules, rulesTemplate, writeRules } from './rules';
import { deleteSecret, listSecrets, SECRET_NAME, setSecret } from './secrets';
import {
  createManualTicket,
  deleteTicket,
  getTicket,
  listTickets,
  type ManualTicketInput,
  type TicketUpdate,
  updateTicket,
} from './tickets/store';
import { syncAgency, syncAll, syncStates } from './tickets/sync';
import { respondToRequest, restoreFolder, resumeRun, sendMessage, setRunMode, setRunModel, startRun, stopRun } from './runs/manager';
import { modelsFor, refreshModels } from './models';
import { getRun, listRequests, listRuns, updateRun } from './runs/store';
import { worktreeDiff } from './runs/worktree';
import { gitProblem, tools } from './tools';

const startedAt = new Date();

export const router = createRouter();

router.get('/health', (): RunnerHealth => ({
  ok: true,
  version: VERSION,
  startedAt: startedAt.toISOString(),
  uptimeSec: Math.round((Date.now() - startedAt.getTime()) / 1000),
  dataDir: DATA_DIR,
  dbPath: DB_PATH,
  tools: tools(),
  gitProblem: gitProblem(),
}));

// --- Events ---------------------------------------------------------------

router.get('/events', (_req, _res, _params, url) => {
  const limit = Math.min(Number(url.searchParams.get('limit') ?? 50), 500);
  return recentEvents(limit, url.searchParams.get('runId') ?? undefined);
});

router.get('/events/stream', (req, res, _params, url) => {
  const lastId = Number(req.headers['last-event-id'] ?? url.searchParams.get('lastEventId') ?? 0);
  subscribe(res, lastId || undefined);
});

router.post('/events/ping', () => emit('runner.ping', { message: 'pong' }));

// --- Secrets (values go in, never come out) --------------------------------

router.get('/secrets', () => listSecrets());

router.put('/secrets/:name', async (req, _res, { name }) => {
  if (!SECRET_NAME.test(name)) throw new HttpError(400, 'Invalid secret name');
  const { value, label } = await readJson<{ value?: string; label?: string }>(req);
  if (!value) throw new HttpError(400, 'Missing value');
  await setSecret(name, value, label ?? '');
  emit('secret.saved', { name });
  return { ok: true };
});

router.delete('/secrets/:name', async (_req, _res, { name }) => {
  if (!SECRET_NAME.test(name)) throw new HttpError(400, 'Invalid secret name');
  await deleteSecret(name);
  emit('secret.deleted', { name });
  return { ok: true };
});

// --- Team --------------------------------------------------------------------

router.get('/team', (_req, _res, _params, url) => listTeam(url.searchParams.get('agencyId') ?? undefined));

router.post('/team', async (req) => createTeamAgent(await readJson<TeamAgentInput>(req)));

router.put('/team/:id', async (req, _res, { id }) => updateTeamAgent(id, await readJson<TeamAgentInput>(req)));

router.delete('/team/:id', (_req, _res, { id }) => {
  deleteTeamAgent(id);
  return { ok: true };
});

// --- Agent mode default ------------------------------------------------------

router.get('/settings/run-mode', () => ({ mode: defaultRunMode() }));

router.put('/settings/run-mode', async (req) => {
  const { mode } = await readJson<{ mode?: string }>(req);
  const saved = setDefaultRunMode(mode);
  emit('ticket.saved', { defaultRunMode: saved }); // tickets on "global default" show the new effective mode
  return { mode: saved };
});

// --- Commit identity rules ---------------------------------------------------

router.get('/settings/identity-rules', () => identityRules());

router.put('/settings/identity-rules', async (req) => {
  const { rules } = await readJson<{ rules?: IdentityRule[] }>(req);
  const saved = setIdentityRules(rules ?? []);
  emit('project.saved', { identityRules: true }); // project identities may have changed
  return saved;
});

// --- Agencies & profiles -----------------------------------------------------

router.get('/agencies', () => listAgencies().map(withProfile));

router.get('/agencies/unassigned-profiles', () => unassignedProfiles());

router.post('/agencies', async (req) => {
  const result = createAgency(await readJson<AgencyInput>(req));
  const { profileDir } = result.agency;
  return {
    ...result,
    // A brand-new profile has no Claude login yet; this is the command to run once in a terminal.
    loginCommand: readProfile(profileDir).account.email ? null : `CLAUDE_CONFIG_DIR=${profileDir} claude`,
  };
});

router.get('/agencies/:id', (_req, _res, { id }) => ({
  ...withProfile(getAgency(id)),
  integrationSettings: integrationSettings(id),
}));

router.put('/agencies/:id', async (req, _res, { id }) => {
  const before = getAgency(id).ticketSource;
  const agency = updateAgency(id, await readJson<AgencyInput>(req));
  if (agency.ticketSource !== before) void syncAgency(id);
  return agency;
});

router.delete('/agencies/:id', async (_req, _res, { id }) => {
  await deleteAgency(id);
  return { ok: true };
});

router.post('/agencies/:id/mcp-check', async (_req, _res, { id }) => {
  const { profileDir } = getAgency(id);
  return checkMcp(profileDir, profileEnv(profileDir));
});

router.get('/agencies/:id/rules', (_req, _res, { id }) => readRules(getAgency(id).profileDir));

router.get('/agencies/:id/rules/template', (_req, _res, { id }) => ({ raw: rulesTemplate(getAgency(id)) }));

router.put('/agencies/:id/rules', async (req, _res, { id }) => {
  const { raw } = await readJson<{ raw?: string }>(req);
  if (!raw?.trim()) throw new HttpError(400, 'Rules file is empty');
  try {
    const state = writeRules(getAgency(id).profileDir, raw);
    emit('agency.rules_saved', { id });
    void syncAgency(id); // pick_statuses may have changed
    return state;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, (err as Error).message);
  }
});

router.put('/agencies/:id/integrations/:kind', async (req, _res, { id, kind }) => {
  const { values } = await readJson<{ values?: Record<string, string> }>(req);
  await saveIntegration(id, kind as IntegrationKind, values ?? {});
  // New ticket credentials: pull tickets now instead of waiting for the next 5-minute sync.
  if (getAgency(id).ticketSource === kind) void syncAgency(id);
  return { states: integrationStates(id), settings: integrationSettings(id) };
});

router.delete('/agencies/:id/integrations/:kind', async (_req, _res, { id, kind }) => {
  await clearIntegration(id, kind as IntegrationKind);
  return { states: integrationStates(id), settings: integrationSettings(id) };
});

router.post('/agencies/:id/integrations/:kind/test', (_req, _res, { id, kind }) =>
  testIntegration(id, kind as IntegrationKind)
);

// --- Projects ----------------------------------------------------------------

router.get('/projects', (_req, _res, _params, url) => listProjectsWithDetection(url.searchParams.get('agencyId') ?? undefined));

router.get('/projects/suggestions', () => projectSuggestions());

router.post('/projects', async (req) => createProject(await readJson<ProjectInput>(req)));

router.get('/projects/:id', async (_req, _res, { id }) => {
  const project = getProject(id);
  return { ...project, detection: await detectProject(project.repoPath), identity: resolveIdentity(getAgency(project.agencyId), project) };
});

router.put('/projects/:id', async (req, _res, { id }) => updateProject(id, await readJson<ProjectInput>(req)));

router.delete('/projects/:id', (_req, _res, { id }) => {
  deleteProject(id);
  return { ok: true };
});

// --- Tickets -----------------------------------------------------------------

router.get('/tickets', (_req, _res, _params, url) =>
  listTickets({
    agencyId: url.searchParams.get('agencyId') ?? undefined,
    includeInactive: url.searchParams.get('inactive') === '1',
  })
);

router.get('/tickets/sync', () => syncStates());

router.post('/tickets/sync', async (_req, _res, _params, url) => {
  const agencyId = url.searchParams.get('agencyId');
  if (agencyId) return [await syncAgency(agencyId)];
  await syncAll();
  return syncStates();
});

router.post('/tickets', async (req) => createManualTicket(await readJson<ManualTicketInput>(req)));

router.get('/tickets/:id', (_req, _res, { id }) => getTicket(id));

router.put('/tickets/:id', async (req, _res, { id }) => updateTicket(id, await readJson<TicketUpdate>(req)));

router.delete('/tickets/:id', (_req, _res, { id }) => {
  deleteTicket(id);
  return { ok: true };
});

// --- Runs --------------------------------------------------------------------

router.post('/tickets/:id/runs', async (req, _res, { id }) => {
  const body = await readJson<{ role?: string; message?: string; mode?: RunMode }>(req);
  return startRun(id, body);
});

router.post('/runs/:id/model', async (req, _res, { id }) => {
  const { model } = await readJson<{ model?: string }>(req);
  return setRunModel(id, model);
});

router.get('/agencies/:id/models', (_req, _res, { id }) => modelsFor(id));
router.post('/agencies/:id/models/refresh', (_req, _res, { id }) => refreshModels(id));

router.post('/runs/:id/mode', async (req, _res, { id }) => {
  const { mode } = await readJson<{ mode?: string }>(req);
  return setRunMode(id, mode);
});

router.get('/runs', (_req, _res, _params, url) =>
  listRuns({
    ticketId: url.searchParams.get('ticketId') ?? undefined,
    active: url.searchParams.get('active') === '1',
    limit: Math.min(Number(url.searchParams.get('limit')) || 100, 500),
  })
);

router.get('/runs/:id', (_req, _res, { id }) => ({ ...getRun(id), ticket: getTicket(getRun(id).ticketId), requests: listRequests(id) }));

router.get('/runs/:id/diff', async (_req, _res, { id }) => {
  const run = getRun(id);
  if (!run.worktree || !run.baseBranch) return { commits: [], files: [], uncommitted: [] };
  return worktreeDiff(run.worktree, run.baseBranch, run.branch ?? undefined);
});

router.post('/runs/:id/message', async (req, _res, { id }) => {
  const { text } = await readJson<{ text?: string }>(req);
  return sendMessage(id, text ?? '');
});

router.post('/runs/:id/stop', (_req, _res, { id }) => stopRun(id));

router.post('/runs/:id/resume', (_req, _res, { id }) => resumeRun(id));

router.post('/runs/:id/restore-folder', async (_req, _res, { id }) => {
  const run = getRun(id);
  // A manual retry after a failed restore (e.g. stash conflict you've since resolved).
  if (run.workspace?.restoreError) updateRun(id, { workspace: { ...run.workspace, restoreError: null } });
  return restoreFolder(id);
});

router.post('/runs/:id/requests/:requestId', async (req, _res, { requestId }) =>
  respondToRequest(requestId, await readJson<{ decision?: 'approve' | 'deny'; note?: string; answers?: Record<string, string> }>(req))
);
