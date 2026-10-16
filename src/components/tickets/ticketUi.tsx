import { ArrowDown, ArrowUp, ChevronsUp, Minus } from 'lucide-react';
import type { BoardColumn, StatusCategory, Ticket, TicketPriority } from '../../../shared/runner';

export const CATEGORIES: { id: StatusCategory; label: string }[] = [
  { id: 'todo', label: 'To do' },
  { id: 'in_progress', label: 'In progress' },
  { id: 'review', label: 'Review' },
  { id: 'done', label: 'Done' },
];

/** Dashboard board columns. "Running" holds tickets an agent is working on right now. */
export const BOARD_COLUMNS: { id: BoardColumn; label: string }[] = [
  { id: 'todo', label: 'To do' },
  { id: 'running', label: 'Running' },
  { id: 'in_progress', label: 'In progress' },
  { id: 'review', label: 'Review' },
  { id: 'done', label: 'Done' },
];

export const BOARD_LABEL = Object.fromEntries(BOARD_COLUMNS.map((c) => [c.id, c.label])) as Record<BoardColumn, string>;

export const PRIORITY_RANK: Record<TicketPriority, number> = { urgent: 0, high: 1, normal: 2, low: 3, none: 4 };

export function PriorityIcon({ priority }: { priority: TicketPriority }) {
  const title = `Priority: ${priority}`;
  if (priority === 'urgent') return <ChevronsUp className="w-3.5 h-3.5 text-red-600 shrink-0" aria-label={title} />;
  if (priority === 'high') return <ArrowUp className="w-3.5 h-3.5 text-orange-500 shrink-0" aria-label={title} />;
  if (priority === 'low') return <ArrowDown className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-label={title} />;
  if (priority === 'normal') return <Minus className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-label={title} />;
  return null;
}

export const SOURCE_LABEL: Record<Ticket['source'], string> = { clickup: 'ClickUp', jira: 'Jira', manual: 'Manual' };

export function relativeTime(iso: string | null) {
  if (!iso) return 'never';
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export function dueLabel(iso: string | null): { text: string; overdue: boolean } | null {
  if (!iso) return null;
  const due = new Date(iso);
  const days = Math.floor((due.getTime() - Date.now()) / 86_400_000);
  const text = due.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
  return { text, overdue: days < 0 };
}

export const ROLE_STYLE: Record<string, string> = {
  dev: 'bg-violet-100 text-violet-700',
  qa: 'bg-amber-100 text-amber-700',
  coo: 'bg-blue-100 text-blue-700',
  client: 'bg-emerald-100 text-emerald-700',
  growth: 'bg-rose-100 text-rose-700',
};

export function RoleBadge({ role }: { role: string }) {
  if (!role) return null;
  return (
    <span className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide ${ROLE_STYLE[role] ?? 'bg-slate-100 text-slate-600'}`}>
      {role}
    </span>
  );
}
