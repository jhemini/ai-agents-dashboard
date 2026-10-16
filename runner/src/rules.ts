import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import type { Agency, AgencyRules, AgencyRulesState } from '../../shared/runner';
import { RULES_FILE } from './profiles';

const FRONTMATTER = /^---\n([\s\S]*?)\n---\n?/;

/** QA pipeline settings with defaults: auto QA on unless disabled or "qa" isn't an enabled role; 2 rounds. */
export function qaSettings(rules: AgencyRules | null): { auto: boolean; maxRounds: number } {
  const rolesAllowQa = rules?.roles ? rules.roles.includes('qa') : true;
  return { auto: rules?.qa?.auto ?? rolesAllowQa, maxRounds: Math.max(1, rules?.qa?.max_rounds ?? 2) };
}

export function rulesPath(profileDir: string) {
  return join(profileDir, RULES_FILE);
}

export function parseRules(raw: string): { rules: AgencyRules | null; error: string | null } {
  const match = FRONTMATTER.exec(raw);
  if (!match) return { rules: null, error: 'Missing YAML frontmatter (--- … ---) at the top of the file' };
  try {
    const data = parseYaml(match[1]);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { rules: null, error: 'Frontmatter must be a YAML mapping' };
    }
    const rules = data as AgencyRules;
    if (rules.roles && !Array.isArray(rules.roles)) return { rules: null, error: '`roles` must be a list' };
    if (rules.tickets?.pick_statuses && !Array.isArray(rules.tickets.pick_statuses)) {
      return { rules: null, error: '`tickets.pick_statuses` must be a list' };
    }
    if (rules.concurrency !== undefined && (!Number.isInteger(rules.concurrency) || rules.concurrency < 1)) {
      return { rules: null, error: '`concurrency` must be a whole number ≥ 1' };
    }
    if (rules.tickets?.ticket_id_pattern) {
      try {
        new RegExp(rules.tickets.ticket_id_pattern);
      } catch {
        return { rules: null, error: '`tickets.ticket_id_pattern` is not a valid regex' };
      }
    }
    return { rules, error: null };
  } catch (err) {
    return { rules: null, error: `YAML error: ${(err as Error).message}` };
  }
}

export function readRules(profileDir: string): AgencyRulesState {
  const path = rulesPath(profileDir);
  if (!existsSync(path)) return { path, exists: false, raw: '', rules: null, error: null };
  const raw = readFileSync(path, 'utf8');
  return { path, exists: true, raw, ...parseRules(raw) };
}

/** Validates before writing so a typo never leaves the agents with unreadable rules. */
export function writeRules(profileDir: string, raw: string): AgencyRulesState {
  const parsed = parseRules(raw);
  if (parsed.error) throw new Error(parsed.error);
  writeFileSync(rulesPath(profileDir), raw.endsWith('\n') ? raw : raw + '\n', 'utf8');
  return readRules(profileDir);
}

export function rulesTemplate(agency: Pick<Agency, 'name' | 'ticketSource'>): string {
  const jira = agency.ticketSource === 'jira';
  return `---
# Read by the Agent Dashboard. The prose below the frontmatter is given to every agent working for this agency.
agency: ${agency.name}

tickets:
  source: ${agency.ticketSource}          # clickup | jira | none
  assignee: me                # only tickets assigned to you are picked up
  pick_statuses: ["In Progress", "Dev", "To Do", "Open"]
  ticket_id_pattern: "${jira ? '[A-Z][A-Z0-9]+-\\\\d+' : '[A-Z]+-\\\\d+'}"   # used to find a ticket's existing branch

# Proposed status changes in ${jira ? 'Jira' : 'ClickUp'}. Always applied only after you approve them.
status_transitions:
  on_dev_start: "In Progress"
  on_ready_for_review: "Internal Review"
  on_pushed: "Code Review"

roles: [dev, qa, coo]         # enabled AI roles for this agency
concurrency: 1                # tickets in flight per role
plan_review: false            # true = Dev waits for you to approve its plan before coding

branching:
  base: main
  format: "{type}/{id}-{slug}"

qa:
  auto: true                  # queue a QA double-check when a Dev run finishes with new commits
  max_rounds: 2               # failed QA rounds sent back to Dev before it stops and flags you
---

# ${agency.name} — agency rules

## Workflow
- Follow the profile's \`/start-task\` and \`dev-workflow\` conventions.
- Never push, open PRs, publish themes, or post to ${jira ? 'Jira' : 'ClickUp'}/Slack without explicit approval.

## QA expectations
- Compare against the Figma desktop and mobile frames linked in the ticket.
- Check interactions: carousels, hover states, animations, form submission.

## Client notes
- (Add client-specific quirks, contacts, and conventions here.)
`;
}
