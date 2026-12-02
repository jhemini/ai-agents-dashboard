'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, LayoutGrid, List, Plus, RefreshCw, Search } from 'lucide-react';
import type { AgencyWithProfile, Project, Ticket, TicketSyncState } from '../../../shared/runner';
import { runnerJson, useRunnerData } from '@/lib/runner';
import { cn } from '@/lib/utils';
import { AgencyDot } from '../agencies/AgencyList';
import { PageHeader } from '../PageHeader';
import { Button } from '../ui/button';
import { Select } from '../ui/field';
import { Input } from '../ui/input';
import { NewTicketModal } from './NewTicketModal';
import { TicketCard } from './TicketCard';
import { TicketDrawer } from './TicketDrawer';
import { BOARD_COLUMNS, BOARD_LABEL, dueLabel, PRIORITY_RANK, PriorityIcon, relativeTime, RoleBadge } from './ticketUi';

interface Filters {
  view: 'board' | 'list';
  agencies: string[];
  board: string;
  status: string;
  role: string;
  projectId: string;
  assignee: string;
  attentionOnly: boolean;
  showInactive: boolean;
  search: string;
}

const DEFAULT_FILTERS: Filters = {
  view: 'board',
  agencies: [],
  board: '',
  status: '',
  role: '',
  projectId: '',
  assignee: '',
  attentionOnly: false,
  showInactive: false,
  search: '',
};

const STORAGE_KEY = 'tickets.filters';

// Per-viewer convenience only; the page works fine without it.
function loadFilters(): Filters {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? { ...DEFAULT_FILTERS, ...JSON.parse(raw), search: '' } : DEFAULT_FILTERS;
  } catch {
    return DEFAULT_FILTERS;
  }
}

function sortTickets(a: Ticket, b: Ticket) {
  return (
    PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
    (a.dueAt ?? '9999').localeCompare(b.dueAt ?? '9999') ||
    (b.sourceUpdatedAt ?? b.updatedAt).localeCompare(a.sourceUpdatedAt ?? a.updatedAt)
  );
}

