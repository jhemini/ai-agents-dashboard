'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowLeft, Copy, ExternalLink, GitBranch, GitCommit, Play, Send, Square } from 'lucide-react';
import { ModelSelect } from '../ModelSelect';
import { RUN_MODES, type AgencyWithProfile, type Run, type RunDiff, type RunRequest, type Ticket } from '../../../shared/runner';
import { runnerJson, useRunLog, useRunnerData } from '@/lib/runner';
import { AgencyDot } from '../agencies/AgencyList';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Textarea } from '../ui/textarea';
import { RequestCard } from './RequestCard';
import { RunLog } from './RunLog';
import { formatDuration, isActive, RunStatusBadge } from './runUi';

type RunDetailData = Run & { ticket: Ticket; requests: RunRequest[] };

function DiffCard({ runId, live }: { runId: string; live: boolean }) {
  const { data: diff, reload } = useRunnerData<RunDiff>(`/runs/${runId}/diff`, ['run.status']);
  if (!diff) return null;
  const added = diff.files.reduce((n, f) => n + f.added, 0);
  const removed = diff.files.reduce((n, f) => n + f.removed, 0);
  return (
    <Card
      title="Changes on this branch"
      actions={
        live && (
          <Button size="sm" variant="ghost" onClick={reload}>
            Refresh
          </Button>
        )
      }
    >
      {diff.commits.length === 0 && diff.files.length === 0 && diff.uncommitted.length === 0 ? (
        <p className="text-sm text-slate-400">No changes yet.</p>
      ) : (
        <div className="space-y-3 text-xs">
          {diff.commits.length > 0 && (
            <ul className="space-y-1">
              {diff.commits.map((c) => (
                <li key={c.sha} className="flex gap-2">
                  <GitCommit className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="font-mono text-slate-400">{c.sha}</span>
                  <span className="text-slate-800">{c.subject}</span>
                </li>
              ))}
            </ul>
          )}
          {diff.files.length > 0 && (
            <div>
              <p className="text-slate-500 mb-1">
                {diff.files.length} files · <span className="text-green-700">+{added}</span> <span className="text-red-600">−{removed}</span>
              </p>
              <ul className="font-mono space-y-0.5">
                {diff.files.map((f) => (
                  <li key={f.path} className="flex gap-2">
                    <span className="text-green-700 w-10 text-right">+{f.added}</span>
                    <span className="text-red-600 w-10 text-right">−{f.removed}</span>
                    <span className="text-slate-700 truncate">{f.path}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {diff.uncommitted.length > 0 && (
            <p className="text-amber-700">
              {diff.uncommitted.length} uncommitted change{diff.uncommitted.length > 1 ? 's' : ''} in the worktree
            </p>
          )}
        </div>
      )}
    </Card>
  );
}

export function RunDetail({ id }: { id: string }) {
  const { data: run, error } = useRunnerData<RunDetailData>(`/runs/${id}`, ['run.']);
  const { data: agencies } = useRunnerData<AgencyWithProfile[]>('/agencies');
  const events = useRunLog(id);
  const [message, setMessage] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  if (error) return <p className="p-8 text-sm text-red-600">{error}</p>;
  if (!run) return <p className="p-8 text-sm text-slate-400">Loading…</p>;

  const agency = agencies?.find((a) => a.id === run.agencyId);
  const live = isActive(run.status);
  const pending = run.requests.filter((r) => r.status === 'pending');

  const act = async (fn: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await fn();
    } catch (err) {
      setActionError((err as Error).message);
    }
  };

  const send = () =>
    act(async () => {
      await runnerJson(`/runs/${id}/message`, 'POST', { text: message });
      setMessage('');
    });

  return (
    <div className="p-8 space-y-6">
      <Link href={`/tickets`} className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700">
        <ArrowLeft className="w-3.5 h-3.5" /> Tickets
      </Link>

      <header className="flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            {agency && <AgencyDot color={agency.color} />}
            <span>{agency?.name}</span>
            <span>·</span>
            <span className="font-mono">{run.ticket.key}</span>
            {run.ticket.url && (
              <a href={run.ticket.url} target="_blank" rel="noreferrer" className="hover:text-slate-700">
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
          <h1 className="mt-1 text-xl font-semibold text-slate-900">{run.ticket.title}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-500">
            {run.agent && (
              <span className="flex items-center gap-1 text-slate-700">
                <span className="text-base leading-none">{run.agent.avatar}</span> {run.agent.name}
              </span>
            )}
            <RunStatusBadge status={run.status} role={run.role} />
            {run.model && (
              <ModelSelect
                agencyId={run.agencyId}
                value={run.model}
                allowAuto={false}
                compact
                onChange={(m) => act(() => runnerJson(`/runs/${id}/model`, 'POST', { model: m }))}
              />
            )}
            {run.role === 'dev' && run.mode && (
              <select
                value={run.mode}
                onChange={(e) => act(() => runnerJson(`/runs/${id}/mode`, 'POST', { mode: e.target.value }))}
                className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] text-slate-700"
                title={live ? 'Switch mode now (applies immediately)' : 'Mode for the next follow-up'}
              >
                {RUN_MODES.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} mode
                  </option>
                ))}
              </select>
            )}
            {run.branch && (
              <span className="flex items-center gap-1 font-mono">
                <GitBranch className="w-3.5 h-3.5" /> {run.branch}
              </span>
            )}
            {run.worktree && (
              <button className="flex items-center gap-1 hover:text-slate-700" onClick={() => navigator.clipboard?.writeText(run.worktree!)} title="Copy folder path">
                <Copy className="w-3.5 h-3.5" /> {run.workspace ? 'main folder' : 'worktree'}
              </button>
            )}
            <span>working {formatDuration(run.workingMs)}</span>
            {run.waitingMs > 0 && <span>waiting on you {formatDuration(run.waitingMs)}</span>}
            {run.numTurns > 0 && <span>{run.numTurns} turns</span>}
            {run.costUsd > 0 && <span title="Claude Code's estimate; on a subscription this counts toward your usage limits">~${run.costUsd.toFixed(2)}</span>}
          </div>
        </div>
        <div className="flex gap-2">
          {live ? (
            <Button onClick={() => act(() => runnerJson(`/runs/${id}/stop`, 'POST'))}>
              <Square className="w-4 h-4" /> Stop
            </Button>
          ) : (
            <Button onClick={() => act(() => runnerJson(`/runs/${id}/resume`, 'POST'))}>
              <Play className="w-4 h-4" /> {run.sessionId ? 'Resume' : 'Retry'}
            </Button>
          )}
        </div>
      </header>

      {actionError && <p className="text-sm text-red-600">{actionError}</p>}
      {run.error && !live && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 whitespace-pre-wrap">{run.error}</div>}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          {pending.map((r) => (
            <RequestCard key={r.id} request={r} onDone={() => {}} />
          ))}
          <Card title="Activity" bodyClassName="p-4">
            <RunLog events={events} live={live} />
          </Card>
          <div className="flex gap-2 items-end">
            <Textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && message.trim()) send();
              }}
              rows={2}
              placeholder={live ? 'Add context or redirect the agent… (⌘↵ to send)' : 'Send a follow-up — resumes the same session (⌘↵)'}
            />
            <Button variant="primary" onClick={send} disabled={!message.trim()}>
              <Send className="w-4 h-4" />
            </Button>
          </div>
        </div>

        <div className="space-y-4">
          {run.role === 'qa' && run.verdict && (
            <Card
              title={
                <span className="flex items-center gap-2">
                  QA verdict
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold uppercase ${
                      run.verdict === 'pass' ? 'bg-green-100 text-green-700' : run.verdict === 'fail' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {run.verdict}
                  </span>
                </span>
              }
              className={run.verdict === 'fail' ? 'border-red-200' : undefined}
            >
              {run.qaReport ? (
                <div className="space-y-3">
                  {run.qaReport.summary && <p className="text-sm text-slate-700">{run.qaReport.summary}</p>}
                  {run.qaReport.issues.length > 0 && (
                    <ol className="space-y-2">
                      {run.qaReport.issues.map((issue, i) => (
                        <li key={i} className="text-xs">
                          <p className="font-medium text-slate-900">
                            <span
                              className={`mr-1.5 px-1.5 py-0.5 rounded text-[10px] uppercase ${
                                issue.severity === 'high' ? 'bg-red-100 text-red-700' : issue.severity === 'medium' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {issue.severity}
                            </span>
                            {issue.title}
                          </p>
                          {issue.file && <p className="font-mono text-slate-500 mt-0.5">{issue.file}</p>}
                          {issue.details && <p className="text-slate-600 mt-0.5 whitespace-pre-wrap">{issue.details}</p>}
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              ) : (
                <p className="text-sm text-slate-500">QA didn&apos;t end with a structured verdict. Read its summary, or send a follow-up asking for the qa-report.</p>
              )}
            </Card>
          )}
          {run.summary && (
            <Card title="Agent summary">
              <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">{run.summary}</p>
            </Card>
          )}
          {run.workspace && (
            <Card title="Your main folder" className={run.workspace.restoreError ? 'border-red-300' : undefined}>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs">
                <dt className="text-slate-500">Folder</dt>
                <dd className="font-mono text-slate-800 break-all">{run.workspace.repoPath.replace(/^\/Users\/[^/]+/, '~')}</dd>
                <dt className="text-slate-500">You were on</dt>
                <dd className="font-mono text-slate-800">{run.workspace.originalRef}</dd>
                <dt className="text-slate-500">Your changes</dt>
                <dd className="text-slate-800">{run.workspace.userStash ? 'stashed during the run (never committed)' : 'none to stash'}</dd>
                {run.workspace.keepFiles.length > 0 && (
                  <>
                    <dt className="text-slate-500">Left in place</dt>
                    <dd className="font-mono text-slate-800">{run.workspace.keepFiles.join(', ')}</dd>
                  </>
                )}
                <dt className="text-slate-500">Status</dt>
                <dd className={run.workspace.restored ? 'text-green-700' : live ? 'text-blue-700' : 'text-amber-700'}>
                  {run.workspace.restored
                    ? `restored — back on ${run.workspace.originalRef}${run.workspace.userStash ? ' with your changes' : ''}`
                    : live
                      ? `on ${run.workspace.branch} while the agent works`
                      : 'not restored yet'}
                </dd>
              </dl>
              {run.workspace.restoreError && <p className="mt-3 text-xs text-red-700 whitespace-pre-wrap">{run.workspace.restoreError}</p>}
              {!live && !run.workspace.restored && (
                <Button size="sm" className="mt-3" onClick={() => act(() => runnerJson(`/runs/${id}/restore-folder`, 'POST'))}>
                  Restore my folder
                </Button>
              )}
            </Card>
          )}
          {run.worktree && <DiffCard runId={id} live={live} />}
          <Card title="Nothing leaves your machine without you">
            <p className="text-xs text-slate-500 leading-relaxed">
              Agents commit locally on <span className="font-mono">{run.branch ?? 'the ticket branch'}</span> only. Pushing, PRs, theme pushes/publishing and posts
              to ClickUp, Jira or Slack pause here for your approval; pushing to {run.baseBranch ?? 'main'}, publishing themes and merging are always refused.
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}
