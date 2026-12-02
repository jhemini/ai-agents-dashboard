import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const root = mkdtempSync(join(tmpdir(), 'agent-dashboard-qa-'));
process.env.AGENT_DASHBOARD_DIR = join(root, 'data');
process.env.GIT_CONFIG_GLOBAL = join(root, 'gitconfig');
process.env.GIT_CONFIG_NOSYSTEM = '1';
writeFileSync(process.env.GIT_CONFIG_GLOBAL, '[user]\n  name = Test\n  email = test@example.com\n[init]\n  defaultBranch = main\n');
const sh = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim();

const { cleanupStaleQaWorkspaces, devFixMessage, parseQaReport, prepareQaWorkspace, removeQaWorkspace } = await import('../src/runs/qa');

test('qa-report: last block wins, severities normalised, a pass with high issues becomes fail', () => {
  const text = [
    'draft:',
    '```qa-report\n{"verdict":"pass","summary":"old","issues":[]}\n```',
    'final:',
    '```qa-report\n{"verdict":"fail","summary":"Nav title still shows","issues":[{"title":"L2 title visible","details":"Open menu > Women","file":"src/nav.liquid:12","severity":"high"},{"title":"Spacing","severity":"weird"}]}\n```',
  ].join('\n');
  const r = parseQaReport(text)!;
  assert.equal(r.verdict, 'fail');
  assert.equal(r.summary, 'Nav title still shows');
  assert.equal(r.issues.length, 2);
  assert.equal(r.issues[1].severity, 'medium');
  assert.equal(parseQaReport('```qa-report\n{"verdict":"pass","issues":[{"title":"x","severity":"high"}]}\n```')!.verdict, 'fail');
  assert.equal(parseQaReport('no report here'), null);
  assert.equal(parseQaReport('```qa-report\nnot json\n```'), null);
  assert.equal(parseQaReport('```qa-report\n{"verdict":"maybe"}\n```'), null);
});

test('fix message lists every issue with severity, file and details', () => {
  const msg = devFixMessage(
    { verdict: 'fail', summary: 'Two problems', issues: [{ title: 'Title visible', details: 'Open L2', file: 'nav.liquid:3', severity: 'high' }, { title: 'Ring', details: '', severity: 'low' }] },
    1,
    2,
    'feature/PJ-1-nav'
  );
  assert.match(msg, /round 1 of 2 FAILED on feature\/PJ-1-nav/);
  assert.match(msg, /1\. \[high\] Title visible \(nav\.liquid:3\)\n {3}Open L2/);
  assert.match(msg, /2\. \[low\] Ring/);
});

// Repo with a branch checked out in the "main folder", node_modules and an ignored config to share.
const origin = join(root, 'origin.git');
const repo = join(root, 'store');
execFileSync('git', ['init', '--bare', '-b', 'main', origin]);
execFileSync('git', ['clone', origin, repo], { stdio: 'ignore' });
writeFileSync(join(repo, '.gitignore'), 'node_modules/\nconfig.yml\n');
writeFileSync(join(repo, 'index.liquid'), 'v1\n');
sh(repo, 'add', '.');
sh(repo, 'commit', '-m', 'init');
sh(repo, 'push', 'origin', 'main');
sh(repo, 'checkout', '-b', 'feature/PJ-7-hero');
writeFileSync(join(repo, 'index.liquid'), 'v2\n');
sh(repo, 'commit', '-am', 'PJ-7: hero');
mkdirSync(join(repo, 'node_modules', 'tailwindcss'), { recursive: true });
writeFileSync(join(repo, 'node_modules', 'tailwindcss', 'index.js'), 'module.exports = 1;\n');
writeFileSync(join(repo, 'config.yml'), 'store: x\n');

test('QA checkout: detached at the ticket branch tip even while it is checked out, shares node_modules, then is deleted', async () => {
  const head = sh(repo, 'rev-parse', 'HEAD');
  const ws = await prepareQaWorkspace({
    repoPath: repo,
    projectId: 'store',
    ticketKey: 'PJ-7',
    runId: 'abcdef1234',
    baseBranch: 'main',
    branch: 'feature/PJ-7-hero',
    shareFiles: ['node_modules', 'config.yml', '.env'],
  });
  assert.equal(ws.branch, 'feature/PJ-7-hero');
  assert.equal(ws.sha, head);
  assert.deepEqual(ws.linked, ['node_modules', 'config.yml'], '.env does not exist, so it is skipped');
  assert.ok(lstatSync(join(ws.path, 'node_modules')).isSymbolicLink());
  assert.ok(existsSync(join(ws.path, 'node_modules', 'tailwindcss', 'index.js')), 'no install needed');
  assert.equal(sh(repo, 'branch', '--show-current'), 'feature/PJ-7-hero', 'your folder untouched');

  await removeQaWorkspace(repo, ws.path);
  assert.equal(existsSync(ws.path), false, 'checkout deleted');
  assert.ok(existsSync(join(repo, 'node_modules', 'tailwindcss', 'index.js')), 'shared node_modules survives');
  assert.ok(existsSync(join(repo, 'config.yml')));
  assert.doesNotMatch(sh(repo, 'worktree', 'list'), /qa-PJ-7/, 'git forgets the worktree too');
});

test('finds the ticket branch by key when Dev did not record one; falls back to base when none exists', async () => {
  const ws = await prepareQaWorkspace({ repoPath: repo, projectId: 'store', ticketKey: 'PJ-7', runId: 'run2', baseBranch: 'main', shareFiles: [] });
  assert.equal(ws.branch, 'feature/PJ-7-hero');
  const none = await prepareQaWorkspace({ repoPath: repo, projectId: 'store', ticketKey: 'PJ-99', runId: 'run3', baseBranch: 'main', shareFiles: [] });
  assert.equal(none.branch, null);
  assert.equal(none.sha, sh(repo, 'rev-parse', 'origin/main'));
  // Leftovers from an interrupted runner are swept on startup.
  assert.equal(await cleanupStaleQaWorkspaces([{ id: 'store', repoPath: repo }]), 2);
  assert.deepEqual(readdirSync(join(root, 'data', 'worktrees', 'store')), []);
});
