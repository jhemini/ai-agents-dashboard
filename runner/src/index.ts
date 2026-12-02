import { createServer } from 'node:http';
import { DATA_DIR, HOST, PORT, VERSION } from './config';
import { listAgencies, seedAgencies } from './agencies';
import { seedIdentities } from './identity';
import { seedTeam } from './team';
import { refreshAllModels } from './models';
import { emit } from './events';
import { cachedMcp, checkMcp } from './mcp';
import { profileEnv } from './paths';
import { router } from './routes';
import { SYNC_INTERVAL, syncAll } from './tickets/sync';
import { abortAll, processQueue, restorePendingFolders } from './runs/manager';
import { expireStaleRuns } from './runs/store';
import { cleanupStaleQaWorkspaces } from './runs/qa';
import { listProjects } from './projects';
import { detectTools } from './tools';

const MCP_CHECK_INTERVAL = 30 * 60_000;
const MCP_FRESH_FOR = 10 * 60_000;

/** One profile at a time: each check spawns `claude mcp list`, which connects to every server. */
async function checkAllMcp() {
  for (const { profileDir } of listAgencies()) {
    const { checkedAt } = cachedMcp(profileDir);
    if (checkedAt && Date.now() - Date.parse(checkedAt) < MCP_FRESH_FOR) continue; // e.g. right after a watch-mode restart
    try {
      await checkMcp(profileDir, profileEnv(profileDir));
    } catch (err) {
      console.error(`[runner] MCP check failed for ${profileDir}:`, (err as Error).message);
    }
  }
}

const server = createServer((req, res) => void router.handle(req, res));

// Clean up after the previous runner *before* accepting requests, so a run started in the first seconds
// can't be mistaken for one the restart interrupted.
async function main() {
  seedAgencies();
  seedIdentities();
  seedTeam();
  expireStaleRuns();
  const detecting = detectTools();
  await restorePendingFolders();
  await cleanupStaleQaWorkspaces(listProjects()).catch(() => 0);

  server.listen(PORT, HOST, async () => {
    const found = await detecting;
    console.log(`[runner] v${VERSION} listening on http://${HOST}:${PORT} (data: ${DATA_DIR})`);
    console.log(`[runner] tools: ${found.map((t) => `${t.name}${t.found ? '' : ' (missing)'}`).join(', ')}`);
    emit('runner.started', { version: VERSION });
    processQueue();
    startBackgroundJobs();
  });
}

function startBackgroundJobs() {
  void refreshAllModels();
  setInterval(() => void refreshAllModels(), 6 * 60 * 60_000).unref();
  void checkAllMcp();
  setInterval(() => void checkAllMcp(), MCP_CHECK_INTERVAL).unref();
  setTimeout(() => void syncAll(), 3_000);
  setInterval(() => void syncAll(), SYNC_INTERVAL).unref();
}

void main();

server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`[runner] port ${PORT} is already in use — is another runner running?`);
    process.exit(1);
  }
  throw err;
});

const shutdown = () => {
  abortAll();
  server.close();
  server.closeAllConnections();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
