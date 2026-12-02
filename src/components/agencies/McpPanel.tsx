'use client';

import { useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw, XCircle } from 'lucide-react';
import type { McpServerStatus } from '../../../shared/runner';
import { runnerJson } from '@/lib/runner';
import { formatDate } from '@/lib/utils';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import type { AgencyDetailData } from './AgencyDetail';

const KIND_LABEL: Record<McpServerStatus['kind'], string> = {
  connector: 'claude.ai connectors',
  local: 'Local MCP servers',
  plugin: 'Plugin MCP servers',
};

function StateIcon({ server }: { server: McpServerStatus }) {
  if (server.state === 'connected') return <CheckCircle2 className="w-4 h-4 text-green-600 shrink-0" />;
  if (server.state === 'failed') return <XCircle className="w-4 h-4 text-red-500 shrink-0" />;
  if (server.needsReconnect) return <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />;
  if (server.state === 'needs_auth') return <span className="w-4 h-4 shrink-0 rounded-full border border-slate-300" />;
  return <XCircle className="w-4 h-4 text-red-500 shrink-0" />;
}

export function McpPanel({ agency }: { agency: AgencyDetailData }) {
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showUnused, setShowUnused] = useState(false);
  const { mcp, mcpCheckedAt, isDefault, configDir } = agency.profile;

  const check = async () => {
    setChecking(true);
    setError(null);
    try {
      await runnerJson(`/agencies/${agency.id}/mcp-check`, 'POST');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setChecking(false);
    }
  };

  // Org-provided connectors that were never connected are noise — hide them unless asked.
  const visible = mcp.filter((m) => showUnused || m.state === 'connected' || m.needsReconnect || m.state === 'failed');
  const hidden = mcp.length - visible.length;
  const groups = (['connector', 'local', 'plugin'] as const).map((kind) => ({ kind, servers: visible.filter((m) => m.kind === kind) }));
  const reconnect = mcp.filter((m) => m.needsReconnect);

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-500">
          {mcpCheckedAt ? `Last checked ${formatDate(mcpCheckedAt)}` : 'Not checked yet'} · checked every 30 minutes
        </p>
        <Button onClick={check} disabled={checking}>
          <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} /> {checking ? 'Checking…' : 'Check now'}
        </Button>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}

      {reconnect.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 space-y-2">
          <p className="font-semibold">{reconnect.length} connection{reconnect.length > 1 ? 's' : ''} need re-authenticating</p>
          <p>
            claude.ai connectors: reconnect them in claude.ai → Settings → Connectors, signed in as {agency.profile.account.email}. Local
            and plugin servers: run <code className="font-mono">/mcp</code> in Claude Code with this profile:
          </p>
          <pre className="bg-white/70 rounded p-2 text-xs overflow-x-auto">
            {isDefault ? 'claude' : `CLAUDE_CONFIG_DIR=${configDir} claude`}
            {'\n'}/mcp
          </pre>
        </div>
      )}

      {groups.map(
        ({ kind, servers }) =>
          servers.length > 0 && (
            <Card key={kind} title={KIND_LABEL[kind]} bodyClassName="p-0">
              <ul className="divide-y divide-slate-100">
                {servers.map((s) => (
                  <li key={s.name} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                    <StateIcon server={s} />
                    <span className="font-medium text-slate-900 shrink-0">{s.name.replace(/^claude\.ai /, '')}</span>
                    <span className="text-xs text-slate-400 font-mono truncate">{s.target}</span>
                    <span className="ml-auto shrink-0">
                      {s.state === 'connected' ? (
                        <Badge variant="success">Connected</Badge>
                      ) : s.state === 'failed' ? (
                        <Badge variant="error">Failed</Badge>
                      ) : s.needsReconnect ? (
                        <Badge variant="warning">Reconnect</Badge>
                      ) : s.state === 'needs_auth' ? (
                        <Badge variant="outline">Not connected</Badge>
                      ) : (
                        <Badge variant="error">Failed</Badge>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )
      )}

      {hidden > 0 && (
        <button className="text-xs text-slate-500 hover:text-slate-700" onClick={() => setShowUnused(true)}>
          Show {hidden} available connector{hidden > 1 ? 's' : ''} you haven&apos;t connected
        </button>
      )}
    </div>
  );
}