function SyncBar({ states, agencies }: { states: TicketSyncState[]; agencies: AgencyWithProfile[] }) {
  const [syncing, setSyncing] = useState(false);
  const relevant = states.filter((s) => s.source !== 'none');
  const syncAll = async () => {
    setSyncing(true);
    try {
      await runnerJson('/tickets/sync', 'POST');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-8 pb-4 text-xs">
      {relevant.map((s) => {
        const agency = agencies.find((a) => a.id === s.agencyId);
        return (
          <span key={s.agencyId} className="flex items-center gap-1.5">
            {agency && <AgencyDot color={agency.color} className="w-2 h-2" />}
            <span className="font-medium text-slate-700">{agency?.name}</span>
            {s.syncing ? (
              <span className="text-slate-400">syncing…</span>
            ) : s.lastError ? (
              <Link href={`/agencies/${s.agencyId}`} className="text-amber-700 hover:underline" title={s.lastError}>
                {s.lastError.startsWith('No ') ? 'token needed' : 'sync failed'}
              </Link>
            ) : (
              <span className="text-slate-400">
                {s.matched} tickets · {relativeTime(s.lastSyncedAt)}
              </span>
            )}
          </span>
        );
      })}
      <Button size="sm" variant="ghost" onClick={syncAll} disabled={syncing} className="ml-auto">
        <RefreshCw className={cn('w-3.5 h-3.5', syncing && 'animate-spin')} /> Sync now
      </Button>
    </div>
  );
}

export function TicketsView() {
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [hydrated, setHydrated] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // Restore saved filters after mount (localStorage isn't available during SSR).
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

  const { data: tickets } = useRunnerData<Ticket[]>(`/tickets${filters.showInactive ? '?inactive=1' : ''}`, ['ticket', 'project.', 'run.status', 'run.request']);
  const { data: agencies } = useRunnerData<AgencyWithProfile[]>('/agencies', ['agency.']);
  const { data: projects } = useRunnerData<Project[]>('/projects', ['project.']);
  const { data: syncStates } = useRunnerData<TicketSyncState[]>('/tickets/sync', ['tickets.', 'agency.']);

  const agencyById = useMemo(() => new Map((agencies ?? []).map((a) => [a.id, a])), [agencies]);
  const projectById = useMemo(() => new Map((projects ?? []).map((p) => [p.id, p])), [projects]);

  const all = tickets ?? [];
  const statuses = [...new Set(all.map((t) => t.status))].sort();
  const roles = [...new Set(all.map((t) => t.role).filter(Boolean))].sort();
  const assignees = [...new Set(all.flatMap((t) => t.assignees))].sort();

  const q = filters.search.trim().toLowerCase();
  const visible = all
    .filter((t) => !filters.agencies.length || filters.agencies.includes(t.agencyId))
    .filter((t) => !filters.board || t.board === filters.board)
    .filter((t) => !filters.status || t.status === filters.status)
    .filter((t) => !filters.role || t.role === filters.role)
    .filter((t) => !filters.projectId || (filters.projectId === '__none__' ? !t.projectId : t.projectId === filters.projectId))
    .filter((t) => !filters.assignee || t.assignees.includes(filters.assignee))
    .filter((t) => !filters.attentionOnly || t.attention.length > 0)
    .filter((t) => !q || `${t.key} ${t.title} ${t.container}`.toLowerCase().includes(q))
    .sort(sortTickets);

  const attentionCount = all.filter((t) => t.attention.length > 0).length;
  const selected = all.find((t) => t.id === selectedId);

  const toggleAgency = (id: string) =>
    set('agencies', filters.agencies.includes(id) ? filters.agencies.filter((a) => a !== id) : [...filters.agencies, id]);

  return (
    <>
      <PageHeader
        title="Tickets"
        description="Everything assigned to you across agencies, filtered by each agency's AGENCY.md pick statuses."
        actions={
          <Button variant="primary" onClick={() => setCreating(true)} disabled={!agencies?.length}>
            <Plus className="w-4 h-4" /> New ticket
          </Button>
        }
      />
      {syncStates && agencies && <SyncBar states={syncStates} agencies={agencies} />}

      <div className="px-8 pb-4 flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input value={filters.search} onChange={(e) => set('search', e.target.value)} placeholder="Search key, title…" className="pl-8 py-1.5 w-56" />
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
        <Select value={filters.board} onChange={(e) => set('board', e.target.value)} className="w-auto py-1.5 text-xs">
          <option value="">All on dashboard</option>
          {BOARD_COLUMNS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label} ({all.filter((t) => t.board === c.id).length})
            </option>
          ))}
        </Select>
        <Select value={filters.status} onChange={(e) => set('status', e.target.value)} className="w-auto py-1.5 text-xs">
          <option value="">All ticket statuses</option>
          {statuses.map((s) => (
            <option key={s} value={s}>
              {s}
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
        <Select value={filters.projectId} onChange={(e) => set('projectId', e.target.value)} className="w-auto py-1.5 text-xs">
          <option value="">All projects</option>
          <option value="__none__">Not linked</option>
          {projects?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
        {assignees.length > 1 && (
          <Select value={filters.assignee} onChange={(e) => set('assignee', e.target.value)} className="w-auto py-1.5 text-xs">
            <option value="">All assignees</option>
            {assignees.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </Select>
        )}
        <button
          onClick={() => set('attentionOnly', !filters.attentionOnly)}
          className={cn(
            'flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs',
            filters.attentionOnly ? 'border-amber-400 bg-amber-100 text-amber-800' : 'border-slate-200 bg-white text-slate-600'
          )}
        >
          <AlertTriangle className="w-3.5 h-3.5" /> Needs attention ({attentionCount})
        </button>
        <label className="flex items-center gap-1.5 text-xs text-slate-600 ml-1">
          <input type="checkbox" checked={filters.showInactive} onChange={(e) => set('showInactive', e.target.checked)} />
          Show closed / unassigned
        </label>
        <div className="ml-auto flex rounded-lg border border-slate-200 bg-white p-0.5">
          {(['board', 'list'] as const).map((v) => (
            <button
              key={v}
              onClick={() => set('view', v)}
              className={cn('p-1.5 rounded-md', filters.view === v ? 'bg-slate-900 text-white' : 'text-slate-500 hover:text-slate-700')}
              aria-label={`${v} view`}
            >
              {v === 'board' ? <LayoutGrid className="w-3.5 h-3.5" /> : <List className="w-3.5 h-3.5" />}
            </button>
          ))}
        </div>
      </div>

      <div className="px-8 pb-8">
        {tickets && all.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">
            No tickets yet. Add each agency&apos;s ClickUp or Jira credentials on its{' '}
            <Link href="/agencies" className="text-slate-900 underline">
              Integrations tab
            </Link>
            , or create a manual ticket.
          </div>
        ) : filters.view === 'board' ? (
          <div className="grid gap-4 md:grid-cols-3 2xl:grid-cols-5">
            {BOARD_COLUMNS.map((c) => {
              const items = visible.filter((t) => t.board === c.id);
              return (
                <section key={c.id} className={cn('rounded-xl p-3 min-h-40', c.id === 'running' ? 'bg-blue-50 ring-1 ring-blue-100' : 'bg-slate-100/70')}>
                  <h3 className="flex items-center justify-between px-1 pb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {c.label} <span className="text-slate-400">{items.length}</span>
                  </h3>
                  <div className="space-y-2">
                    {items.map((t) => (
                      <TicketCard
                        key={t.id}
                        ticket={t}
                        agency={agencyById.get(t.agencyId)}
                        project={t.projectId ? projectById.get(t.projectId) : undefined}
                        onOpen={() => setSelectedId(t.id)}
                        selected={t.id === selectedId}
                      />
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500 border-b border-slate-100">
                  <th className="px-4 py-2.5 font-medium">Ticket</th>
                  <th className="px-4 py-2.5 font-medium">Dashboard</th>
                  <th className="px-4 py-2.5 font-medium">Ticket status</th>
                  <th className="px-4 py-2.5 font-medium">Role</th>
                  <th className="px-4 py-2.5 font-medium">Project</th>
                  <th className="px-4 py-2.5 font-medium">Due</th>
                  <th className="px-4 py-2.5 font-medium">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visible.map((t) => {
                  const agency = agencyById.get(t.agencyId);
                  const due = dueLabel(t.dueAt);
                  return (
                    <tr
                      key={t.id}
                      onClick={() => setSelectedId(t.id)}
                      className={cn('cursor-pointer hover:bg-slate-50', t.attention.length && 'bg-amber-50/50', !t.active && 'opacity-60')}
                    >
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          {agency && <AgencyDot color={agency.color} className="w-2 h-2" />}
                          <span className="font-mono text-xs text-slate-500 shrink-0">{t.key}</span>
                          <PriorityIcon priority={t.priority} />
                          <span className="text-slate-900 truncate max-w-md">{t.title}</span>
                          {t.attention.length > 0 && <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-xs whitespace-nowrap">
                        <span className={cn('font-medium', t.board === 'running' ? 'text-blue-700' : t.board === 'done' ? 'text-green-700' : 'text-slate-700')}>
                          {BOARD_LABEL[t.board]}
                        </span>
                        {t.boardReason === 'override' && <span className="ml-1 text-slate-400">(set by you)</span>}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-600 whitespace-nowrap">{t.status}</td>
                      <td className="px-4 py-2.5">
                        <RoleBadge role={t.role} />
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-600 whitespace-nowrap">
                        {t.projectId ? projectById.get(t.projectId)?.name : <span className="text-slate-400">—</span>}
                      </td>
                      <td className={cn('px-4 py-2.5 text-xs whitespace-nowrap', due?.overdue ? 'text-red-600' : 'text-slate-600')}>{due?.text ?? '—'}</td>
                      <td className="px-4 py-2.5 text-xs text-slate-400 whitespace-nowrap">{relativeTime(t.sourceUpdatedAt ?? t.updatedAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {visible.length === 0 && <p className="p-6 text-center text-sm text-slate-400">No tickets match these filters.</p>}
          </div>
        )}
      </div>

      {selected && (
        <TicketDrawer
          key={`${selected.id}:${selected.updatedAt}`}
          ticket={selected}
          agency={agencyById.get(selected.agencyId)}
          projects={projects ?? []}
          onClose={() => setSelectedId(null)}
        />
      )}
      {creating && agencies && (
        <NewTicketModal
          agencies={agencies}
          projects={projects ?? []}
          onClose={() => setCreating(false)}
          onCreated={(t) => {
            setCreating(false);
            setSelectedId(t.id);
          }}
        />
      )}
    </>
  );
}
