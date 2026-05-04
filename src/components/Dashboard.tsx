'use client';

import { useState, useMemo } from 'react';
import { AGENTS, COLUMNS } from '@/lib/agents';
import { useDashboardStore } from '@/store/dashboardStore';
import { Task } from '@/types';
import { AgentCard } from './AgentCard';
import { KanbanColumn } from './KanbanColumn';
import { AddTaskModal } from './AddTaskModal';
import { DevSettingsModal } from './DevSettingsModal';
import { SettingsModal } from './SettingsModal';
import { TaskDetailModal } from './TaskDetailModal';
import { DailyReportPanel } from './DailyReportPanel';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Plus, Search, RefreshCw, BrainCircuit, Settings } from 'lucide-react';

export function Dashboard() {
  const { tasks, devSettings, appSettings, setTaskRunning, setTaskOutput } = useDashboardStore();
  const [search, setSearch] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [devSettingsOpen, setDevSettingsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);

  const filteredTasks = useMemo(() => {
    const q = search.toLowerCase();
    return q
      ? tasks.filter((t) => t.title.toLowerCase().includes(q) || (t.description ?? '').toLowerCase().includes(q))
      : tasks;
  }, [tasks, search]);

  const tasksByColumn = useMemo(() => {
    return Object.fromEntries(
      COLUMNS.map((col) => [col.id, filteredTasks.filter((t) => t.column === col.id)])
    );
  }, [filteredTasks]);

  const handleRunAgent = async (task: Task) => {
    setTaskRunning(task.id, true);
    try {
      const activePaths = devSettings.projectPaths
        .filter((p) => p.active)
        .map((p) => p.path);

      const res = await fetch('/api/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agentId: task.agentId,
          title: task.title,
          description: task.description,
          // Dev-specific context — ignored by other agents in the route
          projectFolder: task.projectFolder,
          projectPaths: activePaths,
          figmaUrl: task.figmaUrl,
          figmaToken: devSettings.figmaToken,
          // API keys from settings (client-supplied, not env)
          anthropicApiKey: appSettings.anthropicApiKey || undefined,
          openaiApiKey: appSettings.openaiApiKey || undefined,
          primaryProvider: appSettings.primaryProvider,
        }),
      });
      const data = await res.json();
      if (data.output) {
        setTaskOutput(task.id, data.output);
      } else {
        setTaskRunning(task.id, false);
      }
    } catch {
      setTaskRunning(task.id, false);
    }
  };

  const totalActive = tasks.filter((t) => t.column !== 'completed').length;

  return (
    <div className="flex flex-col min-h-screen bg-slate-50">
      {/* Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-40">
        <div className="max-w-[1600px] mx-auto px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-slate-900 rounded-xl flex items-center justify-center">
              <BrainCircuit className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900 leading-none">AI Team Dashboard</h1>
              <p className="text-xs text-slate-400 mt-0.5">Your personal Shopify AI workforce</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search tasks…"
                className="pl-9 w-52"
              />
            </div>
            <Button variant="secondary" size="md" onClick={() => setSearch('')} title="Clear / refresh">
              <RefreshCw className="w-4 h-4" />
            </Button>
            <Button variant="secondary" size="md" onClick={() => setSettingsOpen(true)} title="Settings">
              <Settings className="w-4 h-4" />
            </Button>
            <Button variant="primary" size="md" onClick={() => setAddOpen(true)}>
              <Plus className="w-4 h-4" />
              New Task
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-auto">
        <div className="max-w-[1600px] mx-auto px-6 py-6 space-y-6">

          {/* Agent Status Row */}
          <section>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wide">AI Teammates</h2>
              <span className="text-xs text-slate-400">{totalActive} tasks active</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {Object.values(AGENTS).map((agent) => (
                <AgentCard
                  key={agent.id}
                  agent={agent}
                  onSettings={agent.id === 'developer' ? () => setDevSettingsOpen(true) : undefined}
                />
              ))}
            </div>
          </section>

          {/* Kanban Board */}
          <section>
            <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wide mb-3">Task Board</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              {COLUMNS.map((col) => (
                <KanbanColumn
                  key={col.id}
                  column={col}
                  tasks={tasksByColumn[col.id] ?? []}
                  onRunAgent={handleRunAgent}
                  onOpenDetail={setSelectedTask}
                />
              ))}
            </div>
          </section>

        </div>
      </main>

      {/* Daily Report Footer */}
      <DailyReportPanel />

      {/* Modals */}
      <AddTaskModal open={addOpen} onClose={() => setAddOpen(false)} />
      <DevSettingsModal open={devSettingsOpen} onClose={() => setDevSettingsOpen(false)} />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      {selectedTask && (
        <TaskDetailModal
          task={selectedTask}
          onClose={() => setSelectedTask(null)}
          onRunAgent={handleRunAgent}
        />
      )}
    </div>
  );
}
