// Types shared between the runner (runner/) and the Next.js UI (src/).
// Keep this file dependency-free so both sides can import it.

export const RUNNER_PORT = 3001;

export interface ToolStatus {
  name: string;
  found: boolean;
  version?: string;
  path?: string;
}

export interface RunnerHealth {
  ok: true;
  version: string;
  startedAt: string;
  uptimeSec: number;
  dataDir: string;
  dbPath: string;
  tools: ToolStatus[];
  /** Set when git is misconfigured in a way that breaks agent commits. */
  gitProblem: string | null;
}

export type RunnerEventType =
  | 'runner.started'
  | 'runner.ping'
  | 'secret.saved'
  | 'secret.deleted'
  | 'agency.saved'
  | 'agency.deleted'
  | 'agency.rules_saved'
  | 'project.saved'
  | 'project.deleted'
  | 'mcp.checked'
  | 'mcp.needs_reconnect'
  | 'tickets.synced'
  | 'tickets.sync_failed'
  | 'ticket.saved'
  | 'ticket.deleted'
  | 'run.status'
  | 'run.log'
  | 'run.request'
  | 'run.request_resolved'
  | 'team.saved';

export interface RunnerEvent<P = Record<string, unknown>> {
  id: number;
  ts: string;
  type: RunnerEventType;
  runId: string | null;
  payload: P;
}

export interface SecretInfo {
  name: string;
  label: string;
  updatedAt: string;
}

// --- Profiles & agencies (Phase 1) -------------------------------------------

export type SkillSource = 'skill' | 'command' | 'plugin' | 'synced';

export interface SkillInfo {
  name: string;
  description: string;
  source: SkillSource;
  /** Resolved path (symlinks followed) so you can see where a skill really lives. */
  path?: string;
}

export type McpState = 'connected' | 'needs_auth' | 'failed' | 'unknown';

export interface McpServerStatus {
  name: string;
  target: string;
  state: McpState;
  /** claude.ai connector (account-level, connect via claude.ai) vs local/plugin server. */
  kind: 'connector' | 'local' | 'plugin';
  /** Was connected before but now needs auth: this is what deserves a notification. */
  needsReconnect: boolean;
  checkedAt: string;
}

export interface ProfileInfo {
  configDir: string;
  exists: boolean;
  isDefault: boolean;
  account: { email: string | null; organization: string | null };
  /** Repos this profile has opened, from its Claude history. */
  knownProjects: string[];
  skills: SkillInfo[];
  everConnected: string[];
  mcp: McpServerStatus[];
  mcpCheckedAt: string | null;
  hasRulesFile: boolean;
}

export type TicketSource = 'clickup' | 'jira' | 'none';

export interface Agency {
  id: string;
  name: string;
  color: string;
  profileDir: string;
  ticketSource: TicketSource;
  /** Commit identity for this agency's agents. */
  gitName: string;
  gitEmail: string;
  createdAt: string;
  updatedAt: string;
}

export interface AgencyWithProfile extends Agency {
  profile: ProfileInfo;
  rules: AgencyRulesState;
  integrations: IntegrationState[];
  projectCount: number;
}

export interface AgencyRules {
  agency?: string;
  tickets?: {
    source?: TicketSource;
    assignee?: string;
    pick_statuses?: string[];
    ticket_id_pattern?: string;
  };
  status_transitions?: Record<string, string>;
  roles?: string[];
  concurrency?: number;
  plan_review?: boolean;
  branching?: { base?: string; format?: string };
  qa?: {
    /** Queue a QA run automatically when a Dev run finishes with new commits (default true when "qa" is an enabled role). */
    auto?: boolean;
    /** Failed QA rounds before it stops sending work back to Dev and flags you (default 2). */
    max_rounds?: number;
  };
}

export interface AgencyRulesState {
  path: string;
  exists: boolean;
  raw: string;
  rules: AgencyRules | null;
  error: string | null;
}

