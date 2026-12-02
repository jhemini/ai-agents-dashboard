'use client';

import { useState } from 'react';
import { RUN_MODES, type RunMode } from '../../shared/runner';
import { runnerJson, useRunnerData } from '@/lib/runner';
import { cn } from '@/lib/utils';
import { Card } from './ui/card';

export function DefaultModePanel() {
  const { data, setData } = useRunnerData<{ mode: RunMode }>('/settings/run-mode');
  const [error, setError] = useState<string | null>(null);

  const choose = async (mode: RunMode) => {
    setError(null);
    try {
      setData(await runnerJson<{ mode: RunMode }>('/settings/run-mode', 'PUT', { mode }));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="px-8 pb-6 max-w-3xl">
      <Card title="Default agent mode">
        <p className="text-xs text-slate-500 mb-4">
          Used for every Dev run unless the ticket sets its own mode (ticket drawer → Agent mode). Guardrails apply in every mode; QA and other review
          roles are always read-only.
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {RUN_MODES.map((m) => (
            <button
              key={m.id}
              onClick={() => choose(m.id)}
              className={cn(
                'text-left rounded-lg border p-3 transition-colors',
                data?.mode === m.id ? 'border-slate-900 ring-1 ring-slate-900' : 'border-slate-200 hover:bg-slate-50'
              )}
            >
              <span className="block text-sm font-medium text-slate-900">{m.label}</span>
              <span className="block mt-0.5 text-xs text-slate-500 leading-snug">{m.description}</span>
            </button>
          ))}
        </div>
        {error && <p className="mt-3 text-xs text-red-600">{error}</p>}
      </Card>
    </div>
  );
}
