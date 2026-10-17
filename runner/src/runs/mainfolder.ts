import { existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import type { MainFolderState } from '../../../shared/runner';
import { baseRef, branchName, fetchOrigin, findTicketBranches, git, tryGit, WORKTREES_DIR } from './worktree';

/**
 * Main-folder mode: the agent works directly in your repo folder instead of a separate worktree.
 *
 *   prepare → stash your unrelated uncommitted changes (never committed), switch to the ticket branch
 *   run     → the agent commits only what it changed for the ticket
 *   restore → stash anything the agent left uncommitted under the ticket's label, switch back to the
 *             branch you were on, and pop your stash there
 */

const STASH_PREFIX = 'agent-dashboard';

/** Pathspec that excludes files you asked to leave in place (e.g. agent-instructions.md). */
function pathspec(keepFiles: string[]): string[] {
  return ['--', '.', ...keepFiles.map((f) => `:(exclude)${f}`)];
}

async function hasChanges(repo: string, keepFiles: string[]): Promise<boolean> {
  const status = await git(repo, ['status', '--porcelain', '--untracked-files=all', ...pathspec(keepFiles)]);
  return status.trim().length > 0;
}

/** Index ref (stash@{n}) of the newest stash whose message contains `marker`. Indexes shift, so look it up each time. */
async function findStash(repo: string, marker: string): Promise<string | null> {
  const list = (await tryGit(repo, ['stash', 'list', '--format=%gd%x09%gs'])) ?? '';
  const line = list.split('\n').find((l) => l.includes(marker));
  return line ? line.split('\t')[0] : null;
}

async function stashPush(repo: string, message: string, keepFiles: string[]) {
  await git(repo, ['stash', 'push', '--include-untracked', '-m', message, ...pathspec(keepFiles)]);
}

function busyGitOperation(repo: string): string | null {
  const gitDir = join(repo, '.git');
  if (existsSync(join(gitDir, 'MERGE_HEAD'))) return 'a merge';
  if (existsSync(join(gitDir, 'rebase-merge')) || existsSync(join(gitDir, 'rebase-apply'))) return 'a rebase';
  if (existsSync(join(gitDir, 'CHERRY_PICK_HEAD'))) return 'a cherry-pick';
  return null;
}

export interface PreparedMainFolder {
  state: MainFolderState;
  origin: 'existing-local' | 'existing-remote' | 'new' | 'already-on-branch';
  fetchError: string | null;
  stashedYourChanges: boolean;
  restoredTicketWip: boolean;
}

export async function prepareMainFolder(opts: {
  repoPath: string;
  runId: string;
  ticketKey: string;
  ticketTitle: string;
  issueType: string;
  tags: string[];
  baseBranch: string;
  branchFormat: string;
  keepFiles: string[];
}): Promise<PreparedMainFolder> {
  const { repoPath: repo, keepFiles } = opts;
  const busy = busyGitOperation(repo);
  if (busy) throw new Error(`Your folder is in the middle of ${busy}. Finish or abort it before running an agent here.`);

  const currentBranch = await tryGit(repo, ['branch', '--show-current']);
  const originalRef = currentBranch || (await git(repo, ['rev-parse', 'HEAD']));

  // 1. Put your own uncommitted work aside (tracked + untracked, never ignored files, never the keep list).
  const userStash = `${STASH_PREFIX}:${opts.runId}:yours — saved from ${originalRef} before ${opts.ticketKey}`;
  let stashedYourChanges = false;
  if (await hasChanges(repo, keepFiles)) {
    await stashPush(repo, userStash, keepFiles);
    stashedYourChanges = true;
  }

  const state: MainFolderState = {
    mode: 'main',
    repoPath: repo,
    originalRef,
    originalIsBranch: Boolean(currentBranch),
    userStash: stashedYourChanges ? userStash : null,
    keepFiles,
    branch: '',
    restored: false,
    restoreError: null,
  };

  try {
    // 2. Switch to the ticket's branch: an existing one with the key, or a new one from the fetched base.
    const fetchError = await fetchOrigin(repo);
    const { local, remote } = await findTicketBranches(repo, opts.ticketKey);
    if (local.length) await releaseFromDashboardWorktree(repo, local[0]);
    let origin: PreparedMainFolder['origin'];
    if (currentBranch && (local.includes(currentBranch) || remote.includes(currentBranch))) {
      state.branch = currentBranch;
      origin = 'already-on-branch';
    } else if (local.length) {
      state.branch = local[0];
      origin = 'existing-local';
      await git(repo, ['checkout', state.branch]);
    } else if (remote.length) {
      state.branch = remote[0];
      origin = 'existing-remote';
      await git(repo, ['checkout', '--track', '-b', state.branch, `origin/${state.branch}`]);
    } else {
      state.branch = branchName(opts.branchFormat, { key: opts.ticketKey, title: opts.ticketTitle, issueType: opts.issueType, tags: opts.tags });
      origin = 'new';
      await git(repo, ['checkout', '--no-track', '-b', state.branch, await baseRef(repo, opts.baseBranch)]);
    }

    // 3. Bring back the agent's own unfinished work from an earlier run on this ticket, if any.
    let restoredTicketWip = false;
    const wip = await findStash(repo, wipMarker(opts.ticketKey));
    if (wip) {
      await git(repo, ['stash', 'pop', wip]);
      restoredTicketWip = true;
    }

    return { state, origin, fetchError, stashedYourChanges, restoredTicketWip };
  } catch (err) {
    // Couldn't switch: put your folder back exactly as it was.
    await tryGit(repo, ['checkout', originalRef]);
    if (stashedYourChanges) {
      const ref = await findStash(repo, userStash);
      if (ref) await tryGit(repo, ['stash', 'pop', ref]);
    }
    throw new Error(`Couldn't switch your folder to the ticket branch: ${(err as Error).message}`);
  }
}

/**
 * Git won't check out a branch that another worktree has. If a dashboard worktree (from before this project
 * switched to main-folder mode) holds the ticket branch, remove it — but only when it has nothing uncommitted.
 */
const real = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
};

