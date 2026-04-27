'use client';

import { Agent } from '@/types';
import { useDashboardStore } from '@/store/dashboardStore';
import { cn } from '@/lib/utils';
import { motion } from 'framer-motion';
import { Settings } from 'lucide-react';

interface AgentCardProps {
  agent: Agent;
  onSettings?: () => void;
}

const statusDot: Record<string, string> = {
  working: 'bg-green-500 animate-pulse',
  thinking: 'bg-orange-500 animate-pulse',
  review: 'bg-purple-500',
  queued: 'bg-blue-400',
  done: 'bg-green-500',
  blocked: 'bg-red-500',
};

export function AgentCard({ agent, onSettings }: AgentCardProps) {
  const tasks = useDashboardStore((s) => s.tasks);
  const devSettings = useDashboardStore((s) => s.devSettings);
  const activeTasks = tasks.filter((t) => t.agentId === agent.id && t.column !== 'completed');
  const currentTask = activeTasks.find((t) => t.column === 'in-progress') ?? activeTasks[0];
  const isRunning = activeTasks.some((t) => t.isRunning);

  const dotClass = isRunning
    ? statusDot.thinking
    : currentTask
    ? (statusDot[currentTask.status] ?? 'bg-slate-300')
    : 'bg-slate-300';

  const devConfigured =
    agent.id === 'developer' &&
    (devSettings.projectPaths.some((p) => p.active) || !!devSettings.figmaToken);

  return (
    <motion.div
      whileHover={{ y: -2, scale: 1.01 }}
      transition={{ type: 'spring', stiffness: 300, damping: 20 }}
      className={cn(
        'rounded-xl border p-4 bg-white shadow-sm flex flex-col gap-2 min-w-0',
        agent.borderColor
      )}
    >
      <div className="flex items-center gap-2">
        <span className="text-2xl">{agent.avatar}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className={cn('font-semibold text-sm', agent.color)}>{agent.name}</span>
            <span className={cn('w-2 h-2 rounded-full shrink-0', dotClass)} />
          </div>
          <p className="text-xs text-slate-500 truncate">{agent.role}</p>
        </div>

        {agent.id === 'developer' && onSettings && (
          <button
            onClick={onSettings}
            title="Configure Dev context"
            className={cn(
              'shrink-0 p-1 rounded-lg transition-colors',
              devConfigured ? 'text-violet-500 hover:bg-violet-50' : 'text-slate-300 hover:bg-slate-100'
            )}
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className={cn('rounded-lg px-2.5 py-1.5 text-xs', agent.bgColor)}>
        <p className="text-slate-500 mb-0.5 font-medium">Current task</p>
        <p className={cn('font-medium truncate', agent.color)}>
          {isRunning ? '✨ Thinking…' : currentTask ? currentTask.title : 'Idle'}
        </p>
      </div>

      <div className="flex justify-between text-xs text-slate-400">
        <span>{activeTasks.length} active</span>
        <span>{tasks.filter((t) => t.agentId === agent.id && t.column === 'completed').length} done</span>
      </div>

      {/* Dev context indicator */}
      {agent.id === 'developer' && devConfigured && (
        <div className="flex gap-1 flex-wrap">
          {devSettings.projectPaths.filter((p) => p.active).map((p) => (
            <span key={p.id} className="text-[10px] px-1.5 py-0.5 rounded-full bg-violet-100 text-violet-600 truncate max-w-[120px]">
              📁 {p.label}
            </span>
          ))}
          {devSettings.figmaToken && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-violet-100 text-violet-600">
              🎨 Figma
            </span>
          )}
        </div>
      )}
    </motion.div>
  );
}
