import { cn } from '@/lib/utils';
import { SelectHTMLAttributes } from 'react';

export function Field({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-slate-600">{label}</span>
      {children}
      {hint && <span className="block text-xs text-slate-400">{hint}</span>}
    </label>
  );
}

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        'w-full px-3 py-2 text-sm rounded-lg border border-slate-200 bg-white text-slate-900',
        'focus:outline-none focus:ring-2 focus:ring-slate-900/20 focus:border-slate-400',
        className
      )}
      {...props}
    />
  );
}
