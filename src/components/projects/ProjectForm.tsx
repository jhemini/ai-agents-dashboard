'use client';

import { useState } from 'react';
import type { Agency, Project, ProjectKind, ProjectType, WorkspaceMode } from '../../../shared/runner';
import { runnerJson } from '@/lib/runner';
import { Button } from '../ui/button';
import { Field, Select } from '../ui/field';
import { Input } from '../ui/input';
import { Modal } from '../ui/modal';
import { Textarea } from '../ui/textarea';

export interface ProjectDraft {
  id?: string;
  agencyId: string;
  repoPath: string;
  name: string;
  type: ProjectType;
  kind: ProjectKind;
  storeHandle: string;
  defaultBranch: string;
  themePasswordSecret: string;
  workspaceMode: WorkspaceMode;
  keepFiles: string;
  shareFiles: string;
  gitName: string;
  gitEmail: string;
  brief: string;
}

export const emptyDraft = (agencyId = ''): ProjectDraft => ({
  agencyId,
  repoPath: '',
  name: '',
  type: 'theme',
  kind: 'retainer',
  storeHandle: '',
  defaultBranch: '',
  themePasswordSecret: '',
  workspaceMode: 'worktree',
  keepFiles: '',
  shareFiles: 'node_modules\nconfig.yml\n.env',
  gitName: '',
  gitEmail: '',
  brief: '',
});

export function ProjectForm({
  draft: initial,
  agencies,
  onClose,
}: {
  draft: ProjectDraft;
  agencies: Agency[];
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const editing = Boolean(draft.id);
  const set = <K extends keyof ProjectDraft>(key: K, value: ProjectDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const project = editing
        ? await runnerJson<Project>(`/projects/${draft.id}`, 'PUT', draft)
        : await runnerJson<Project>('/projects', 'POST', draft);
      if (password.trim()) {
        const secret = `project:${project.id}:theme-password`;
        await runnerJson(`/secrets/${encodeURIComponent(secret)}`, 'PUT', { value: password, label: `${project.name} Theme Access password` });
        await runnerJson(`/projects/${project.id}`, 'PUT', { themePasswordSecret: secret });
      }
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!draft.id || !confirm(`Remove ${draft.name} from the dashboard? The folder on disk is not touched.`)) return;
    await runnerJson(`/projects/${draft.id}`, 'DELETE');
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? `Edit ${draft.name}` : 'Add project'}
      footer={
        <>
          {editing && (
            <Button variant="ghost" className="mr-auto text-red-600" onClick={remove}>
              Remove
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} disabled={saving || !draft.agencyId || !draft.repoPath}>
            {saving ? 'Saving…' : editing ? 'Save' : 'Add project'}
          </Button>
        </>
      }
    >
      <Field label="Agency">
        <Select value={draft.agencyId} onChange={(e) => set('agencyId', e.target.value)}>
          <option value="">Choose…</option>
          {agencies.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Repo folder" hint={editing ? undefined : 'Absolute path or ~/…; one repo per store'}>
        <Input
          value={draft.repoPath}
          onChange={(e) => set('repoPath', e.target.value)}
          disabled={editing}
          placeholder="~/thatworks/some-store"
          className="font-mono text-xs"
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Name">
          <Input value={draft.name} onChange={(e) => set('name', e.target.value)} placeholder="Folder name" />
        </Field>
        <Field label="Default branch">
          <Input value={draft.defaultBranch} onChange={(e) => set('defaultBranch', e.target.value)} placeholder="auto-detect" />
        </Field>
        <Field label="Type">
          <Select value={draft.type} onChange={(e) => set('type', e.target.value as ProjectType)}>
            <option value="theme">Theme</option>
            <option value="app">App</option>
            <option value="extension">Extension</option>
            <option value="other">Other</option>
          </Select>
        </Field>
        <Field label="Engagement">
          <Select value={draft.kind} onChange={(e) => set('kind', e.target.value as ProjectKind)}>
            <option value="build">Build project</option>
            <option value="retainer">Retainer</option>
            <option value="adhoc">Ad-hoc</option>
          </Select>
        </Field>
      </div>
      {draft.type === 'theme' && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Store handle" hint="For shopify theme dev --store">
            <Input value={draft.storeHandle} onChange={(e) => set('storeHandle', e.target.value)} placeholder="store-name" />
          </Field>
          <Field label="Theme Access password" hint={draft.themePasswordSecret ? 'Saved in Keychain — type to replace' : 'Only if the store needs one'}>
            <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" placeholder={draft.themePasswordSecret ? '••••••••' : 'shptka_…'} />
          </Field>
        </div>
      )}
      <Field label="Where agents work">
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ['main', 'My main folder', 'Edits this repo folder directly. Your unrelated uncommitted changes are stashed (never committed) and restored on your branch when the run ends. One run at a time.'],
              ['worktree', 'Separate worktree', 'A separate checkout per ticket. Your folder is never touched; several tickets can run at once.'],
            ] as const
          ).map(([mode, title, text]) => (
            <button
              key={mode}
              type="button"
              onClick={() => set('workspaceMode', mode)}
              className={`text-left rounded-lg border p-3 transition-colors ${draft.workspaceMode === mode ? 'border-slate-900 ring-1 ring-slate-900' : 'border-slate-200 hover:bg-slate-50'}`}
            >
              <span className="block text-sm font-medium text-slate-900">{title}</span>
              <span className="block mt-1 text-xs text-slate-500 leading-snug">{text}</span>
            </button>
          ))}
        </div>
      </Field>
      {draft.workspaceMode === 'main' && (
        <Field label="Leave these files in place (don't stash)" hint="One per line, relative to the repo. They stay available to the agent but are never committed. Gitignored files are always left alone.">
          <Textarea value={draft.keepFiles} onChange={(e) => set('keepFiles', e.target.value)} rows={2} placeholder="agent-instructions.md" className="font-mono text-xs" />
        </Field>
      )}
      <Field
        label="Shared into QA checkouts"
        hint="QA checks each ticket in a temporary checkout that's deleted afterwards. These paths are symlinked from this repo so QA can build and test without installing anything."
      >
        <Textarea value={draft.shareFiles} onChange={(e) => set('shareFiles', e.target.value)} rows={2} className="font-mono text-xs" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Commit as (optional)" hint="Leave blank to use a folder rule or the agency's identity.">
          <Input value={draft.gitName} onChange={(e) => set('gitName', e.target.value)} placeholder="Name" />
        </Field>
        <Field label="Email">
          <Input value={draft.gitEmail} onChange={(e) => set('gitEmail', e.target.value)} placeholder="you@client.com" />
        </Field>
      </div>
      <Field label="Brief" hint="Context every agent gets for this project: stack quirks, client preferences, links.">
        <Textarea value={draft.brief} onChange={(e) => set('brief', e.target.value)} rows={4} />
      </Field>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </Modal>
  );
}
