import { AlertTriangle, CalendarDays, Frame, FolderGit2 } from 'lucide-react';
import { ATTENTION_LABELS, RUN_MODE_LABEL, type Agency, type Project, type Ticket } from '../../../shared/runner';
import { cn } from '@/lib/utils';
import { AgencyDot } from '../agencies/AgencyList';
import { RunStatusBadge } from '../runs/runUi';
import { dueLabel, PriorityIcon, RoleBadge } from './ticketUi';

export function TicketCard({
  ticket,
  agency,
  project,
  onOpen,
  selected,
}: {
  ticket: Ticket;
  agency?: Agency;
  project?: Project;
  onOpen: () => void;
  selected: boolean;
}) {
  const due = dueLabel(ticket.dueAt);
  const needsAttention = ticket.attention.length > 0;

  return (
    <button
      onClick={onOpen}
      className={cn(
        'w-full text-left bg-white rounded-lg border p-3 space-y-2 hover:shadow-sm transition-shadow',
        needsAttention ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200',
        !ticket.active && 'opacity-60',
        selected && 'ring-2 ring-slate-900/20'
      )}
    >
      <div className="flex items-center gap-1.5 text-xs text-slate-500">
        {agency && <AgencyDot color={agency.color} className="w-2 h-2" />}
        <span className="font-mono">{ticket.key}</span>
        <PriorityIcon priority={ticket.priority} />
        <span className="ml-auto flex items-center gap-1">
          {ticket.effectiveMode !== 'auto' && ticket.role === 'dev' && (
            <span className="px-1 py-0.5 rounded bg-slate-100 text-[10px] text-slate-600" title={`Agent mode${ticket.modeSource === 'global' ? ' (global default)' : ''}`}>
              {RUN_MODE_LABEL[ticket.effectiveMode]}
            </span>
          )}
          <RoleBadge role={ticket.role} />
        </span>
      </div>
      <p className="text-sm font-medium text-slate-900 leading-snug line-clamp-3">{ticket.title}</p>
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-500">
        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600" title="Status in ClickUp/Jira">{ticket.status}</span>
        {ticket.boardReason === 'override' && <span className="text-slate-400" title="You moved this on the dashboard">moved by you</span>}
        {ticket.boardReason === 'agent_done' && <span className="text-green-700" title="The Dev agent finished this locally">done locally</span>}
        {ticket.boardReason === 'awaiting_qa' && <span className="text-blue-700" title="Dev finished; QA will double-check it">awaiting QA</span>}
        {ticket.boardReason === 'qa_passed' && <span className="text-green-700" title="QA double-checked the Dev work">QA passed</span>}
        {ticket.boardReason === 'qa_failed' && (
          <span className="text-red-600" title="QA found issues">
            QA failed{ticket.qaRounds ? ` ×${ticket.qaRounds}` : ''}
          </span>
        )}
        {project && (
          <span className="flex items-center gap-1 truncate max-w-[10rem]">
            <FolderGit2 className="w-3 h-3 shrink-0" /> {project.name}
          </span>
        )}
        {ticket.figmaLinks.length > 0 && (
          <span className="flex items-center gap-0.5" title={`${ticket.figmaLinks.length} Figma link(s)`}>
            <Frame className="w-3 h-3" /> {ticket.figmaLinks.length}
          </span>
        )}
        {due && (
          <span className={cn('flex items-center gap-1', due.overdue && 'text-red-600 font-medium')}>
            <CalendarDays className="w-3 h-3" /> {due.text}
          </span>
        )}
      </div>
      {ticket.run && (
        <RunStatusBadge
          status={ticket.run.status}
          role={ticket.run.role}
          who={ticket.run.agent ? `${ticket.run.agent.avatar} ${ticket.run.agent.name}` : undefined}
        />
      )}
      {needsAttention && (
        <p className="flex items-start gap-1 text-[11px] text-amber-700">
          <AlertTriangle className="w-3 h-3 mt-px shrink-0" />
          {ticket.attention.map((a) => ATTENTION_LABELS[a]).join(' · ')}
        </p>
      )}
    </button>
  );
}
