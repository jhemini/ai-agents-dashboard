'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ChevronRight, Columns3, List, Pencil, Plus, Search } from 'lucide-react';
import { FALLBACK_MODEL, ROLE_DEFAULT_MODEL, ROLE_LABELS, type AgencyWithProfile, type RunWithTicket, type TeamAgent } from '../../../shared/runner';
import { useRunnerData } from '@/lib/runner';
import { cn } from '@/lib/utils';
import { AgencyDot } from '../agencies/AgencyList';
import { PageHeader } from '../PageHeader';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Select } from '../ui/field';
import { Input } from '../ui/input';
import { relativeTime } from '../tickets/ticketUi';
import { AgentEditor, newAgentDraft, type AgentDraft } from './AgentEditor';
import { formatDuration, isActive, RunStatusBadge } from './runUi';

type Group = 'queued' | 'running' | 'waiting' | 'done' | 'ended';

const GROUPS: { id: Group; label: string; tone: string }[] = [
  { id: 'queued', label: 'Queued', tone: 'bg-slate-100/70' },
  { id: 'running', label: 'Being worked on', tone: 'bg-blue-50 ring-1 ring-blue-100' },
  { id: 'waiting', label: 'Waiting for you', tone: 'bg-amber-50 ring-1 ring-amber-200' },
  { id: 'done', label: 'Done', tone: 'bg-green-50/60' },
  { id: 'ended', label: 'Failed / stopped', tone: 'bg-slate-100/70' },
];

function groupOf(run: RunWithTicket): Group {
  if (run.status === 'waiting' || run.pendingRequests > 0) return 'waiting';
  if (run.status === 'queued') return 'queued';
  if (run.status === 'starting' || run.status === 'running') return 'running';
  if (run.status === 'completed') return 'done';
  return 'ended';
}

/** All runs on one ticket, oldest first; `current` is the most recently active one. */
interface TicketWork {
  ticketId: string;
  ticket: RunWithTicket['ticket'];
  agencyId: string;
  runs: RunWithTicket[];
  current: RunWithTicket;
}

