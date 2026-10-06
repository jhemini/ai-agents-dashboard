import type { StatusCategory, TicketOrigin, TicketPriority } from '../../../shared/runner';

/** Source-owned ticket fields, as written on every sync. */
export interface NormalizedTicket {
  source: Exclude<TicketOrigin, 'manual'>;
  externalId: string;
  key: string;
  title: string;
  description: string;
  status: string;
  statusCategory: StatusCategory;
  priority: TicketPriority;
  issueType: string;
  assignees: string[];
  tags: string[];
  container: string;
  url: string;
  dueAt: string | null;
  figmaLinks: string[];
  sourceUpdatedAt: string | null;
}

const MAX_DESCRIPTION = 20_000;

const FIGMA_URL = /https?:\/\/(?:www\.)?figma\.com\/(?:design|file|proto|board|make)\/[^\s)\]>"'|]+/gi;

export function extractFigmaLinks(...texts: string[]): string[] {
  const links = new Set<string>();
  for (const text of texts) for (const m of text.matchAll(FIGMA_URL)) links.add(m[0].replace(/[.,;]+$/, ''));
  return [...links];
}

/** Case/spacing-insensitive status match: "In progress" == "in-progress" == "IN PROGRESS". */
export const statusKey = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, ' ').trim();

export function matchesStatus(status: string, pickStatuses: string[] | undefined) {
  if (!pickStatuses?.length) return true;
  const key = statusKey(status);
  return pickStatuses.some((p) => statusKey(p) === key);
}

/** Buckets for the board. Source "done" types win; otherwise guess from the status name. */
export function categorize(status: string, hint: 'todo' | 'in_progress' | 'done' | null): StatusCategory {
  if (hint === 'done') return 'done';
  const s = statusKey(status);
  if (/\b(review|qa|testing|uat|approval|feedback)\b/.test(s)) return 'review';
  if (/\b(progress|dev|doing|development|building|wip|active)\b/.test(s)) return 'in_progress';
  if (/\b(done|complete|completed|closed|shipped|released|live)\b/.test(s)) return 'done';
  return hint ?? 'todo';
}

const PRIORITIES: Record<string, TicketPriority> = {
  urgent: 'urgent',
  highest: 'urgent',
  blocker: 'urgent',
  critical: 'urgent',
  high: 'high',
  normal: 'normal',
  medium: 'normal',
  low: 'low',
  lowest: 'low',
  minor: 'low',
  trivial: 'low',
};

export const normalizePriority = (p: string | null | undefined): TicketPriority => PRIORITIES[(p ?? '').toLowerCase()] ?? 'none';

const clip = (s: string) => (s.length > MAX_DESCRIPTION ? `${s.slice(0, MAX_DESCRIPTION)}\n… [truncated]` : s);

// --- ClickUp ---------------------------------------------------------------------

export interface ClickUpTask {
  id: string;
  custom_id?: string | null;
  name: string;
  description?: string | null;
  markdown_description?: string | null;
  text_content?: string | null;
  status?: { status?: string; type?: string } | null;
  priority?: { priority?: string } | null;
  assignees?: { username?: string | null; email?: string | null }[];
  tags?: { name: string }[];
  url?: string;
  due_date?: string | null;
  date_updated?: string | null;
  list?: { name?: string } | null;
  folder?: { name?: string; hidden?: boolean } | null;
  space?: { id?: string } | null;
}

const msToIso = (ms: string | null | undefined) => (ms && /^\d+$/.test(ms) ? new Date(Number(ms)).toISOString() : null);

