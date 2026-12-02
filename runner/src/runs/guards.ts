/**
 * Guardrails for agent tool calls. Pure functions — the run manager feeds them the tool name, input and
 * run context, and enforces the verdict from a PreToolUse hook (which fires even when a profile's
 * settings would auto-allow the call) and again in canUseTool.
 *
 *   allow    → runs without bothering you
 *   approval → pauses the run until you approve or deny it on the dashboard
 *   deny     → refused outright, with the reason sent back to the agent
 */

export type GuardVerdict = { decision: 'allow' } | { decision: 'approval' | 'deny'; reason: string };

export interface GuardContext {
  /** Branch the run's worktree is on. */
  branch: string;
  /** The project's default branch (main/master/develop…). */
  baseBranch: string;
  /** Absolute worktree path — the agent's cwd. */
  worktree: string;
  /** Roles other than dev don't change code. */
  canEdit: boolean;
  /** Working directly in your repo folder, next to your own (stashed) changes and kept files. */
  mainFolder?: boolean;
  /** Folders outside the worktree the agent may write to (e.g. the profile's plans/ folder for Plan mode). */
  extraWritePaths?: string[];
}

const allow: GuardVerdict = { decision: 'allow' };
const approval = (reason: string): GuardVerdict => ({ decision: 'approval', reason });
const deny = (reason: string): GuardVerdict => ({ decision: 'deny', reason });

const PROTECTED = (ctx: GuardContext) => new Set(['main', 'master', 'develop', 'production', 'live', ctx.baseBranch]);