function byTicket(runs: RunWithTicket[]): TicketWork[] {
  const map = new Map<string, RunWithTicket[]>();
  for (const r of runs) map.set(r.ticketId, [...(map.get(r.ticketId) ?? []), r]);
  return [...map.entries()]
    .map(([ticketId, list]) => {
      const sorted = [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      const current = [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
      return { ticketId, ticket: current.ticket, agencyId: current.agencyId, runs: sorted, current };
    })
    .sort((a, b) => b.current.updatedAt.localeCompare(a.current.updatedAt));
}

function Avatar({ agent, size = 'md' }: { agent: { avatar: string; color: string; name: string }; size?: 'sm' | 'md' }) {
  return (
    <span
      className={cn('inline-flex items-center justify-center rounded-full shrink-0', size === 'md' ? 'w-9 h-9 text-lg' : 'w-5 h-5 text-[11px]')}
      style={{ backgroundColor: `${agent.color}22`, boxShadow: `inset 0 0 0 1.5px ${agent.color}` }}
      title={agent.name}
    >
      {agent.avatar || agent.name.slice(0, 1)}
    </span>
  );
}

function runLabel(r: RunWithTicket) {
  const who = r.agent ? r.agent.name : ROLE_LABELS[r.role] ?? r.role;
  if (r.role === 'qa' && r.verdict) return `${who} — QA ${r.verdict === 'pass' ? 'passed' : r.verdict === 'fail' ? 'failed' : 'unclear'}`;
  const verb = { queued: 'queued', starting: 'starting', running: 'working', waiting: 'waiting for you', completed: 'finished', failed: 'failed', stopped: 'stopped', interrupted: 'interrupted' }[r.status];
  return `${who} — ${verb}`;
}

function History({ work }: { work: TicketWork }) {
  return (
    <ol className="mt-2 space-y-1 border-l border-slate-200 pl-3">
      {work.runs.map((r) => (
        <li key={r.id} className="relative">
          <span className={cn('absolute -left-[17px] top-1.5 w-2 h-2 rounded-full', r.verdict === 'fail' || r.status === 'failed' ? 'bg-red-400' : r.verdict === 'pass' || r.status === 'completed' ? 'bg-green-500' : isActive(r.status) ? 'bg-blue-500' : 'bg-slate-300')} />
          <Link href={`/runs/${r.id}`} className="flex items-center gap-1.5 text-[11px] text-slate-600 hover:text-slate-900">
            {r.agent && <Avatar agent={r.agent} size="sm" />}
            <span className="truncate">{runLabel(r)}</span>
            <span className="ml-auto shrink-0 text-slate-400">{formatDuration(r.workingMs)} · {relativeTime(r.updatedAt)}</span>
          </Link>
        </li>
      ))}
    </ol>
  );
}

function TicketCard({ work, agency }: { work: TicketWork; agency?: AgencyWithProfile }) {
  const [open, setOpen] = useState(false);
  const { current } = work;
  const totalMs = work.runs.reduce((n, r) => n + r.workingMs, 0);
  return (
    <div className={cn('bg-white rounded-lg border p-3 space-y-2', groupOf(current) === 'waiting' ? 'border-amber-300' : 'border-slate-200')}>
      <Link href={`/runs/${current.id}`} className="block space-y-2">
        <div className="flex items-center gap-1.5 text-xs text-slate-500">
          {agency && <AgencyDot color={agency.color} className="w-2 h-2" />}
          <span className="truncate">{agency?.name}</span>
          <span className="font-mono ml-auto shrink-0">{work.ticket.key}</span>
        </div>
        <p className="text-sm font-medium text-slate-900 leading-snug line-clamp-2">{work.ticket.title}</p>
        <div className="flex items-center gap-2">
          {current.agent && <Avatar agent={current.agent} size="sm" />}
          <span className="text-xs text-slate-700 truncate">{current.agent?.name ?? ROLE_LABELS[current.role] ?? current.role}</span>
          <RunStatusBadge status={current.status} role={current.role} className="ml-auto" />
        </div>
        {current.role === 'qa' && current.verdict && (
          <p className={cn('text-[11px] font-medium', current.verdict === 'pass' ? 'text-green-700' : current.verdict === 'fail' ? 'text-red-600' : 'text-amber-700')}>
            {current.verdict === 'pass' ? 'QA passed' : current.verdict === 'fail' ? 'QA found issues' : 'QA gave no clear verdict — check its summary'}
          </p>
        )}
        {current.pendingRequests > 0 && <p className="text-[11px] font-medium text-amber-700">{current.pendingRequests} need you</p>}
      </Link>
      {work.runs.length > 1 && (
        <div>
          <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-800">
            <ChevronRight className={cn('w-3 h-3 transition-transform', open && 'rotate-90')} />
            History · {work.runs.length} steps · {formatDuration(totalMs)} total
          </button>
          {open && <History work={work} />}
        </div>
      )}
    </div>
  );
}

function AgentCard({ agent, runs, queued, agency, onEdit }: { agent: TeamAgent; runs: RunWithTicket[]; queued: number; agency?: AgencyWithProfile; onEdit: () => void }) {
  const mine = runs.filter((r) => r.agent?.id === agent.id);
  const current = mine.find((r) => isActive(r.status));
  const done = mine.filter((r) => r.status === 'completed').length;
  const today = new Date().toISOString().slice(0, 10);
  const todayMs = mine.filter((r) => r.updatedAt.startsWith(today)).reduce((n, r) => n + r.workingMs, 0);
  const waiting = current && (current.status === 'waiting' || current.pendingRequests > 0);

  return (
    <div className={cn('bg-white rounded-xl border p-4 flex gap-3', !agent.active && 'opacity-60', waiting ? 'border-amber-300' : 'border-slate-200')}>
      <Avatar agent={agent} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <p className="font-semibold text-slate-900 truncate">{agent.name}</p>
          <span className="text-[11px] text-slate-500">
            · {ROLE_LABELS[agent.role] ?? agent.role} · {agent.model || `${ROLE_DEFAULT_MODEL[agent.role] ?? FALLBACK_MODEL} (auto)`}
          </span>
          <button onClick={onEdit} className="ml-auto text-slate-300 hover:text-slate-600" aria-label={`Edit ${agent.name}`}>
            <Pencil className="w-3.5 h-3.5" />
          </button>
        </div>
        <p className="flex items-center gap-1 text-[11px] text-slate-400">
          {agency && <AgencyDot color={agency.color} className="w-1.5 h-1.5" />} {agency?.name}
        </p>
        <div className="mt-2 text-xs">
          {!agent.active ? (
            <span className="text-slate-400">Off — not taking tickets</span>
          ) : current ? (
            <Link href={`/runs/${current.id}`} className={cn('block truncate hover:underline', waiting ? 'text-amber-700' : 'text-blue-700')}>
              {waiting ? 'Waiting for you on ' : current.role === 'qa' ? 'Checking ' : 'Working on '}
              <span className="font-mono">{current.ticket.key}</span> · {current.ticket.title}
            </Link>
          ) : (
            <span className="text-green-700">Available</span>
          )}
        </div>
        <p className="mt-1 text-[11px] text-slate-400">
          {done} done · {formatDuration(todayMs)} today{queued > 0 ? ` · ${queued} queued for ${ROLE_LABELS[agent.role] ?? agent.role}` : ''}
        </p>
      </div>
    </div>
  );
}

interface Filters {
  view: 'board' | 'list';
  agencies: string[];
  role: string;
  search: string;
}
const DEFAULT_FILTERS: Filters = { view: 'board', agencies: [], role: '', search: '' };
const STORAGE_KEY = 'agents.filters.v2';

export function AgentsView() {
  const { data: runs } = useRunnerData<RunWithTicket[]>('/runs?limit=400', ['run.status', 'run.request', 'team.']);
  const { data: team } = useRunnerData<TeamAgent[]>('/team', ['team.']);
  const { data: agencies } = useRunnerData<AgencyWithProfile[]>('/agencies', ['agency.']);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [hydrated, setHydrated] = useState(false);
  const [editing, setEditing] = useState<AgentDraft | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time hydration from browser storage
      if (raw) setFilters({ ...DEFAULT_FILTERS, ...JSON.parse(raw), search: '' });
    } catch {
      // storage unavailable
    }
    setHydrated(true);
  }, []);
  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(filters));
    } catch {
      // storage unavailable
    }
  }, [filters, hydrated]);

  const set = <K extends keyof Filters>(key: K, value: Filters[K]) => setFilters((f) => ({ ...f, [key]: value }));
  const toggleAgency = (id: string) =>
    set('agencies', filters.agencies.includes(id) ? filters.agencies.filter((a) => a !== id) : [...filters.agencies, id]);

  const agencyById = new Map((agencies ?? []).map((a) => [a.id, a]));
  const inAgency = (agencyId: string) => !filters.agencies.length || filters.agencies.includes(agencyId);
  const allRuns = runs ?? [];
  const members = (team ?? []).filter((a) => inAgency(a.agencyId) && (!filters.role || a.role === filters.role));
  const roles = [...new Set([...(team ?? []).map((a) => a.role), ...allRuns.map((r) => r.role)])].sort();

  const q = filters.search.trim().toLowerCase();
  const work = byTicket(allRuns)
    .filter((w) => inAgency(w.agencyId))
    .filter((w) => !filters.role || w.current.role === filters.role)
    .filter((w) => !q || `${w.ticket.key} ${w.ticket.title}`.toLowerCase().includes(q));
  const queuedFor = (agencyId: string, role: string) => allRuns.filter((r) => r.status === 'queued' && r.agencyId === agencyId && r.role === role).length;

  return (
    <>
      <PageHeader
        title="Agents"
        description="Your team: who's working on what right now, and every ticket's progress with its full history inside the card."
        actions={
          <Button variant="primary" onClick={() => setEditing(newAgentDraft(filters.agencies[0] ?? agencies?.[0]?.id ?? ''))} disabled={!agencies?.length}>
            <Plus className="w-4 h-4" /> Add agent
          </Button>
        }
      />

      <div className="px-8 pb-4 flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input value={filters.search} onChange={(e) => set('search', e.target.value)} placeholder="Search tickets…" className="pl-8 py-1.5 w-52" />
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
        <Select value={filters.role} onChange={(e) => set('role', e.target.value)} className="w-auto py-1.5 text-xs">
          <option value="">All roles</option>
          {roles.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r] ?? r}
            </option>
          ))}
        </Select>
      </div>

      <div className="px-8 pb-8 space-y-8">
        <section>
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">Team</h2>
          {members.length === 0 ? (
            <p className="text-sm text-slate-400">No agents yet — add one to give this agency a team.</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {members.map((a) => (
                <AgentCard
                  key={a.id}
                  agent={a}
                  runs={allRuns}
                  queued={queuedFor(a.agencyId, a.role)}
                  agency={agencyById.get(a.agencyId)}
                  onEdit={() => setEditing({ ...a })}
                />
              ))}
            </div>
          )}
        </section>

        <section>
          <div className="flex items-center mb-3">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Tickets</h2>
            <div className="ml-auto flex rounded-lg border border-slate-200 bg-white p-0.5">
              {(
                [
                  ['board', Columns3, 'Board view'],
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

          {runs && work.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">
              No agent work yet. Start one from a ticket (Tickets → open a ticket → Run).
            </div>
          ) : filters.view === 'board' ? (
            <div className="grid gap-4 md:grid-cols-3 2xl:grid-cols-5">
              {GROUPS.map((g) => {
                const items = work.filter((w) => groupOf(w.current) === g.id);
                return (
                  <section key={g.id} className={cn('rounded-xl p-3 min-h-40', g.tone)}>
                    <h3 className="flex items-center justify-between px-1 pb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      {g.label} <span className="text-slate-400">{items.length}</span>
                    </h3>
                    <div className="space-y-2">
                      {items.map((w) => (
                        <TicketCard key={w.ticketId} work={w} agency={agencyById.get(w.agencyId)} />
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          ) : (
            <div className="space-y-6">
              {GROUPS.map((g) => {
                const items = work.filter((w) => groupOf(w.current) === g.id);
                if (!items.length) return null;
                return (
                  <Card key={g.id} title={`${g.label} (${items.length})`} className={g.id === 'waiting' ? 'border-amber-300' : undefined} bodyClassName="p-3 grid gap-2 lg:grid-cols-2">
                    {items.map((w) => (
                      <TicketCard key={w.ticketId} work={w} agency={agencyById.get(w.agencyId)} />
                    ))}
                  </Card>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {editing && agencies && <AgentEditor key={editing.id ?? 'new'} draft={editing} agencies={agencies} onClose={() => setEditing(null)} />}
    </>
  );
}
