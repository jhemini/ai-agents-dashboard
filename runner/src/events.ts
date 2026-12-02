import type { ServerResponse } from 'node:http';
import type { RunnerEvent, RunnerEventType } from '../../shared/runner';
import { db } from './db';

interface EventRow {
  id: number;
  ts: string;
  type: RunnerEventType;
  run_id: string | null;
  payload: string;
}

const toEvent = (row: EventRow): RunnerEvent => ({
  id: row.id,
  ts: row.ts,
  type: row.type,
  runId: row.run_id,
  payload: JSON.parse(row.payload),
});

const clients = new Set<ServerResponse>();

// Unnamed SSE messages: the type is inside the payload, so clients only need onmessage.
function send(res: ServerResponse, event: RunnerEvent) {
  res.write(`id: ${event.id}\ndata: ${JSON.stringify(event)}\n\n`);
}

/** Persist an event and push it to every connected UI. */
export function emit(type: RunnerEventType, payload: Record<string, unknown> = {}, runId: string | null = null) {
  const ts = new Date().toISOString();
  const { lastInsertRowid } = db
    .prepare('INSERT INTO events (ts, type, run_id, payload) VALUES (?, ?, ?, ?)')
    .run(ts, type, runId, JSON.stringify(payload));
  const event: RunnerEvent = { id: Number(lastInsertRowid), ts, type, runId, payload };
  for (const res of clients) send(res, event);
  return event;
}

export function recentEvents(limit = 50, runId?: string): RunnerEvent[] {
  const rows = runId
    ? db.prepare('SELECT * FROM events WHERE run_id = ? ORDER BY id DESC LIMIT ?').all(runId, limit)
    : db.prepare('SELECT * FROM events ORDER BY id DESC LIMIT ?').all(limit);
  return (rows as unknown as EventRow[]).map(toEvent).reverse();
}

/** Server-sent events stream. Replays anything missed since Last-Event-ID on reconnect. */
export function subscribe(res: ServerResponse, lastEventId?: number) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  });
  res.write('retry: 2000\n\n');

  if (lastEventId) {
    const missed = db.prepare('SELECT * FROM events WHERE id > ? ORDER BY id LIMIT 500').all(lastEventId);
    for (const row of missed as unknown as EventRow[]) send(res, toEvent(row));
  }

  clients.add(res);
  const heartbeat = setInterval(() => res.write(': keep-alive\n\n'), 15_000);
  res.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(res);
  });
}
