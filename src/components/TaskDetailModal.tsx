'use client';

import { Task } from '@/types';
import { AGENTS } from '@/lib/agents';
import { useDashboardStore } from '@/store/dashboardStore';
import { cn, formatDate } from '@/lib/utils';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Play, ChevronRight, Trash2, FolderOpen, Palette, Clock } from 'lucide-react';
import { Button } from './ui/button';
import { Badge } from './ui/badge';

interface TaskDetailModalProps {
  task: Task;
  onClose: () => void;
  onRunAgent: (task: Task) => void;
}

const statusBadge: Record<string, { label: string; variant: 'default' | 'info' | 'warning' | 'success' | 'error' | 'outline' }> = {
  queued: { label: 'Queued', variant: 'outline' },
  thinking: { label: 'Thinking…', variant: 'warning' },
  working: { label: 'Working', variant: 'info' },
  waiting: { label: 'Waiting', variant: 'outline' },
  review: { label: 'Review', variant: 'info' },
  done: { label: 'Done', variant: 'success' },
  blocked: { label: 'Blocked', variant: 'error' },
};

export function TaskDetailModal({ task, onClose, onRunAgent }: TaskDetailModalProps) {
  const agent = AGENTS[task.agentId];
  const { advanceTask, deleteTask } = useDashboardStore();
  const badge = statusBadge[task.status] ?? { label: task.status, variant: 'default' };
  const canAdvance = task.column !== 'completed' && !task.isRunning;

  const handleDelete = () => {
    deleteTask(task.id);
    onClose();
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="absolute inset-0 bg-black/30 backdrop-blur-sm"
        />
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 10 }}
          transition={{ type: 'spring', stiffness: 300, damping: 25 }}
          className="relative bg-white rounded-2xl shadow-xl w-full max-w-md max-h-[90vh] flex flex-col"
        >
          {/* Header */}
          <div className={cn('rounded-t-2xl px-5 pt-5 pb-4 border-b border-slate-100', agent?.bgColor)}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-medium">
                <span className="text-xl">{agent?.avatar}</span>
                <span className={agent?.color}>{agent?.name}</span>
                <span className="text-slate-400 font-normal">— {agent?.role}</span>
              </div>
              <button onClick={onClose} className="text-slate-400 hover:text-slate-600 transition-colors shrink-0">
                <X className="w-5 h-5" />
              </button>
            </div>
            <h2 className="text-base font-semibold text-slate-900 mt-3 leading-snug">{task.title}</h2>
            <div className="flex items-center gap-2 mt-2">
              <Badge variant={badge.variant}>{badge.label}</Badge>
              {task.eta && task.eta !== '-' && (
                <span className="flex items-center gap-1 text-xs text-slate-500">
                  <Clock className="w-3 h-3" />
                  ETA {task.eta}
                </span>
              )}
            </div>
          </div>

          {/* Body */}
          <div className="overflow-y-auto flex-1 px-5 py-4 space-y-4">
            {task.description && (
              <div>
                <p className="text-xs font-medium text-slate-500 mb-1">Context</p>
                <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">{task.description}</p>
              </div>
            )}

            {(task.projectFolder || task.figmaUrl) && (
              <div className="rounded-xl bg-violet-50 border border-violet-100 p-3 space-y-2">
                {task.projectFolder && (
                  <div className="flex items-start gap-2">
                    <FolderOpen className="w-3.5 h-3.5 text-violet-500 mt-0.5 shrink-0" />
                    <div>
                      <p className="text-xs font-medium text-violet-700 mb-0.5">Project folder</p>
                      <p className="text-xs font-mono text-violet-600 break-all">{task.projectFolder}</p>
                    </div>
                  </div>
                )}
                {task.figmaUrl && (
                  <div className="flex items-start gap-2">
                    <Palette className="w-3.5 h-3.5 text-violet-500 mt-0.5 shrink-0" />
                    <div>
                      <p className="text-xs font-medium text-violet-700 mb-0.5">Figma design</p>
                      <a
                        href={task.figmaUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs text-violet-600 hover:underline break-all"
                      >
                        {task.figmaUrl}
                      </a>
                    </div>
                  </div>
                )}
              </div>
            )}

            {task.output && (
              <div>
                <p className="text-xs font-medium text-slate-500 mb-1">AI Output</p>
                <div className={cn('rounded-xl p-3 text-xs leading-relaxed whitespace-pre-wrap', agent?.bgColor, agent?.color)}>
                  {task.output}
                </div>
              </div>
            )}

            <div className="flex gap-4 text-xs text-slate-400 pt-1">
              <span>Created {formatDate(task.createdAt)}</span>
              {task.updatedAt !== task.createdAt && <span>Updated {formatDate(task.updatedAt)}</span>}
            </div>
          </div>

          {/* Footer */}
          <div className="border-t border-slate-100 px-5 py-3 flex items-center gap-2 rounded-b-2xl bg-white">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => { onRunAgent(task); onClose(); }}
              disabled={task.isRunning || task.column === 'completed'}
              className="flex-1 justify-center"
            >
              <Play className="w-3 h-3" />
              {task.isRunning ? 'Running…' : 'Run AI'}
            </Button>

            {canAdvance && (
              <Button size="sm" variant="ghost" onClick={() => { advanceTask(task.id); onClose(); }} title="Move to next column">
                <ChevronRight className="w-3 h-3" />
                Advance
              </Button>
            )}

            <Button
              size="sm"
              variant="ghost"
              onClick={handleDelete}
              className="text-red-400 hover:text-red-600 hover:bg-red-50"
            >
              <Trash2 className="w-3 h-3" />
              Delete
            </Button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
