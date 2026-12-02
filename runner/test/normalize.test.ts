import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  adfToText,
  categorize,
  extractFigmaLinks,
  matchesStatus,
  normalizeClickUp,
  normalizeJira,
} from '../src/tickets/normalize';

test('status matching ignores case, spaces, dashes and underscores', () => {
  const pick = ['In Progress', 'Dev', 'To Do'];
  assert.ok(matchesStatus('in-progress', pick));
  assert.ok(matchesStatus('IN_PROGRESS', pick));
  assert.ok(matchesStatus('DEV', pick));
  assert.ok(!matchesStatus('Internal Review', pick));
  assert.ok(matchesStatus('anything', undefined), 'no pick list = keep everything');
});

test('categorize uses the source hint, then the status name', () => {
  assert.equal(categorize('Shipped', 'done'), 'done');
  assert.equal(categorize('Ready for QA', 'in_progress'), 'review');
  assert.equal(categorize('Dev', null), 'in_progress');
  assert.equal(categorize('Backlog', 'todo'), 'todo');
  assert.equal(categorize('Something custom', null), 'todo');
});

test('figma links are extracted and de-duplicated', () => {
  const text =
    'Desktop: https://www.figma.com/design/AbC123/Home?node-id=1-2. Mobile (https://figma.com/file/XyZ/Home?node-id=3-4) and again https://www.figma.com/design/AbC123/Home?node-id=1-2';
  assert.deepEqual(extractFigmaLinks(text), [
    'https://www.figma.com/design/AbC123/Home?node-id=1-2',
    'https://figma.com/file/XyZ/Home?node-id=3-4',
  ]);
});

test('ClickUp task normalizes with custom id, container and dates', () => {
  const t = normalizeClickUp(
    {
      id: '869drtppx',
      custom_id: 'DEV-123',
      name: 'Add PDP upsells',
      markdown_description: 'See https://www.figma.com/design/K/PDP?node-id=1-1',
      status: { status: 'in progress', type: 'custom' },
      priority: { priority: 'high' },
      assignees: [{ username: 'Jhem' }],
      tags: [{ name: 'bug' }],
      url: 'https://app.clickup.com/t/869drtppx',
      due_date: '1790000000000',
      date_updated: '1790000001000',
      list: { name: 'Sprint 4' },
      folder: { name: 'hidden', hidden: true },
      space: { id: 's1' },
    },
    { s1: 'Sofa Club' }
  );
  assert.equal(t.key, 'DEV-123');
  assert.equal(t.externalId, '869drtppx');
  assert.equal(t.statusCategory, 'in_progress');
  assert.equal(t.priority, 'high');
  assert.equal(t.issueType, 'Bug');
  assert.equal(t.container, 'Sofa Club / Sprint 4');
  assert.equal(t.figmaLinks.length, 1);
  assert.equal(t.dueAt, new Date(1790000000000).toISOString());
});

test('ClickUp task without custom id falls back to the task id', () => {
  const t = normalizeClickUp({ id: 'abc123', name: 'x', status: { status: 'Open', type: 'open' } });
  assert.equal(t.key, 'abc123');
  assert.equal(t.statusCategory, 'todo');
  assert.equal(t.priority, 'none');
});

test('Jira ADF description keeps link URLs and structure', () => {
  const adf = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Design' }] },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Desktop frame', marks: [{ type: 'link', attrs: { href: 'https://www.figma.com/design/Q/Home?node-id=9-9' } }] },
          { type: 'hardBreak' },
          { type: 'inlineCard', attrs: { url: 'https://www.figma.com/design/Q/Home?node-id=10-10' } },
        ],
      },
      { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hover states' }] }] }] },
    ],
  };
  const text = adfToText(adf);
  assert.match(text, /## Design/);
  assert.match(text, /Desktop frame \(https:\/\/www\.figma\.com\/design\/Q\/Home\?node-id=9-9\)/);
  assert.match(text, /- Hover states/);
  assert.equal(extractFigmaLinks(text).length, 2);
});

test('Jira issue normalizes key, status category, priority and URL', () => {
  const t = normalizeJira(
    {
      id: '10042',
      key: 'SC-12',
      fields: {
        summary: 'Fix cart drawer',
        description: null,
        status: { name: 'In Review', statusCategory: { key: 'indeterminate' } },
        priority: { name: 'Highest' },
        issuetype: { name: 'Bug' },
        assignee: { displayName: 'Jhem Ferrer' },
        labels: ['cart'],
        project: { key: 'SC', name: 'Sanne' },
        duedate: '2026-10-10',
        updated: '2026-10-05T10:00:00.000+1000',
      },
    },
    'superco.atlassian.net'
  );
  assert.equal(t.key, 'SC-12');
  assert.equal(t.statusCategory, 'review');
  assert.equal(t.priority, 'urgent');
  assert.equal(t.url, 'https://superco.atlassian.net/browse/SC-12');
  assert.equal(t.container, 'Sanne (SC)');
  assert.equal(t.issueType, 'Bug');
});
