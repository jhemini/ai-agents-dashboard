'use client';

import { useState } from 'react';
import { AppSettings } from '@/types';
import { useDashboardStore } from '@/store/dashboardStore';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { cn } from '@/lib/utils';
import { X, Eye, EyeOff, KeyRound, GitBranch, ArrowUpDown } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

function KeyInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input
        type={show ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="pr-9 font-mono text-xs"
        autoComplete="off"
      />
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors"
        tabIndex={-1}
      >
        {show ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
      </button>
    </div>
  );
}

interface ProviderCardProps {
  rank: 1 | 2;
  name: string;
  keyValue: string;
  onKeyChange: (v: string) => void;
  placeholder: string;
  description: string;
  iconColor: string;
  onMakePrimary: () => void;
}

function ProviderCard({ rank, name, keyValue, onKeyChange, placeholder, description, iconColor, onMakePrimary }: ProviderCardProps) {
  const isPrimary = rank === 1;
  return (
    <div className={cn(
      'rounded-xl border p-3.5 space-y-2.5 transition-colors',
      isPrimary ? 'bg-violet-50 border-violet-200' : 'bg-slate-50 border-slate-200'
    )}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className={cn(
            'inline-flex items-center justify-center w-5 h-5 rounded-full text-[10px] font-bold',
            isPrimary ? 'bg-violet-600 text-white' : 'bg-slate-300 text-slate-600'
          )}>
            {rank}
          </span>
          <span className={cn('text-xs font-semibold', isPrimary ? 'text-violet-800' : 'text-slate-600')}>
            {name}
          </span>
          <span className={cn('text-[10px] font-medium px-1.5 py-0.5 rounded-full', isPrimary ? 'bg-violet-100 text-violet-600' : 'bg-slate-200 text-slate-500')}>
            {isPrimary ? 'Primary' : 'Fallback'}
          </span>
        </div>
        {!isPrimary && (
          <button
            type="button"
            onClick={onMakePrimary}
            className="flex items-center gap-1 text-[10px] font-medium text-slate-500 hover:text-violet-600 transition-colors"
          >
            <ArrowUpDown className="w-3 h-3" />
            Set as #1
          </button>
        )}
      </div>

      <div className="space-y-1.5">
        <label className={cn('flex items-center gap-1 text-xs font-medium', isPrimary ? 'text-violet-700' : 'text-slate-600')}>
          <KeyRound className={cn('w-3 h-3', iconColor)} />
          API key
        </label>
        <KeyInput value={keyValue} onChange={onKeyChange} placeholder={placeholder} />
        <p className={cn('text-xs', isPrimary ? 'text-violet-500' : 'text-slate-400')}>{description}</p>
      </div>
    </div>
  );
}

export function SettingsModal({ open, onClose }: SettingsModalProps) {
  const { appSettings, setAppSettings } = useDashboardStore();

  const [anthropicApiKey, setAnthropicApiKey] = useState(appSettings.anthropicApiKey);
  const [openaiApiKey, setOpenaiApiKey] = useState(appSettings.openaiApiKey);
  const [githubToken, setGithubToken] = useState(appSettings.githubToken);
  const [primaryProvider, setPrimaryProvider] = useState(appSettings.primaryProvider);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const updated: AppSettings = {
      anthropicApiKey: anthropicApiKey.trim(),
      openaiApiKey: openaiApiKey.trim(),
      githubToken: githubToken.trim(),
      primaryProvider,
    };
    setAppSettings(updated);
    onClose();
  };

  const handleOpen = () => {
    setAnthropicApiKey(appSettings.anthropicApiKey);
    setOpenaiApiKey(appSettings.openaiApiKey);
    setGithubToken(appSettings.githubToken);
    setPrimaryProvider(appSettings.primaryProvider);
  };

  const providers = [
    {
      id: 'anthropic' as const,
      name: 'Anthropic (Claude)',
      keyValue: anthropicApiKey,
      onKeyChange: setAnthropicApiKey,
      placeholder: 'sk-ant-…',
      description: 'Claude claude-opus-4-7 with adaptive thinking — best for complex tasks.',
      iconColor: 'text-violet-500',
    },
    {
      id: 'openai' as const,
      name: 'OpenAI',
      keyValue: openaiApiKey,
      onKeyChange: setOpenaiApiKey,
      placeholder: 'sk-…',
      description: 'gpt-4o-mini (or gpt-4o for vision tasks).',
      iconColor: 'text-green-500',
    },
  ];

  const ordered = primaryProvider === 'anthropic'
    ? [providers[0], providers[1]]
    : [providers[1], providers[0]];

  return (
    <AnimatePresence onExitComplete={undefined}>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onAnimationStart={handleOpen}>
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
              <h2 className="text-lg font-semibold text-slate-900">Settings</h2>
              <button onClick={onClose} className="text-slate-400 hover:text-slate-600 transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="flex flex-col gap-6">

              {/* AI Models */}
              <section className="space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-800">AI Models</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Agents try <span className="font-medium">#1</span> first. If it hits a rate or quota limit, <span className="font-medium">#2</span> is used automatically.
                  </p>
                </div>

                {ordered.map((provider, i) => (
                  <div key={provider.id}>
                    <ProviderCard
                      rank={(i + 1) as 1 | 2}
                      name={provider.name}
                      keyValue={provider.keyValue}
                      onKeyChange={provider.onKeyChange}
                      placeholder={provider.placeholder}
                      description={provider.description}
                      iconColor={provider.iconColor}
                      onMakePrimary={() => setPrimaryProvider(provider.id)}
                    />
                    {i === 0 && (
                      <div className="flex items-center justify-center my-1">
                        <button
                          type="button"
                          onClick={() => setPrimaryProvider(ordered[1].id)}
                          className="flex items-center gap-1 text-[10px] text-slate-400 hover:text-violet-600 transition-colors px-2 py-0.5 rounded-full hover:bg-violet-50"
                          title="Swap priority order"
                        >
                          <ArrowUpDown className="w-3 h-3" />
                          swap order
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </section>

              <div className="border-t border-slate-100" />

              {/* Developer Tools */}
              <section className="space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-800">Developer Tools</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Optional credentials the Dev agent can use when working on code tasks.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                    <GitBranch className="w-3.5 h-3.5 text-slate-500" />
                    GitHub personal access token
                  </label>
                  <div className="relative">
                    <Input
                      type="password"
                      value={githubToken}
                      onChange={(e) => setGithubToken(e.target.value)}
                      placeholder="ghp_…"
                      className="font-mono text-xs"
                      autoComplete="off"
                    />
                  </div>
                  <p className="text-xs text-slate-400">Lets Dev create branches, PRs, and push commits on your behalf.</p>
                </div>
              </section>

              <div className="rounded-xl bg-amber-50 border border-amber-100 px-3 py-2.5">
                <p className="text-xs text-amber-700">
                  Keys are stored only in your browser&apos;s localStorage — never sent to any server except the AI provider you configure.
                </p>
              </div>

              <Button type="submit" variant="primary" size="md" className="w-full justify-center">
                Save settings
              </Button>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
