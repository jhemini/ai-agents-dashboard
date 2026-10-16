'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ArrowLeft, Trash2 } from 'lucide-react';
import type { AgencyWithProfile, TicketSource } from '../../../shared/runner';
import { runnerJson, useRunnerData } from '@/lib/runner';
import { cn } from '@/lib/utils';
import { PageHeader } from '../PageHeader';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Field, Select } from '../ui/field';
import { Input } from '../ui/input';
import { AgencyDot } from './AgencyList';
import { IntegrationsPanel } from './IntegrationsPanel';
import { McpPanel } from './McpPanel';
import { RulesEditor } from './RulesEditor';
import { SkillsPanel } from './SkillsPanel';

export type AgencyDetailData = AgencyWithProfile & { integrationSettings: Record<string, string> };

const TABS = ['Overview', 'Connectors', 'Rules', 'Integrations', 'Skills'] as const;
type Tab = (typeof TABS)[number];

function OverviewTab({ agency }: { agency: AgencyDetailData }) {
  const router = useRouter();
  const [name, setName] = useState(agency.name);
  const [color, setColor] = useState(agency.color);
  const [ticketSource, setTicketSource] = useState<TicketSource>(agency.ticketSource);
  const [gitName, setGitName] = useState(agency.gitName);
  const [gitEmail, setGitEmail] = useState(agency.gitEmail);
  const [status, setStatus] = useState<string | null>(null);
  const dirty =
    name !== agency.name || color !== agency.color || ticketSource !== agency.ticketSource || gitName !== agency.gitName || gitEmail !== agency.gitEmail;

  const save = async () => {
    try {
      await runnerJson(`/agencies/${agency.id}`, 'PUT', { name, color, ticketSource, gitName, gitEmail });
      setStatus('Saved');
    } catch (err) {
      setStatus((err as Error).message);
    }
  };

  const remove = async () => {
    if (!confirm(`Remove ${agency.name} from the dashboard? Its projects and tokens are removed too. The Claude profile folder is not touched.`)) return;
    await runnerJson(`/agencies/${agency.id}`, 'DELETE');
    router.push('/agencies');
  };

  const { profile } = agency;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card title="Claude profile">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-slate-500">Account</dt>
          <dd className="text-slate-900">{profile.account.email ?? <span className="text-red-600">Not logged in</span>}</dd>
          <dt className="text-slate-500">Organization</dt>
          <dd className="text-slate-900">{profile.account.organization ?? '—'}</dd>
          <dt className="text-slate-500">Config folder</dt>
          <dd className="font-mono text-xs text-slate-900 break-all">{profile.configDir}</dd>
          <dt className="text-slate-500">Rules file</dt>
          <dd className="font-mono text-xs text-slate-900 break-all">{agency.rules.exists ? agency.rules.path : 'not created yet'}</dd>
        </dl>
        {!profile.account.email && (
          <pre className="mt-4 bg-slate-900 text-slate-100 text-xs rounded-lg p-3 overflow-x-auto">
            {profile.isDefault ? 'claude' : `CLAUDE_CONFIG_DIR=${profile.configDir} claude`}
            {'\n'}# then run /login
          </pre>
        )}
      </Card>

      <Card title="Agency settings">
        <div className="space-y-3">
          <div className="grid grid-cols-[1fr_auto] gap-3">
            <Field label="Name">
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Color">
              <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-9 w-12 rounded border border-slate-200" />
            </Field>
          </div>
          <Field label="Ticket source">
            <Select value={ticketSource} onChange={(e) => setTicketSource(e.target.value as TicketSource)}>
              <option value="clickup">ClickUp</option>
              <option value="jira">Jira</option>
              <option value="none">None</option>
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Agents commit as (name)">
              <Input value={gitName} onChange={(e) => setGitName(e.target.value)} placeholder="Jhem Ferrer" />
            </Field>
            <Field label="Email">
              <Input value={gitEmail} onChange={(e) => setGitEmail(e.target.value)} placeholder="you@agency.com" />
            </Field>
          </div>
          <p className="text-xs text-slate-400">
            Used for every commit this agency&apos;s agents make, whatever GitKraken profile is active. Projects and folder rules (Settings) can override it.
          </p>
          <div className="flex items-center justify-between pt-2">
            <Button variant="ghost" onClick={remove} className="text-red-600">
              <Trash2 className="w-4 h-4" /> Remove agency
            </Button>
            <div className="flex items-center gap-3">
              {status && <span className="text-xs text-slate-500">{status}</span>}
              <Button variant="primary" onClick={save} disabled={!dirty}>
                Save
              </Button>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}

export function AgencyDetail({ id }: { id: string }) {
  const { data: agency, error, reload } = useRunnerData<AgencyDetailData>(`/agencies/${id}`, ['agency.', 'mcp.', 'secret.', 'project.']);
  const [tab, setTab] = useState<Tab>('Overview');

  if (error) return <p className="p-8 text-sm text-red-600">{error}</p>;
  if (!agency) return <p className="p-8 text-sm text-slate-400">Loading…</p>;

  const reconnect = agency.profile.mcp.filter((m) => m.needsReconnect).length;
  const badges: Partial<Record<Tab, number | string>> = {
    Connectors: reconnect || undefined,
    Rules: !agency.rules.exists || agency.rules.error ? '!' : undefined,
  };

  return (
    <>
      <div className="px-8 pt-6">
        <Link href="/agencies" className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700">
          <ArrowLeft className="w-3.5 h-3.5" /> Agencies
        </Link>
      </div>
      <PageHeader
        title={
          <span className="flex items-center gap-2.5">
            <AgencyDot color={agency.color} className="w-3 h-3" /> {agency.name}
          </span>
        }
        description={agency.profile.account.email ?? agency.profile.configDir}
      />
      <div className="px-8 border-b border-slate-200 flex gap-1">
        {TABS.map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={cn(
              'px-3 py-2 text-sm -mb-px border-b-2 transition-colors flex items-center gap-1.5',
              tab === t ? 'border-slate-900 text-slate-900 font-medium' : 'border-transparent text-slate-500 hover:text-slate-700'
            )}
          >
            {t}
            {badges[t] !== undefined && (
              <span className="min-w-4 h-4 px-1 rounded-full bg-amber-100 text-amber-700 text-[10px] leading-4 text-center">{badges[t]}</span>
            )}
          </button>
        ))}
      </div>
      <div className="p-8">
        {tab === 'Overview' && <OverviewTab key={agency.updatedAt} agency={agency} />}
        {tab === 'Connectors' && <McpPanel agency={agency} />}
        {tab === 'Rules' && <RulesEditor agency={agency} onSaved={reload} />}
        {tab === 'Integrations' && <IntegrationsPanel agency={agency} />}
        {tab === 'Skills' && <SkillsPanel skills={agency.profile.skills} />}
      </div>
    </>
  );
}
