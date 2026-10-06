import { createServer } from 'node:http';
import { DATA_DIR, HOST, PORT, VERSION } from './config';
import { emit } from './events';
import { router } from './routes';
import { detectTools } from './tools';

const server = createServer((req, res) => void router.handle(req, res));

server.listen(PORT, HOST, async () => {
  const found = await detectTools();
  console.log(`[runner] v${VERSION} listening on http://${HOST}:${PORT} (data: ${DATA_DIR})`);
  console.log(`[runner] tools: ${found.map((t) => `${t.name}${t.found ? '' : ' (missing)'}`).join(', ')}`);
  emit('runner.started', { version: VERSION });
});

server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`[runner] port ${PORT} is already in use — is another runner running?`);
    process.exit(1);
  }
  throw err;
});

const shutdown = () => {
  server.close();
  server.closeAllConnections();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
