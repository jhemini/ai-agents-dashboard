import { query, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { AgencyModels, AvailableModel } from '../../shared/runner';
import { getAgency, listAgencies } from './agencies';
import { DATA_DIR } from './config';
import { profileEnv } from './paths';
import { tools, toolsReady } from './tools';

/**
 * The models each agency can use: asked from its own Claude Code (the same list `/model` shows in the terminal
 * for that account), so new releases and plan differences show up without dashboard changes.
 * Opening a session without sending a prompt costs nothing.
 */

const cache = new Map<string, AgencyModels>();
const inFlight = new Map<string, Promise<AgencyModels>>();
const REFRESH_EVERY = 6 * 60 * 60_000;

async function probe(profileDir: string): Promise<AvailableModel[]> {
  await toolsReady();
  const claude = tools().find((t) => t.name === 'claude' && t.found)?.path;
  if (!claude) throw new Error('claude CLI not found');
  const cwd = join(DATA_DIR, 'mcp-check');
  mkdirSync(cwd, { recursive: true });

  // An input stream that never yields: the session starts, answers control requests, and sends no prompt.
  let finish: () => void = () => {};
  const input: AsyncIterable<SDKUserMessage> = {
    [Symbol.asyncIterator]: () => ({
      next: () => new Promise<IteratorResult<SDKUserMessage>>((resolve) => (finish = () => resolve({ value: undefined, done: true }))),
    }),
  };
  const abort = new AbortController();
  const q = query({ prompt: input, options: { cwd, env: profileEnv(profileDir), pathToClaudeCodeExecutable: claude, settingSources: [], abortController: abort } });
  const timer = setTimeout(() => abort.abort(), 30_000);
  try {
    const models = await q.supportedModels();
    return models.map((m) => ({ value: m.value, displayName: m.displayName, description: m.description, resolvedModel: m.resolvedModel }));
  } finally {
    clearTimeout(timer);
    finish();
    abort.abort();
  }
}

export function refreshModels(agencyId: string): Promise<AgencyModels> {
  const existing = inFlight.get(agencyId);
  if (existing) return existing;
  const job = (async () => {
    const previous = cache.get(agencyId);
    try {
      const models = await probe(getAgency(agencyId).profileDir);
      const result: AgencyModels = { agencyId, models, checkedAt: new Date().toISOString(), error: null };
      cache.set(agencyId, result);
      return result;
    } catch (err) {
      // Keep the last good list if a refresh fails (e.g. offline).
      const result: AgencyModels = { agencyId, models: previous?.models ?? [], checkedAt: previous?.checkedAt ?? null, error: (err as Error).message };
      cache.set(agencyId, result);
      return result;
    }
  })().finally(() => inFlight.delete(agencyId));
  inFlight.set(agencyId, job);
  return job;
}

/** Cached list, refreshed in the background when older than 6 hours. */
export async function modelsFor(agencyId: string): Promise<AgencyModels> {
  const hit = cache.get(agencyId);
  if (hit && hit.checkedAt && Date.now() - Date.parse(hit.checkedAt) < REFRESH_EVERY) return hit;
  if (hit?.models.length) {
    void refreshModels(agencyId);
    return hit;
  }
  return refreshModels(agencyId);
}

export async function refreshAllModels() {
  for (const a of listAgencies()) await refreshModels(a.id);
}

/**
 * The model value to pass for a run: the wanted one when this account offers it, otherwise the account's
 * default (null = let Claude Code pick). Returns a note when it had to fall back.
 */
export async function usableModel(agencyId: string, wanted: string): Promise<{ model: string | null; note: string | null }> {
  const { models } = await modelsFor(agencyId);
  if (!models.length || models.some((m) => m.value === wanted)) return { model: wanted, note: null };
  return { model: null, note: `"${wanted}" isn't available to this account — using its default model instead.` };
}
