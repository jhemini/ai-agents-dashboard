'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Columns3, GitBranch, LayoutGrid, List, Search } from 'lucide-react';
import type { AgencyWithProfile, RunWithTicket } from '../../../shared/runner';
import { useRunnerData } from '@/lib/runner';
import { cn } from '@/lib/utils';
import { AgencyDot } from '../agencies/AgencyList';
import { PageHeader } from '../PageHeader';
import { Card } from '../ui/card';
import { Select } from '../ui/field';
import { Input } from '../ui/input';
import { relativeTime } from '../tickets/ticketUi';
import { formatDuration, RunStatusBadge } from './runUi';

type Group = 'queued' | 'running' | 'waiting' | 'done' | 'ended';

const GROUPS: { id: Group; label: string; tone: string }[] = [
  { id: 'queued', label: 'Queued', tone: 'bg-slate-100/70' },
  { id: 'running', label: 'Running', tone: 'bg-blue-50 ring-1 ring-blue-100' },
  { id: 'waiting', label: 'Waiting for you', tone: 'bg-amber-50 ring-1 ring-amber-200' },
  { id: 'done', label: 'Done', tone: 'bg-green-50/60' },
  { id: 'ended', label: 'Failed / stopped', tone: 'bg-slate-100/70' },
];

/** Which column a run belongs in. Anything with an unanswered question or approval counts as waiting. */
function groupOf(run: RunWithTicket): Group {
  if (run.status === 'waiting' || run.pendingRequests > 0) return 'waiting';
  if (run.status === 'queued') return 'queued';
  if (run.status === 'starting' || run.status === 'running') return 'running';
  if (run.status === 'completed') return 'done';
  return 'ended';
}

type View = 'board' | 'tiles' | 'list';

interface Filters {
  view: View;
  agencies: string[];
  group: Group | '';
  role: string;
  search: string;
}

const DEFAULT_FILTERS: Filters = { view: 'board', agencies: [], group: '', role: '', search: '' };
const STORAGE_KEY = 'agents.filters';

function loadFilters(): Filters {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? { ...DEFAULT_FILTERS, ...JSON.parse(raw), search: '' } : DEFAULT_FILTERS;
  } catch {
    return DEFAULT_FILTERS;
  }
}