/** Splits a shell line into individual commands (&&, ||, ;, |, newlines). Quotes are respected well enough for guarding. */
export function splitCommands(command: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quote: string | null = null;
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (quote) {
      if (c === quote && command[i - 1] !== '\\') quote = null;
      current += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      current += c;
    } else if (c === ';' || c === '\n' || c === '|' || c === '&') {
      // Treat |, ||, &&, & and ; alike — every segment is checked on its own.
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += c;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

/** Whitespace tokens with surrounding quotes stripped; drops leading env assignments and `sudo`/`command`/`env`. */
function tokens(segment: string): string[] {
  const words = (segment.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((w) => w.replace(/^["']|["']$/g, ''));
  while (words.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0]) || ['sudo', 'command', 'env', 'nohup', 'time'].includes(words[0]))) {
    words.shift();
  }
  return words;
}

/** git subcommand and its args, skipping global options like `-C <dir>` / `-c k=v`. */
function gitArgs(words: string[]): string[] | null {
  if (words[0] !== 'git') return null;
  let i = 1;
  while (i < words.length && words[i].startsWith('-')) i += words[i] === '-C' || words[i] === '-c' ? 2 : 1;
  return words.slice(i);
}

function checkGit(args: string[], ctx: GuardContext): GuardVerdict {
  const [sub, ...rest] = args;
  const protectedBranches = PROTECTED(ctx);
  const positional = rest.filter((a) => !a.startsWith('-'));

  switch (sub) {
    case 'push': {
      // e.g. "origin main", "origin HEAD:main", "--delete origin feature/x"
      const targets = positional.slice(1).map((r) => r.replace(/^\+/, '').split(':').pop() ?? r);
      if (targets.some((t) => protectedBranches.has(t))) return deny(`Pushing to ${targets.join(', ')} is never allowed from the dashboard.`);
      if (rest.some((a) => a === '--delete' || a === '-d')) return approval('Delete a remote branch');
      return approval(`git push${rest.length ? ` ${rest.join(' ')}` : ''} — pushing to the remote needs your go-ahead`);
    }
    case 'commit':
      if (!ctx.canEdit) return deny('This role reviews only; it must not commit.');
      if (protectedBranches.has(ctx.branch)) return deny(`Refusing to commit on ${ctx.branch}.`);
      if (ctx.mainFolder && rest.some((a) => a === '--all' || /^-[a-zA-Z]*a/.test(a))) {
        return deny("You're in the developer's main folder: stage only the files you changed for this ticket (git add <paths>), then commit without -a.");
      }
      return allow;
    case 'add':
      if (ctx.mainFolder && rest.some((a) => a === '.' || a === '-A' || a === '--all' || a === '*' || a === ':/' || /^-[a-zA-Z]*A/.test(a))) {
        return deny("You're in the developer's main folder, which may hold files unrelated to this ticket. Stage only the files you changed (git add <paths>).");
      }
      return allow;
    case 'stash': {
      const action = positional[0] ?? 'push';
      if (action === 'list' || action === 'show') return allow;
      return deny("The dashboard manages stashes (they hold the developer's own uncommitted work). Don't stash, pop, apply or drop.");
    }
    case 'checkout':
    case 'switch': {
      if (rest.includes('--') || rest.some((a) => a === '-p' || a === '--patch')) return allow; // restoring files, not switching
      const target = positional[0];
      if (rest.includes('-b') || rest.includes('-c') || rest.includes('-B') || rest.includes('-C')) {
        return deny(`You're in a dedicated worktree already on ${ctx.branch}; work on that branch instead of creating another.`);
      }
      if (target && target !== ctx.branch && !target.includes('/') && !target.includes('.')) {
        return deny(`You're in a dedicated worktree on ${ctx.branch}. Don't switch branches; the dashboard set this one up for the ticket.`);
      }
      return allow;
    }
    case 'reset':
      return rest.includes('--hard') ? approval('git reset --hard discards work') : allow;
    case 'clean':
      return rest.some((a) => /^-[a-zA-Z]*f/.test(a)) ? approval('git clean -f deletes untracked files') : allow;
    case 'branch':
      return rest.some((a) => a === '-D' || a === '-d' || a === '--delete') ? approval('Delete a branch') : allow;
    case 'rebase':
      return protectedBranches.has(ctx.branch) ? deny(`Refusing to rebase ${ctx.branch}.`) : allow;
    case 'merge':
      return protectedBranches.has(ctx.branch) ? deny(`Refusing to merge into ${ctx.branch}.`) : allow;
    case 'tag':
      return positional.length ? approval('Create or move a tag') : allow;
    case 'remote':
      return ['add', 'remove', 'rm', 'set-url', 'rename'].includes(positional[0] ?? '') ? approval('Change git remotes') : allow;
    case 'config':
      if (rest.includes('--global') || rest.includes('--system')) return deny('Agents must not change your global git config.');
      if (positional.some((a) => /^user\.(name|email)$/i.test(a)) && positional.length > 1) {
        return deny('The commit identity is set by the dashboard for this agency/project. Don\'t change user.name / user.email.');
      }
      return allow;
    default:
      return allow;
  }
}

function checkShopify(words: string[]): GuardVerdict {
  const [, area, action, ...rest] = words;
  if (area === 'theme') {
    if (action === 'publish') return deny('Publishing a theme is never done by an agent.');
    if (action === 'delete') return deny('Deleting themes is never done by an agent.');
    if (action === 'push') {
      if (rest.some((a) => a === '--live' || a === '-l' || a === '--allow-live' || a === '-a')) return deny('Pushing to the live theme is never allowed.');
      return approval('shopify theme push uploads to the store — needs your go-ahead');
    }
    if (action === 'share') return approval('shopify theme share uploads an unpublished theme to the store');
    if (action === 'rename') return approval('Rename a theme on the store');
  }
  if (area === 'app' && ['deploy', 'release', 'versions'].includes(action ?? '')) return deny('App deploys and releases are done by you.');
  return allow;
}

function checkGh(words: string[]): GuardVerdict {
  const [, area, action] = words;
  if (area === 'pr' && action === 'merge') return deny('Merging PRs is done by you.');
  if (area === 'pr' && ['create', 'edit', 'close', 'reopen', 'comment', 'review', 'ready'].includes(action ?? '')) return approval(`gh pr ${action}`);
  if (area === 'issue' && ['create', 'edit', 'close', 'comment', 'delete'].includes(action ?? '')) return approval(`gh issue ${action}`);
  if (area === 'release' || area === 'repo' && ['create', 'delete', 'edit', 'rename', 'archive'].includes(action ?? '')) return approval(`gh ${area} ${action}`);
  if (area === 'api' && words.some((w) => /^-X$|^--method$/.test(w))) return approval('gh api write call');
  return allow;
}

function checkSegment(segment: string, ctx: GuardContext): GuardVerdict {
  const words = tokens(segment);
  if (!words.length) return allow;
  const cmd = words[0].split('/').pop()!;

  const git = gitArgs([cmd, ...words.slice(1)]);
  if (git && words.some((w, i) => words[i - 1] === '-c' && /^user\.(name|email)=/i.test(w))) {
    return deny('The commit identity is set by the dashboard for this agency/project. Don\'t override it with -c user.*.');
  }
  if (git) return checkGit(git, ctx);
  if (cmd === 'shopify') return checkShopify(words);
  if (cmd === 'gh') return checkGh(words);
  if ((cmd === 'npm' || cmd === 'pnpm' || cmd === 'yarn') && words[1] === 'publish') return deny('Publishing packages is done by you.');
  if (cmd === 'rm' && words.some((w) => /^-[a-zA-Z]*r/.test(w))) {
    const targets = words.slice(1).filter((w) => !w.startsWith('-'));
    const outside = targets.filter((t) => t === '/' || t === '~' || t.startsWith('~/') || (t.startsWith('/') && !t.startsWith(ctx.worktree)) || t.startsWith('..'));
    if (outside.length) return deny(`Recursive delete outside the worktree (${outside.join(', ')}) is not allowed.`);
  }
  if ((cmd === 'curl' || cmd === 'wget') && /\|\s*(ba|z)?sh\b/.test(segment)) return approval('Download and execute a script');
  return allow;
}

export function checkBash(command: string, ctx: GuardContext): GuardVerdict {
  // Pipe-to-shell has to be seen before splitting on |.
  if (/(curl|wget)\b[^|]*\|\s*(sudo\s+)?(ba|z)?sh\b/.test(command)) return approval('Download and execute a script');
  let strongest: GuardVerdict = allow;
  for (const segment of splitCommands(command)) {
    const verdict = checkSegment(segment, ctx);
    if (verdict.decision === 'deny') return verdict;
    if (verdict.decision === 'approval') strongest = verdict;
  }
  return strongest;
}

// Verbs that change something in a client system (ClickUp, Jira, Slack, Shopify, Figma…).
const WRITE_VERB = /(^|[_\-.])(create|update|edit|set|add|post|send|reply|comment|delete|remove|archive|move|assign|transition|change|upload|publish|merge|close|reopen|invite|mutation|mutate|write|put|patch|import|bulk|duplicate|copy|rename|autofill|generate|use_figma|resize|trash|share|install|apply|submit|approve|react|schedule)($|[_\-.])/i;

export function checkMcp(toolName: string): GuardVerdict {
  const [, server = '', ...rest] = toolName.split('__');
  const tool = rest.join('__');
  // Split camelCase too: transitionJiraIssue → transition_Jira_Issue.
  const words = tool.replace(/([a-z0-9])([A-Z])/g, '$1_$2');
  if (WRITE_VERB.test(words)) {
    const label = server.replace(/^claude_ai_/, '').replace(/_/g, ' ');
    return approval(`${label}: ${tool.replace(/_/g, ' ')} — changes something outside this repo`);
  }
  return allow;
}

const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

export function checkTool(toolName: string, input: Record<string, unknown>, ctx: GuardContext): GuardVerdict {
  if (toolName === 'Bash' && typeof input.command === 'string') return checkBash(input.command, ctx);
  if (EDIT_TOOLS.has(toolName)) {
    if (!ctx.canEdit) return deny('This role reviews only; it must not edit files.');
    const path = String(input.file_path ?? input.notebook_path ?? '');
    const inside = path.startsWith(ctx.worktree) || (ctx.extraWritePaths ?? []).some((p) => path.startsWith(`${p}/`));
    if (path && !inside) return approval(`Edit a file outside the worktree: ${path}`);
    return allow;
  }
  if (toolName.startsWith('mcp__')) return checkMcp(toolName);
  return allow;
}

// --- Agent modes -------------------------------------------------------------------------

/** Tools that only read or coordinate; never need a mode approval. */
const READ_ONLY_TOOLS = new Set(['Read', 'Glob', 'Grep', 'LS', 'WebSearch', 'WebFetch', 'TodoWrite', 'AskUserQuestion', 'ExitPlanMode', 'Skill', 'Task', 'Agent']);

export type ModeDecision = 'allow' | 'ask' | 'deny';

/**
 * What the agent mode adds on top of the guardrails, for a call the guardrails allow:
 *   auto         → allow
 *   accept_edits → file edits allowed, everything else (commands, MCP actions) asks
 *   manual       → anything that isn't read-only asks
 *   plan         → allow (Claude Code itself keeps plan mode read-only until the plan is approved)
 *   chat         → file edits denied; commands and MCP actions ask
 */
export function modeDecision(mode: string, toolName: string): ModeDecision {
  if (mode === 'auto' || mode === 'plan' || READ_ONLY_TOOLS.has(toolName)) return 'allow';
  const isEdit = EDIT_TOOLS.has(toolName);
  if (mode === 'chat') return isEdit ? 'deny' : 'ask';
  if (mode === 'accept_edits') return isEdit ? 'allow' : 'ask';
  return 'ask'; // manual
}
