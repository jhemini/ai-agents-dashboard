'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { RUNNER_PORT, type RunnerEvent, type RunnerEventType, type RunnerHealth } from '../../shared/runner';

export const RUNNER_URL = process.env.NEXT_PUBLIC_RUNNER_URL ?? `http://localhost:${RUNNER_PORT}`;

export async function runnerFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${RUNNER_URL}${path}`, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json', ...init.headers } : init?.headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Runner error ${res.status}`);
  return data as T;
}

export const runnerJson = <T>(path: string, method: 'POST' | 'PUT' | 'DELETE', body?: unknown) =>
  runnerFetch<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });

// --- One shared SSE connection per tab ------------------------------------------

type Listener = (event: RunnerEvent) => void;
const listeners = new Set<Listener>();
let source: EventSource | null = null;

function connect(lastEventId: number) {
  if (source || typeof window === 'undefined') return;
  source = new EventSource(`${RUNNER_URL}/events/stream?lastEventId=${lastEventId}`);
  source.onmessage = (msg) => {
    const event = JSON.parse(msg.data) as RunnerEvent;
    for (const l of listeners) l(event);
  };
}

function subscribe(listener: Listener, lastEventId = 0) {
  listeners.add(listener);
  connect(lastEventId);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      source?.close();
      source = null;
    }
  };
}

/** Calls `onEvent` for every live runner event whose type starts with one of `prefixes`. */
export function useRunnerSubscription(prefixes: string[], onEvent: (event: RunnerEvent) => void) {
  const handler = useRef(onEvent);
  useEffect(() => {
    handler.current = onEvent;
  });
  const key = prefixes.join('|');

  useEffect(() => {
    const wanted = key.split('|');
    return subscribe((e) => {
      if (wanted.some((p) => e.type.startsWith(p as RunnerEventType | string))) handler.current(e);
    });
  }, [key]);
}

/** Polls /health. `null` health means the runner is unreachable. */
export function useRunnerHealth(intervalMs = 5000) {
  const [health, setHealth] = useState<RunnerHealth | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const h = await runnerFetch<RunnerHealth>('/health');
        if (!cancelled) setHealth(h);
      } catch {
        if (!cancelled) setHealth(null);
      } finally {
        if (!cancelled) setChecked(true);
      }
    };
    check();
    const id = setInterval(check, intervalMs);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [intervalMs]);

  return { health, checked };
}

/** Recent events plus live updates. */
export function useRunnerEvents(limit = 100) {
  const [events, setEvents] = useState<RunnerEvent[]>([]);

  useEffect(() => {
    let cancelled = false;
    runnerFetch<RunnerEvent[]>(`/events?limit=${limit}`)
      .then((initial) => !cancelled && setEvents((prev) => mergeEvents(initial, prev, limit)))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [limit]);

  useRunnerSubscription([''], (event) => setEvents((prev) => mergeEvents(prev, [event], limit)));
  return events;
}

function mergeEvents(a: RunnerEvent[], b: RunnerEvent[], limit: number) {
  const byId = new Map([...a, ...b].map((e) => [e.id, e]));
  return [...byId.values()].sort((x, y) => x.id - y.id).slice(-limit);
}

/** Fetches a runner resource and refetches when a matching event arrives (e.g. ['agency.', 'mcp.']). */
export function useRunnerData<T>(path: string | null, refreshOn: string[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    runnerFetch<T>(path).then(
      (result) => {
        if (cancelled) return;
        setData(result);
        setError(null);
      },
      (err: Error) => !cancelled && setError(err.message)
    );
    return () => {
      cancelled = true;
    };
  }, [path, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  useRunnerSubscription(refreshOn.length ? refreshOn : ['__none__'], reload);

  return { data, error, loading: data === null && error === null, reload, setData };
}

/** A run's log: history from the events table, then live lines as they stream in. */
export function useRunLog(runId: string) {
  const [events, setEvents] = useState<RunnerEvent[]>([]);

  useEffect(() => {
    let cancelled = false;
    runnerFetch<RunnerEvent[]>(`/events?runId=${encodeURIComponent(runId)}&limit=500`)
      .then((initial) => !cancelled && setEvents((prev) => mergeEvents(initial, prev, 2000)))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [runId]);

  useRunnerSubscription(['run.'], (event) => {
    if (event.runId === runId) setEvents((prev) => mergeEvents(prev, [event], 2000));
  });
  return events;
}
