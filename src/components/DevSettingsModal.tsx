'use client';

import { useState } from 'react';
import { useDashboardStore } from '@/store/dashboardStore';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Plus, Trash2, Eye, EyeOff, FolderOpen, Check, ToggleLeft, ToggleRight } from 'lucide-react';
import { cn } from '@/lib/utils';

interface DevSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export function DevSettingsModal({ open, onClose }: DevSettingsModalProps) {
  const { devSettings, addProjectPath, removeProjectPath, toggleProjectPath, setDevSettings } = useDashboardStore();
  const [newLabel, setNewLabel] = useState('');
  const [newPath, setNewPath] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [tokenDraft, setTokenDraft] = useState(devSettings.figmaToken);
  const [addingPath, setAddingPath] = useState(false);

  const handleAddPath = () => {
    if (!newPath.trim()) return;
    addProjectPath({ label: newLabel.trim() || newPath.split('/').pop() || 'Project', path: newPath.trim(), active: true });
    setNewLabel('');
    setNewPath('');
    setAddingPath(false);
  };

  const handleSaveToken = () => {
    setDevSettings({ ...devSettings, figmaToken: tokenDraft.trim() });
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
            className="relative bg-white rounded-2xl shadow-xl w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto"
          >
            {/* Header */}
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-3">
                <span className="text-2xl">💻</span>
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">Dev Agent Settings</h2>
                  <p className="text-xs text-slate-400">Configure project context for Dev (he reads these before every task)</p>
                </div>
              </div>
              <button onClick={onClose} className="text-slate-400 hover:text-slate-600 transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Project Folders */}
            <section className="mb-6">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-700 flex items-center gap-1.5">
                    <FolderOpen className="w-4 h-4 text-violet-500" />
                    Shopify Project Folders
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">Add your local theme or app folders. Active ones are read on every Dev task.</p>
                </div>
                <Button size="sm" variant="ghost" onClick={() => setAddingPath(true)}>
                  <Plus className="w-3.5 h-3.5" />
                  Add
                </Button>
              </div>

              {/* Add path form */}
              <AnimatePresence>
                {addingPath && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="mb-3 bg-violet-50 rounded-xl p-3 border border-violet-200 space-y-2 overflow-hidden"
                  >
                    <Input
                      value={newLabel}
                      onChange={(e) => setNewLabel(e.target.value)}
                      placeholder='Label, e.g. "Client A Theme"'
                    />
                    <Input
                      value={newPath}
                      onChange={(e) => setNewPath(e.target.value)}
                      placeholder="/Users/you/shopify/client-a-theme"
                    />
                    <div className="flex gap-2">
                      <Button size="sm" variant="primary" onClick={handleAddPath} className="flex-1 justify-center">
                        <Check className="w-3.5 h-3.5" />
                        Add folder
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setAddingPath(false)}>
                        Cancel
                      </Button>
                    </div>
                    <p className="text-xs text-slate-400">
                      Paste the absolute path. Dev will read <code className="bg-white px-1 rounded">.liquid</code>, <code className="bg-white px-1 rounded">.js</code>, <code className="bg-white px-1 rounded">.json</code>, <code className="bg-white px-1 rounded">.toml</code> files.
                    </p>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Path list */}
              {devSettings.projectPaths.length === 0 && !addingPath ? (
                <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-sm text-slate-400">
                  No project folders yet. Click Add to connect a Shopify theme or app.
                </div>
              ) : (
                <ul className="space-y-2">
                  {devSettings.projectPaths.map((p) => (
                    <li
                      key={p.id}
                      className={cn(
                        'flex items-center gap-3 px-3 py-2.5 rounded-xl border transition-colors',
                        p.active ? 'bg-violet-50 border-violet-200' : 'bg-slate-50 border-slate-200 opacity-60'
                      )}
                    >
                      <button
                        onClick={() => toggleProjectPath(p.id)}
                        className={cn('flex-shrink-0 transition-colors', p.active ? 'text-violet-600' : 'text-slate-400')}
                        title={p.active ? 'Active — click to disable' : 'Disabled — click to enable'}
                      >
                        {p.active ? <ToggleRight className="w-5 h-5" /> : <ToggleLeft className="w-5 h-5" />}
                      </button>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-slate-700 truncate">{p.label}</p>
                        <p className="text-xs text-slate-400 truncate font-mono">{p.path}</p>
                      </div>
                      <button
                        onClick={() => removeProjectPath(p.id)}
                        className="text-slate-300 hover:text-red-400 transition-colors flex-shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Figma Token */}
            <section>
              <h3 className="text-sm font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
                <span>🎨</span>
                Figma Personal Access Token
              </h3>
              <p className="text-xs text-slate-400 mb-3">
                Required to read Figma designs. Get yours at{' '}
                <strong>figma.com → Settings → Security → Personal access tokens</strong>.
              </p>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Input
                    type={showToken ? 'text' : 'password'}
                    value={tokenDraft}
                    onChange={(e) => setTokenDraft(e.target.value)}
                    placeholder="figd_..."
                    className="pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowToken((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <Button variant="primary" size="md" onClick={handleSaveToken}>
                  Save
                </Button>
              </div>
              {devSettings.figmaToken && (
                <p className="text-xs text-green-600 mt-2 flex items-center gap-1">
                  <Check className="w-3.5 h-3.5" /> Token saved — Dev can read Figma designs
                </p>
              )}
            </section>

            {/* How it works */}
            <div className="mt-6 p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-500 space-y-1">
              <p className="font-medium text-slate-600">How Dev uses this context:</p>
              <p>📁 Project files → Dev sees your existing Liquid sections, snippets, and JS before writing new code</p>
              <p>🎨 Figma URL → paste on a per-task basis; Dev gets the design layer structure + a frame screenshot</p>
              <p>🧠 Combined → Dev produces code that fits your theme's architecture and matches the design exactly</p>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
