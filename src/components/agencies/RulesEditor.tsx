'use client';

import { useState } from 'react';
import { FilePlus2 } from 'lucide-react';
import type { AgencyRulesState } from '../../../shared/runner';
import { runnerFetch, runnerJson } from '@/lib/runner';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import type { AgencyDetailData } from './AgencyDetail';

function RulesSummary({ rules }: { rules: NonNullable<AgencyRulesState['rules']> }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
      <dt className="text-slate-500">Tickets</dt>
      <dd className="text-slate-900">
        {rules.tickets?.source ?? '—'} · assigned to {rules.tickets?.assignee ?? 'me'}
      </dd>
      <dt className="text-slate-500">Picks up</dt>
      <dd className="flex flex-wrap gap-1">
        {(rules.tickets?.pick_statuses ?? []).map((s) => (
          <Badge key={s} variant="outline">
            {s}
          </Badge>
        ))}
      </dd>
      <dt className="text-slate-500">Roles</dt>
      <dd className="flex flex-wrap gap-1">
        {(rules.roles ?? []).map((r) => (
          <Badge key={r} variant="info">
            {r}
          </Badge>
        ))}
      </dd>
      <dt className="text-slate-500">Concurrency</dt>
      <dd className="text-slate-900">{rules.concurrency ?? 1} ticket per role</dd>
      <dt className="text-slate-500">Plan review</dt>
      <dd className="text-slate-900">{rules.plan_review ? 'Dev waits for your approval' : 'Dev plans and proceeds'}</dd>
      <dt className="text-slate-500">QA</dt>
      <dd className="text-slate-900">
        {rules.qa?.auto === false || (rules.roles && !rules.roles.includes('qa'))
          ? 'manual only'
          : `auto after Dev · up to ${rules.qa?.max_rounds ?? 2} rounds back to Dev`}
      </dd>
      <dt className="text-slate-500">Branches</dt>
      <dd className="font-mono text-xs text-slate-900">
        {rules.branching?.format ?? '{type}/{id}-{slug}'} from {rules.branching?.base ?? 'main'}
      </dd>
      {rules.status_transitions && (
        <>
          <dt className="text-slate-500">Status changes</dt>
          <dd className="text-xs text-slate-700 space-y-0.5">
            {Object.entries(rules.status_transitions).map(([k, v]) => (
              <p key={k}>
                <span className="text-slate-400">{k.replace(/_/g, ' ')}</span> → {v}
              </p>
            ))}
          </dd>
        </>
      )}
    </dl>
  );
}

export function RulesEditor({ agency, onSaved }: { agency: AgencyDetailData; onSaved: () => void }) {
  const { rules } = agency;
  const [raw, setRaw] = useState(rules.raw);
  const [error, setError] = useState<string | null>(rules.error);
  const [status, setStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const dirty = raw !== rules.raw;

  const startFromTemplate = async () => {
    const { raw: template } = await runnerFetch<{ raw: string }>(`/agencies/${agency.id}/rules/template`);
    setRaw(template);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    setStatus(null);
    try {
      await runnerJson(`/agencies/${agency.id}/rules`, 'PUT', { raw });
      setStatus(`Saved to ${rules.path}`);
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (!rules.exists && !raw) {
    return (
      <Card>
        <div className="text-center py-8 space-y-3">
          <p className="text-sm text-slate-600">
            No <code className="font-mono">AGENCY.md</code> in {agency.profile.configDir} yet.
          </p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            It defines which tickets get picked up, enabled roles, status changes and branching for {agency.name}. The prose part is given
            to every agent working for this agency.
          </p>
          <Button variant="primary" onClick={startFromTemplate}>
            <FilePlus2 className="w-4 h-4" /> Start from template
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <Card
        title={<span className="font-mono text-xs">{rules.path}</span>}
        actions={
          <Button variant="primary" size="sm" onClick={save} disabled={saving || (!dirty && rules.exists)}>
            {saving ? 'Saving…' : rules.exists ? 'Save' : 'Create file'}
          </Button>
        }
        bodyClassName="p-0"
      >
        <textarea
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          spellCheck={false}
          className="w-full min-h-[60vh] p-5 font-mono text-xs leading-relaxed text-slate-800 resize-y focus:outline-none rounded-b-xl"
        />
      </Card>
      <div className="space-y-4">
        {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>}
        {status && <div className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800 break-all">{status}</div>}
        <Card title="What the dashboard reads">
          {rules.rules && !dirty ? (
            <RulesSummary rules={rules.rules} />
          ) : (
            <p className="text-sm text-slate-400">{dirty ? 'Save to see the parsed settings.' : 'Nothing parsed yet.'}</p>
          )}
        </Card>
      </div>
    </div>
  );
}
