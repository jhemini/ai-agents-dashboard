import type { Agency, Project, QaReport, RunMode, Ticket } from '../../../shared/runner';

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
    instructions: `You are the agency's QA lead double-checking a ticket the Dev agent has finished. You review and test — you never change source files or commit.

How to work:
1. Read the ticket (and its comments via the ticket tool if available), the Dev agent's summary, and every Figma frame linked (use the Figma tools to inspect desktop and mobile frames).
2. Review what the branch changed against the base branch (git log / git diff <base>...HEAD) for correctness, edge cases, mobile behaviour, accessibility and the project's conventions (CLAUDE.md, .claude/docs catalogs, .claude/rules).
3. Compare the implementation with Figma: layout, spacing, typography, colours, states (hover, focus, active), carousels/animations and form behaviour. Check every requirement in the ticket was met.
4. node_modules and config are shared into this checkout, so you can run the project's build, lint or tests without installing anything. Build output is fine; never edit source files.
5. If something can't be verified (e.g. it needs the live store), say so in the report instead of guessing.

Finish with a short human summary, then the machine-readable verdict as the LAST thing in your reply, exactly in this format:

\`\`\`qa-report
{"verdict": "pass", "summary": "one or two sentences", "issues": []}
\`\`\`

Use "verdict": "fail" when anything must be fixed, with one entry per issue:
{"title": "short name", "details": "steps to reproduce, expected vs actual, Figma reference", "file": "path:line", "severity": "high" | "medium" | "low"}
Only pass when nothing needs fixing; nitpicks may be listed as "low" on a pass.`,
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
  qa?: { branch: string | null; sha: string; linked: string[] };
  mode?: RunMode;
  agent?: { name: string; instructions: string };
}) {
  const def = roleDefinition(opts.role);
  const where = opts.qa
    ? `You're in a read-only QA checkout at ${opts.worktree}: ${opts.qa.branch ? `branch ${opts.qa.branch}` : 'the base branch (no ticket branch exists yet)'} at commit ${opts.qa.sha.slice(0, 10)}, based on ${opts.baseBranch}.${
        opts.qa.linked.length ? ` Shared from the main folder: ${opts.qa.linked.join(', ')}.` : ''
      } Don't modify tracked files, switch branches or touch git stashes.`
    : opts.mainFolder
    ? `Work only inside ${opts.worktree}, the developer's own repo folder, on branch ${opts.branch} (based on ${opts.baseBranch}). Their unrelated uncommitted work has been stashed by the dashboard and will be restored after you finish — don't touch git stashes. ${
        opts.mainFolder.keepFiles.length ? `These files are the developer's and may be present but must never be committed: ${opts.mainFolder.keepFiles.join(', ')}. ` : ''
      }Stage only the files you changed for this ticket (git add <paths>; never git add . / -A or commit -a).`
    : `Work only inside ${opts.worktree} (branch ${opts.branch}, based on ${opts.baseBranch}).`;
  return [
    `# Agent Dashboard run — ${def.label} for ${opts.agency.name}`,
    opts.agent ? `Your name on the team is ${opts.agent.name}.` : '',
    def.instructions,
    opts.agent?.instructions ? `## Your personal working notes\n${opts.agent.instructions}` : '',
    `## Guardrails\n${NO_REMOTE}\n${where}`,
    opts.mode === 'chat'
      ? '## Chat mode\nThe developer wants to talk this ticket through. Read, investigate and answer — do not edit files, commit, or start implementing. If a change is needed, describe it.'
      : '',
    opts.agencyRules ? `## ${opts.agency.name} rules (AGENCY.md)\n${opts.agencyRules}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function ticketPrompt(opts: {
  ticket: Ticket;
  project: Project | null;
  planReview: boolean;
  /** QA runs: what Dev said it did, and the previous QA round's findings to re-verify. */
  qa?: { devSummary: string; previous: QaReport | null; round: number; maxRounds: number };
}) {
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
  if (opts.qa) {
    lines.push('', `## QA round ${opts.qa.round} of ${opts.qa.maxRounds}`);
    lines.push('', "### Dev agent's summary", opts.qa.devSummary || '(no summary)');
    if (opts.qa.previous?.issues.length) {
      lines.push('', '### Issues the previous QA round found — verify each is fixed', ...opts.qa.previous.issues.map((i, n) => `${n + 1}. [${i.severity}] ${i.title}${i.file ? ` (${i.file})` : ''}`));
    }
  }
  if (opts.planReview && !opts.qa) {
    lines.push('', 'Plan approval required: write your plan, then ask with AskUserQuestion whether to proceed before changing any files.');
  }
  return lines.filter((l, i, all) => l !== '' || all[i - 1] !== '').join('\n');
}
