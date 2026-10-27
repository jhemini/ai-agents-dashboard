'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ExternalLink, Frame, Play, Trash2, X } from 'lucide-react';
import { ModelSelect } from '../ModelSelect';
import {
  ATTENTION_LABELS,
  FALLBACK_MODEL,
  ROLE_DEFAULT_MODEL,
  RUN_MODE_LABEL,
  RUN_MODES,
  type RunMode,
  type AgencyWithProfile,
  type Project,
  type StatusCategory,
  type Ticket,
  type TicketPriority,
} from '../../../shared/runner';
import { runnerJson, useRunnerData } from '@/lib/runner';
import { formatDate } from '@/lib/utils';
import { AgencyDot } from '../agencies/AgencyList';
import { Button } from '../ui/button';
import { Field, Select } from '../ui/field';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';
import { isActive, RunStatusBadge } from '../runs/runUi';
import { CATEGORIES, PriorityIcon, SOURCE_LABEL } from './ticketUi';

const AUTO_HINT: Record<Exclude<Ticket['boardReason'], 'override'>, string> = {
  agent_running: 'agent is working on it',
  agent_done: 'Dev agent finished',
  awaiting_qa: 'Dev finished, waiting for QA',
  qa_passed: 'QA passed',
  qa_failed: 'QA found issues',
  source: 'follows ticket status',
};

function AgentSection({ ticket, role, dirty }: { ticket: Ticket; role: string; dirty: boolean }) {
  const router = useRouter();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const run = ticket.run;
  const busy = run && isActive(run.status);

  const start = async () => {
    setStarting(true);
    setError(null);
    try {
      const created = await runnerJson<{ id: string }>(`/tickets/${encodeURIComponent(ticket.id)}/runs`, 'POST', { role, message: note || undefined });
      router.push(`/runs/${created.id}`);
    } catch (err) {
      setError((err as Error).message);
      setStarting(false);
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Agent</p>
        {run && (
          <Link href={`/runs/${run.id}`} className="flex items-center gap-2 text-xs text-slate-600 hover:underline">
            <RunStatusBadge status={run.status} role={run.role} /> open run →
          </Link>
        )}
      </div>
      {!busy && (
        <>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Optional note for this run (only this run sees it)" />
          {error && <p className="text-xs text-red-600">{error}</p>}
          <div className="flex items-center gap-2">
            <Button variant="primary" onClick={start} disabled={starting || dirty || !ticket.active}>
              <Play className="w-4 h-4" /> {starting ? 'Starting…' : `Run ${role || 'dev'}`}
              {(role || 'dev') === 'dev' && !starting && <span className="text-slate-300 font-normal">· {RUN_MODE_LABEL[ticket.effectiveMode]}</span>}
            </Button>
            {dirty && <span className="text-xs text-slate-500">Save your changes first</span>}
          </div>
        </>
      )}
    </section>
  );
}

const DEFAULT_ROLES = ['dev', 'qa', 'coo', 'client', 'growth'];
const URL_PATTERN = /(https?:\/\/[^\s)<>\]]+)/g;

/** Plain text with clickable links — descriptions come from ClickUp markdown or Jira ADF. */
function Linkified({ text }: { text: string }) {
  return (
    <>
      {text.split(URL_PATTERN).map((part, i) =>
        i % 2 ? (
          <a key={i} href={part} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline break-all">
            {part}
          </a>
        ) : (
          part
        )
      )}
    </>
  );
}

