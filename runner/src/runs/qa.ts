import { existsSync, lstatSync, mkdirSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { QaIssue, QaReport } from '../../../shared/runner';
import { baseRef, findTicketBranches, git, tryGit, WORKTREES_DIR } from './worktree';

/**
 * QA checkouts. Every QA run gets its own temporary worktree pointed at the ticket branch's latest commit
 * (detached, so it works even while that branch is checked out in your main folder or a Dev worktree), and the
 * worktree is deleted as soon as the check finishes. node_modules and gitignored config are symlinked from your
 * main folder, so a checkout is just the tracked files: no `npm install`, no setup, nothing left on disk.
 */

export interface QaWorkspace {
  path: string;
  /** Ticket branch being checked, or null when no branch exists yet (then the base branch is checked out). */
  branch: string | null;
  sha: string;
  linked: string[];
}

function lexists(p: string) {
  try {
    lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

/** Symlinks shared paths (node_modules, config.yml, .env…) from the main folder unless the checkout has its own. */
function linkShared(repoPath: string, wt: string, shareFiles: string[]): string[] {
  const linked: string[] = [];
  for (const f of shareFiles) {
    const src = join(repoPath, f);
    const dst = join(wt, f);
    if (!existsSync(src) || lexists(dst)) continue;
    mkdirSync(dirname(dst), { recursive: true });
    symlinkSync(src, dst);
    linked.push(f);
  }
  return linked;
}

export const qaWorkspacePath = (projectId: string, ticketKey: string, runId: string) =>
  join(WORKTREES_DIR, projectId, `qa-${ticketKey.replace(/[^A-Za-z0-9_-]/g, '-')}-${runId.slice(0, 8)}`);

export async function prepareQaWorkspace(opts: {
  repoPath: string;
  projectId: string;
  ticketKey: string;
  runId: string;
  baseBranch: string;
  /** Branch the Dev run worked on, if known. */
  branch?: string | null;
  shareFiles: string[];
}): Promise<QaWorkspace> {
  const { repoPath } = opts;

  let branch = opts.branch ?? null;
  let ref: string;
  if (branch && (await tryGit(repoPath, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]))) {
    ref = branch;
  } else {
    const { local, remote } = await findTicketBranches(repoPath, opts.ticketKey);
    if (local.length) [branch, ref] = [local[0], local[0]];
    else if (remote.length) [branch, ref] = [remote[0], `origin/${remote[0]}`];
    else [branch, ref] = [null, await baseRef(repoPath, opts.baseBranch)];
  }

  const path = qaWorkspacePath(opts.projectId, opts.ticketKey, opts.runId);
  mkdirSync(dirname(path), { recursive: true });
  if (existsSync(join(path, '.git'))) {
    // Resuming the same QA run: move to the branch's current tip.
    await git(path, ['checkout', '--detach', '--force', ref]);
  } else {
    await tryGit(repoPath, ['worktree', 'prune']);
    await git(repoPath, ['worktree', 'add', '--detach', path, ref]);
  }

  const linked = linkShared(repoPath, path, opts.shareFiles);
  const sha = await git(path, ['rev-parse', 'HEAD']);
  return { path, branch, sha, linked };
}

/** Deletes a QA checkout (the shared symlinks go with it; their targets in your main folder are untouched). */
export async function removeQaWorkspace(repoPath: string, path: string): Promise<void> {
  if (existsSync(path)) {
    const removed = await tryGit(repoPath, ['worktree', 'remove', '--force', path]);
    if (removed === null) rmSync(path, { recursive: true, force: true });
  }
  await tryGit(repoPath, ['worktree', 'prune']);
}

/** On startup nothing is running, so any QA checkout still on disk is a leftover from an interrupted run. */
export async function cleanupStaleQaWorkspaces(projects: { id: string; repoPath: string }[]): Promise<number> {
  let removed = 0;
  for (const p of projects) {
    const dir = join(WORKTREES_DIR, p.id);
    let entries: string[] = [];
    try {
      entries = readdirSync(dir).filter((e) => e.startsWith('qa-'));
    } catch {
      continue;
    }
    for (const e of entries) {
      await removeQaWorkspace(p.repoPath, join(dir, e));
      removed++;
    }
  }
  return removed;
}

const SEVERITIES = new Set(['high', 'medium', 'low']);

/** Reads the ```qa-report fenced JSON QA ends with. Returns null when there's no usable report. */
export function parseQaReport(text: string): QaReport | null {
  const blocks = [...text.matchAll(/```qa-report\s*([\s\S]*?)```/g)];
  const raw = blocks.at(-1)?.[1];
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as Partial<QaReport> & { issues?: Partial<QaIssue>[] };
    const verdict = data.verdict === 'pass' || data.verdict === 'fail' ? data.verdict : null;
    if (!verdict) return null;
    const issues: QaIssue[] = (Array.isArray(data.issues) ? data.issues : [])
      .filter((i) => i && typeof i.title === 'string')
      .map((i) => ({
        title: String(i.title),
        details: String(i.details ?? ''),
        ...(i.file ? { file: String(i.file) } : {}),
        severity: SEVERITIES.has(String(i.severity)) ? (i.severity as QaIssue['severity']) : 'medium',
      }));
    // A "pass" that lists high-severity problems isn't a pass.
    const finalVerdict = verdict === 'pass' && issues.some((i) => i.severity === 'high') ? 'fail' : verdict;
    return { verdict: finalVerdict, summary: String(data.summary ?? ''), issues };
  } catch {
    return null;
  }
}

/** The note sent back to the Dev agent when QA fails. */
export function devFixMessage(report: QaReport, round: number, maxRounds: number, branch: string | null): string {
  const lines = report.issues.map((i, n) => `${n + 1}. [${i.severity}] ${i.title}${i.file ? ` (${i.file})` : ''}${i.details ? `\n   ${i.details.replace(/\n/g, '\n   ')}` : ''}`);
  return [
    `QA review round ${round} of ${maxRounds} FAILED on ${branch ?? 'this ticket'}.`,
    report.summary ? `QA summary: ${report.summary}` : '',
    '',
    'Fix each issue below, commit the fixes on the same branch (message starting with the ticket ID), re-check your work, then summarize what you changed per issue:',
    ...lines,
  ]
    .filter((l, i) => l !== '' || i === 2)
    .join('\n');
}
