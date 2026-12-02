import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const root = mkdtempSync(join(tmpdir(), 'agent-dashboard-wt-'));
process.env.AGENT_DASHBOARD_DIR = join(root, 'data');

// Isolated git config so the test doesn't depend on (or trip over) the machine's ~/.gitconfig.
const gitEnv = { ...process.env, GIT_CONFIG_GLOBAL: join(root, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
writeFileSync(gitEnv.GIT_CONFIG_GLOBAL, '[user]\n  name = Test\n  email = test@example.com\n[init]\n  defaultBranch = main\n');
process.env.GIT_CONFIG_GLOBAL = gitEnv.GIT_CONFIG_GLOBAL;
process.env.GIT_CONFIG_NOSYSTEM = '1';
const sh = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { env: gitEnv, encoding: 'utf8' }).trim();

const { branchName, prepareWorktree, slugify, worktreeDiff } = await import('../src/runs/worktree');

// origin (bare) ← repo, with an existing remote branch for DEV-7.
const origin = join(root, 'origin.git');
const repo = join(root, 'repo');
execFileSync('git', ['init', '--bare', '-b', 'main', origin], { env: gitEnv });
execFileSync('git', ['clone', origin, repo], { env: gitEnv, stdio: 'ignore' });
writeFileSync(join(repo, 'README.md'), 'hi\n');
sh(repo, 'add', '.');
sh(repo, 'commit', '-m', 'init');
sh(repo, 'push', 'origin', 'main');
sh(repo, 'checkout', '-b', 'feature/DEV-7-old-work');
sh(repo, 'commit', '--allow-empty', '-m', 'wip');
sh(repo, 'push', 'origin', 'feature/DEV-7-old-work');
sh(repo, 'checkout', 'main');
sh(repo, 'branch', '-D', 'feature/DEV-7-old-work');

const base = { repoPath: repo, projectId: 'proj', issueType: '', tags: [], baseBranch: 'main', branchFormat: '{type}/{id}-{slug}' };

test('branch names follow the agency format', () => {
  assert.equal(slugify('Add the PDP upsells for mobile and desktop users today'), 'add-pdp-upsells-mobile-desktop-users');
  assert.equal(branchName('{type}/{id}-{slug}', { key: 'DEV-1', title: 'Add PDP upsells', issueType: '', tags: [] }), 'feature/DEV-1-add-pdp-upsells');
  assert.equal(branchName('{type}/{id}-{slug}', { key: 'SC-9', title: 'Cart drawer overlap', issueType: 'Bug', tags: [] }), 'bugfix/SC-9-cart-drawer-overlap');
});

test('new ticket: fresh branch from origin/main in its own worktree', async () => {
  const wt = await prepareWorktree({ ...base, ticketKey: 'DEV-1', ticketTitle: 'Add hero video' });
  assert.equal(wt.origin, 'new');
  assert.equal(wt.branch, 'feature/DEV-1-add-hero-video');
  assert.equal(sh(wt.path, 'branch', '--show-current'), 'feature/DEV-1-add-hero-video');
  assert.equal(sh(repo, 'branch', '--show-current'), 'main', 'your folder is untouched');
});

test('existing remote branch for the ticket is checked out instead of creating one', async () => {
  const wt = await prepareWorktree({ ...base, ticketKey: 'DEV-7', ticketTitle: 'Something else' });
  assert.equal(wt.origin, 'existing-remote');
  assert.equal(wt.branch, 'feature/DEV-7-old-work');
});

test('re-running reuses the worktree; diff reports commits and files', async () => {
  const again = await prepareWorktree({ ...base, ticketKey: 'DEV-1', ticketTitle: 'Add hero video' });
  assert.equal(again.origin, 'reused-worktree');
  writeFileSync(join(again.path, 'hero.liquid'), 'a\nb\n');
  sh(again.path, 'add', '.');
  sh(again.path, 'commit', '-m', 'DEV-1: hero');
  writeFileSync(join(again.path, 'dirty.txt'), 'x');
  const diff = await worktreeDiff(again.path, 'main');
  assert.deepEqual(diff.commits.map((c) => c.subject), ['DEV-1: hero']);
  assert.deepEqual(diff.files, [{ path: 'hero.liquid', added: 2, removed: 0 }]);
  assert.deepEqual(diff.uncommitted, ['?? dirty.txt']);
});

test('a branch checked out in your main folder gives a clear message', async () => {
  sh(repo, 'checkout', '-b', 'feature/DEV-9-busy');
  await assert.rejects(prepareWorktree({ ...base, ticketKey: 'DEV-9', ticketTitle: 'x' }), /checked out in your main folder/);
  sh(repo, 'checkout', 'main');
});
