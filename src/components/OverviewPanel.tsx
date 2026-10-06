'use client';

import Link from 'next/link';
import { AlertTriangle, CheckCircle2, XCircle, Zap } from 'lucide-react';
import type { AgencyWithProfile } from '../../shared/runner';
import { runnerFetch, useRunnerData, useRunnerEvents, useRunnerHealth } from '@/lib/runner';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { Card } from './ui/card';
import { formatTime } from '@/lib/utils';

interface Attention {
  key: string;
  agency: AgencyWithProfile;
  message: string;
}

function attentionItems(agencies: AgencyWithProfile[]): Attention[] {
  return agencies.flatMap((agency) => {
    const items: Attention[] = [];
    if (!agency.profile.account.email) items.push({ key: `${agency.id}:login`, agency, message: 'Claude profile is not logged in' });
    for (const m of agency.profile.mcp.filter((m) => m.needsReconnect)) {
      items.push({ key: `${agency.id}:mcp:${m.name}`, agency, message: `Reconnect ${m.name.replace(/^claude\.ai /, '')}` });
    }
    if (!agency.rules.exists) items.push({ key: `${agency.id}:rules`, agency, message: 'No AGENCY.md rules file yet' });
    else if (agency.rules.error) items.push({ key: `${agency.id}:rules`, agency, message: `AGENCY.md: ${agency.rules.error}` });
    const source = agency.integrations.find((i) => i.kind === agency.ticketSource);
    if (source && !source.configured) items.push({ key: `${agency.id}:token`, agency, message: `${source.kind === 'jira' ? 'Jira' : 'ClickUp'} token not set` });
    return items;
  });
}

function AttentionCard({ gitProblem }: { gitProblem: string | null }) {
  const { data: agencies } = useRunnerData<AgencyWithProfile[]>('/agencies', ['agency.', 'mcp.', 'secret.']);
  if (!agencies) return null;
  const items = attentionItems(agencies);
  if (gitProblem) items.unshift({ key: 'git', agency: { id: '', name: 'git' } as AgencyWithProfile, message: gitProblem });
  return (
    <Card title={items.length ? `Needs your attention (${items.length})` : 'Needs your attention'} className={items.length ? 'border-amber-300' : undefined}>
      {items.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-slate-500">
          <CheckCircle2 className="w-4 h-4 text-green-600" /> All clear
        </p>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => (
            <li key={item.key}>
              <Link href={item.agency.id ? `/agencies/${item.agency.id}` : '/'} className="flex items-center gap-2.5 text-sm hover:underline">
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                <span className="font-medium text-slate-900 shrink-0">{item.agency.name}</span>
                <span className="text-slate-600 truncate">{item.message}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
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
        <AttentionCard gitProblem={health?.gitProblem ?? null} />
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
