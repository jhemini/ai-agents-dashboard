import { cn } from '@/lib/utils';
import { TextareaHTMLAttributes, forwardRef } from 'react';

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      'w-full px-3 py-2 text-sm rounded-lg border border-slate-200 bg-white',
      'placeholder:text-slate-400 text-slate-900 resize-none',
      'focus:outline-none focus:ring-2 focus:ring-slate-900/20 focus:border-slate-400',
      'transition-colors',
      className
    )}
    {...props}
  />
));

Textarea.displayName = 'Textarea';
