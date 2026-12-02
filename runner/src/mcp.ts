import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import type { McpServerStatus, McpState } from '../../shared/runner';
import { db } from './db';
import { emit } from './events';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR } from './config';
import { accountFile } from './paths';
import { tools } from './tools';

const run = promisify(execFile);

interface McpRow {
  name: string;
  target: string;
  state: McpState;
  kind: McpServerStatus['kind'];
  checked_at: string;
}

function everConnected(configDir: string): Set<string> {
  try {
    return new Set((JSON.parse(readFileSync(accountFile(configDir), 'utf8')).claudeAiMcpEverConnected as string[]) ?? []);
  } catch {
    return new Set();
  }
}

function withReconnect(rows: McpRow[], configDir: string): McpServerStatus[] {
  const ever = everConnected(configDir);
  return rows.map((r) => ({
    name: r.name,
    target: r.target,
    state: r.state,
    kind: r.kind,
    checkedAt: r.checked_at,
    // Org-provided connectors you never used also report "needs auth" — only flag ones you'd connected before,
    // plus any local/plugin server you configured yourself.
    needsReconnect:
      (r.state === 'needs_auth' && (r.kind !== 'connector' || ever.has(r.name))) ||
      // A local/plugin server you configured that fails to start (bad token, missing env var) needs fixing too.
      (r.state === 'failed' && r.kind !== 'connector'),
  }));
}

export function cachedMcp(configDir: string): { servers: McpServerStatus[]; checkedAt: string | null } {
  const rows = db
    .prepare('SELECT name, target, state, kind, checked_at FROM mcp_status WHERE profile_dir = ? ORDER BY kind, name')
    .all(configDir) as unknown as McpRow[];
  return { servers: withReconnect(rows, configDir), checkedAt: rows[0]?.checked_at ?? null };
}

/**
 * Parses `claude mcp list` lines such as:
 *   claude.ai Figma: https://mcp.figma.com/mcp - ✔ Connected
 *   plugin:figma:figma: https://mcp.figma.com/mcp (HTTP) - ! Needs authentication
 *   github: npx -y @modelcontextprotocol/server-github - ✗ Failed to connect
 * The name ends at the first ": " (names can contain ":" but not ": ").
 */
export function parseMcpList(output: string, checkedAt: string): McpRow[] {
  const rows: McpRow[] = [];
  for (const line of output.split('\n')) {
    const m = /^(.+?): (.+?) - ([✔✓!✗✘×].*)$/.exec(line.trim());
    if (!m) continue;
    const [, name, target, status] = m;
    const state: McpState = /connected/i.test(status) && !/fail/i.test(status)
      ? 'connected'
      : /auth/i.test(status)
        ? 'needs_auth'
        : 'failed';
    const kind = name.startsWith('claude.ai ') ? 'connector' : name.startsWith('plugin:') ? 'plugin' : 'local';
    rows.push({ name, target, state, kind, checked_at: checkedAt });
  }
  return rows;
}

const inFlight = new Map<string, Promise<McpServerStatus[]>>();

/** Runs `claude mcp list` as the profile (slow: it health-checks every server) and caches the result. */
export function checkMcp(configDir: string, env: NodeJS.ProcessEnv): Promise<McpServerStatus[]> {
  const existing = inFlight.get(configDir);
  if (existing) return existing;

  const job = (async () => {
    const claude = tools().find((t) => t.name === 'claude' && t.found)?.path;
    if (!claude) throw new Error('claude CLI not found');

    const before = new Set(cachedMcp(configDir).servers.filter((s) => s.needsReconnect).map((s) => s.name));
    // Check from a neutral folder: running in $HOME would also load MCP servers scoped to the home folder only,
    // which agent runs (started in a worktree) never see — and flag them as needing reconnects.
    const cwd = join(DATA_DIR, 'mcp-check');
    mkdirSync(cwd, { recursive: true });
    const { stdout } = await run(claude, ['mcp', 'list'], { env, cwd, timeout: 120_000, maxBuffer: 4_000_000 });
    const checkedAt = new Date().toISOString();
    const rows = parseMcpList(stdout, checkedAt);

    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM mcp_status WHERE profile_dir = ?').run(configDir);
      const insert = db.prepare(
        'INSERT INTO mcp_status (profile_dir, name, target, state, kind, checked_at) VALUES (?, ?, ?, ?, ?, ?)'
      );
      for (const r of rows) insert.run(configDir, r.name, r.target, r.state, r.kind, r.checked_at);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const servers = withReconnect(rows, configDir);
    const newlyBroken = servers.filter((s) => s.needsReconnect && !before.has(s.name)).map((s) => s.name);
    emit('mcp.checked', { profileDir: configDir, total: servers.length, needsReconnect: servers.filter((s) => s.needsReconnect).length });
    if (newlyBroken.length) emit('mcp.needs_reconnect', { profileDir: configDir, servers: newlyBroken });
    return servers;
  })().finally(() => inFlight.delete(configDir));

  inFlight.set(configDir, job);
  return job;
}
