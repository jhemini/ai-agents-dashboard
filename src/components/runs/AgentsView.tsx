'use client';

import Link from 'next/link';
import type { AgencyWithProfile, RunWithTicket } from '../../../shared/runner';
import { useRunnerData } from '@/lib/runner';
import { AgencyDot } from '../agencies/AgencyList';
import { PageHeader } from '../PageHeader';
import { Card } from '../ui/card';
import { relativeTime } from '../tickets/ticketUi';
import { formatDuration, isActive, RunStatusBadge } from './runUi';

function RunRow({ run, agency }: { run: RunWithTicket; agency?: AgencyWithProfile }) {
  return (
    <li>
      <Link href={`/runs/${run.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-slate-50">
        {agency && <AgencyDot color={agency.color} />}
        <span className="font-mono text-xs text-slate-500 shrink-0">{run.ticket.key}</span>
        <span className="text-sm text-slate-900 truncate flex-1">{run.ticket.title}</span>
        {run.pendingRequests > 0 && <span className="text-xs font-medium text-amber-700">{run.pendingRequests} waiting</span>}
        <span className="text-xs text-slate-400 w-20 text-right">{formatDuration(run.workingMs)}</span>
        <span className="text-xs text-slate-400 w-16 text-right">{relativeTime(run.updatedAt)}</span>
        <RunStatusBadge status={run.status} role={run.role} className="w-40 justify-center" />
      </Link>
    </li>
  );
}

export function AgentsView() {
  const { data: runs } = useRunnerData<RunWithTicket[]>('/runs', ['run.status', 'run.request']);
  const { data: agencies } = useRunnerData<AgencyWithProfile[]>('/agencies');
  const agencyById = new Map((agencies ?? []).map((a) => [a.id, a]));
  const activeRuns = runs?.filter((r) => isActive(r.status)) ?? [];
  const waiting = activeRuns.filter((r) => r.status === 'waiting' || r.pendingRequests > 0);
  const recent = runs?.filter((r) => !isActive(r.status)) ?? [];

  return (
    <>
      <PageHeader title="Agents" description="Every Claude Code run: who's working on what, who's waiting for you, and what finished." />
      <div className="px-8 pb-8 space-y-6">
        {waiting.length > 0 && (
          <Card title={`Waiting for you (${waiting.length})`} className="border-amber-300" bodyClassName="p-0">
            <ul className="divide-y divide-slate-100">
              {waiting.map((r) => (
                <RunRow key={r.id} run={r} agency={agencyById.get(r.agencyId)} />
              ))}
            </ul>
          </Card>
        )}
        <Card title={`Active (${activeRuns.length})`} bodyClassName="p-0">
          {activeRuns.length === 0 ? (
            <p className="p-5 text-sm text-slate-400">No agents running. Start one from a ticket (Tickets → open a ticket → Run).</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {activeRuns.map((r) => (
                <RunRow key={r.id} run={r} agency={agencyById.get(r.agencyId)} />
              ))}
            </ul>
          )}
        </Card>
        {recent.length > 0 && (
          <Card title="Recent" bodyClassName="p-0">
            <ul className="divide-y divide-slate-100">
              {recent.map((r) => (
                <RunRow key={r.id} run={r} agency={agencyById.get(r.agencyId)} />
              ))}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}
