import type { RunStatus } from '../../../shared/runner';
import { cn } from '@/lib/utils';

const STATUS: Record<RunStatus, { label: string; className: string }> = {
  queued: { label: 'Queued', className: 'bg-slate-100 text-slate-600' },
  starting: { label: 'Starting', className: 'bg-blue-100 text-blue-700' },
  running: { label: 'Working', className: 'bg-blue-100 text-blue-700' },
  waiting: { label: 'Waiting for you', className: 'bg-amber-100 text-amber-800' },
  completed: { label: 'Done', className: 'bg-green-100 text-green-700' },
  failed: { label: 'Failed', className: 'bg-red-100 text-red-700' },
  stopped: { label: 'Stopped', className: 'bg-slate-100 text-slate-600' },
  interrupted: { label: 'Interrupted', className: 'bg-orange-100 text-orange-700' },
};

export function RunStatusBadge({ status, role, who, className }: { status: RunStatus; role?: string; who?: string; className?: string }) {
  const s = STATUS[status];
  const live = status === 'running' || status === 'starting';
  return (
    <span className={cn('inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium', s.className, className)}>
      {live && <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" />}
      {status === 'waiting' && <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />}
      {who ? `${who} · ` : role ? `${role.toUpperCase()} · ` : ''}
      {s.label}
    </span>
  );
}

export function formatDuration(ms: number) {
  if (ms < 60_000) return `${Math.round(ms / 1000)}s`;
  const mins = Math.round(ms / 60_000);
  return mins < 60 ? `${mins}m` : `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

export const isActive = (status: RunStatus) => status === 'queued' || status === 'starting' || status === 'running' || status === 'waiting';