export function TicketDrawer({
  ticket,
  agency,
  projects,
  onClose,
}: {
  ticket: Ticket;
  agency?: AgencyWithProfile;
  projects: Project[];
  onClose: () => void;
}) {
  const manual = ticket.source === 'manual';
  const roles = agency?.rules.rules?.roles?.length ? agency.rules.rules.roles : DEFAULT_ROLES;
  const agencyProjects = projects.filter((p) => p.agencyId === ticket.agencyId);

  const [projectId, setProjectId] = useState(ticket.projectId ?? '');
  const [role, setRole] = useState(ticket.role);
  const [brief, setBrief] = useState(ticket.brief);
  const [runMode, setRunMode] = useState<RunMode | ''>(ticket.runMode ?? '');
  const [model, setModel] = useState(ticket.model ?? '');
  const { data: globalSetting } = useRunnerData<{ mode: RunMode }>('/settings/run-mode', ['ticket.']);
  const globalMode: RunMode = globalSetting?.mode ?? (ticket.modeSource === 'global' ? ticket.effectiveMode : 'auto');
  const [title, setTitle] = useState(ticket.title);
  const [description, setDescription] = useState(ticket.description);
  const [localStatus, setLocalStatus] = useState<StatusCategory | ''>(ticket.localStatus ?? '');
  const [priority, setPriority] = useState<TicketPriority>(ticket.priority);
  const [url, setUrl] = useState(ticket.url);
  const [status, setStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const dirty =
    projectId !== (ticket.projectId ?? '') ||
    role !== ticket.role ||
    brief !== ticket.brief ||
    runMode !== (ticket.runMode ?? '') ||
    model !== (ticket.model ?? '') ||
    localStatus !== (ticket.localStatus ?? '') ||
    (manual &&
      (title !== ticket.title ||
        description !== ticket.description ||
        priority !== ticket.priority ||
        url !== ticket.url));

  const save = async () => {
    setSaving(true);
    setStatus(null);
    try {
      await runnerJson(`/tickets/${encodeURIComponent(ticket.id)}`, 'PUT', {
        ...(projectId !== (ticket.projectId ?? '') ? { projectId: projectId || null } : {}),
        role,
        brief,
        ...(runMode !== (ticket.runMode ?? '') ? { runMode: runMode || null } : {}),
        ...(model !== (ticket.model ?? '') ? { model: model || null } : {}),
        ...(localStatus !== (ticket.localStatus ?? '') ? { localStatus: localStatus || null } : {}),
        ...(manual ? { title, description, priority, url } : {}),
      });
      setStatus('Saved');
    } catch (err) {
      setStatus((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!confirm(`Delete ${ticket.key}?`)) return;
    await runnerJson(`/tickets/${encodeURIComponent(ticket.id)}`, 'DELETE');
    onClose();
  };

  return (
    <aside className="fixed inset-y-0 right-0 z-40 w-full max-w-xl bg-white border-l border-slate-200 shadow-xl flex flex-col">
      <div className="flex items-start gap-3 px-6 py-4 border-b border-slate-100">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            {agency && <AgencyDot color={agency.color} />}
            <span>{agency?.name}</span>
            <span>·</span>
            <span className="font-mono">{ticket.key}</span>
            <span>·</span>
            <span>{SOURCE_LABEL[ticket.source]}</span>
            {!ticket.active && <span className="text-slate-400">(no longer in your queue)</span>}
          </div>
          {manual ? (
            <Input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 font-semibold" />
          ) : (
            <h2 className="mt-1 font-semibold text-slate-900 leading-snug">{ticket.title}</h2>
          )}
        </div>
        {ticket.url && (
          <a href={ticket.url} target="_blank" rel="noreferrer" className="text-slate-400 hover:text-slate-700" title={`Open in ${SOURCE_LABEL[ticket.source]}`}>
            <ExternalLink className="w-4 h-4" />
          </a>
        )}
        <button onClick={onClose} className="text-slate-400 hover:text-slate-700" aria-label="Close">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
        {ticket.attention.length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 space-y-1">
            {ticket.attention.map((a) => (
              <p key={a} className="flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5" /> {ATTENTION_LABELS[a]}
              </p>
            ))}
          </div>
        )}

        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-slate-500 pt-1.5">Dashboard</dt>
          <dd className="space-y-1">
            <Select value={localStatus} onChange={(e) => setLocalStatus(e.target.value as StatusCategory | '')} className="py-1 w-56">
              <option value="">Automatic ({AUTO_HINT[ticket.boardReason === 'override' ? 'source' : ticket.boardReason]})</option>
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </Select>
            <p className="text-[11px] text-slate-400">
              Only moves the ticket on this dashboard{manual ? '' : ` — ${SOURCE_LABEL[ticket.source]} isn't changed`}. A new agent run switches it back to automatic.
            </p>
          </dd>
          {!manual && (
            <>
              <dt className="text-slate-500">In {SOURCE_LABEL[ticket.source]}</dt>
              <dd>
                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-xs">{ticket.status}</span>
              </dd>
            </>
          )}
          <dt className="text-slate-500">Priority</dt>
          <dd className="flex items-center gap-1.5 capitalize">
            {manual ? (
              <Select value={priority} onChange={(e) => setPriority(e.target.value as TicketPriority)} className="py-1 w-40">
                {['urgent', 'high', 'normal', 'low', 'none'].map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </Select>
            ) : (
              <>
                <PriorityIcon priority={ticket.priority} /> {ticket.priority}
              </>
            )}
          </dd>
          {ticket.container && (
            <>
              <dt className="text-slate-500">Location</dt>
              <dd className="text-slate-700">{ticket.container}</dd>
            </>
          )}
          {ticket.dueAt && (
            <>
              <dt className="text-slate-500">Due</dt>
              <dd className="text-slate-700">{new Date(ticket.dueAt).toLocaleDateString()}</dd>
            </>
          )}
          {ticket.assignees.length > 0 && (
            <>
              <dt className="text-slate-500">Assignees</dt>
              <dd className="text-slate-700">{ticket.assignees.join(', ')}</dd>
            </>
          )}
          {ticket.tags.length > 0 && (
            <>
              <dt className="text-slate-500">Tags</dt>
              <dd className="text-slate-700">{ticket.tags.join(', ')}</dd>
            </>
          )}
          {manual && (
            <>
              <dt className="text-slate-500">Link</dt>
              <dd>
                <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Slack thread, email…" className="py-1" />
              </dd>
            </>
          )}
        </dl>

        <section className="rounded-xl border border-slate-200 p-4 space-y-3 bg-slate-50/60">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">For the agents</p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Project" hint={ticket.projectSource === 'auto' ? 'Auto-linked from where the ticket lives' : undefined}>
              <Select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">Not linked</option>
                {agencyProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="AI role">
              <Select value={role} onChange={(e) => setRole(e.target.value)}>
                {[...new Set([...roles, role].filter(Boolean))].map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Extra brief" hint="Added to the ticket for every agent: clarifications, Figma frames, things the client said elsewhere.">
            <Textarea value={brief} onChange={(e) => setBrief(e.target.value)} rows={4} />
          </Field>
          <Field label="Claude model" hint="Auto = the agent's own setting, else the role default (Dev → Opus, QA → Sonnet).">
            <ModelSelect agencyId={ticket.agencyId} value={model} onChange={setModel} autoLabel={`Auto (${ROLE_DEFAULT_MODEL[role] ?? FALLBACK_MODEL} for ${role || 'dev'} unless the agent sets one)`} />
          </Field>
          <Field
            label="Agent mode"
            hint={RUN_MODES.find((m) => m.id === (runMode || globalMode))?.description}
          >
            <Select value={runMode} onChange={(e) => setRunMode(e.target.value as RunMode | '')}>
              <option value="">Global default ({RUN_MODE_LABEL[globalMode]})</option>
              {RUN_MODES.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </Select>
          </Field>
        </section>

        <AgentSection ticket={ticket} role={role} dirty={Boolean(dirty)} />

        {ticket.figmaLinks.length > 0 && (
          <section className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Figma</p>
            {ticket.figmaLinks.map((link) => (
              <a key={link} href={link} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-xs text-blue-600 hover:underline break-all">
                <Frame className="w-3.5 h-3.5 shrink-0" /> {link}
              </a>
            ))}
          </section>
        )}

        <section className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Description</p>
          {manual ? (
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={8} />
          ) : ticket.description ? (
            <div className="text-sm text-slate-700 whitespace-pre-wrap break-words leading-relaxed">
              <Linkified text={ticket.description} />
            </div>
          ) : (
            <p className="text-sm text-slate-400">No description.</p>
          )}
        </section>

        <p className="text-[11px] text-slate-400">
          {ticket.sourceUpdatedAt && <>Updated in {SOURCE_LABEL[ticket.source]} {formatDate(ticket.sourceUpdatedAt)} · </>}
          {ticket.syncedAt ? <>Synced {formatDate(ticket.syncedAt)}</> : <>Created {formatDate(ticket.createdAt)}</>}
        </p>
      </div>

      <div className="flex items-center gap-2 px-6 py-4 border-t border-slate-100">
        {manual && (
          <Button variant="ghost" className="text-red-600" onClick={remove}>
            <Trash2 className="w-4 h-4" /> Delete
          </Button>
        )}
        <span className="ml-auto text-xs text-slate-500">{status}</span>
        <Button variant="primary" onClick={save} disabled={!dirty || saving}>
          {saving ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </aside>
  );
}
