'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Agency, TicketSource } from '../../../shared/runner';
import { runnerJson, useRunnerData } from '@/lib/runner';
import { Button } from '../ui/button';
import { Field, Select } from '../ui/field';
import { Input } from '../ui/input';
import { Modal } from '../ui/modal';

const NEW = '__new__';

export function AddAgencyModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const { data: unassigned } = useRunnerData<string[]>(open ? '/agencies/unassigned-profiles' : null);
  const [name, setName] = useState('');
  const [color, setColor] = useState('#0891b2');
  const [profile, setProfile] = useState(NEW);
  const [ticketSource, setTicketSource] = useState<TicketSource>('clickup');
  const [error, setError] = useState<string | null>(null);
  const [loginCommand, setLoginCommand] = useState<string | null>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);

  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const newDir = `~/.claude-${slug || 'name'}`;

  const close = () => {
    setName('');
    setError(null);
    setLoginCommand(null);
    setCreatedId(null);
    onClose();
  };

  const submit = async () => {
    setError(null);
    try {
      const res = await runnerJson<{ agency: Agency; loginCommand: string | null }>('/agencies', 'POST', {
        name,
        color,
        ticketSource,
        profileDir: profile === NEW ? newDir : profile,
        createProfileDir: profile === NEW,
      });
      if (res.loginCommand) {
        setLoginCommand(res.loginCommand);
        setCreatedId(res.agency.id);
      } else {
        close();
        router.push(`/agencies/${res.agency.id}`);
      }
    } catch (err) {
      setError((err as Error).message);
    }
  };

  if (loginCommand) {
    return (
      <Modal
        open={open}
        onClose={close}
        title="Log the new profile into Claude"
        footer={
          <Button variant="primary" onClick={() => (close(), router.push(`/agencies/${createdId}`))}>
            Done
          </Button>
        }
      >
        <p className="text-sm text-slate-600">
          The profile folder was created but has no Claude login yet. Run this once in a terminal, then type{' '}
          <code className="font-mono">/login</code> and sign in with that agency&apos;s Claude account:
        </p>
        <pre className="bg-slate-900 text-slate-100 text-xs rounded-lg p-3 overflow-x-auto">{loginCommand}</pre>
        <p className="text-xs text-slate-400">
          Connect that account&apos;s MCPs (Figma, ClickUp/Jira, Shopify…) in claude.ai. The dashboard picks them up on its next check.
        </p>
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="Add agency"
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" onClick={submit} disabled={!slug}>
            Add agency
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-[1fr_auto] gap-3">
        <Field label="Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Agency" autoFocus />
        </Field>
        <Field label="Color">
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-9 w-12 rounded border border-slate-200" />
        </Field>
      </div>
      <Field
        label="Claude profile"
        hint={profile === NEW ? `Creates ${newDir}. You'll log it into Claude once from a terminal.` : 'An existing profile folder that no agency uses yet.'}
      >
        <Select value={profile} onChange={(e) => setProfile(e.target.value)}>
          <option value={NEW}>New profile ({newDir})</option>
          {unassigned?.map((dir) => (
            <option key={dir} value={dir}>
              {dir.replace(/^\/Users\/[^/]+/, '~')}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Ticket source">
        <Select value={ticketSource} onChange={(e) => setTicketSource(e.target.value as TicketSource)}>
          <option value="clickup">ClickUp</option>
          <option value="jira">Jira</option>
          <option value="none">None</option>
        </Select>
      </Field>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </Modal>
  );
}