export function normalizeClickUp(task: ClickUpTask, spaceNames: Record<string, string> = {}): NormalizedTicket {
  const description = task.markdown_description || task.text_content || task.description || '';
  const status = task.status?.status ?? '';
  const type = task.status?.type;
  const hint = type === 'closed' || type === 'done' ? 'done' : type === 'open' ? 'todo' : null;
  const container = [
    task.space?.id ? spaceNames[task.space.id] : undefined,
    task.folder && !task.folder.hidden ? task.folder.name : undefined,
    task.list?.name,
  ]
    .filter(Boolean)
    .join(' / ');

  return {
    source: 'clickup',
    externalId: task.id,
    key: task.custom_id || task.id,
    title: task.name,
    description: clip(description),
    status,
    statusCategory: categorize(status, hint),
    priority: normalizePriority(task.priority?.priority),
    issueType: (task.tags ?? []).some((t) => /bug/i.test(t.name)) ? 'Bug' : '',
    assignees: (task.assignees ?? []).map((a) => a.username || a.email || '').filter(Boolean),
    tags: (task.tags ?? []).map((t) => t.name),
    container,
    url: task.url ?? '',
    dueAt: msToIso(task.due_date),
    figmaLinks: extractFigmaLinks(description),
    sourceUpdatedAt: msToIso(task.date_updated),
  };
}

// --- Jira ------------------------------------------------------------------------

interface AdfNode {
  type: string;
  text?: string;
  content?: AdfNode[];
  attrs?: Record<string, unknown>;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
}

const BLOCKS = new Set(['paragraph', 'heading', 'blockquote', 'codeBlock', 'listItem', 'tableRow', 'rule', 'mediaSingle']);

/** Atlassian Document Format → plain text, keeping link URLs (that's where Figma links hide). */
export function adfToText(node: AdfNode | null | undefined): string {
  if (!node) return '';
  if (node.type === 'text') {
    const href = node.marks?.find((m) => m.type === 'link')?.attrs?.href as string | undefined;
    return href && href !== node.text ? `${node.text} (${href})` : node.text ?? '';
  }
  if (node.type === 'hardBreak') return '\n';
  if (node.type === 'inlineCard' || node.type === 'blockCard' || node.type === 'embedCard') return String(node.attrs?.url ?? '');
  if (node.type === 'mention') return String(node.attrs?.text ?? '');
  const inner = (node.content ?? []).map(adfToText).join('');
  if (node.type === 'listItem') return `- ${inner.trim()}\n`;
  if (node.type === 'heading') return `${'#'.repeat(Number(node.attrs?.level ?? 2))} ${inner}\n\n`;
  if (node.type === 'codeBlock') return `\`\`\`\n${inner}\n\`\`\`\n\n`;
  if (node.type === 'tableCell' || node.type === 'tableHeader') return `${inner.trim()} | `;
  return BLOCKS.has(node.type) ? `${inner}\n\n` : inner;
}

export interface JiraIssue {
  id: string;
  key: string;
  fields: {
    summary?: string;
    description?: AdfNode | string | null;
    status?: { name?: string; statusCategory?: { key?: string } };
    priority?: { name?: string } | null;
    issuetype?: { name?: string } | null;
    assignee?: { displayName?: string } | null;
    labels?: string[];
    project?: { key?: string; name?: string };
    duedate?: string | null;
    updated?: string | null;
  };
}

export function normalizeJira(issue: JiraIssue, site: string): NormalizedTicket {
  const f = issue.fields;
  const description = typeof f.description === 'string' ? f.description : adfToText(f.description).replace(/\n{3,}/g, '\n\n').trim();
  const status = f.status?.name ?? '';
  const cat = f.status?.statusCategory?.key;
  const hint = cat === 'done' ? 'done' : cat === 'indeterminate' ? 'in_progress' : cat === 'new' ? 'todo' : null;

  return {
    source: 'jira',
    externalId: issue.id,
    key: issue.key,
    title: f.summary ?? issue.key,
    description: clip(description),
    status,
    statusCategory: categorize(status, hint),
    priority: normalizePriority(f.priority?.name),
    issueType: f.issuetype?.name ?? '',
    assignees: f.assignee?.displayName ? [f.assignee.displayName] : [],
    tags: f.labels ?? [],
    container: f.project ? `${f.project.name} (${f.project.key})` : '',
    url: `https://${site}/browse/${issue.key}`,
    dueAt: f.duedate ? new Date(`${f.duedate}T00:00:00`).toISOString() : null,
    figmaLinks: extractFigmaLinks(description),
    sourceUpdatedAt: f.updated ? new Date(f.updated).toISOString() : null,
  };
}
