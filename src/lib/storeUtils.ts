import { ColumnId } from '@/types';

export const COLUMNS_ORDER: ColumnId[] = ['backlog', 'assigned', 'in-progress', 'needs-review', 'completed'];

export function generateId(): string {
  return Math.random().toString(36).slice(2, 11);
}
