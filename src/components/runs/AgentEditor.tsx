'use client';

import { useState } from 'react';
import { FALLBACK_MODEL, ROLE_DEFAULT_MODEL, ROLE_LABELS, type Agency, type TeamAgent } from '../../../shared/runner';
import { ModelSelect } from '../ModelSelect';
import { runnerJson } from '@/lib/runner';
import { Button } from '../ui/button';
import { Field, Select } from '../ui/field';
import { Input } from '../ui/input';
import { Modal } from '../ui/modal';
import { Textarea } from '../ui/textarea';

export type AgentDraft = Omit<TeamAgent, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };

export const newAgentDraft = (agencyId = ''): AgentDraft => ({
  agencyId,
  name: '',
  role: 'dev',
  avatar: '',
  color: '',
  instructions: '',
  model: '',
  active: true,
});

export function AgentEditor({ draft: initial, agencies, onClose }: { draft: AgentDraft; agencies: Agency[]; onClose: () => void }) {
  const [draft, setDraft] = useState(initial);
  const [customRole, setCustomRole] = useState(!ROLE_LABELS[initial.role]);
  const [error, setError] = useState<string | null>(null);
  const editing = Boolean(draft.id);
  const set = <K extends keyof AgentDraft>(key: K, value: AgentDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const save = async () => {
    setError(null);
    try {
      if (editing) await runnerJson(`/team/${draft.id}`, 'PUT', draft);
      else await runnerJson('/team', 'POST', draft);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const remove = async () => {
    if (!draft.id || !confirm(`Remove ${draft.name} from the team? Their past runs keep their history.`)) return;
    try {
      await runnerJson(`/team/${draft.id}`, 'DELETE');
      onClose();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? `Edit ${initial.name}` : 'Add agent'}
      footer={
        <>
          {editing && (
            <Button variant="ghost" className="mr-auto text-red-600" onClick={remove}>
              Remove
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} disabled={!draft.name.trim() || !draft.agencyId || !draft.role}>
            {editing ? 'Save' : 'Add to team'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-[auto_1fr] gap-3 items-end">
        <Field label="Avatar">
          <Input value={draft.avatar} onChange={(e) => set('avatar', e.target.value)} placeholder="💻" className="w-16 text-center text-lg" maxLength={4} />
        </Field>
        <Field label="Name">
          <Input value={draft.name} onChange={(e) => set('name', e.target.value)} placeholder="Devon" autoFocus />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Agency">
          <Select value={draft.agencyId} onChange={(e) => set('agencyId', e.target.value)} disabled={editing}>
            <option value="">Choose…</option>
            {agencies.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Role" hint={draft.role === 'dev' ? 'Writes code' : draft.role === 'qa' ? 'Double-checks finished tickets (read-only)' : 'Read-only role'}>
          {customRole ? (
            <Input value={draft.role} onChange={(e) => set('role', e.target.value.toLowerCase())} placeholder="e.g. seo" />
          ) : (
            <Select
              value={draft.role}
              onChange={(e) => (e.target.value === '__custom__' ? (setCustomRole(true), set('role', '')) : set('role', e.target.value))}
            >
              {Object.entries(ROLE_LABELS).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
              <option value="__custom__">Custom role…</option>
            </Select>
          )}
        </Field>
      </div>
      <Field
        label="Claude model"
        hint={`Auto uses the role default: ${ROLE_DEFAULT_MODEL[draft.role] ?? FALLBACK_MODEL} for ${ROLE_LABELS[draft.role] ?? draft.role}. A ticket can still override it.`}
      >
        {draft.agencyId ? (
          <ModelSelect
            agencyId={draft.agencyId}
            value={draft.model}
            onChange={(v) => set('model', v)}
            autoLabel={`Auto (${ROLE_DEFAULT_MODEL[draft.role] ?? FALLBACK_MODEL} — role default)`}
          />
        ) : (
          <p className="text-xs text-slate-400">Choose an agency first.</p>
        )}
      </Field>
      <div className="grid grid-cols-[auto_1fr] gap-3 items-center">
        <Field label="Colour">
          <input type="color" value={draft.color || '#64748b'} onChange={(e) => set('color', e.target.value)} className="h-9 w-12 rounded border border-slate-200" />
        </Field>
        <label className="flex items-center gap-2 text-sm text-slate-700 mt-5">
          <input type="checkbox" checked={draft.active} onChange={(e) => set('active', e.target.checked)} />
          Active (takes on tickets)
        </label>
      </div>
      <Field label="Personal working notes" hint="Always given to this agent, e.g. focus areas, communication style, things to double-check.">
        <Textarea value={draft.instructions} onChange={(e) => set('instructions', e.target.value)} rows={3} />
      </Field>
      <p className="text-xs text-slate-400">Each agent works one ticket at a time, so two active Devs in an agency means two tickets in parallel.</p>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </Modal>
  );
}
