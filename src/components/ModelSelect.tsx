'use client';

import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import type { AgencyModels } from '../../shared/runner';
import { runnerJson, useRunnerData } from '@/lib/runner';
import { cn } from '@/lib/utils';
import { Select } from './ui/field';

/**
 * Model dropdown filled from the agency's own Claude Code (the same list `/model` shows in the terminal for
 * that account). `autoLabel` describes what the empty "Auto" choice resolves to.
 */
export function ModelSelect({
  agencyId,
  value,
  onChange,
  autoLabel,
  allowAuto = true,
  className,
  compact,
}: {
  agencyId: string;
  value: string;
  onChange: (value: string) => void;
  autoLabel?: string;
  allowAuto?: boolean;
  className?: string;
  compact?: boolean;
}) {
  const { data, setData } = useRunnerData<AgencyModels>(agencyId ? `/agencies/${agencyId}/models` : null);
  const [refreshing, setRefreshing] = useState(false);
  const models = data?.models ?? [];
  const known = !value || models.some((m) => m.value === value);

  const refresh = async () => {
    setRefreshing(true);
    try {
      setData(await runnerJson<AgencyModels>(`/agencies/${agencyId}/models/refresh`, 'POST'));
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="flex items-center gap-1">
      <Select value={value} onChange={(e) => onChange(e.target.value)} className={cn(compact && 'py-0.5 px-1.5 text-[11px] w-auto', className)}>
        {allowAuto && <option value="">{autoLabel ?? 'Auto'}</option>}
        {models.map((m) => (
          <option key={m.value} value={m.value} title={m.description}>
            {m.displayName}
            {m.resolvedModel && !m.displayName.includes(m.resolvedModel) && !compact ? ` — ${m.description}` : ''}
          </option>
        ))}
        {!known && <option value={value}>{value} (not offered to this account)</option>}
        {!data && <option disabled>Loading models…</option>}
      </Select>
      {!compact && (
        <button
          type="button"
          onClick={refresh}
          className="text-slate-400 hover:text-slate-700 p-1"
          title={data?.checkedAt ? `Models from this account's Claude Code (checked ${new Date(data.checkedAt).toLocaleString()}). Refresh` : 'Refresh model list'}
          aria-label="Refresh model list"
        >
          <RefreshCw className={cn('w-3.5 h-3.5', refreshing && 'animate-spin')} />
        </button>
      )}
    </div>
  );
}
