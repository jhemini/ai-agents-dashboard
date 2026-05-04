'use client';

import { useState } from 'react';
import { AgentId, ColumnId } from '@/types';
import { AGENTS } from '@/lib/agents';
import { useDashboardStore } from '@/store/dashboardStore';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';
import { cn } from '@/lib/utils';
import { X, Palette, FolderOpen } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

interface AddTaskModalProps {
  open: boolean;
  onClose: () => void;
}

export function AddTaskModal({ open, onClose }: AddTaskModalProps) {
  const addTask = useDashboardStore((s) => s.addTask);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [agentId, setAgentId] = useState<AgentId>('coo');
  const [eta, setEta] = useState('');
  const [figmaUrl, setFigmaUrl] = useState('');
  const [projectFolder, setProjectFolder] = useState('');

  const isDev = agentId === 'developer';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    addTask({
      title: title.trim(),
      description: description.trim() || undefined,
      agentId,
      column: 'backlog' as ColumnId,
      status: 'queued',
      eta: eta.trim() || undefined,
      figmaUrl: isDev && figmaUrl.trim() ? figmaUrl.trim() : undefined,
      projectFolder: isDev && projectFolder.trim() ? projectFolder.trim() : undefined,
    });
    setTitle('');
    setDescription('');
    setEta('');
    setAgentId('coo');
    setFigmaUrl('');
    setProjectFolder('');
    onClose();
  };

  return (
    <AnimatePresence>
      {open && (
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
            className="relative bg-white rounded-2xl shadow-xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-lg font-semibold text-slate-900">Add new task</h2>
              <button onClick={onClose} className="text-slate-400 hover:text-slate-600 transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1.5">Task title *</label>
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Build product bundle selector"
                  autoFocus
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1.5">Context / details</label>
                <Textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Provide any context the agent needs to complete this task…"
                  rows={3}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-500 mb-2">Assign to agent</label>
                <div className="grid grid-cols-1 gap-1.5">
                  {Object.values(AGENTS).map((agent) => (
                    <button
                      key={agent.id}
                      type="button"
                      onClick={() => setAgentId(agent.id)}
                      className={cn(
                        'flex items-center gap-2.5 px-3 py-2 rounded-lg border text-left transition-all text-sm',
                        agentId === agent.id
                          ? cn(agent.bgColor, agent.borderColor, 'border')
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                      )}
                    >
                      <span>{agent.avatar}</span>
                      <div>
                        <span className={cn('font-medium', agentId === agent.id ? agent.color : 'text-slate-700')}>
                          {agent.name}
                        </span>
                        <span className="text-slate-400 text-xs ml-1.5">— {agent.role}</span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Dev-only fields */}
              <AnimatePresence>
                {isDev && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="rounded-xl bg-violet-50 border border-violet-200 p-3 space-y-3">
                      <div className="space-y-2">
                        <label className="flex items-center gap-1.5 text-xs font-medium text-violet-700">
                          <FolderOpen className="w-3.5 h-3.5" />
                          Project folder (optional)
                        </label>
                        <Input
                          value={projectFolder}
                          onChange={(e) => setProjectFolder(e.target.value)}
                          placeholder="/Users/you/shopify-store"
                          className="text-xs font-mono"
                        />
                        <p className="text-xs text-violet-500">
                          Absolute path to your local project. Dev will read the files for context and write changes directly to disk.
                        </p>
                      </div>

                      <div className="border-t border-violet-200 pt-3 space-y-2">
                        <label className="flex items-center gap-1.5 text-xs font-medium text-violet-700">
                          <Palette className="w-3.5 h-3.5" />
                          Figma design URL (optional)
                        </label>
                        <Input
                          value={figmaUrl}
                          onChange={(e) => setFigmaUrl(e.target.value)}
                          placeholder="https://www.figma.com/design/…?node-id=…"
                          className="text-xs"
                        />
                        <p className="text-xs text-violet-500">
                          Paste a Figma frame link. Dev will read the design layer structure and see a screenshot before writing code.
                        </p>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1.5">ETA (optional)</label>
                <Input
                  value={eta}
                  onChange={(e) => setEta(e.target.value)}
                  placeholder="e.g. 2 hours, 30 mins"
                />
              </div>

              <Button type="submit" variant="primary" size="md" className="w-full justify-center mt-1">
                Add task to Backlog
              </Button>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
