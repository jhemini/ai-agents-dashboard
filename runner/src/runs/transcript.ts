import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type { RunLogPayload } from '../../../shared/runner';

const MAX_RESULT = 1_500;

const clip = (s: string, n = MAX_RESULT) => (s.length > n ? `${s.slice(0, n)}… (${s.length - n} more chars)` : s);

/** One-line description of a tool call, e.g. "Bash: npm run build" or "Edit sections/hero.liquid". */
export function describeToolUse(name: string, input: Record<string, unknown>, cwd?: string): string {
  const rel = (p: unknown) => (typeof p === 'string' && cwd && p.startsWith(cwd) ? p.slice(cwd.length + 1) : String(p ?? ''));
  switch (name) {
    case 'Bash':
      return String(input.command ?? '');
    case 'Read':
    case 'Write':
    case 'Edit':
    case 'MultiEdit':
      return rel(input.file_path);
    case 'Glob':
    case 'Grep':
      return `${String(input.pattern ?? '')}${input.path ? ` in ${rel(input.path)}` : ''}`;
    case 'WebFetch':
      return String(input.url ?? '');
    case 'WebSearch':
      return String(input.query ?? '');
    case 'Skill':
      return String(input.skill ?? input.command ?? '');
    case 'Task':
    case 'Agent':
      return String(input.description ?? input.subagent_type ?? '');
    case 'TodoWrite':
      return `${Array.isArray(input.todos) ? input.todos.length : 0} todos`;
    default:
      return clip(JSON.stringify(input), 300);
  }
}

function toolResultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((c: { type?: string; text?: string }) => (c.type === 'text' ? c.text ?? '' : c.type === 'image' ? '[image]' : ''))
      .join('\n');
  }
  return '';
}

/** Converts one SDK message into zero or more log lines. Only top-level (non-subagent) messages are logged in detail. */
export function toLogEntries(msg: SDKMessage, cwd?: string): RunLogPayload[] {
  switch (msg.type) {
    case 'assistant': {
      if (msg.parent_tool_use_id) return [];
      const out: RunLogPayload[] = [];
      for (const block of msg.message.content) {
        if (block.type === 'text' && block.text.trim()) out.push({ kind: 'text', text: block.text });
        if (block.type === 'tool_use') {
          out.push({ kind: 'tool', tool: block.name, text: describeToolUse(block.name, block.input as Record<string, unknown>, cwd) });
        }
      }
      if (msg.error) out.push({ kind: 'error', text: `API error: ${msg.error}` });
      return out;
    }
    case 'user': {
      if (msg.parent_tool_use_id || msg.isSynthetic) return [];
      const content = msg.message.content;
      if (typeof content === 'string') return [];
      return content
        .filter((b) => b.type === 'tool_result')
        .map((b) => {
          const r = b as { content?: unknown; is_error?: boolean };
          return { kind: 'tool_result' as const, text: clip(toolResultText(r.content).trim() || '(no output)'), isError: Boolean(r.is_error) };
        });
    }
    case 'system':
      if (msg.subtype === 'init') {
        // Servers are usually still connecting ("pending") at this point; only flag real problems.
        const problems = msg.mcp_servers.filter((s) => s.status !== 'connected' && s.status !== 'pending');
        return [
          {
            kind: 'info',
            text: `Session started · ${msg.model} · ${msg.tools.length} tools · ${msg.skills.length} skills · ${msg.mcp_servers.length} MCP servers${
              problems.length ? ` (problems: ${problems.map((s) => `${s.name} ${s.status}`).join(', ')})` : ''
            }`,
          },
        ];
      }
      return [];
    case 'result':
      return [
        msg.subtype === 'success' && !msg.is_error
          ? { kind: 'info', text: `Turn finished · ${msg.num_turns} turns · ${(msg.duration_ms / 1000).toFixed(0)}s · ~$${msg.total_cost_usd.toFixed(2)}` }
          : { kind: 'error', text: `Run ended with an error${msg.subtype === 'success' ? `: ${msg.result}` : `: ${msg.subtype}${msg.errors?.length ? ` — ${msg.errors.join('; ')}` : ''}`}` },
      ];
    default:
      return [];
  }
}
