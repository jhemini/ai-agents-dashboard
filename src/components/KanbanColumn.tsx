'use client';

import { Task } from '@/types';
import { TaskCard } from './TaskCard';
import { AnimatePresence } from 'framer-motion';
import { cn } from '@/lib/utils';

interface Column {
  id: string;
  label: string;
  color: string;
}

interface KanbanColumnProps {
  column: Column;
  tasks: Task[];
  onRunAgent: (task: Task) => void;
  onOpenDetail: (task: Task) => void;
}

const columnHeaderBg: Record<string, string> = {
  backlog: 'bg-slate-50 border-slate-200',
  assigned: 'bg-blue-50 border-blue-200',
  'in-progress': 'bg-orange-50 border-orange-200',
  'needs-review': 'bg-purple-50 border-purple-200',
  completed: 'bg-green-50 border-green-200',
};

export function KanbanColumn({ column, tasks, onRunAgent, onOpenDetail }: KanbanColumnProps) {
  const headerBg = columnHeaderBg[column.id] ?? 'bg-slate-50 border-slate-200';

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <div className={cn('flex items-center justify-between px-3 py-2 rounded-xl border', headerBg)}>
        <h2 className={cn('font-semibold text-sm', column.color)}>{column.label}</h2>
        <span className={cn('text-xs font-medium px-1.5 py-0.5 rounded-full bg-white border', column.color)}>
          {tasks.length}
        </span>
      </div>

      <div className="flex flex-col gap-2 min-h-[120px]">
        <AnimatePresence mode="popLayout">
          {tasks.map((task) => (
            <TaskCard key={task.id} task={task} onRunAgent={onRunAgent} onOpenDetail={onOpenDetail} />
          ))}
        </AnimatePresence>

        {tasks.length === 0 && (
          <div className="flex items-center justify-center h-24 rounded-xl border border-dashed border-slate-200 text-xs text-slate-300">
            Empty
          </div>
        )}
      </div>
    </div>
  );
}
