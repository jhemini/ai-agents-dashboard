// Types shared between the runner (runner/) and the Next.js UI (src/).
// Keep this file dependency-free so both sides can import it.

export const RUNNER_PORT = 3001;

export interface ToolStatus {
  name: string;
  found: boolean;
  version?: string;
  path?: string;
}

export interface RunnerHealth {
  ok: true;
  version: string;
  startedAt: string;
  uptimeSec: number;
  dataDir: string;
  dbPath: string;
  tools: ToolStatus[];
}

export type RunnerEventType =
  | 'runner.started'
  | 'runner.ping'
  | 'secret.saved'
  | 'secret.deleted';

export interface RunnerEvent<P = Record<string, unknown>> {
  id: number;
  ts: string;
  type: RunnerEventType;
  runId: string | null;
  payload: P;
}

export interface SecretInfo {
  name: string;
  label: string;
  updatedAt: string;
}
