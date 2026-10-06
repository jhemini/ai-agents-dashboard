import { homedir } from 'node:os';
import { join } from 'node:path';
import { RUNNER_PORT } from '../../shared/runner';

export const VERSION = '0.1.0';

// Runner state lives outside the repo so it survives re-clones and is never committed.
export const DATA_DIR = process.env.AGENT_DASHBOARD_DIR ?? join(homedir(), '.agent-dashboard');
export const DB_PATH = join(DATA_DIR, 'dashboard.db');

export const HOST = '127.0.0.1';
export const PORT = Number(process.env.RUNNER_PORT ?? RUNNER_PORT);

// Browser origins allowed to talk to the runner. Anything else is rejected,
// so a random website can't drive local Claude sessions through localhost.
export const ALLOWED_ORIGINS = new Set(
  (process.env.RUNNER_ALLOWED_ORIGINS ?? 'http://localhost:3000,http://127.0.0.1:3000').split(',')
);

export const KEYCHAIN_SERVICE = 'ai-agents-dashboard';
