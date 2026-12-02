'use client';

import { useCallback, useEffect, useState } from 'react';
import { KeyRound, Trash2 } from 'lucide-react';
import type { SecretInfo } from '../../shared/runner';
import { runnerFetch } from '@/lib/runner';
import { formatDate } from '@/lib/utils';
import { Button } from './ui/button';
import { Input } from './ui/input';

const NAME_PATTERN = /^[a-z0-9][a-z0-9:._-]{0,127}$/;

export function SecretsPanel() {
  const [secrets, setSecrets] = useState<SecretInfo[]>([]);
  const [name, setName] = useState('');
  const [label, setLabel] = useState('');
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    runnerFetch<SecretInfo[]>('/secrets').then(setSecrets).catch((e: Error) => setError(e.message));
  }, []);

  useEffect(load, [load]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!NAME_PATTERN.test(name)) {
      setError('Use lowercase letters, numbers and : . _ - (e.g. agency:superco:jira-token)');
      return;
    }
    setSaving(true);
    try {
      await runnerFetch(`/secrets/${encodeURIComponent(name)}`, {
        method: 'PUT',
        body: JSON.stringify({ value, label }),
      });
      setName('');
      setLabel('');
      setValue('');
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (secretName: string) => {
    if (!confirm(`Delete "${secretName}" from the Keychain?`)) return;
    await runnerFetch(`/secrets/${encodeURIComponent(secretName)}`, { method: 'DELETE' }).catch((e: Error) =>
      setError(e.message)
    );
    load();
  };

  return (
    <div className="px-8 pb-8 max-w-3xl space-y-6">
      <form onSubmit={save} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="text-xs font-medium text-slate-600">Name</span>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="agency:superco:jira-token" className="font-mono text-xs" />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium text-slate-600">Label</span>
            <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="SuperCo Jira API token" />
          </label>
        </div>
        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-600">Value</span>
          <Input type="password" value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" className="font-mono text-xs" />
        </label>
        {error && <p className="text-xs text-red-600">{error}</p>}
        <div className="flex items-center justify-between">
          <p className="text-xs text-slate-400">Stored in your macOS Keychain. Values are never sent back to the browser.</p>
          <Button type="submit" variant="primary" disabled={saving || !name || !value}>
            {saving ? 'Saving…' : 'Save secret'}
          </Button>
        </div>
      </form>

      <section className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
        {secrets.length === 0 ? (
          <p className="p-5 text-sm text-slate-400">No secrets saved yet.</p>
        ) : (
          secrets.map((s) => (
            <div key={s.name} className="flex items-center gap-3 px-5 py-3">
              <KeyRound className="w-4 h-4 text-slate-400 shrink-0" />
              <div className="min-w-0">
                <p className="font-mono text-xs text-slate-900 truncate">{s.name}</p>
                {s.label && <p className="text-xs text-slate-500 truncate">{s.label}</p>}
              </div>
              <span className="ml-auto text-xs text-slate-400 shrink-0">{formatDate(s.updatedAt)}</span>
              <Button size="sm" variant="ghost" onClick={() => remove(s.name)} title="Delete">
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
