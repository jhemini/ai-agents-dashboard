'use client';

import { CheckCircle2, XCircle, Zap } from 'lucide-react';
import { runnerFetch, useRunnerEvents, useRunnerHealth } from '@/lib/runner';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { formatTime } from '@/lib/utils';

function Card({ title, children, actions }: { title: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section className="bg-white border border-slate-200 rounded-xl">
      <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100">
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        {actions}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

export function OverviewPanel() {
  const { health, checked } = useRunnerHealth();
  const events = useRunnerEvents();

  if (checked && !health) {
    return (
      <div className="mx-8 p-5 rounded-xl border border-red-200 bg-red-50 text-sm text-red-800">
        <p className="font-semibold">The runner isn&apos;t reachable.</p>
        <p className="mt-1">
          Start everything with <code className="font-mono">npm run dev</code>, or just the runner with{' '}
          <code className="font-mono">npm run dev:runner</code>.
        </p>
      </div>
    );
  }

  return (
    <div className="px-8 pb-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
      <div className="space-y-6">
        <Card title="Runner">
          {health ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-slate-500">Version</dt>
              <dd className="text-slate-900">{health.version}</dd>
              <dt className="text-slate-500">Uptime</dt>
              <dd className="text-slate-900">{Math.floor(health.uptimeSec / 60)}m {health.uptimeSec % 60}s</dd>
              <dt className="text-slate-500">Database</dt>
              <dd className="text-slate-900 font-mono text-xs break-all">{health.dbPath}</dd>
            </dl>
          ) : (
            <p className="text-sm text-slate-400">Connecting…</p>
          )}
        </Card>

        <Card title="Local tools">
          <ul className="space-y-2.5">
            {health?.tools.map((t) => (
              <li key={t.name} className="flex items-center gap-2.5 text-sm">
                {t.found ? (
                  <CheckCircle2 className="w-4 h-4 text-green-600 shrink-0" />
                ) : (
                  <XCircle className="w-4 h-4 text-red-500 shrink-0" />
                )}
                <span className="font-medium text-slate-900 w-16">{t.name}</span>
                <span className="text-slate-500 truncate">{t.found ? t.version ?? t.path : 'not found on PATH'}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card
        title="Live events"
        actions={
          <Button size="sm" variant="ghost" onClick={() => runnerFetch('/events/ping', { method: 'POST' })}>
            <Zap className="w-3.5 h-3.5" /> Ping
          </Button>
        }
      >
        {events.length === 0 ? (
          <p className="text-sm text-slate-400">No events yet.</p>
        ) : (
          <ol className="space-y-2 max-h-[60vh] overflow-y-auto">
            {[...events].reverse().map((e) => (
              <li key={e.id} className="flex items-center gap-3 text-sm">
                <span className="text-xs text-slate-400 tabular-nums w-16 shrink-0">{formatTime(new Date(e.ts))}</span>
                <Badge variant={e.type.startsWith('secret') ? 'warning' : 'info'}>{e.type}</Badge>
                <span className="text-slate-500 truncate font-mono text-xs">
                  {Object.keys(e.payload).length ? JSON.stringify(e.payload) : ''}
                </span>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  );
}
