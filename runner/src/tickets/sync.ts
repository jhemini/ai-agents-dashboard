import type { TicketSyncState } from '../../../shared/runner';
import { getAgency, integrationCredentials, listAgencies } from '../agencies';
import { db } from '../db';
import { emit } from '../events';
import { readRules } from '../rules';
import { matchesStatus } from './normalize';
import { fetchClickUp, fetchJira } from './sources';
import { applySync } from './store';

export const SYNC_INTERVAL = 5 * 60_000;

const running = new Map<string, Promise<TicketSyncState>>();

interface SyncRow {
  agency_id: string;
  last_synced_at: string | null;
  last_error: string | null;
  fetched: number;
  matched: number;
}

export function syncStates(): TicketSyncState[] {
  const rows = new Map(
    (db.prepare('SELECT * FROM ticket_sync').all() as unknown as SyncRow[]).map((r) => [r.agency_id, r])
  );
  return listAgencies().map((a) => {
    const r = rows.get(a.id);
    return {
      agencyId: a.id,
      source: a.ticketSource,
      lastSyncedAt: r?.last_synced_at ?? null,
      lastError: r?.last_error ?? null,
      fetched: r?.fetched ?? 0,
      matched: r?.matched ?? 0,
      syncing: running.has(a.id),
    };
  });
}

function record(agencyId: string, values: { error: string | null; fetched?: number; matched?: number }) {
  db.prepare(
    `INSERT INTO ticket_sync (agency_id, last_synced_at, last_error, fetched, matched) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(agency_id) DO UPDATE SET last_synced_at = excluded.last_synced_at, last_error = excluded.last_error,
       fetched = excluded.fetched, matched = excluded.matched`
  ).run(agencyId, new Date().toISOString(), values.error, values.fetched ?? 0, values.matched ?? 0);
}

const stateFor = (agencyId: string) => syncStates().find((s) => s.agencyId === agencyId)!;

/** Pulls your assigned tickets for one agency and keeps those in an AGENCY.md pick status. */
export function syncAgency(agencyId: string): Promise<TicketSyncState> {
  const inFlight = running.get(agencyId);
  if (inFlight) return inFlight;

  const job = (async () => {
    const agency = getAgency(agencyId);
    if (agency.ticketSource === 'none') return stateFor(agencyId);

    try {
      const creds = await integrationCredentials(agencyId, agency.ticketSource);
      if (!creds) {
        throw new Error(
          agency.ticketSource === 'jira'
            ? "No Jira credentials yet — add them on the agency's Integrations tab"
            : "No ClickUp token yet — add it on the agency's Integrations tab"
        );
      }
      const fetched =
        agency.ticketSource === 'jira' ? await fetchJira(creds.site, creds.email, creds.token) : await fetchClickUp(creds.token);
      const pick = readRules(agency.profileDir).rules?.tickets?.pick_statuses;
      const matched = fetched.filter((t) => matchesStatus(t.status, pick));
      applySync(agencyId, agency.ticketSource, matched);
      record(agencyId, { error: null, fetched: fetched.length, matched: matched.length });
      emit('tickets.synced', { agencyId, fetched: fetched.length, matched: matched.length });
    } catch (err) {
      const message = (err as Error).message;
      const previous = stateFor(agencyId).lastError;
      record(agencyId, { error: message });
      if (message !== previous) emit('tickets.sync_failed', { agencyId, error: message }); // don't repeat every 5 minutes
    }
    return stateFor(agencyId);
  })().finally(() => running.delete(agencyId));

  running.set(agencyId, job);
  return job;
}

/** Agencies with a ticket source, one after another (keeps API usage polite). */
export async function syncAll() {
  for (const agency of listAgencies()) {
    if (agency.ticketSource !== 'none') await syncAgency(agency.id);
  }
}