export type IntegrationKind = 'clickup' | 'jira' | 'slack';

export interface IntegrationField {
  key: string;
  label: string;
  secret: boolean;
  placeholder?: string;
}

export interface IntegrationState {
  kind: IntegrationKind;
  fields: { key: string; label: string; secret: boolean; placeholder?: string; set: boolean }[];
  configured: boolean;
}

export interface IntegrationTestResult {
  ok: boolean;
  message: string;
}

// --- Projects ------------------------------------------------------------------

export type ProjectType = 'theme' | 'app' | 'extension' | 'other';
export type WorkspaceMode = 'worktree' | 'main';
export type ProjectKind = 'build' | 'retainer' | 'adhoc';

export interface ProjectDetection {
  exists: boolean;
  isGitRepo: boolean;
  type: ProjectType;
  defaultBranch: string | null;
  currentBranch: string | null;
  remoteUrl: string | null;
  hasClaudeMd: boolean;
  /** Which of the theme-catalogs / theme-approach docs exist in .claude/docs. */
  catalogs: string[];
  dirty: boolean;
}

export interface Project {
  id: string;
  agencyId: string;
  name: string;
  repoPath: string;
  type: ProjectType;
  kind: ProjectKind;
  storeHandle: string;
  defaultBranch: string;
  /** Name of a Keychain secret holding the Theme Access password, if the store needs one. */
  themePasswordSecret: string;
  /** "main" = agents work directly in repoPath, stashing your unrelated changes and restoring them afterwards. */
  workspaceMode: WorkspaceMode;
  /** Main-folder mode: untracked/changed files to leave in place instead of stashing. */
  keepFiles: string[];
  /** Paths symlinked from repoPath into QA worktrees (node_modules, ignored config) so QA needs no setup. */
  shareFiles: string[];
  /** Optional commit identity override for this repo (blank = use folder rule / agency). */
  gitName: string;
  gitEmail: string;
  brief: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectWithDetection extends Project {
  detection: ProjectDetection;
  /** Who agent commits in this repo are attributed to, and why. */
  identity: ResolvedIdentity | null;
}

export interface GitIdentity {
  name: string;
  email: string;
}

export interface ResolvedIdentity extends GitIdentity {
  source: 'project' | 'folder' | 'agency';
  /** Folder rule that matched, when source is "folder". */
  folder?: string;
}

/** Repos under `folder` (e.g. ~/Chaptr) commit as this identity, whatever agency they're under. */
export interface IdentityRule extends GitIdentity {
  folder: string;
}

export interface ProjectSuggestion {
  repoPath: string;
  name: string;
  suggestedAgencyId: string | null;
  seenInProfiles: string[];
  detection: ProjectDetection;
}

// --- Tickets (Phase 2) -----------------------------------------------------------

export type TicketOrigin = 'clickup' | 'jira' | 'manual';
export type StatusCategory = 'todo' | 'in_progress' | 'review' | 'done';

/** Where a ticket sits on the dashboard board. "running" = an agent is working on it right now. */
export type BoardColumn = 'todo' | 'running' | 'in_progress' | 'review' | 'done';

/** Why it's in that column, in priority order: live agent run > your override > finished Dev run > ClickUp/Jira status. */
export type BoardReason = 'agent_running' | 'override' | 'agent_done' | 'awaiting_qa' | 'qa_passed' | 'qa_failed' | 'source';
export type TicketPriority = 'urgent' | 'high' | 'normal' | 'low' | 'none';
export type AttentionReason = 'no_project' | 'no_figma' | 'thin_brief' | 'waiting_on_you' | 'run_failed' | 'qa_failed';

export const ATTENTION_LABELS: Record<AttentionReason, string> = {
  no_project: 'Not linked to a project',
  no_figma: 'No Figma link found',
  thin_brief: 'Brief looks too thin',
  waiting_on_you: 'Agent is waiting for you',
  run_failed: 'Agent run failed or was interrupted',
  qa_failed: 'QA still failing — needs you',
};

export interface Ticket {
  id: string;
  agencyId: string;
  source: TicketOrigin;
  externalId: string;
  key: string;
  title: string;
  description: string;
  status: string;
  statusCategory: StatusCategory;
  priority: TicketPriority;
  issueType: string;
  assignees: string[];
  tags: string[];
  container: string;
  url: string;
  dueAt: string | null;
  figmaLinks: string[];
  sourceUpdatedAt: string | null;
  active: boolean;
  syncedAt: string | null;
  // Local fields — yours, never overwritten by a sync.
  projectId: string | null;
  projectSource: 'none' | 'auto' | 'manual';
  role: string;
  brief: string;
  planReview: boolean;
  attention: AttentionReason[];
  /** Latest agent run on this ticket, if any. */
  run: RunSummary | null;
  /** Your dashboard-only status; null = automatic. Never written to ClickUp/Jira. */
  localStatus: StatusCategory | null;
  board: BoardColumn;
  boardReason: BoardReason;
  /** Failed QA rounds in a row (reset when QA passes). */
  qaRounds: number;
  /** Mode set on this ticket; null = use the global default. */
  runMode: RunMode | null;
  /** Mode the next Dev run will use, and where it comes from. */
  effectiveMode: RunMode;
  modeSource: 'ticket' | 'global';
  /** Model override for this ticket; null = agent / role default. */
  model: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TicketSyncState {
  agencyId: string;
  source: TicketSource;
  lastSyncedAt: string | null;
  lastError: string | null;
  fetched: number;
  matched: number;
  syncing: boolean;
}

// --- Team (named agents) ----------------------------------------------------------------

export interface TeamAgent {
  id: string;
  agencyId: string;
  name: string;
  role: string;
  avatar: string;
  color: string;
  /** Extra instructions this agent always follows (style, focus, quirks). */
  instructions: string;
  /** Claude model for this agent; '' = role default (Dev → Opus, QA → Sonnet). */
  model: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AgentRef {
  id: string;
  name: string;
  role: string;
  avatar: string;
  color: string;
}

export const ROLE_LABELS: Record<string, string> = {
  dev: 'Developer',
  qa: 'QA',
  coo: 'Operations',
  client: 'Client manager',
  growth: 'Growth',
};

// --- Models ------------------------------------------------------------------------------

/** A model the agency's Claude Code offers (same list as `/model` in the terminal for that account). */
export interface AvailableModel {
  /** What gets passed to --model: an alias like "opus" / "sonnet" or a full id. */
  value: string;
  displayName: string;
  description: string;
  /** The concrete model the value currently points to, e.g. claude-opus-5-5. */
  resolvedModel?: string;
}

export interface AgencyModels {
  agencyId: string;
  models: AvailableModel[];
  checkedAt: string | null;
  error: string | null;
}

/** Default model per role when neither the ticket nor the agent sets one. */
export const ROLE_DEFAULT_MODEL: Record<string, string> = { dev: 'opus', qa: 'sonnet' };
/** Readable name for a model value, using the agency's list when available. */
export const modelLabel = (value: string, models?: AvailableModel[]) => models?.find((m) => m.value === value)?.displayName ?? value;
export const FALLBACK_MODEL = 'sonnet';

export interface ResolvedModel {
  model: string;
  source: 'ticket' | 'agent' | 'role';
}

/** Ticket override > agent setting > role default (Dev → Opus, QA and other roles → Sonnet). */
export function resolveModel(role: string, agentModel: string | null | undefined, ticketModel: string | null | undefined): ResolvedModel {
  if (ticketModel) return { model: ticketModel, source: 'ticket' };
  if (agentModel) return { model: agentModel, source: 'agent' };
  return { model: ROLE_DEFAULT_MODEL[role] ?? FALLBACK_MODEL, source: 'role' };
}

// --- Agent modes ---------------------------------------------------------------------

export type RunMode = 'auto' | 'accept_edits' | 'manual' | 'plan' | 'chat';

export const RUN_MODES: { id: RunMode; label: string; description: string }[] = [
  { id: 'auto', label: 'Auto', description: 'Works without asking. Only guarded actions (push, publish, client posts) need you.' },
  { id: 'accept_edits', label: 'Accept edits', description: 'Edits files freely; asks before running any command.' },
  { id: 'manual', label: 'Manual', description: 'Asks before every file edit, command and tool action.' },
  { id: 'plan', label: 'Plan', description: 'Read-only until you approve its plan, then continues in Auto.' },
  { id: 'chat', label: 'Chat', description: 'Discussion only: reads and answers, never changes files.' },
];

export const RUN_MODE_LABEL = Object.fromEntries(RUN_MODES.map((m) => [m.id, m.label])) as Record<RunMode, string>;

// --- Runs (Phase 3) ----------------------------------------------------------------

export type RunStatus = 'queued' | 'starting' | 'running' | 'waiting' | 'completed' | 'failed' | 'stopped' | 'interrupted';

export const ACTIVE_RUN_STATUSES: RunStatus[] = ['queued', 'starting', 'running', 'waiting'];

export type QaVerdict = 'pass' | 'fail' | 'unclear';

export interface QaIssue {
  title: string;
  details: string;
  file?: string;
  severity: 'high' | 'medium' | 'low';
}

export interface QaReport {
  verdict: QaVerdict;
  summary: string;
  issues: QaIssue[];
}

export interface RunSummary {
  id: string;
  role: string;
  status: RunStatus;
  /** QA runs only. */
  verdict: QaVerdict | null;
  /** Team member who picked the run up (null until it starts). */
  agent: AgentRef | null;
  updatedAt: string;
}

export interface Run extends RunSummary {
  ticketId: string;
  agencyId: string;
  projectId: string | null;
  sessionId: string | null;
  worktree: string | null;
  branch: string | null;
  baseBranch: string | null;
  summary: string;
  error: string | null;
  costUsd: number;
  numTurns: number;
  inputTokens: number;
  outputTokens: number;
  apiMs: number;
  /** Wall-clock ms spent working / waiting on you, from run_segments. */
  workingMs: number;
  waitingMs: number;
  pendingRequests: number;
  /** Set for main-folder runs. */
  workspace: MainFolderState | null;
  qaReport: QaReport | null;
  headSha: string | null;
  /** Agent mode for this run (review roles always run read-only in auto). */
  mode: RunMode | null;
  /** Claude model the run uses. */
  model: string | null;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
}

/** Main-folder mode bookkeeping for a run: what to restore when it ends. */
export interface MainFolderState {
  mode: 'main';
  repoPath: string;
  /** Branch (or commit, if detached) your folder was on before the run. */
  originalRef: string;
  originalIsBranch: boolean;
  /** Message of the stash holding your uncommitted changes, or null if there were none. */
  userStash: string | null;
  keepFiles: string[];
  /** Ticket branch the agent worked on. */
  branch: string;
  restored: boolean;
  restoreError: string | null;
}

export interface RunWithTicket extends Run {
  ticket: { key: string; title: string; url: string };
}

export type RunLogKind = 'text' | 'tool' | 'tool_result' | 'user' | 'info' | 'error' | 'guard';

export interface RunLogPayload {
  kind: RunLogKind;
  text: string;
  tool?: string;
  isError?: boolean;
}

export interface RunRequest {
  id: string;
  runId: string;
  kind: 'approval' | 'question';
  toolName: string;
  input: Record<string, unknown>;
  reason: string;
  status: 'pending' | 'approved' | 'denied' | 'answered' | 'expired' | 'auto';
  response: Record<string, unknown> | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface RunDiff {
  commits: { sha: string; subject: string }[];
  files: { path: string; added: number; removed: number }[];
  uncommitted: string[];
}
