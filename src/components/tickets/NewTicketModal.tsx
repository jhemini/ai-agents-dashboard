'use client';

import { useState } from 'react';
import type { AgencyWithProfile, Project, Ticket } from '../../../shared/runner';
import { runnerJson } from '@/lib/runner';
import { Button } from '../ui/button';
import { Field, Select } from '../ui/field';
import { Input } from '../ui/input';
import { Modal } from '../ui/modal';
import { Textarea } from '../ui/textarea';

export function NewTicketModal({
  agencies,
  projects,
  onClose,
  onCreated,
}: {
  agencies: AgencyWithProfile[];
  projects: Project[];
  onClose: () => void;
  onCreated: (ticket: Ticket) => void;
}) {
  const [agencyId, setAgencyId] = useState(agencies[0]?.id ?? '');
  const [projectId, setProjectId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    try {
      const ticket = await runnerJson<Ticket>('/tickets', 'POST', { agencyId, projectId: projectId || null, title, description, url });
      onCreated(ticket);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="New manual ticket"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={create} disabled={!agencyId || !title.trim()}>
            Create
          </Button>
        </>
      }
    >
      <p className="text-xs text-slate-500">For work that came in outside ClickUp/Jira: a Slack message, an email, a call.</p>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Agency">
          <Select value={agencyId} onChange={(e) => (setAgencyId(e.target.value), setProjectId(''))}>
            {agencies.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Project">
          <Select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">Not linked</option>
            {projects
              .filter((p) => p.agencyId === agencyId)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </Select>
        </Field>
      </div>
      <Field label="Title">
        <Input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
      </Field>
      <Field label="Description" hint="Paste the request. Figma links in here are picked up automatically.">
        <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={6} />
      </Field>
      <Field label="Link (optional)">
        <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Slack thread or email link" />
      </Field>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </Modal>
  );
}
