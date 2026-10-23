import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { fetchClickUp, fetchJira } from '../src/tickets/sources';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Routes stubbed requests by URL; records every call. */
function stubFetch(routes: (url: URL, headers: Headers) => unknown) {
  const calls: { url: URL; headers: Headers }[] = [];
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    calls.push({ url, headers });
    const body = routes(url, headers);
    return new Response(JSON.stringify(body ?? {}), { status: body === undefined ? 404 : 200 });
  }) as typeof fetch;
  return calls;
}

const task = (id: string) => ({ id, name: `Task ${id}`, status: { status: 'in progress', type: 'custom' }, space: { id: 's1' } });

test('ClickUp: filters by my user id, pages until last_page, names spaces', async () => {
  const calls = stubFetch((url) => {
    if (url.pathname === '/api/v2/user') return { user: { id: 42 } };
    if (url.pathname === '/api/v2/team') return { teams: [{ id: 't1', name: 'Agency' }] };
    if (url.pathname === '/api/v2/team/t1/space') return { spaces: [{ id: 's1', name: 'Sofa Club' }] };
    if (url.pathname === '/api/v2/team/t1/task') {
      const page = url.searchParams.get('page');
      return page === '0' ? { tasks: [task('a'), task('b')], last_page: false } : { tasks: [task('c')], last_page: true };
    }
  });

  const tickets = await fetchClickUp('pk_test');
  assert.deepEqual(tickets.map((t) => t.externalId), ['a', 'b', 'c']);
  assert.equal(tickets[0].container, 'Sofa Club');
  const taskCall = calls.find((c) => c.url.pathname.endsWith('/task'))!;
  assert.equal(taskCall.url.searchParams.get('assignees[]'), '42');
  assert.equal(taskCall.url.searchParams.get('include_closed'), 'false');
  assert.equal(taskCall.headers.get('authorization'), 'pk_test');
});

test('Jira: basic auth, unresolved-assigned JQL, follows nextPageToken', async () => {
  const issue = (key: string) => ({ id: key, key, fields: { summary: key, status: { name: 'Dev', statusCategory: { key: 'indeterminate' } } } });
  const calls = stubFetch((url) => {
    if (url.pathname === '/rest/api/3/myself') return { accountId: 'me' };
    if (url.pathname !== '/rest/api/3/search/jql') return undefined;
    return url.searchParams.get('nextPageToken') === 'p2'
      ? { issues: [issue('SC-3')], isLast: true }
      : { issues: [issue('SC-1'), issue('SC-2')], nextPageToken: 'p2', isLast: false };
  });

  const tickets = await fetchJira('superco.atlassian.net', 'me@x.com', 'tok');
  assert.deepEqual(tickets.map((t) => t.key), ['SC-1', 'SC-2', 'SC-3']);
  const searches = calls.filter((c) => c.url.pathname === '/rest/api/3/search/jql');
  assert.equal(searches.length, 2);
  assert.match(searches[0].url.searchParams.get('jql')!, /assignee = currentUser\(\) AND statusCategory != Done/);
  assert.equal(searches[0].headers.get('authorization'), `Basic ${Buffer.from('me@x.com:tok').toString('base64')}`);
});

test('HTTP errors surface with status and host', async () => {
  globalThis.fetch = (async () => new Response('{"err":"Token invalid"}', { status: 401 })) as unknown as typeof fetch;
  await assert.rejects(fetchClickUp('bad'), /HTTP 401 from api\.clickup\.com/);
});

test('Jira: a rejected login is an error, not an empty ticket list', async () => {
  // Jira answers search anonymously (200, no issues) when the token is bad — only /myself reveals it.
  globalThis.fetch = (async (input: string | URL) => {
    const url = new URL(String(input));
    if (url.pathname === '/rest/api/3/myself') return new Response('{"message":"Unauthorized"}', { status: 401 });
    return new Response(JSON.stringify({ issues: [], isLast: true }), { status: 200 });
  }) as typeof fetch;
  await assert.rejects(fetchJira('superco.atlassian.net', 'jhem@superco.io', 'expired'), /Jira rejected the login for jhem@superco\.io/);
});
