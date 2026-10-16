import { execFile } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { basename, isAbsolute, join, relative } from 'node:path';
import { promisify } from 'node:util';
import type {
  Project,
  ProjectDetection,
  ProjectKind,
  ProjectSuggestion,
  ProjectType,
  ProjectWithDetection,
  WorkspaceMode,
} from '../../shared/runner';
import { getAgency, listAgencies } from './agencies';
import { db } from './db';
import { emit } from './events';
import { HttpError } from './http';
import { resolveIdentity, validateIdentity } from './identity';
import { expandHome, HOME } from './paths';
import { readProfile } from './profiles';

const run = promisify(execFile);

interface ProjectRow {
  id: string;
  agency_id: string;
  name: string;
  repo_path: string;
  type: ProjectType;
  kind: ProjectKind;
  store_handle: string;
  default_branch: string;
  theme_password_secret: string;
  workspace_mode: WorkspaceMode;
  keep_files: string;
  share_files: string;
  git_name: string;
  git_email: string;
  brief: string;
  created_at: string;
  updated_at: string;
}

const toProject = (r: ProjectRow): Project => ({
  id: r.id,
  agencyId: r.agency_id,
  name: r.name,
  repoPath: r.repo_path,
  type: r.type,
  kind: r.kind,
  storeHandle: r.store_handle,
  defaultBranch: r.default_branch,
  themePasswordSecret: r.theme_password_secret,
  workspaceMode: r.workspace_mode,
  keepFiles: parseKeepFiles(r.keep_files),
  shareFiles: parseKeepFiles(r.share_files),
  gitName: r.git_name,
  gitEmail: r.git_email,
  brief: r.brief,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const MODES: WorkspaceMode[] = ['worktree', 'main'];

/** Keep-files are stored one per line; accept commas too. Paths are repo-relative. */
export function parseKeepFiles(raw: string): string[] {
  return raw
    .split(/[\n,]/)
    .map((f) => f.trim().replace(/^\.\//, ''))
    .filter((f) => f && !f.startsWith('/') && !f.includes('..'));
}

const serializeKeepFiles = (v: string[] | string) => parseKeepFiles(Array.isArray(v) ? v.join('\n') : v).join('\n');

const TYPES: ProjectType[] = ['theme', 'app', 'extension', 'other'];
const KINDS: ProjectKind[] = ['build', 'retainer', 'adhoc'];
// Catalog files written by the theme-catalogs / theme-approach skills.
const CATALOGS = ['sections', 'snippets', 'css', 'settings', 'js'];

async function git(cwd: string, args: string[]): Promise<string | null> {
  try {
    const { stdout } = await run('git', ['-C', cwd, ...args], { timeout: 10_000 });
    return stdout.trim();
  } catch {
    return null;
  }
}

function has(dir: string, ...parts: string[]) {
  return existsSync(join(dir, ...parts));
}

function detectType(dir: string): ProjectType {
  let entries: string[] = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return 'other';
  }
  if (entries.some((e) => /^shopify\.app(\..+)?\.toml$/.test(e))) return 'app';
  // Plain themes have layout/ at the root; build-based ones (webpack/vite) keep it under src/ or dist/.
  const themeLayouts = ['layout', 'src/layout', 'dist/layout', 'theme/layout', 'src/components/layout'];
  if (entries.includes('shopify.theme.toml') || themeLayouts.some((p) => has(dir, p, 'theme.liquid'))) return 'theme';
  if (has(dir, 'extensions')) return 'extension';
  return 'other';
}

export async function detectProject(repoPath: string): Promise<ProjectDetection> {
  const exists = existsSync(repoPath);
  const empty: ProjectDetection = {
    exists,
    isGitRepo: false,
    type: 'other',
    defaultBranch: null,
    currentBranch: null,
    remoteUrl: null,
    hasClaudeMd: false,
    catalogs: [],
    dirty: false,
  };
  if (!exists) return empty;

  const isGitRepo = (await git(repoPath, ['rev-parse', '--is-inside-work-tree'])) === 'true';
  const type = detectType(repoPath);
  const hasClaudeMd = has(repoPath, 'CLAUDE.md');
  const catalogs = CATALOGS.filter((c) => has(repoPath, '.claude', 'docs', `${c}.md`));
  if (!isGitRepo) return { ...empty, type, hasClaudeMd, catalogs };

  const [originHead, currentBranch, remoteUrl, status] = await Promise.all([
    git(repoPath, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']),
    git(repoPath, ['branch', '--show-current']),
    git(repoPath, ['remote', 'get-url', 'origin']),
    git(repoPath, ['status', '--porcelain', '--untracked-files=no']),
  ]);

  let defaultBranch = originHead?.replace(/^origin\//, '') || null;
  if (!defaultBranch) {
    for (const candidate of ['main', 'master']) {
      if (await git(repoPath, ['rev-parse', '--verify', '--quiet', `refs/heads/${candidate}`])) {
        defaultBranch = candidate;
        break;
      }
    }
  }

  return {
    exists,
    isGitRepo,
    type,
    defaultBranch,
    currentBranch: currentBranch || null,
    remoteUrl,
    hasClaudeMd,
    catalogs,
    dirty: Boolean(status),
  };
}

export function listProjects(agencyId?: string): Project[] {
  const rows = agencyId
    ? db.prepare('SELECT * FROM projects WHERE agency_id = ? ORDER BY name').all(agencyId)
    : db.prepare('SELECT * FROM projects ORDER BY name').all();
  return (rows as unknown as ProjectRow[]).map(toProject);
}

export function getProject(id: string): Project {
  const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as ProjectRow | undefined;
  if (!row) throw new HttpError(404, `Project "${id}" not found`);
  return toProject(row);
}

export async function listProjectsWithDetection(agencyId?: string): Promise<ProjectWithDetection[]> {
  return Promise.all(
    listProjects(agencyId).map(async (p) => ({ ...p, detection: await detectProject(p.repoPath), identity: resolveIdentity(getAgency(p.agencyId), p) }))
  );
}

/** Blank email clears the override (falls back to folder rule / agency). */
function projectIdentity(input: ProjectInput, p: Project): [string, string] {
  if (input.gitEmail === undefined && input.gitName === undefined) return [p.gitName, p.gitEmail];
  const identity = validateIdentity({ name: input.gitName ?? p.gitName, email: input.gitEmail ?? p.gitEmail }, 'Commit as');
  return [identity?.name ?? '', identity?.email ?? ''];
}

export interface ProjectInput {
  agencyId?: string;
  repoPath?: string;
  name?: string;
  type?: ProjectType;
  kind?: ProjectKind;
  storeHandle?: string;
  defaultBranch?: string;
  themePasswordSecret?: string;
  workspaceMode?: WorkspaceMode;
  keepFiles?: string[] | string;
  shareFiles?: string[] | string;
  gitName?: string;
  gitEmail?: string;
  brief?: string;
}

function validRepoPath(input: string) {
  const path = expandHome(input.trim()).replace(/\/+$/, '');
  if (!isAbsolute(path)) throw new HttpError(400, 'Repo path must be absolute (or start with ~/)');
  try {
    if (!statSync(path).isDirectory()) throw new Error();
  } catch {
    throw new HttpError(400, `${path} is not a folder`);
  }
  return path;
}

function slugFor(name: string) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project';
  let slug = base;
  for (let i = 2; db.prepare('SELECT 1 FROM projects WHERE id = ?').get(slug); i++) slug = `${base}-${i}`;
  return slug;
}

function checkEnums(input: ProjectInput) {
  if (input.type && !TYPES.includes(input.type)) throw new HttpError(400, 'Invalid project type');
  if (input.kind && !KINDS.includes(input.kind)) throw new HttpError(400, 'Invalid project kind');
  if (input.workspaceMode && !MODES.includes(input.workspaceMode)) throw new HttpError(400, 'Invalid workspace mode');
}

export async function createProject(input: ProjectInput): Promise<Project> {
  if (!input.agencyId) throw new HttpError(400, 'Agency is required');
  getAgency(input.agencyId);
  if (!input.repoPath) throw new HttpError(400, 'Repo path is required');
  checkEnums(input);
  const repoPath = validRepoPath(input.repoPath);
  if (db.prepare('SELECT 1 FROM projects WHERE repo_path = ?').get(repoPath)) {
    throw new HttpError(409, 'That folder is already registered');
  }

  const detection = await detectProject(repoPath);
  const name = input.name?.trim() || basename(repoPath);
  const id = slugFor(name);
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO projects (id, agency_id, name, repo_path, type, kind, store_handle, default_branch,
       theme_password_secret, brief, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.agencyId,
    name,
    repoPath,
    input.type ?? detection.type,
    input.kind ?? 'retainer',
    input.storeHandle?.trim() ?? '',
    input.defaultBranch?.trim() || detection.defaultBranch || 'main',
    input.themePasswordSecret?.trim() ?? '',
    input.brief ?? '',
    now,
    now
  );
  if (input.workspaceMode || input.keepFiles !== undefined || input.shareFiles !== undefined || input.gitEmail) {
    return updateProject(id, {
      workspaceMode: input.workspaceMode,
      keepFiles: input.keepFiles,
      shareFiles: input.shareFiles,
      gitName: input.gitName,
      gitEmail: input.gitEmail,
    });
  }
  emit('project.saved', { id, created: true });
  return getProject(id);
}

export function updateProject(id: string, input: ProjectInput): Project {
  const p = getProject(id);
  checkEnums(input);
  if (input.agencyId) getAgency(input.agencyId);
  db.prepare(
    `UPDATE projects SET agency_id = ?, name = ?, type = ?, kind = ?, store_handle = ?, default_branch = ?,
       theme_password_secret = ?, workspace_mode = ?, keep_files = ?, share_files = ?, git_name = ?, git_email = ?, brief = ?, updated_at = ? WHERE id = ?`
  ).run(
    input.agencyId ?? p.agencyId,
    input.name?.trim() || p.name,
    input.type ?? p.type,
    input.kind ?? p.kind,
    input.storeHandle?.trim() ?? p.storeHandle,
    input.defaultBranch?.trim() || p.defaultBranch,
    input.themePasswordSecret?.trim() ?? p.themePasswordSecret,
    input.workspaceMode ?? p.workspaceMode,
    input.keepFiles !== undefined ? serializeKeepFiles(input.keepFiles) : p.keepFiles.join('\n'),
    input.shareFiles !== undefined ? serializeKeepFiles(input.shareFiles) : p.shareFiles.join('\n'),
    ...projectIdentity(input, p),
    input.brief ?? p.brief,
    new Date().toISOString(),
    id
  );
  emit('project.saved', { id });
  return getProject(id);
}

export function deleteProject(id: string) {
  getProject(id);
  db.prepare('DELETE FROM projects WHERE id = ?').run(id);
  emit('project.deleted', { id });
}

/**
 * Git repos the Claude profiles have worked in that aren't registered yet.
 * Agency guess: the top-level folder under $HOME matching an agency id (e.g. ~/thatworks/…),
 * else the only profile that has opened it.
 */
export async function projectSuggestions(): Promise<ProjectSuggestion[]> {
  const agencies = listAgencies();
  const registered = new Set(listProjects().map((p) => p.repoPath));
  const seen = new Map<string, string[]>();

  for (const agency of agencies) {
    for (const path of readProfile(agency.profileDir).knownProjects) {
      if (registered.has(path)) continue;
      seen.set(path, [...(seen.get(path) ?? []), agency.id]);
    }
  }

  const suggestions = await Promise.all(
    [...seen.entries()].map(async ([repoPath, seenIn]): Promise<ProjectSuggestion | null> => {
      const detection = await detectProject(repoPath);
      if (!detection.isGitRepo) return null;
      const top = relative(HOME, repoPath).split('/')[0]?.toLowerCase().replace(/[^a-z0-9]/g, '');
      const byFolder = agencies.find((a) => a.id.replace(/-/g, '') === top)?.id ?? null;
      return {
        repoPath,
        name: basename(repoPath),
        suggestedAgencyId: byFolder ?? (seenIn.length === 1 ? seenIn[0] : null),
        seenInProfiles: seenIn,
        detection,
      };
    })
  );

  return suggestions.filter((s): s is ProjectSuggestion => s !== null).sort((a, b) => a.repoPath.localeCompare(b.repoPath));
}
