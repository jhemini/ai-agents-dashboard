'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Activity,
  BarChart3,
  Bot,
  FolderGit2,
  KeyRound,
  Ticket,
  UserCog,
  type LucideIcon,
} from 'lucide-react';
import { useRunnerHealth } from '@/lib/runner';
import { cn } from '@/lib/utils';

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Phase from docs/plan.md that ships this page. Omitted = live. */
  phase?: number;
}

const NAV: NavItem[] = [
  { href: '/', label: 'Overview', icon: Activity },
  { href: '/tickets', label: 'Tickets', icon: Ticket, phase: 2 },
  { href: '/agents', label: 'Agents', icon: Bot, phase: 3 },
  { href: '/profiles', label: 'Profiles', icon: UserCog, phase: 1 },
  { href: '/projects', label: 'Projects', icon: FolderGit2, phase: 1 },
  { href: '/reports', label: 'Reports', icon: BarChart3, phase: 6 },
  { href: '/settings', label: 'Secrets', icon: KeyRound },
];

function RunnerStatus() {
  const { health, checked } = useRunnerHealth();
  const state = !checked ? 'checking' : health ? 'online' : 'offline';
  return (
    <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs">
      <span
        className={cn(
          'w-2 h-2 rounded-full',
          state === 'online' && 'bg-green-500',
          state === 'offline' && 'bg-red-500',
          state === 'checking' && 'bg-slate-300 animate-pulse'
        )}
      />
      <span className="font-medium text-slate-700">
        Runner {state === 'online' ? 'connected' : state === 'offline' ? 'offline' : '…'}
      </span>
      {health && <span className="ml-auto text-slate-400">v{health.version}</span>}
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="flex min-h-screen">
      <aside className="w-56 shrink-0 border-r border-slate-200 bg-white flex flex-col">
        <div className="px-4 py-5">
          <p className="text-sm font-semibold text-slate-900">Agent Dashboard</p>
          <p className="text-xs text-slate-400">Shopify agency OS</p>
        </div>
        <nav className="flex-1 px-2 space-y-0.5">
          {NAV.map(({ href, label, icon: Icon, phase }) => {
            const active = href === '/' ? pathname === '/' : pathname.startsWith(href);
            if (phase) {
              return (
                <span
                  key={href}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-slate-400 cursor-not-allowed"
                  title={`Coming in phase ${phase}`}
                >
                  <Icon className="w-4 h-4" />
                  {label}
                  <span className="ml-auto text-[10px] uppercase tracking-wide">P{phase}</span>
                </span>
              );
            }
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  'flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors',
                  active ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                )}
              >
                <Icon className="w-4 h-4" />
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="p-3">
          <RunnerStatus />
        </div>
      </aside>
      <main className="flex-1 min-w-0">{children}</main>
    </div>
  );
}
