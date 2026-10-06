'use client';

import { useState } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import type { IntegrationKind, IntegrationState, IntegrationTestResult } from '../../../shared/runner';
import { runnerJson } from '@/lib/runner';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Field } from '../ui/field';
import { Input } from '../ui/input';
import type { AgencyDetailData } from './AgencyDetail';

const META: Record<IntegrationKind, { title: string; help: React.ReactNode }> = {
  clickup: {
    title: 'ClickUp',
    help: (
      <>
        ClickUp → avatar → <b>Settings → Apps → API Token</b> → Generate. Used to list your assigned tasks; agents still use the ClickUp MCP
        while working.
      </>
    ),
  },
  jira: {
    title: 'Jira',
    help: (
      <>
        Create a token at <b>id.atlassian.com → Security → API tokens</b>. Use the Atlassian account email that token belongs to.
      </>
    ),
  },
  slack: {
    title: 'Slack (watch only)',
    help: (
      <>
        api.slack.com/apps → <b>Create New App → From scratch</b> in the workspace → OAuth &amp; Permissions → User Token Scopes:{' '}
        <code className="text-[11px]">channels:history channels:read groups:history groups:read im:history users:read</code> → Install → copy
        the <code>xoxp-</code> token. Used in Phase 7 to flag priority changes and ticket links.
      </>
    ),
  },
};

function IntegrationCard({
  agency,
  state,
  primary,
}: {
  agency: AgencyDetailData;
  state: IntegrationState;
  primary: boolean;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [result, setResult] = useState<IntegrationTestResult | null>(null);
  const [busy, setBusy] = useState(false);
  const meta = META[state.kind];
  const settings = agency.integrationSettings;

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setResult(null);
    try {
      await fn();
    } catch (err) {
      setResult({ ok: false, message: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const save = () =>
    act(async () => {
      await runnerJson(`/agencies/${agency.id}/integrations/${state.kind}`, 'PUT', { values });
      setValues({});
      setResult(await runnerJson<IntegrationTestResult>(`/agencies/${agency.id}/integrations/${state.kind}/test`, 'POST'));
    });

  const test = () => act(async () => setResult(await runnerJson<IntegrationTestResult>(`/agencies/${agency.id}/integrations/${state.kind}/test`, 'POST')));

  const clear = () =>
    act(async () => {
      if (!confirm(`Remove the ${meta.title} credentials for ${agency.name}?`)) return;
      await runnerJson(`/agencies/${agency.id}/integrations/${state.kind}`, 'DELETE');
    });

  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          {meta.title}
          {primary && <Badge variant="info">Ticket source</Badge>}
          {state.configured ? <Badge variant="success">Configured</Badge> : <Badge variant="default">Not set</Badge>}
        </span>
      }
    >
      <p className="text-xs text-slate-500 mb-4">{meta.help}</p>
      <div className="space-y-3">
        {state.fields.map((f) => (
          <Field key={f.key} label={f.label}>
            <Input
              type={f.secret ? 'password' : 'text'}
              autoComplete="off"
              className={f.secret ? 'font-mono text-xs' : undefined}
              placeholder={f.secret ? (f.set ? '•••••••• saved in Keychain — type to replace' : f.placeholder) : settings[`${state.kind}.${f.key}`] ?? f.placeholder}
              value={values[f.key] ?? (f.secret ? '' : settings[`${state.kind}.${f.key}`] ?? '')}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
            />
          </Field>
        ))}
      </div>
      {result && (
        <p className={`mt-3 flex items-center gap-1.5 text-xs ${result.ok ? 'text-green-700' : 'text-red-600'}`}>
          {result.ok ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />} {result.message}
        </p>
      )}
      <div className="mt-4 flex items-center justify-end gap-2">
        {state.fields.some((f) => f.set) && (
          <Button variant="ghost" size="sm" onClick={clear} disabled={busy}>
            Remove
          </Button>
        )}
        {state.configured && (
          <Button size="sm" onClick={test} disabled={busy}>
            Test
          </Button>
        )}
        <Button variant="primary" size="sm" onClick={save} disabled={busy || !Object.values(values).some((v) => v.trim())}>
          Save &amp; test
        </Button>
      </div>
    </Card>
  );
}

export function IntegrationsPanel({ agency }: { agency: AgencyDetailData }) {
  const order: IntegrationKind[] = [
    ...(agency.ticketSource !== 'none' ? [agency.ticketSource as IntegrationKind] : []),
    ...(['clickup', 'jira', 'slack'] as const).filter((k) => k !== agency.ticketSource),
  ];
  return (
    <div className="space-y-4 max-w-2xl">
      <p className="text-sm text-slate-500">Tokens are stored in your macOS Keychain and never sent back to the browser.</p>
      {order.map((kind) => {
        const state = agency.integrations.find((i) => i.kind === kind)!;
        return <IntegrationCard key={kind} agency={agency} state={state} primary={kind === agency.ticketSource} />;
      })}
    </div>
  );
}