async function releaseFromDashboardWorktree(repo: string, branch: string) {
  const list = (await tryGit(repo, ['worktree', 'list', '--porcelain'])) ?? '';
  for (const block of list.split('\n\n')) {
    const path = /^worktree (.+)$/m.exec(block)?.[1];
    const holds = new RegExp(`^branch refs/heads/${branch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm').test(block);
    if (!path || !holds || real(path) === real(repo) || !real(path).startsWith(real(WORKTREES_DIR))) continue;
    const dirty = await tryGit(path, ['status', '--porcelain']);
    if (dirty) {
      throw new Error(`${branch} is checked out in an older dashboard worktree with uncommitted changes (${path}). Commit or discard them there first.`);
    }
    await git(repo, ['worktree', 'remove', path]);
  }
}

const wipMarker = (ticketKey: string) => `${STASH_PREFIX}:wip:${ticketKey} `;

export interface RestoreResult {
  state: MainFolderState;
  /** Human summary for the run log. */
  notes: string[];
}

/**
 * Puts your folder back: stashes anything the agent left uncommitted (labelled with the ticket so the next
 * run picks it up), switches to the branch you were on, and pops your stash. Never commits.
 */
export async function restoreMainFolder(state: MainFolderState, ticketKey: string): Promise<RestoreResult> {
  const repo = state.repoPath;
  const notes: string[] = [];
  const next: MainFolderState = { ...state };
  try {
    const current = await tryGit(repo, ['branch', '--show-current']);
    if (await hasChanges(repo, state.keepFiles)) {
      await stashPush(repo, `${wipMarker(ticketKey)}— uncommitted agent work on ${current || state.branch}`, state.keepFiles);
      notes.push(`Stashed the agent's uncommitted changes as "${wipMarker(ticketKey).trim()}" (the next run on ${ticketKey} picks them up).`);
    }
    if (current !== state.originalRef) {
      await git(repo, ['checkout', state.originalRef]);
      notes.push(`Switched your folder back to ${state.originalRef}.`);
    }
    if (state.userStash) {
      const ref = await findStash(repo, state.userStash);
      if (ref) {
        await git(repo, ['stash', 'pop', ref]);
        notes.push('Restored your uncommitted changes.');
      } else {
        notes.push('Your stash was already applied or dropped.');
      }
    }
    next.restored = true;
    next.restoreError = null;
  } catch (err) {
    next.restored = false;
    next.restoreError = `${(err as Error).message} — your changes are still safe in \`git stash list\` (look for "${STASH_PREFIX}").`;
  }
  return { state: next, notes };
}
