'use client';

import { useEffect, useState } from 'react';
import { RUNNER_PORT, type RunnerEvent, type RunnerHealth } from '../../shared/runner';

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

/** Recent events plus live updates over SSE. EventSource reconnects and replays via Last-Event-ID. */
export function useRunnerEvents(limit = 100) {
  const [events, setEvents] = useState<RunnerEvent[]>([]);

  useEffect(() => {
    let source: EventSource | null = null;
    let cancelled = false;

    runnerFetch<RunnerEvent[]>(`/events?limit=${limit}`)
      .catch(() => [] as RunnerEvent[])
      .then((initial) => {
        if (cancelled) return;
        setEvents(initial);
        const lastId = initial.at(-1)?.id ?? 0;
        source = new EventSource(`${RUNNER_URL}/events/stream?lastEventId=${lastId}`);
        source.onmessage = (msg) => {
          const event = JSON.parse(msg.data) as RunnerEvent;
          setEvents((prev) =>
            prev.some((e) => e.id === event.id) ? prev : [...prev, event].slice(-limit)
          );
        };
      });

    return () => {
      cancelled = true;
      source?.close();
    };
  }, [limit]);

  return events;
}
