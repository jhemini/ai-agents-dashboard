'use client';

import { Task } from '@/types';
import { AGENTS } from '@/lib/agents';
import { useDashboardStore } from '@/store/dashboardStore';
import { cn } from '@/lib/utils';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronRight, Play, Trash2, ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { Button } from './ui/button';
import { Badge } from './ui/badge';

interface TaskCardProps {
  task: Task;
  onRunAgent: (task: Task) => void;
  onOpenDetail: (task: Task) => void;
}

const statusBadge: Record<string, { label: string; variant: 'default' | 'info' | 'warning' | 'success' | 'error' | 'outline' }> = {
  queued: { label: 'Queued', variant: 'outline' },
  thinking: { label: '✨ Thinking…', variant: 'warning' },
  working: { label: 'Working', variant: 'info' },
  waiting: { label: 'Waiting', variant: 'outline' },
  review: { label: 'Review', variant: 'info' },
  done: { label: 'Done', variant: 'success' },
  blocked: { label: 'Blocked', variant: 'error' },
};

export function TaskCard({ task, onRunAgent, onOpenDetail }: TaskCardProps) {
  const agent = AGENTS[task.agentId];
  const { advanceTask, deleteTask } = useDashboardStore();
  const [expanded, setExpanded] = useState(false);
  const badge = statusBadge[task.status] ?? { label: task.status, variant: 'default' };
  const canAdvance = task.column !== 'completed' && !task.isRunning;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.95 }}
      whileHover={{ y: -1 }}
      transition={{ type: 'spring', stiffness: 250, damping: 22 }}
      className={cn(
        'bg-white rounded-xl border shadow-sm p-3.5 cursor-default',
        task.isRunning ? 'border-orange-300 shadow-orange-100' : 'border-slate-200',
        'hover:shadow-md transition-shadow'
      )}
    >
      <div className="flex items-start justify-between gap-2 mb-2">
        <button
          onClick={() => onOpenDetail(task)}
          className="text-sm font-medium text-slate-800 leading-snug flex-1 text-left hover:text-violet-700 transition-colors"
        >
          {task.title}
        </button>
        <Badge variant={badge.variant}>{badge.label}</Badge>
      </div>

      <div className="flex items-center justify-between text-xs text-slate-400 mb-3">
        <span className={cn('font-medium', agent?.color)}>
          {agent?.avatar} {agent?.name}
        </span>
        {task.eta && task.eta !== '-' && <span>ETA {task.eta}</span>}
      </div>

      {task.description && (
        <button
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-1 text-xs text-slate-400 hover:text-slate-600 mb-2 transition-colors"
        >
          {expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
          {expanded ? 'Hide details' : 'Show details'}
        </button>
      )}

      <AnimatePresence>
        {expanded && task.description && (
          <motion.p
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="text-xs text-slate-500 mb-2 leading-relaxed"
          >
            {task.description}
          </motion.p>
        )}
      </AnimatePresence>

      {task.output && (
        <div className={cn('rounded-lg p-2.5 text-xs mb-2 leading-relaxed whitespace-pre-wrap', agent?.bgColor, agent?.color)}>
          {task.output}
        </div>
      )}

      <div className="flex items-center gap-1.5 mt-1">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => onRunAgent(task)}
          disabled={task.isRunning || task.column === 'completed'}
          className="flex-1 justify-center"
        >
          <Play className="w-3 h-3" />
          {task.isRunning ? 'Running…' : 'Run AI'}
        </Button>

        {canAdvance && (
          <Button size="sm" variant="ghost" onClick={() => advanceTask(task.id)} title="Move to next column">
            <ChevronRight className="w-3 h-3" />
          </Button>
        )}

        <Button
          size="sm"
          variant="ghost"
          onClick={() => deleteTask(task.id)}
          className="text-red-400 hover:text-red-600 hover:bg-red-50"
          title="Delete task"
        >
          <Trash2 className="w-3 h-3" />
        </Button>
      </div>

    </motion.div>
  );
}
