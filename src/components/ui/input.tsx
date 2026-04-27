import { cn } from '@/lib/utils';
import { InputHTMLAttributes, forwardRef } from 'react';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {}

export const Input = forwardRef<HTMLInputElement, InputProps>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      'w-full px-3 py-2 text-sm rounded-lg border border-slate-200 bg-white',
      'placeholder:text-slate-400 text-slate-900',
      'focus:outline-none focus:ring-2 focus:ring-slate-900/20 focus:border-slate-400',
      'transition-colors',
      className
    )}
    {...props}
  />
));

Input.displayName = 'Input';
