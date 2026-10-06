import type { RunnerHealth } from '../../shared/runner';
import { DATA_DIR, DB_PATH, VERSION } from './config';
import { emit, recentEvents, subscribe } from './events';
import { createRouter, HttpError, readJson } from './http';
import { deleteSecret, listSecrets, SECRET_NAME, setSecret } from './secrets';
import { tools } from './tools';

const startedAt = new Date();

export const router = createRouter();

router.get('/health', (): RunnerHealth => ({
  ok: true,
  version: VERSION,
  startedAt: startedAt.toISOString(),
  uptimeSec: Math.round((Date.now() - startedAt.getTime()) / 1000),
  dataDir: DATA_DIR,
  dbPath: DB_PATH,
  tools: tools(),
}));

// --- Events ---------------------------------------------------------------

router.get('/events', (_req, _res, _params, url) => {
  const limit = Math.min(Number(url.searchParams.get('limit') ?? 50), 500);
  return recentEvents(limit, url.searchParams.get('runId') ?? undefined);
});

router.get('/events/stream', (req, res, _params, url) => {
  const lastId = Number(req.headers['last-event-id'] ?? url.searchParams.get('lastEventId') ?? 0);
  subscribe(res, lastId || undefined);
});

router.post('/events/ping', () => emit('runner.ping', { message: 'pong' }));

// --- Secrets (values go in, never come out) --------------------------------

router.get('/secrets', () => listSecrets());

router.put('/secrets/:name', async (req, _res, { name }) => {
  if (!SECRET_NAME.test(name)) throw new HttpError(400, 'Invalid secret name');
  const { value, label } = await readJson<{ value?: string; label?: string }>(req);
  if (!value) throw new HttpError(400, 'Missing value');
  await setSecret(name, value, label ?? '');
  emit('secret.saved', { name });
  return { ok: true };
});

router.delete('/secrets/:name', async (_req, _res, { name }) => {
  if (!SECRET_NAME.test(name)) throw new HttpError(400, 'Invalid secret name');
  await deleteSecret(name);
  emit('secret.deleted', { name });
  return { ok: true };
});
