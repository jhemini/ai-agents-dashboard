import { RUN_MODES, type RunMode } from '../../shared/runner';
import { db } from './db';
import { HttpError } from './http';

const KEY = 'default_run_mode';
const IDS = new Set<string>(RUN_MODES.map((m) => m.id));

export const isRunMode = (v: unknown): v is RunMode => typeof v === 'string' && IDS.has(v);

/** Global default agent mode (Settings). Tickets with their own mode override it. */
export function defaultRunMode(): RunMode {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(KEY) as { value: string } | undefined;
  return isRunMode(row?.value) ? row.value : 'auto';
}

export function setDefaultRunMode(mode: unknown): RunMode {
  if (!isRunMode(mode)) throw new HttpError(400, 'Unknown agent mode');
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(KEY, mode);
  return mode;
}
