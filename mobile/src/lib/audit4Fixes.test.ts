import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { ARCHIVE_COPY, restoreWithNotice } from './archivedLeagues.ts';
import { glanceEspnNote } from './leaguesGlance.ts';
import { leagueRecapAvailable } from './leaguePlatform.ts';
import { resolveLineupView } from './matchupView.ts';
import { heroPrimaryAction } from './myTeamView.ts';
import {
  EXPOSURE_PAGE_SIZE,
  SavedLeaguesUnreadableError,
  exposureLeagueKey,
  exposureSkippedNote,
  exposureVisibleCount,
  importedLeaguesNote,
  requireReadableSavedLeagues,
  savedLeaguesUnavailable,
} from './portfolioUnreadable.ts';
import { standingRecord } from './leagueStandings.ts';

const src = (path: string) => readFileSync(join(import.meta.dirname, '..', path), 'utf8');

// 1
test('an unreadable saved-leagues answer is a failed read, never an empty account', () => {
  assert.equal(savedLeaguesUnavailable({ reason: 'saved_leagues_unavailable' }), true);
  assert.equal(savedLeaguesUnavailable({ reason: '' }), false);
  assert.equal(savedLeaguesUnavailable(null), false);
  assert.throws(() => requireReadableSavedLeagues({ reason: 'saved_leagues_unavailable' }), SavedLeaguesUnreadableError);
  const ok = { reason: undefined, leagues: [] };
  assert.equal(requireReadableSavedLeagues(ok), ok);
  const panel = src('components/PortfolioExposurePanel.tsx');
  const standing = src('components/PortfolioStanding.tsx');
  assert.match(panel, /requireReadableSavedLeagues\(await api\.getPortfolioExposure/);
  assert.match(standing, /requireReadableSavedLeagues\(await api\.getPortfolioIndex/);
});

// 2
test('an empty starter slot is a real button with a label', () => {
  const lineup = src('components/MatchupLineup.tsx');
  assert.match(lineup, /accessibilityLabel="Fill this slot"/);
  assert.match(lineup, /testID="lineup-empty-slot"/);
});

// 3
test('My Team shows the quiet strip when needs or league rank failed', () => {
  const screen = src('screens/MyTeamScreen.tsx');
  assert.match(screen, /needsQuery\.isError \|\| teamRankingsQuery\.isError/);
  assert.match(screen, /Couldn't load your team's needs and league rank\./);
});

// 4
test('a failed restore is said and the Restore button stays', async () => {
  const notes: Array<string | null> = [];
  assert.equal(await restoreWithNotice(async () => false, 'L1', (m) => notes.push(m)), false);
  assert.deepEqual(notes, [null, ARCHIVE_COPY.failed]);
  const thrown: Array<string | null> = [];
  assert.equal(await restoreWithNotice(async () => { throw new Error('x'); }, 'L1', (m) => thrown.push(m)), false);
  assert.deepEqual(thrown, [null, ARCHIVE_COPY.failed]);
  const good: Array<string | null> = [];
  assert.equal(await restoreWithNotice(async () => true, 'L1', (m) => good.push(m)), true);
  assert.deepEqual(good, [null]);
  const home = src('screens/HomeScreen.tsx');
  assert.equal((home.match(/restoreWithNotice\(restoreLeague/g) ?? []).length, 2);
});

// 5 and 15
test('Exposure draws rows in pages and keys league lines by league', () => {
  assert.equal(exposureVisibleCount(10, 0), 10);
  assert.equal(exposureVisibleCount(200, 0), EXPOSURE_PAGE_SIZE);
  assert.equal(exposureVisibleCount(200, 1), EXPOSURE_PAGE_SIZE * 2);
  assert.equal(exposureVisibleCount(200, 9), 200);
  assert.notEqual(exposureLeagueKey({ league_id: 'a' }, 0), exposureLeagueKey({ league_id: 'b' }, 1));
  assert.notEqual(exposureLeagueKey({}, 0), exposureLeagueKey({}, 1));
  assert.match(src('components/PortfolioExposurePanel.tsx'), /<ProgressiveRows/);
});

// 6
test('My Team never offers a page an imported league cannot open', () => {
  const base = { lookAhead: false, needPosition: 'RB', hasNeed: true };
  const sleeper = { waiversOpen: true, tradeIdeasOpen: true, gradeOpen: true };
  const imported = { waiversOpen: false, tradeIdeasOpen: false, gradeOpen: true };
  assert.deepEqual(heroPrimaryAction({ ...base, ...sleeper }), { step: 'waivers', label: 'Find RB help' });
  assert.deepEqual(heroPrimaryAction({ ...base, lookAhead: true, ...sleeper }), { step: 'trade-ideas', label: 'See trade ideas for RB' });
  assert.deepEqual(heroPrimaryAction({ ...base, hasNeed: false, ...sleeper }), { step: 'trade-ideas', label: 'See trade ideas' });
  assert.deepEqual(heroPrimaryAction({ ...base, ...imported }), { step: 'grade', label: 'Grade a trade' });
  assert.equal(heroPrimaryAction({ ...base, waiversOpen: false, tradeIdeasOpen: false, gradeOpen: false }), null);
  assert.equal(leagueRecapAvailable('espn:1:2026'), false);
  assert.equal(leagueRecapAvailable('123'), true);
});

// 7
test('the lineup view follows kickoff until the person picks', () => {
  assert.equal(resolveLineupView(null, false), 'suggested');
  assert.equal(resolveLineupView(null, true), 'actual');
  assert.equal(resolveLineupView('suggested', true), 'suggested');
  assert.equal(resolveLineupView('actual', false), 'actual');
});

// 8
test('imported leagues are named by their own platform', () => {
  assert.equal(importedLeaguesNote(['espn:1:2026']), "Portfolio isn't available for ESPN leagues. Open them from My Team instead.");
  assert.equal(importedLeaguesNote(['mfl:9:2026']), "Portfolio isn't available for MFL leagues. Open them from My Team instead.");
  assert.equal(importedLeaguesNote(['espn:1:2026', 'yahoo:2:2026']), "Portfolio isn't available for ESPN and Yahoo leagues. Open them from My Team instead.");
  assert.equal(
    exposureSkippedNote([{ league_id: 'mfl:9:2026', league_name: 'A', reason: 'espn_not_supported' }]),
    "Not included: A (MFL leagues aren't supported yet)",
  );
  assert.equal(
    glanceEspnNote([{ league_id: 'yahoo:2:2026', league_name: 'Y', reason: 'espn_not_supported' }]),
    'Not available for Yahoo leagues: Y. Open it from My Team.',
  );
  const standing = src('components/PortfolioStanding.tsx');
  assert.match(standing, /Not your league\? Remove/);
  assert.match(standing, /api\.removeSavedLeague/);
});

// 9
test('no win bar when the server sent no win probability', () => {
  const parts = src('components/SimHomeParts.tsx');
  assert.match(parts, /model\.winProb == null \? null/);
  assert.doesNotMatch(parts, /winProb == null \? 50/);
  // The bar itself is drawn by the shared score card from scoreCardView, whose winBarPercent returns null for a missing chance.
  assert.match(parts, /scoreCardView\(/);
  assert.match(src('lib/scoreCard.ts'), /typeof pct !== ["']number["'][^\n]*return null/);
});

// 10
test('planner errors are plain sentences', () => {
  const planner = src('components/MatchupPlanner.tsx');
  assert.doesNotMatch(planner, /err\.message/);
  assert.equal((planner.match(/toUserErrorMessage\(err/g) ?? []).length, 2);
});

// 13
test('Teams says so when your team could not be found', () => {
  assert.match(src('screens/TeamsScreen.tsx'), /myRosterQuery\.isError \? <RefreshFailedStrip/);
});

// 14
test('a team with no record is N/A, never 0-0', () => {
  assert.equal(standingRecord({ wins: null, losses: null, ties: null }), 'N/A');
  assert.equal(standingRecord({ wins: 3, losses: 1, ties: 0 }), '3-1');
});
