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
  | 'mcp.needs_reconnect';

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
  brief: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectWithDetection extends Project {
  detection: ProjectDetection;
}

export interface ProjectSuggestion {
  repoPath: string;
  name: string;
  suggestedAgencyId: string | null;
  seenInProfiles: string[];
  detection: ProjectDetection;
}
