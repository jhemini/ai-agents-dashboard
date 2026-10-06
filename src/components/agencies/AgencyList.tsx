'use client';

import Link from 'next/link';
import { useState } from 'react';
import { AlertTriangle, FileText, FolderGit2, Plug, Plus, Sparkles } from 'lucide-react';
import type { AgencyWithProfile } from '../../../shared/runner';
import { useRunnerData } from '@/lib/runner';
import { PageHeader } from '../PageHeader';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { AddAgencyModal } from './AddAgencyModal';

export function AgencyDot({ color, className = 'w-2.5 h-2.5' }: { color: string; className?: string }) {
  return <span className={`${className} rounded-full shrink-0 inline-block`} style={{ backgroundColor: color }} />;
}

function AgencyCard({ agency }: { agency: AgencyWithProfile }) {
  const { profile, rules, integrations } = agency;
  const connected = profile.mcp.filter((m) => m.state === 'connected').length;
  const reconnect = profile.mcp.filter((m) => m.needsReconnect);
  const ticketIntegration = integrations.find((i) => i.kind === agency.ticketSource);
  const needsAttention = reconnect.length > 0 || !rules.exists || Boolean(rules.error) || !profile.account.email;

  return (
    <Link
      href={`/agencies/${agency.id}`}
      className={`block bg-white border rounded-xl p-5 hover:shadow-sm transition-shadow ${
        needsAttention ? 'border-amber-300' : 'border-slate-200'
      }`}
    >
      <div className="flex items-start gap-3">
        <AgencyDot color={agency.color} className="w-3 h-3 mt-1" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-slate-900">{agency.name}</p>
          <p className="text-xs text-slate-500 truncate">{profile.account.email ?? 'Not logged in'}</p>
          <p className="text-xs text-slate-400 font-mono truncate">{profile.configDir.replace(/^\/Users\/[^/]+/, '~')}</p>
        </div>
        {agency.ticketSource !== 'none' && <Badge variant="outline">{agency.ticketSource === 'jira' ? 'Jira' : 'ClickUp'}</Badge>}
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
        <span className="flex items-center gap-1.5 text-slate-600">
          <Plug className="w-3.5 h-3.5 text-slate-400" />
          {profile.mcpCheckedAt ? `${connected}/${profile.mcp.length} MCP` : 'MCP …'}
        </span>
        <span className="flex items-center gap-1.5 text-slate-600">
          <Sparkles className="w-3.5 h-3.5 text-slate-400" />
          {profile.skills.filter((s) => s.source !== 'synced').length} skills
        </span>
        <span className="flex items-center gap-1.5 text-slate-600">
          <FolderGit2 className="w-3.5 h-3.5 text-slate-400" />
          {agency.projectCount} projects
        </span>
      </div>

      <div className="mt-4 flex flex-wrap gap-1.5">
        {!profile.account.email && <Badge variant="error">Claude login needed</Badge>}
        {reconnect.map((m) => (
          <Badge key={m.name} variant="warning">
            <AlertTriangle className="w-3 h-3 mr-1" /> Reconnect {m.name.replace(/^claude\.ai /, '')}
          </Badge>
        ))}
        {!rules.exists ? (
          <Badge variant="warning">
            <FileText className="w-3 h-3 mr-1" /> No AGENCY.md
          </Badge>
        ) : rules.error ? (
          <Badge variant="error">AGENCY.md invalid</Badge>
        ) : null}
        {ticketIntegration && !ticketIntegration.configured && <Badge variant="default">{ticketIntegration.kind} token not set</Badge>}
      </div>
    </Link>
  );
}

export function AgencyList() {
  const { data: agencies, error } = useRunnerData<AgencyWithProfile[]>('/agencies', ['agency.', 'mcp.', 'project.', 'secret.']);
  const [adding, setAdding] = useState(false);

  return (
    <>
      <PageHeader
        title="Agencies"
        description="One agency per Claude profile: its account, MCP connectors, skills, rules and ticket integration."
        actions={
          <Button variant="primary" onClick={() => setAdding(true)}>
            <Plus className="w-4 h-4" /> Add agency
          </Button>
        }
      />
      <div className="px-8 pb-8">
        {error && <p className="text-sm text-red-600 mb-4">{error}</p>}
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {agencies?.map((a) => <AgencyCard key={a.id} agency={a} />)}
        </div>
      </div>
      <AddAgencyModal open={adding} onClose={() => setAdding(false)} />
    </>
  );
}
