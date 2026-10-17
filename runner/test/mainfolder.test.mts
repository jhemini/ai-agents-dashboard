import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const root = mkdtempSync(join(tmpdir(), 'agent-dashboard-main-'));
process.env.AGENT_DASHBOARD_DIR = join(root, 'data');
process.env.GIT_CONFIG_GLOBAL = join(root, 'gitconfig');
process.env.GIT_CONFIG_NOSYSTEM = '1';
writeFileSync(process.env.GIT_CONFIG_GLOBAL, '[user]\n  name = Test\n  email = test@example.com\n[init]\n  defaultBranch = main\n');
const sh = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim();

const { prepareMainFolder, restoreMainFolder } = await import('../src/runs/mainfolder');

const origin = join(root, 'origin.git');
const repo = join(root, 'canada-goose');
execFileSync('git', ['init', '--bare', '-b', 'main', origin]);
execFileSync('git', ['clone', origin, repo], { stdio: 'ignore' });
writeFileSync(join(repo, 'page.json'), 'original\n');
writeFileSync(join(repo, '.gitignore'), 'config.yml\n');
sh(repo, 'add', '.');
sh(repo, 'commit', '-m', 'init');
sh(repo, 'push', 'origin', 'main');
sh(repo, 'checkout', '-b', 'release/oct');
sh(repo, 'push', '-u', 'origin', 'release/oct');

const base = { repoPath: repo, ticketTitle: 'Mobile nav remove title', issueType: '', tags: [], baseBranch: 'main', branchFormat: '{type}/{id}-{slug}', keepFiles: ['agent-instructions.md'] };
const file = (name: string) => (existsSync(join(repo, name)) ? readFileSync(join(repo, name), 'utf8') : null);

test('stashes your unrelated changes, keeps the keep-list and ignored files, switches to the ticket branch', async () => {
  // You're on a release branch with work in progress, an untracked instructions file and an ignored config.
  writeFileSync(join(repo, 'page.json'), 'my local edit\n');
  writeFileSync(join(repo, 'notes.txt'), 'scratch\n');
  writeFileSync(join(repo, 'agent-instructions.md'), '# tasks\n');
  writeFileSync(join(repo, 'config.yml'), 'password: x\n');

  const prepared = await prepareMainFolder({ ...base, runId: 'run1', ticketKey: 'PJ-5626' });
  assert.equal(prepared.origin, 'new');
  assert.equal(prepared.stashedYourChanges, true);
  assert.equal(prepared.state.originalRef, 'release/oct');
  assert.equal(sh(repo, 'branch', '--show-current'), 'feature/PJ-5626-mobile-nav-remove-title');
  assert.equal(file('page.json'), 'original\n', 'your edit is stashed, not carried onto the ticket branch');
  assert.equal(file('notes.txt'), null, 'untracked work stashed too');
  assert.equal(file('agent-instructions.md'), '# tasks\n', 'keep-list file stays in place');
  assert.equal(file('config.yml'), 'password: x\n', 'ignored files are never touched');
  assert.match(sh(repo, 'stash', 'list'), /agent-dashboard:run1:yours/);

  // The agent commits its work on the ticket branch and leaves one file uncommitted.
  writeFileSync(join(repo, 'nav.liquid'), 'no title\n');
  sh(repo, 'add', 'nav.liquid');
  sh(repo, 'commit', '-m', 'PJ-5626: remove nav title');
  writeFileSync(join(repo, 'nav.css'), '.x{}\n');

  const { state, notes } = await restoreMainFolder(prepared.state, 'PJ-5626');
  assert.equal(state.restored, true, notes.join(' | '));
  assert.equal(sh(repo, 'branch', '--show-current'), 'release/oct', 'back where you were');
  assert.equal(file('page.json'), 'my local edit\n', 'your changes popped back');
  assert.equal(file('notes.txt'), 'scratch\n');
  assert.equal(file('nav.css'), null, "agent's uncommitted work isn't dumped on your branch");
  assert.match(sh(repo, 'stash', 'list'), /agent-dashboard:wip:PJ-5626/);
  assert.doesNotMatch(sh(repo, 'stash', 'list'), /run1:yours/, 'your stash was popped, not left behind');
  assert.equal(sh(repo, 'log', '-1', '--format=%s', 'feature/PJ-5626-mobile-nav-remove-title'), 'PJ-5626: remove nav title');
});

test("a follow-up run reuses the ticket branch and brings back the agent's unfinished work", async () => {
  const prepared = await prepareMainFolder({ ...base, runId: 'run2', ticketKey: 'PJ-5626' });
  assert.equal(prepared.origin, 'existing-local');
  assert.equal(prepared.restoredTicketWip, true);
  assert.equal(file('nav.css'), '.x{}\n');
  assert.equal(file('page.json'), 'original\n');
  sh(repo, 'add', 'nav.css');
  sh(repo, 'commit', '-m', 'PJ-5626: styles');
  const { state } = await restoreMainFolder(prepared.state, 'PJ-5626');
  assert.equal(state.restored, true);
  assert.equal(file('page.json'), 'my local edit\n');
  assert.doesNotMatch(sh(repo, 'stash', 'list'), /PJ-5626/, 'nothing left in the stash');
});

test('a clean folder needs no stash, and a merge in progress blocks the run', async () => {
  sh(repo, 'stash', 'push', '--include-untracked', '-m', 'park my edits for this test');
  const prepared = await prepareMainFolder({ ...base, runId: 'run3', ticketKey: 'PJ-5627', ticketTitle: 'Level 3 padding' });
  assert.equal(prepared.stashedYourChanges, false);
  assert.equal(prepared.state.userStash, null);
  await restoreMainFolder(prepared.state, 'PJ-5627');
  assert.equal(sh(repo, 'branch', '--show-current'), 'release/oct');

  writeFileSync(join(repo, '.git', 'MERGE_HEAD'), 'abc\n');
  await assert.rejects(prepareMainFolder({ ...base, runId: 'run4', ticketKey: 'PJ-5628' }), /middle of a merge/);
});

test('switching to main-folder mode releases the ticket branch from an older (clean) dashboard worktree', async () => {
  execFileSync('rm', ['-f', join(repo, '.git', 'MERGE_HEAD')]); // left by the previous test
  const { prepareWorktree } = await import('../src/runs/worktree');
  const wt = await prepareWorktree({ ...base, projectId: 'cg', ticketKey: 'PJ-9000', ticketTitle: 'Old worktree run' });
  // A dirty old worktree blocks, with a clear message…
  writeFileSync(join(wt.path, 'wip.txt'), 'x');
  await assert.rejects(prepareMainFolder({ ...base, runId: 'run5', ticketKey: 'PJ-9000' }), /older dashboard worktree with uncommitted changes/);
  // …a clean one is removed and the branch is checked out in your folder.
  execFileSync('rm', [join(wt.path, 'wip.txt')]);
  const prepared = await prepareMainFolder({ ...base, runId: 'run6', ticketKey: 'PJ-9000' });
  assert.equal(sh(repo, 'branch', '--show-current'), wt.branch);
  assert.equal(existsSync(wt.path), false);
  await restoreMainFolder(prepared.state, 'PJ-9000');
});
