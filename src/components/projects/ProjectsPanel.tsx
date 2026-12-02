'use client';

import { useState } from 'react';
import { GitBranch, Plus } from 'lucide-react';
import type { Agency, ProjectSuggestion, ProjectWithDetection } from '../../../shared/runner';
import { runnerJson, useRunnerData } from '@/lib/runner';
import { AgencyDot } from '../agencies/AgencyList';
import { PageHeader } from '../PageHeader';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Select } from '../ui/field';
import { emptyDraft, ProjectForm, type ProjectDraft } from './ProjectForm';

const home = (p: string) => p.replace(/^\/Users\/[^/]+/, '~');

function DetectionBadges({ d, type }: { d: ProjectWithDetection['detection']; type: string }) {
  return (
    <span className="flex flex-wrap gap-1">
      <Badge variant="outline">{type}</Badge>
      {!d.exists && <Badge variant="error">folder missing</Badge>}
      {d.exists && !d.isGitRepo && <Badge variant="error">not a git repo</Badge>}
      {d.hasClaudeMd ? <Badge variant="success">CLAUDE.md</Badge> : <Badge variant="warning">no CLAUDE.md</Badge>}
      {type === 'theme' &&
        (d.catalogs.length === 5 ? (
          <Badge variant="success">catalogs</Badge>
        ) : (
          <Badge variant="warning">catalogs {d.catalogs.length}/5</Badge>
        ))}
      {d.dirty && <Badge variant="default">uncommitted changes</Badge>}
    </span>
  );
}

function SuggestionRow({ s, agencies }: { s: ProjectSuggestion; agencies: Agency[] }) {
  const [agencyId, setAgencyId] = useState(s.suggestedAgencyId ?? '');
  const [error, setError] = useState<string | null>(null);

  const add = async () => {
    try {
      await runnerJson('/projects', 'POST', { agencyId, repoPath: s.repoPath });
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <li className="flex items-center gap-3 px-5 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-slate-900">{s.name}</p>
        <p className="text-xs text-slate-400 font-mono truncate">{home(s.repoPath)}</p>
        {error && <p className="text-xs text-red-600">{error}</p>}
      </div>
      <span className="hidden lg:block">
        <DetectionBadges d={s.detection} type={s.detection.type} />
      </span>
      <Select value={agencyId} onChange={(e) => setAgencyId(e.target.value)} className="w-40 py-1.5 text-xs">
        <option value="">Agency…</option>
        {agencies.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </Select>
      <Button size="sm" onClick={add} disabled={!agencyId}>
        <Plus className="w-3.5 h-3.5" /> Add
      </Button>
    </li>
  );
}

export function ProjectsPanel() {
  const { data: agencies } = useRunnerData<Agency[]>('/agencies', ['agency.']);
  const { data: projects } = useRunnerData<ProjectWithDetection[]>('/projects', ['project.', 'agency.']);
  const { data: suggestions } = useRunnerData<ProjectSuggestion[]>('/projects/suggestions', ['project.', 'agency.']);
  const [editing, setEditing] = useState<ProjectDraft | null>(null);
  const [showAll, setShowAll] = useState(false);

  const visibleSuggestions = showAll ? suggestions : suggestions?.slice(0, 8);

  return (
    <>
      <PageHeader
        title="Projects"
        description="Local repos the agents work in. One repo per store; apps and extensions are separate repos."
        actions={
          <Button variant="primary" onClick={() => setEditing(emptyDraft())}>
            <Plus className="w-4 h-4" /> Add project
          </Button>
        }
      />
      <div className="px-8 pb-8 space-y-6">
        {agencies?.map((agency) => {
          const items = projects?.filter((p) => p.agencyId === agency.id) ?? [];
          if (!items.length) return null;
          return (
            <Card
              key={agency.id}
              title={
                <span className="flex items-center gap-2">
                  <AgencyDot color={agency.color} /> {agency.name}
                  <span className="text-slate-400 font-normal">({items.length})</span>
                </span>
              }
              bodyClassName="p-0"
            >
              <ul className="divide-y divide-slate-100">
                {items.map((p) => (
                  <li key={p.id}>
                    <button
                      onClick={() =>
                        setEditing({
                          id: p.id,
                          agencyId: p.agencyId,
                          repoPath: p.repoPath,
                          name: p.name,
                          type: p.type,
                          kind: p.kind,
                          storeHandle: p.storeHandle,
                          defaultBranch: p.defaultBranch,
                          themePasswordSecret: p.themePasswordSecret,
                          workspaceMode: p.workspaceMode,
                          keepFiles: p.keepFiles.join('\n'),
                          shareFiles: p.shareFiles.join('\n'),
                          gitName: p.gitName,
                          gitEmail: p.gitEmail,
                          brief: p.brief,
                        })
                      }
                      className="w-full text-left flex items-center gap-4 px-5 py-3 hover:bg-slate-50 transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-900">
                          {p.name}
                          {p.kind !== 'retainer' && <span className="ml-2 text-xs font-normal text-slate-400">{p.kind}</span>}
                        </p>
                        <p className="text-xs text-slate-400 font-mono truncate">{home(p.repoPath)}</p>
                        <p className="text-[11px] text-slate-500 truncate" title={p.identity ? `From ${p.identity.source === 'folder' ? `folder rule ${p.identity.folder}` : p.identity.source}` : undefined}>
                          {p.identity ? (
                            <>commits as {p.identity.email}{p.identity.source !== 'agency' && <span className="text-slate-400"> ({p.identity.source === 'folder' ? p.identity.folder : 'project'})</span>}</>
                          ) : (
                            <span className="text-amber-700">no commit identity set</span>
                          )}
                        </p>
                      </div>
                      {p.workspaceMode === 'main' && <Badge variant="info">main folder</Badge>}
                      <DetectionBadges d={p.detection} type={p.type} />
                      <span className="flex items-center gap-1 text-xs text-slate-500 w-36 shrink-0 truncate">
                        <GitBranch className="w-3.5 h-3.5 shrink-0" /> {p.detection.currentBranch ?? p.defaultBranch}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          );
        })}

        {projects?.length === 0 && (
          <p className="text-sm text-slate-500">No projects yet. Add the ones you actively work on from the suggestions below.</p>
        )}

        {suggestions && suggestions.length > 0 && agencies && (
          <Card title={`Suggested from your Claude history (${suggestions.length})`} bodyClassName="p-0">
            <ul className="divide-y divide-slate-100">
              {visibleSuggestions?.map((s) => <SuggestionRow key={s.repoPath} s={s} agencies={agencies} />)}
            </ul>
            {!showAll && suggestions.length > 8 && (
              <button className="w-full py-2.5 text-xs text-slate-500 hover:text-slate-700 border-t border-slate-100" onClick={() => setShowAll(true)}>
                Show all {suggestions.length}
              </button>
            )}
          </Card>
        )}
      </div>
      {editing && agencies && (
        <ProjectForm key={editing.id ?? 'new'} draft={editing} agencies={agencies} onClose={() => setEditing(null)} />
      )}
    </>
  );
}
