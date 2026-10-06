'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertCircle, ChevronRight, Info, MessageSquare, ShieldCheck, Terminal, User } from 'lucide-react';
import type { RunLogPayload, RunnerEvent } from '../../../shared/runner';
import { formatTime } from '@/lib/utils';
import { cn } from '@/lib/utils';

function ToolResult({ payload }: { payload: RunLogPayload }) {
  const [open, setOpen] = useState(false);
  const firstLine = payload.text.split('\n')[0].slice(0, 140);
  return (
    <div className="pl-6">
      <button onClick={() => setOpen((o) => !o)} className={cn('flex items-start gap-1 text-xs text-left', payload.isError ? 'text-red-600' : 'text-slate-400')}>
        <ChevronRight className={cn('w-3 h-3 mt-0.5 shrink-0 transition-transform', open && 'rotate-90')} />
        <span className="font-mono truncate">{firstLine}</span>
      </button>
      {open && <pre className="mt-1 ml-4 text-[11px] font-mono text-slate-600 bg-slate-50 rounded p-2 whitespace-pre-wrap break-all max-h-80 overflow-y-auto">{payload.text}</pre>}
    </div>
  );
}

function Line({ event }: { event: RunnerEvent }) {
  const time = <span className="text-[10px] text-slate-400 tabular-nums w-12 shrink-0 pt-0.5">{formatTime(new Date(event.ts))}</span>;

  if (event.type === 'run.status') {
    const status = String(event.payload.status);
    return (
      <div className="flex gap-2 items-center text-xs text-slate-400">
        {time}
        <span className="h-px flex-1 bg-slate-100" />
        <span>{status}</span>
        <span className="h-px flex-1 bg-slate-100" />
      </div>
    );
  }
  if (event.type !== 'run.log') return null;

  const p = event.payload as unknown as RunLogPayload;
  if (p.kind === 'tool_result') return <ToolResult payload={p} />;

  const icon = {
    text: <MessageSquare className="w-3.5 h-3.5 text-violet-500" />,
    tool: <Terminal className="w-3.5 h-3.5 text-slate-500" />,
    user: <User className="w-3.5 h-3.5 text-blue-600" />,
    info: <Info className="w-3.5 h-3.5 text-slate-400" />,
    error: <AlertCircle className="w-3.5 h-3.5 text-red-500" />,
    guard: <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />,
    tool_result: null,
  }[p.kind];

  return (
    <div className="flex gap-2">
      {time}
      <span className="pt-0.5 shrink-0">{icon}</span>
      {p.kind === 'tool' ? (
        <p className="text-xs font-mono text-slate-700 break-all">
          <span className="font-semibold text-slate-900">{p.tool}</span> {p.text}
        </p>
      ) : (
        <p
          className={cn(
            'text-sm whitespace-pre-wrap break-words leading-relaxed',
            p.kind === 'text' && 'text-slate-900',
            p.kind === 'user' && 'text-blue-800 bg-blue-50 rounded-lg px-2 py-1',
            p.kind === 'info' && 'text-xs text-slate-500',
            p.kind === 'error' && 'text-red-700',
            p.kind === 'guard' && 'text-xs text-amber-800'
          )}
        >
          {p.text}
        </p>
      )}
    </div>
  );
}

export function RunLog({ events, live }: { events: RunnerEvent[]; live: boolean }) {
  const bottom = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);

  useEffect(() => {
    if (follow) bottom.current?.scrollIntoView({ block: 'end' });
  }, [events.length, follow]);

  const visible = events.filter((e) => e.type === 'run.log' || e.type === 'run.status');
  return (
    <div
      className="space-y-2 overflow-y-auto max-h-[65vh] pr-2"
      onScroll={(e) => {
        const el = e.currentTarget;
        setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
      }}
    >
      {visible.length === 0 && <p className="text-sm text-slate-400">{live ? 'Waiting for the agent…' : 'No log yet.'}</p>}
      {visible.map((e) => (
        <Line key={e.id} event={e} />
      ))}
      <div ref={bottom} />
    </div>
  );
}
