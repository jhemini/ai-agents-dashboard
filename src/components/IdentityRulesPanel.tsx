'use client';

import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { IdentityRule } from '../../shared/runner';
import { runnerJson, useRunnerData } from '@/lib/runner';
import { Button } from './ui/button';
import { Card } from './ui/card';
import { Input } from './ui/input';

function RulesEditor({ initial }: { initial: IdentityRule[] }) {
  const [rules, setRules] = useState<IdentityRule[]>(initial);
  const [status, setStatus] = useState<string | null>(null);
  const dirty = JSON.stringify(rules) !== JSON.stringify(initial);

  const update = (i: number, key: keyof IdentityRule, value: string) =>
    setRules((rs) => rs.map((r, n) => (n === i ? { ...r, [key]: value } : r)));

  const save = async () => {
    setStatus(null);
    try {
      const saved = await runnerJson<IdentityRule[]>('/settings/identity-rules', 'PUT', { rules });
      setRules(saved);
      setStatus('Saved');
    } catch (err) {
      setStatus((err as Error).message);
    }
  };

  return (
    <div className="space-y-3">
      {rules.length === 0 && <p className="text-sm text-slate-400">No folder rules.</p>}
      {rules.map((r, i) => (
        <div key={i} className="grid grid-cols-[1.2fr_1fr_1.4fr_auto] gap-2 items-center">
          <Input value={r.folder} onChange={(e) => update(i, 'folder', e.target.value)} placeholder="~/Chaptr" className="font-mono text-xs" />
          <Input value={r.name} onChange={(e) => update(i, 'name', e.target.value)} placeholder="Name" />
          <Input value={r.email} onChange={(e) => update(i, 'email', e.target.value)} placeholder="email@example.com" />
          <Button variant="ghost" size="sm" onClick={() => setRules((rs) => rs.filter((_, n) => n !== i))} aria-label="Remove rule">
            <Trash2 className="w-3.5 h-3.5" />
          </Button>
        </div>
      ))}
      <div className="flex items-center justify-between pt-1">
        <Button size="sm" variant="ghost" onClick={() => setRules((rs) => [...rs, { folder: '', name: rs[0]?.name ?? '', email: '' }])}>
          <Plus className="w-3.5 h-3.5" /> Add folder
        </Button>
        <div className="flex items-center gap-3">
          {status && <span className="text-xs text-slate-500">{status}</span>}
          <Button variant="primary" size="sm" onClick={save} disabled={!dirty}>
            Save rules
          </Button>
        </div>
      </div>
    </div>
  );
}

export function IdentityRulesPanel() {
  const { data } = useRunnerData<IdentityRule[]>('/settings/identity-rules');
  return (
    <div className="px-8 pb-8 max-w-3xl">
      <Card title="Commit identity by folder">
        <p className="text-xs text-slate-500 mb-4">
          Repos inside these folders commit as this identity, whichever agency they belong to. The order is: a project&apos;s own &quot;Commit as&quot;, then
          the most specific folder rule here, then the agency&apos;s identity.
        </p>
        {data && <RulesEditor key={JSON.stringify(data)} initial={data} />}
      </Card>
    </div>
  );
}
