import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { SecretInfo } from '../../shared/runner';
import { KEYCHAIN_SERVICE } from './config';
import { db } from './db';

const run = promisify(execFile);

// Secret names look like "agency:superco:jira-token". Keep them boring so they're safe as Keychain accounts.
export const SECRET_NAME = /^[a-z0-9][a-z0-9:._-]{0,127}$/;

export function listSecrets(): SecretInfo[] {
  const rows = db.prepare('SELECT name, label, updated_at FROM secrets ORDER BY name').all() as unknown as {
    name: string;
    label: string;
    updated_at: string;
  }[];
  return rows.map((r) => ({ name: r.name, label: r.label, updatedAt: r.updated_at }));
}

export async function setSecret(name: string, value: string, label = '') {
  // -U updates the item if it already exists.
  await run('security', ['add-generic-password', '-U', '-s', KEYCHAIN_SERVICE, '-a', name, '-w', value]);
  db.prepare(
    `INSERT INTO secrets (name, label, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(name) DO UPDATE SET label = excluded.label, updated_at = excluded.updated_at`
  ).run(name, label, new Date().toISOString());
}

/** Runner-internal only. Never expose this over HTTP. */
export async function getSecret(name: string): Promise<string | null> {
  try {
    const { stdout } = await run('security', ['find-generic-password', '-s', KEYCHAIN_SERVICE, '-a', name, '-w']);
    return stdout.replace(/\n$/, '');
  } catch {
    return null;
  }
}

export async function deleteSecret(name: string) {
  try {
    await run('security', ['delete-generic-password', '-s', KEYCHAIN_SERVICE, '-a', name]);
  } catch {
    // Already gone from the Keychain — still drop the index row.
  }
  db.prepare('DELETE FROM secrets WHERE name = ?').run(name);
}
