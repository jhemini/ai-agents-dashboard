import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

process.env.AGENT_DASHBOARD_DIR = join(mkdtempSync(join(tmpdir(), 'agent-dashboard-mcp-')), 'data');
const { parseMcpList } = await import('../src/mcp');

test('parses connected, needs-auth and failed (✘) servers, including names with colons', () => {
  const rows = parseMcpList(
    [
      'Checking MCP server health…',
      'claude.ai Figma: https://mcp.figma.com/mcp - ✔ Connected',
      'github: npx -y @modelcontextprotocol/server-github - ✘ Failed to connect — HTTP 400: bad request - x',
      'plugin:figma:figma: https://mcp.figma.com/mcp (HTTP) - ! Needs authentication',
      'MCP config diagnostics ⚠',
    ].join('\n'),
    'now'
  );
  assert.deepEqual(
    rows.map((r) => [r.name, r.state, r.kind]),
    [
      ['claude.ai Figma', 'connected', 'connector'],
      ['github', 'failed', 'local'],
      ['plugin:figma:figma', 'needs_auth', 'plugin'],
    ]
  );
  assert.equal(rows[1].target, 'npx -y @modelcontextprotocol/server-github');
});
