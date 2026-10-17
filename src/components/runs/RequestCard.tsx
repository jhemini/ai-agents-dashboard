'use client';

import { useState } from 'react';
import { HelpCircle, ShieldAlert } from 'lucide-react';
import type { RunRequest } from '../../../shared/runner';
import { runnerJson } from '@/lib/runner';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

interface Question {
  question: string;
  header?: string;
  multiSelect?: boolean;
  options: { label: string; description?: string }[];
}

function inputSummary(request: RunRequest) {
  const input = request.input;
  if (request.toolName === 'ExitPlanMode') return typeof input.plan === 'string' ? input.plan : 'The plan is in the activity log above.';
  if (typeof input.command === 'string') return input.command;
  if (typeof input.file_path === 'string') return input.file_path;
  return JSON.stringify(input, null, 2);
}

function QuestionForm({ request, onDone }: { request: RunRequest; onDone: () => void }) {
  const questions = (request.input.questions ?? []) as Question[];
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [other, setOther] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const toggle = (q: Question, label: string) =>
    setAnswers((a) => {
      const current = a[q.question] ?? [];
      if (!q.multiSelect) return { ...a, [q.question]: [label] };
      return { ...a, [q.question]: current.includes(label) ? current.filter((l) => l !== label) : [...current, label] };
    });

  const submit = async () => {
    const final: Record<string, string> = {};
    for (const q of questions) {
      const picked = [...(answers[q.question] ?? []), ...(other[q.question]?.trim() ? [other[q.question].trim()] : [])];
      if (!picked.length) return setError('Answer every question (pick an option or type your own).');
      final[q.question] = picked.join(', ');
    }
    try {
      await runnerJson(`/runs/${request.runId}/requests/${request.id}`, 'POST', { answers: final });
      onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      {questions.map((q) => (
        <div key={q.question} className="space-y-2">
          <p className="text-sm font-medium text-slate-900">{q.question}</p>
          <div className="space-y-1.5">
            {q.options.map((o) => {
              const selected = (answers[q.question] ?? []).includes(o.label);
              return (
                <button
                  key={o.label}
                  onClick={() => toggle(q, o.label)}
                  className={cn(
                    'w-full text-left rounded-lg border px-3 py-2 text-sm transition-colors',
                    selected ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white hover:bg-slate-50'
                  )}
                >
                  <span className="font-medium">{o.label}</span>
                  {o.description && <span className={cn('block text-xs', selected ? 'text-slate-300' : 'text-slate-500')}>{o.description}</span>}
                </button>
              );
            })}
            <Input
              placeholder="Or type your own answer…"
              value={other[q.question] ?? ''}
              onChange={(e) => setOther((o) => ({ ...o, [q.question]: e.target.value }))}
            />
          </div>
        </div>
      ))}
      {error && <p className="text-xs text-red-600">{error}</p>}
      <Button variant="primary" onClick={submit}>
        Send answer
      </Button>
    </div>
  );
}

export function RequestCard({ request, onDone }: { request: RunRequest; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const decide = async (decision: 'approve' | 'deny') => {
    setBusy(true);
    try {
      await runnerJson(`/runs/${request.runId}/requests/${request.id}`, 'POST', { decision, note: note || undefined });
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-xl border-2 border-amber-300 bg-amber-50/60 p-4 space-y-3">
      <p className="flex items-center gap-2 text-sm font-semibold text-amber-900">
        {request.kind === 'question' ? <HelpCircle className="w-4 h-4" /> : <ShieldAlert className="w-4 h-4" />}
        {request.kind === 'question' ? 'The agent has a question' : request.toolName === 'ExitPlanMode' ? 'Plan ready for review' : 'Approval needed'}
      </p>
      {request.kind === 'question' ? (
        <QuestionForm request={request} onDone={onDone} />
      ) : (
        <>
          <p className="text-sm text-slate-700">{request.reason}</p>
          <pre className="bg-slate-900 text-slate-100 text-xs rounded-lg p-3 overflow-x-auto whitespace-pre-wrap break-all">
            {request.toolName !== 'ExitPlanMode' && <span className="text-slate-400">{request.toolName}: </span>}
            {inputSummary(request)}
          </pre>
          <Input placeholder="Optional note for the agent (e.g. why you denied it)" value={note} onChange={(e) => setNote(e.target.value)} />
          {error && <p className="text-xs text-red-600">{error}</p>}
          <div className="flex gap-2">
            <Button variant="primary" onClick={() => decide('approve')} disabled={busy}>
              {request.toolName === 'ExitPlanMode' ? 'Approve plan & start' : 'Approve'}
            </Button>
            <Button onClick={() => decide('deny')} disabled={busy}>
              {request.toolName === 'ExitPlanMode' ? 'Ask for changes' : 'Deny'}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
