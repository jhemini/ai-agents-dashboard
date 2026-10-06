'use client';

import { useState } from 'react';
import type { Agency, Project, ProjectKind, ProjectType } from '../../../shared/runner';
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
      <Field label="Brief" hint="Context every agent gets for this project: stack quirks, client preferences, links.">
        <Textarea value={draft.brief} onChange={(e) => set('brief', e.target.value)} rows={4} />
      </Field>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </Modal>
  );
}