function RunTile({ run, agency, compact }: { run: RunWithTicket; agency?: AgencyWithProfile; compact?: boolean }) {
  return (
    <Link
      href={`/runs/${run.id}`}
      className={cn(
        'block bg-white rounded-lg border p-3 space-y-2 hover:shadow-sm transition-shadow',
        groupOf(run) === 'waiting' ? 'border-amber-300' : 'border-slate-200'
      )}
    >
      <div className="flex items-center gap-1.5 text-xs text-slate-500">
        {agency && <AgencyDot color={agency.color} className="w-2 h-2" />}
        <span className="truncate">{agency?.name}</span>
        <span className="font-mono ml-auto shrink-0">{run.ticket.key}</span>
      </div>
      <p className="text-sm font-medium text-slate-900 leading-snug line-clamp-2">{run.ticket.title}</p>
      <div className="flex items-center gap-1.5">
        <RunStatusBadge status={run.status} role={run.role} />
        {run.verdict && (
          <span
            className={cn(
              'px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase',
              run.verdict === 'pass' ? 'bg-green-100 text-green-700' : run.verdict === 'fail' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'
            )}
          >
            QA {run.verdict}
          </span>
        )}
      </div>
      {!compact && run.branch && (
        <p className="flex items-center gap-1 text-[11px] font-mono text-slate-500 truncate">
          <GitBranch className="w-3 h-3 shrink-0" /> {run.branch}
        </p>
      )}
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
        <span>working {formatDuration(run.workingMs)}</span>
        {run.waitingMs > 0 && <span>waiting {formatDuration(run.waitingMs)}</span>}
        {run.pendingRequests > 0 && <span className="font-medium text-amber-700">{run.pendingRequests} need you</span>}
        {run.costUsd > 0 && <span>~${run.costUsd.toFixed(2)}</span>}
        <span className="ml-auto">{relativeTime(run.updatedAt)}</span>
      </div>
      {!compact && run.error && groupOf(run) === 'ended' && <p className="text-[11px] text-red-600 line-clamp-2">{run.error}</p>}
    </Link>
  );
}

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
  const { data: runs } = useRunnerData<RunWithTicket[]>('/runs?limit=300', ['run.status', 'run.request']);
  const { data: agencies } = useRunnerData<AgencyWithProfile[]>('/agencies', ['agency.']);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time hydration from browser storage
    setFilters(loadFilters());
    setHydrated(true);
  }, []);
  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(filters));
    } catch {
      // storage unavailable — filters just won't persist
    }
  }, [filters, hydrated]);

  const set = <K extends keyof Filters>(key: K, value: Filters[K]) => setFilters((f) => ({ ...f, [key]: value }));
  const toggleAgency = (id: string) =>
    set('agencies', filters.agencies.includes(id) ? filters.agencies.filter((a) => a !== id) : [...filters.agencies, id]);

  const agencyById = new Map((agencies ?? []).map((a) => [a.id, a]));
  const all = runs ?? [];
  const roles = [...new Set(all.map((r) => r.role))].sort();
  const q = filters.search.trim().toLowerCase();
  const visible = all
    .filter((r) => !filters.agencies.length || filters.agencies.includes(r.agencyId))
    .filter((r) => !filters.group || groupOf(r) === filters.group)
    .filter((r) => !filters.role || r.role === filters.role)
    .filter((r) => !q || `${r.ticket.key} ${r.ticket.title} ${r.branch ?? ''}`.toLowerCase().includes(q));

  const counts = Object.fromEntries(GROUPS.map((g) => [g.id, all.filter((r) => groupOf(r) === g.id).length])) as Record<Group, number>;
  const shownGroups = filters.group ? GROUPS.filter((g) => g.id === filters.group) : GROUPS;

  return (
    <>
      <PageHeader title="Agents" description="Every Claude Code run: what's running, queued, waiting for you, and finished." />

      <div className="px-8 pb-4 flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input value={filters.search} onChange={(e) => set('search', e.target.value)} placeholder="Search ticket, branch…" className="pl-8 py-1.5 w-52" />
        </div>
        {agencies?.map((a) => (
          <button
            key={a.id}
            onClick={() => toggleAgency(a.id)}
            className={cn(
              'flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition-colors',
              filters.agencies.includes(a.id) ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            )}
          >
            <AgencyDot color={a.color} className="w-2 h-2" /> {a.name}
          </button>
        ))}
        <Select value={filters.group} onChange={(e) => set('group', e.target.value as Group | '')} className="w-auto py-1.5 text-xs">
          <option value="">All statuses ({all.length})</option>
          {GROUPS.map((g) => (
            <option key={g.id} value={g.id}>
              {g.label} ({counts[g.id]})
            </option>
          ))}
        </Select>
        <Select value={filters.role} onChange={(e) => set('role', e.target.value)} className="w-auto py-1.5 text-xs">
          <option value="">All roles</option>
          {roles.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </Select>
        <div className="ml-auto flex rounded-lg border border-slate-200 bg-white p-0.5">
          {(
            [
              ['board', Columns3, 'Board view'],
              ['tiles', LayoutGrid, 'Tile view'],
              ['list', List, 'List view'],
            ] as const
          ).map(([v, Icon, label]) => (
            <button
              key={v}
              onClick={() => set('view', v)}
              className={cn('p-1.5 rounded-md', filters.view === v ? 'bg-slate-900 text-white' : 'text-slate-500 hover:text-slate-700')}
              aria-label={label}
              title={label}
            >
              <Icon className="w-3.5 h-3.5" />
            </button>
          ))}
        </div>
      </div>

      <div className="px-8 pb-8">
        {runs && all.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">
            No agent runs yet. Start one from a ticket (Tickets → open a ticket → Run).
          </div>
        ) : filters.view === 'board' ? (
          <div className={cn('grid gap-4', shownGroups.length > 1 ? 'md:grid-cols-3 2xl:grid-cols-5' : 'grid-cols-1')}>
            {shownGroups.map((g) => {
              const items = visible.filter((r) => groupOf(r) === g.id);
              return (
                <section key={g.id} className={cn('rounded-xl p-3 min-h-40', g.tone)}>
                  <h3 className="flex items-center justify-between px-1 pb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {g.label} <span className="text-slate-400">{items.length}</span>
                  </h3>
                  <div className={cn('gap-2', shownGroups.length > 1 ? 'space-y-2' : 'grid sm:grid-cols-2 xl:grid-cols-4')}>
                    {items.map((r) => (
                      <RunTile key={r.id} run={r} agency={agencyById.get(r.agencyId)} compact />
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        ) : filters.view === 'tiles' ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {visible.map((r) => (
              <RunTile key={r.id} run={r} agency={agencyById.get(r.agencyId)} />
            ))}
            {visible.length === 0 && <p className="text-sm text-slate-400">No runs match these filters.</p>}
          </div>
        ) : (
          <div className="space-y-6">
            {shownGroups.map((g) => {
              const items = visible.filter((r) => groupOf(r) === g.id);
              if (!items.length) return null;
              return (
                <Card key={g.id} title={`${g.label} (${items.length})`} className={g.id === 'waiting' ? 'border-amber-300' : undefined} bodyClassName="p-0">
                  <ul className="divide-y divide-slate-100">
                    {items.map((r) => (
                      <RunRow key={r.id} run={r} agency={agencyById.get(r.agencyId)} />
                    ))}
                  </ul>
                </Card>
              );
            })}
            {visible.length === 0 && <p className="text-sm text-slate-400">No runs match these filters.</p>}
          </div>
        )}
      </div>
    </>
  );
}
