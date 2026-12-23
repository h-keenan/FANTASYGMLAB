import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  ARCHIVE_COPY,
  UNKNOWN_PROVIDER,
  activeLeagues,
  isMissingArchiveColumn,
  savedLeagueColumns,
  archiveConfirmBody,
  archiveConfirmTitle,
  archivedFootnote,
  archivedLeagues,
  archivedSectionTitle,
  leagueProviderName,
  readSavedLeagues,
  showArchivedSection,
} from './archivedLeagues.ts';

const rows = [
  { league_id: 'a', archived_at: null },
  { league_id: 'b' },
  { league_id: 'c', archived_at: '2026-12-01T00:00:00Z' },
];

test('provider name comes from the league id', () => {
  assert.equal(leagueProviderName('1180112345678901234'), 'Sleeper');
  assert.equal(leagueProviderName('espn:1:2026'), 'ESPN');
  assert.equal(leagueProviderName('yahoo:9:2026'), 'Yahoo');
  assert.equal(leagueProviderName('weird:1'), UNKNOWN_PROVIDER);
  assert.equal(leagueProviderName(''), UNKNOWN_PROVIDER);
  assert.equal(leagueProviderName(undefined), UNKNOWN_PROVIDER);
});

test('confirm copy names the real provider, never hardcodes Sleeper', () => {
  assert.equal(archiveConfirmTitle('Dynasty Degens'), 'Archive Dynasty Degens?');
  assert.equal(
    archiveConfirmBody('123'),
    'It leaves Today and your lists. Your history is kept and nothing changes on Sleeper. You can restore it anytime.',
  );
  assert.match(archiveConfirmBody('espn:1:2026'), /nothing changes on ESPN\./);
  assert.match(archiveConfirmBody('mystery'), /nothing changes on your league account\./);
  assert.ok(!/—/.test(JSON.stringify(ARCHIVE_COPY)));
});

test('footnote follows the providers of the archived leagues', () => {
  assert.equal(archivedFootnote(['1', '2']), 'Archiving only hides a league here. Your Sleeper account is untouched.');
  assert.equal(archivedFootnote(['1', 'espn:2:2026']), 'Archiving only hides a league here. Your Sleeper and ESPN accounts are untouched.');
  assert.equal(archivedFootnote(['1', 'espn:2:2026', 'yahoo:3:2026']), 'Archiving only hides a league here. Your Sleeper, ESPN and Yahoo accounts are untouched.');
  assert.equal(archivedFootnote(['zzz']), 'Archiving only hides a league here. Your league account is untouched.');
  assert.equal(archivedFootnote([]), 'Archiving only hides a league here. Your league account is untouched.');
});

test('section title and visibility', () => {
  assert.equal(archivedSectionTitle(2), 'Archived (2)');
  assert.equal(showArchivedSection(0), false);
  assert.equal(showArchivedSection(1), true);
});

test('rows without archived_at are active', () => {
  assert.deepEqual(activeLeagues(rows).map((r) => r.league_id), ['a', 'b']);
  assert.deepEqual(archivedLeagues(rows).map((r) => r.league_id), ['c']);
  assert.deepEqual(activeLeagues(null), []);
});

test('columns add archived_at unless known missing', () => {
  assert.equal(savedLeagueColumns('league_id', true), 'league_id, archived_at');
  assert.equal(savedLeagueColumns('league_id', false), 'league_id');
});

test('a missing column is recognised, other errors are not', () => {
  assert.equal(isMissingArchiveColumn({ code: '42703', message: 'x' }), true);
  assert.equal(isMissingArchiveColumn({ message: 'column saved_leagues.archived_at does not exist' }), true);
  assert.equal(isMissingArchiveColumn(new Error('down')), false);
  assert.equal(isMissingArchiveColumn(null), false);
});

test('reads keep only active rows and ask for archived_at', async () => {
  const seen: boolean[] = [];
  const run = async (withArchivedAt: boolean) => {
    seen.push(withArchivedAt);
    return { data: [{ league_id: 'a', archived_at: null }, { league_id: 'c', archived_at: '2026-12-01' }, { league_id: 'b' }], error: null };
  };
  const active = await readSavedLeagues<{ league_id: string }>(run);
  assert.deepEqual(active.data?.map((r) => r.league_id), ['a', 'b']);
  const archived = await readSavedLeagues<{ league_id: string }>(run, 'archived');
  assert.deepEqual(archived.data?.map((r) => r.league_id), ['c']);
  assert.deepEqual(seen, [true, true]);
});

test('before the column exists every league is active and none is archived', async () => {
  const calls: boolean[] = [];
  const run = async (withArchivedAt: boolean) => {
    calls.push(withArchivedAt);
    return withArchivedAt
      ? { data: null, error: { code: '42703', message: 'column saved_leagues.archived_at does not exist' } }
      : { data: [{ league_id: 'a' }], error: null };
  };
  assert.deepEqual((await readSavedLeagues(run)).data, [{ league_id: 'a' }]);
  assert.deepEqual((await readSavedLeagues(run, 'archived')).data, []);
  assert.deepEqual(calls, [true, false, true, false]);
});

test('a real failure still surfaces and is not retried', async () => {
  const calls: boolean[] = [];
  const run = async (withArchivedAt: boolean) => {
    calls.push(withArchivedAt);
    return { data: null, error: { message: 'down' } };
  };
  const res = await readSavedLeagues(run);
  assert.ok(res.error);
  assert.deepEqual(calls, [true]);
});
