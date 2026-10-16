import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { ToolStatus } from '../../shared/runner';
import { gitConfigProblem } from './runs/worktree';

const run = promisify(execFile);

// CLIs the runner drives. Detected once at boot and shown on the dashboard.
const TOOLS: { name: string; args: string[] }[] = [
  { name: 'claude', args: ['--version'] },
  { name: 'shopify', args: ['version'] },
  { name: 'git', args: ['--version'] },
  { name: 'gh', args: ['--version'] },
];

// Look in the runner's own PATH first (it inherits nvm/homebrew from the terminal that started it),
// then fall back to a login shell for tools only configured there.
async function which(name: string): Promise<string | null> {
  for (const shell of [['/bin/sh', '-c'], ['/bin/zsh', '-lc']]) {
    try {
      const { stdout } = await run(shell[0], [shell[1], `command -v ${name}`]);
      if (stdout.trim()) return stdout.trim();
    } catch {
      // not found in this shell
    }
  }
  return null;
}

async function detect(name: string, args: string[]): Promise<ToolStatus> {
  const path = await which(name);
  if (!path) return { name, found: false };
  try {
    const { stdout } = await run(path, args, { timeout: 15_000 });
    return { name, found: true, path, version: stdout.trim().split('\n')[0] };
  } catch {
    return { name, found: true, path };
  }
}

let cached: ToolStatus[] = [];
let gitIssue: string | null = null;

let detection: Promise<ToolStatus[]> | null = null;

export function detectTools() {
  detection = (async () => {
    [cached, gitIssue] = await Promise.all([Promise.all(TOOLS.map((t) => detect(t.name, t.args))), gitConfigProblem()]);
    return cached;
  })();
  return detection;
}

/** Resolves once tools have been detected at least once (runs started right after boot wait for this). */
export const toolsReady = () => detection ?? detectTools();

export const tools = () => cached;

let gitCheckedAt = 0;
/** Last known git config problem; re-checked in the background at most every 30s (GitKraken can rewrite the file anytime). */
export const gitProblem = () => {
  if (Date.now() - gitCheckedAt > 30_000) {
    gitCheckedAt = Date.now();
    void gitConfigProblem().then((p) => (gitIssue = p));
  }
  return gitIssue;
};
