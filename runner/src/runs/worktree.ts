import { execFile } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { DATA_DIR } from '../config';

const run = promisify(execFile);

export const WORKTREES_DIR = join(DATA_DIR, 'worktrees');

async function git(cwd: string, args: string[], timeout = 60_000): Promise<string> {
  try {
    const { stdout } = await run('git', ['-C', cwd, ...args], { timeout, maxBuffer: 10_000_000 });
    return stdout.trim();
  } catch (err) {
    const e = err as { stderr?: string; message: string };
    throw new Error((e.stderr || e.message).trim().split('\n').slice(-3).join(' '));
  }
}

const tryGit = (cwd: string, args: string[]) => git(cwd, args).catch(() => null);

/**
 * An empty `gpg.format` in ~/.gitconfig makes `git commit` and `git log` die with
 * "bad config variable". Returns a human message when git is in that state, else null.
 */
export async function gitConfigProblem(): Promise<string | null> {
  try {
    const { stdout } = await run('git', ['config', '--global', '--list', '--show-origin'], { timeout: 10_000 });
    const bad = stdout.split('\n').find((l) => /\tgpg\.format=$/.test(l));
    if (bad) {
      return `Your global git config has an empty "gpg.format" (${bad.split('\t')[0].replace('file:', '')}). git commit fails until that line is removed or set to "openpgp".`;
    }
    return null;
  } catch {
    return null;
  }
}

const FILLER = new Set(['a', 'an', 'the', 'for', 'to', 'of', 'and', 'on', 'in', 'with', 'at', 'by', 'from', 'is', 'be', 'please']);

export function slugify(title: string, maxWords = 6): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((w) => w && !FILLER.has(w))
    .slice(0, maxWords)
    .join('-');
}

/** "{type}/{id}-{slug}" → feature/DEV-123-add-pdp-upsells. Bugs get bugfix/. */
export function branchName(format: string, ticket: { key: string; title: string; issueType: string; tags: string[] }): string {
  const isBug = /bug/i.test(ticket.issueType) || ticket.tags.some((t) => /bug/i.test(t)) || /^\s*(fix|bug)\b/i.test(ticket.title);
  return format
    .replace('{type}', isBug ? 'bugfix' : 'feature')
    .replace('{id}', ticket.key)
    .replace('{slug}', slugify(ticket.title))
    .replace(/[^A-Za-z0-9/_.-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/-$/, '');
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export interface PreparedWorktree {
  path: string;
  branch: string;
  baseBranch: string;
  /** How the branch came about — shown in the run log. */
  origin: 'reused-worktree' | 'existing-local' | 'existing-remote' | 'new';
  fetchError: string | null;
}

/**
 * Gives a ticket its own git worktree so agents never touch your working folder.
 * - Reuses the ticket's worktree if it already exists.
 * - Otherwise checks out an existing branch whose name contains the ticket key (local first, then origin),
 * - or creates a new branch from the freshly fetched base branch.
 */
export async function prepareWorktree(opts: {
  repoPath: string;
  projectId: string;
  ticketKey: string;
  ticketTitle: string;
  issueType: string;
  tags: string[];
  baseBranch: string;
  branchFormat: string;
}): Promise<PreparedWorktree> {
  const { repoPath, baseBranch } = opts;
  const path = join(WORKTREES_DIR, opts.projectId, opts.ticketKey.replace(/[^A-Za-z0-9_-]/g, '-'));

  if (existsSync(join(path, '.git'))) {
    const branch = (await git(path, ['branch', '--show-current'])) || baseBranch;
    return { path, branch, baseBranch, origin: 'reused-worktree', fetchError: null };
  }

  const hasOrigin = ((await tryGit(repoPath, ['remote'])) ?? '').split('\n').includes('origin');
  const fetchError = hasOrigin
    ? await git(repoPath, ['fetch', '--prune', 'origin'], 120_000).then(
        () => null,
        (err: Error) => err.message
      )
    : null;

  const keyPattern = new RegExp(`(^|[/_-])${escapeRegex(opts.ticketKey)}($|[/_-])`, 'i');
  const local = (await git(repoPath, ['branch', '--list', '--format=%(refname:short)']))
    .split('\n')
    .filter((b) => b && keyPattern.test(b));
  const remote = ((await tryGit(repoPath, ['branch', '-r', '--list', 'origin/*', '--format=%(refname:short)'])) ?? '')
    .split('\n')
    .map((b) => b.replace(/^origin\//, ''))
    .filter((b) => b && b !== 'HEAD' && keyPattern.test(b));

  mkdirSync(join(WORKTREES_DIR, opts.projectId), { recursive: true });

  let branch: string;
  let origin: PreparedWorktree['origin'];
  try {
    if (local.length) {
      branch = local[0];
      origin = 'existing-local';
      await git(repoPath, ['worktree', 'add', path, branch]);
    } else if (remote.length) {
      branch = remote[0];
      origin = 'existing-remote';
      await git(repoPath, ['worktree', 'add', '--track', '-b', branch, path, `origin/${branch}`]);
    } else {
      branch = branchName(opts.branchFormat, { key: opts.ticketKey, title: opts.ticketTitle, issueType: opts.issueType, tags: opts.tags });
      origin = 'new';
      const start = (await tryGit(repoPath, ['rev-parse', '--verify', '--quiet', `origin/${baseBranch}`])) ? `origin/${baseBranch}` : baseBranch;
      await git(repoPath, ['worktree', 'add', '--no-track', '-b', branch, path, start]);
    }
  } catch (err) {
    const message = (err as Error).message;
    if (/already checked out|is already used by worktree/i.test(message)) {
      throw new Error(
        `The ticket's branch is checked out in your main folder (${repoPath}). Switch that folder to another branch so the agent can use its own worktree.`
      );
    }
    throw new Error(`Couldn't create the worktree: ${message}`);
  }

  return { path, branch, baseBranch, origin, fetchError };
}

/** Commits and changed files on the ticket branch compared with its base. */
export async function worktreeDiff(path: string, baseBranch: string) {
  const base = (await tryGit(path, ['rev-parse', '--verify', '--quiet', `origin/${baseBranch}`])) ? `origin/${baseBranch}` : baseBranch;
  const mergeBase = (await tryGit(path, ['merge-base', base, 'HEAD'])) ?? base;
  const [log, numstat, status] = await Promise.all([
    tryGit(path, ['log', '--format=%h\t%s', `${mergeBase}..HEAD`]),
    tryGit(path, ['diff', '--numstat', mergeBase]),
    tryGit(path, ['status', '--porcelain']),
  ]);
  return {
    commits: (log ?? '')
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        const [sha, ...subject] = l.split('\t');
        return { sha, subject: subject.join('\t') };
      }),
    files: (numstat ?? '')
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        const [added, removed, ...p] = l.split('\t');
        return { path: p.join('\t'), added: Number(added) || 0, removed: Number(removed) || 0 };
      }),
    uncommitted: (status ?? '').split('\n').filter(Boolean),
  };
}
