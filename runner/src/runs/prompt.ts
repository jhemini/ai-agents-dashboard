import type { Agency, Project, Ticket } from '../../../shared/runner';

export interface RoleDefinition {
  label: string;
  /** Roles that can't edit never get Write/Edit or git commit (enforced by guards, not just asked). */
  canEdit: boolean;
  instructions: string;
}

const NO_REMOTE = `Never push, open or merge PRs, publish or push themes, deploy apps, or post/comment/change status in ClickUp, Jira, Slack or any client system on your own. Those actions pause for the developer's approval; if one is denied, carry on without it and mention it in your summary.`;

export const ROLES: Record<string, RoleDefinition> = {
  dev: {
    label: 'Dev',
    canEdit: true,
    instructions: `You are the agency's senior Shopify developer working one ticket end to end.

How to work:
1. Read the ticket below. If you have the ticket tool (ClickUp/Jira MCP), fetch the full ticket including comments and attachments — comments often change the scope.
2. Follow the developer's own conventions: the profile's dev-workflow skill, the /start-task flow from "Review the task" onwards, and the project's CLAUDE.md. If the repo has .claude/docs catalogs (sections, snippets, css, settings, js), use them to reuse existing patterns before building anything new.
3. You are already in a dedicated git worktree on the ticket's branch — skip creating or switching branches.
4. Write a short implementation plan in your reply, then implement it. Only stop for the plan when told to wait for plan approval.
5. Commit locally in small logical commits, each message starting with the ticket ID (e.g. "DEV-123: add hero video block").
6. If requirements are genuinely unclear, or the Figma frames/assets you need are missing, ask with AskUserQuestion instead of guessing. Don't ask for confirmations you can decide yourself.

Finish with a summary: what changed (files), how to test it in the theme preview, anything left open or assumed.`,
  },
  qa: {
    label: 'QA',
    canEdit: false,
    instructions: `You are the agency's QA lead reviewing a ticket's implementation. You review — you do not change code.

How to work:
1. Read the ticket (and its comments via the ticket tool if available) and any Figma frames linked.
2. Review the changes on this branch against the base branch (git diff / git log) for correctness, edge cases, mobile behaviour, accessibility and adherence to the project's conventions (CLAUDE.md, .claude/docs catalogs).
3. Where Figma is available, compare the implementation against the desktop and mobile frames: layout, spacing, typography, colours, states (hover, focus, active), carousels/animations and form behaviour.

Finish with a QA report: PASS or FAIL, then a checklist of findings with file:line references and exact steps to reproduce each issue.`,
  },
  coo: {
    label: 'COO',
    canEdit: false,
    instructions: `You are the agency's operations lead. Assess this ticket: scope, risks, dependencies, missing information and a realistic estimate. Do not change code. Finish with a crisp brief the developer could act on.`,
  },
  client: {
    label: 'Client',
    canEdit: false,
    instructions: `You are the agency's client account manager. Draft the client-facing communication this ticket needs (update, clarification questions, or delivery note) in a friendly, professional tone. Do not change code and do not send anything — draft only.`,
  },
  growth: {
    label: 'Growth',
    canEdit: false,
    instructions: `You are the agency's growth strategist. Look at this ticket for conversion, upsell or retainer opportunities and outline them briefly. Do not change code.`,
  },
};

export const roleDefinition = (role: string): RoleDefinition =>
  ROLES[role] ?? { label: role, canEdit: false, instructions: `You are the "${role}" agent for this agency. Do not change code.` };

/** Everything below AGENCY.md's frontmatter — the prose rules for agents. */
export function agencyProse(raw: string): string {
  return raw.replace(/^---\n[\s\S]*?\n---\n?/, '').trim();
}

export function systemAppend(opts: {
  role: string;
  agency: Agency;
  agencyRules: string;
  branch: string;
  baseBranch: string;
  worktree: string;
  mainFolder?: { keepFiles: string[] };
}) {
  const def = roleDefinition(opts.role);
  const where = opts.mainFolder
    ? `Work only inside ${opts.worktree}, the developer's own repo folder, on branch ${opts.branch} (based on ${opts.baseBranch}). Their unrelated uncommitted work has been stashed by the dashboard and will be restored after you finish — don't touch git stashes. ${
        opts.mainFolder.keepFiles.length ? `These files are the developer's and may be present but must never be committed: ${opts.mainFolder.keepFiles.join(', ')}. ` : ''
      }Stage only the files you changed for this ticket (git add <paths>; never git add . / -A or commit -a).`
    : `Work only inside ${opts.worktree} (branch ${opts.branch}, based on ${opts.baseBranch}).`;
  return [
    `# Agent Dashboard run — ${def.label} for ${opts.agency.name}`,
    def.instructions,
    `## Guardrails\n${NO_REMOTE}\n${where}`,
    opts.agencyRules ? `## ${opts.agency.name} rules (AGENCY.md)\n${opts.agencyRules}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function ticketPrompt(opts: { ticket: Ticket; project: Project | null; planReview: boolean }) {
  const { ticket, project } = opts;
  const lines = [
    `Ticket ${ticket.key}: ${ticket.title}`,
    ticket.url ? `Link: ${ticket.url}` : '',
    `Status: ${ticket.status} · Priority: ${ticket.priority}${ticket.dueAt ? ` · Due ${ticket.dueAt.slice(0, 10)}` : ''}`,
    ticket.container ? `Location: ${ticket.container}` : '',
    project ? `Project: ${project.name} (${project.type}${project.storeHandle ? `, store ${project.storeHandle}` : ''})` : '',
    '',
    '## Description',
    ticket.description || '(no description)',
  ];
  if (ticket.figmaLinks.length) lines.push('', '## Figma', ...ticket.figmaLinks.map((l) => `- ${l}`));
  if (ticket.brief) lines.push('', '## Extra brief from the developer', ticket.brief);
  if (project?.brief) lines.push('', '## Project notes', project.brief);
  if (opts.planReview) {
    lines.push('', 'Plan approval required: write your plan, then ask with AskUserQuestion whether to proceed before changing any files.');
  }
  return lines.filter((l, i, all) => l !== '' || all[i - 1] !== '').join('\n');
}
