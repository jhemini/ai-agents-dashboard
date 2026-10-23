import { normalizeClickUp, normalizeJira, type ClickUpTask, type JiraIssue, type NormalizedTicket } from './normalize';

export class SourceError extends Error {}

async function request<T>(url: string, headers: Record<string, string>): Promise<T> {
  const res = await fetch(url, { headers: { Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new SourceError(`HTTP ${res.status} from ${new URL(url).host}${body ? `: ${body.slice(0, 200)}` : ''}`);
  }
  return (await res.json()) as T;
}

const MAX_PAGES = 20;

/** Open tasks assigned to the token's owner, across every workspace the token can see. */
export async function fetchClickUp(token: string): Promise<NormalizedTicket[]> {
  const headers = { Authorization: token };
  const api = 'https://api.clickup.com/api/v2';
  const { user } = await request<{ user: { id: number } }>(`${api}/user`, headers);
  const { teams } = await request<{ teams: { id: string; name: string }[] }>(`${api}/team`, headers);

  const tickets: NormalizedTicket[] = [];
  for (const team of teams) {
    const { spaces } = await request<{ spaces: { id: string; name: string }[] }>(`${api}/team/${team.id}/space?archived=false`, headers);
    const spaceNames = Object.fromEntries(spaces.map((s) => [s.id, s.name]));

    for (let page = 0; page < MAX_PAGES; page++) {
      const params = new URLSearchParams({
        page: String(page),
        include_closed: 'false',
        subtasks: 'true',
        include_markdown_description: 'true',
        order_by: 'updated',
      });
      params.append('assignees[]', String(user.id));
      const res = await request<{ tasks: ClickUpTask[]; last_page?: boolean }>(`${api}/team/${team.id}/task?${params}`, headers);
      tickets.push(...res.tasks.map((t) => normalizeClickUp(t, spaceNames)));
      if (res.last_page ?? res.tasks.length < 100) break; // older API responses omit last_page
    }
  }
  return tickets;
}

const JIRA_FIELDS = 'summary,description,status,priority,issuetype,assignee,labels,project,duedate,updated';

/**
 * Unresolved issues assigned to you. Status filtering happens afterwards against AGENCY.md:
 * putting status names in the JQL would fail outright if one doesn't exist in this Jira.
 */
export async function fetchJira(site: string, email: string, token: string): Promise<NormalizedTicket[]> {
  const headers = { Authorization: `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}` };
  // Check the login first: with bad credentials Jira's search doesn't fail, it answers anonymously with zero
  // results — which would look like "no tickets" and mark every ticket inactive.
  try {
    await request(`https://${site}/rest/api/3/myself`, headers);
  } catch (err) {
    if (/HTTP 40[13]/.test((err as Error).message)) {
      throw new SourceError(
        `Jira rejected the login for ${email} (the API token may have expired or been revoked). Create a new token at id.atlassian.com → Security → API tokens and save it on the agency's Integrations tab.`
      );
    }
    throw err;
  }
  const jql = 'assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC';
  const tickets: NormalizedTicket[] = [];
  let nextPageToken: string | undefined;

  for (let page = 0; page < MAX_PAGES; page++) {
    const params = new URLSearchParams({ jql, fields: JIRA_FIELDS, maxResults: '100' });
    if (nextPageToken) params.set('nextPageToken', nextPageToken);
    const res = await request<{ issues: JiraIssue[]; nextPageToken?: string; isLast?: boolean }>(
      `https://${site}/rest/api/3/search/jql?${params}`,
      headers
    );
    tickets.push(...res.issues.map((i) => normalizeJira(i, site)));
    if (res.isLast === true || !res.nextPageToken) break;
    nextPageToken = res.nextPageToken;
  }
  return tickets;
}
