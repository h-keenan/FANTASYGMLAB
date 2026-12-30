// Run with: node --experimental-strip-types --test src/lib/gmGame.test.ts
// Fantasy Sim: the GM Game on mobile. The call classifier is pure and tested
// directly; the screens (React Native, not loadable under plain node) are
// checked by source for the contract the web agent's hand-off asks for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ALL_ROUTES } from '../navigation/routeTable.ts';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runSimGameCall } from './simGameCall.ts';
import { ROUTE_BY_PAGE } from './orbTabs.ts';
import { NAV_PAGES } from './navCatalog.ts';
import { paidPreview } from './paidPreviews.ts';
import { simSetupBody, simSetupDefaults, simStartNotice, simApplyDelta, simOptimisticClaim, simWithout, simGameDeleteConfirm, simGameDeleteFailure, simGameDeletePrompt, simCanManageGames, simHeadshotId, simNewGameBlock, simPlayerInitials, simSlotRepeatsPosition } from './simGame.ts';

const here = dirname(fileURLToPath(import.meta.url));
const read = (...p: string[]) => readFileSync(join(here, '..', ...p), 'utf8');

function harness() {
  const seen = { gates: [] as string[], errors: [] as string[], conflicts: 0 };
  return {
    seen,
    handlers: {
      retryMs: 0,
      onGate: (gate: { kind: string }) => seen.gates.push(gate.kind),
      onError: (message: string) => seen.errors.push(message),
      onConflict: () => {
        seen.conflicts += 1;
      },
    },
  };
}

test('a ready body is returned untouched and reports nothing', async () => {
  const h = harness();
  const body = await runSimGameCall(async () => ({ ok: true }), h.handlers);
  assert.deepEqual(body, { ok: true });
  assert.deepEqual(h.seen, { gates: [], errors: [], conflicts: 0 });
});

test('premium_required is a 200 that did nothing: null result plus a premium gate', async () => {
  const h = harness();
  const body = await runSimGameCall(async () => ({ ok: false, reason: 'premium_required', is_premium: false }), h.handlers);
  assert.equal(body, null);
  assert.deepEqual(h.seen.gates, ['premium']);
});

test('a conflict body and a thrown 409 both reload (onConflict) and report the gate', async () => {
  const h = harness();
  assert.equal(await runSimGameCall(async () => ({ reason: 'conflict' }), h.handlers), null);
  assert.equal(
    await runSimGameCall(async () => {
      throw Object.assign(new Error('Request failed (409).'), { status: 409 });
    }, h.handlers),
    null,
  );
  assert.equal(h.seen.conflicts, 2);
  assert.deepEqual(h.seen.gates, ['conflict', 'conflict']);
  assert.deepEqual(h.seen.errors, []);
});

test('404 is flag-off, 503 is busy, anything else is a plain message', async () => {
  const h = harness();
  const throwing = (error: unknown) => () => Promise.reject(error);
  await runSimGameCall(throwing(Object.assign(new Error('x'), { status: 404 })), h.handlers);
  await runSimGameCall(throwing(Object.assign(new Error('x'), { status: 503 })), h.handlers);
  await runSimGameCall(throwing(new Error('Request failed (500).')), h.handlers);
  // A server rejection is an API error (it carries a status) with words written for the player.
  await runSimGameCall(throwing(Object.assign(new Error('Pick not allowed'), { status: 400 })), h.handlers);
  // A raw network failure never reaches the screen as written.
  await runSimGameCall(throwing(new TypeError('Network request failed')), h.handlers);
  // 503 busy is retried once and then reported inline (the game stays on screen), not as a gate.
  assert.deepEqual(h.seen.gates, ['unavailable']);
  assert.deepEqual(h.seen.errors, ['The simulator is busy right now. Try again in a few seconds.', 'Something went wrong. Try again.', 'Pick not allowed', "Couldn't connect. Check your connection and try again."]);
});

test('gm-game is a registered nav page with a route, a screen and an orb icon', () => {
  const page = NAV_PAGES.find((p) => p.key === 'gm-game');
  assert.ok(page, 'gm-game in the nav catalog');
  assert.equal(page.leagueScoped, false);
  assert.equal(ROUTE_BY_PAGE['gm-game'], 'GmGame');
  const navigator = read('navigation', 'RootNavigator.tsx');
  assert.ok(ALL_ROUTES.includes('GmGame'));
  assert.match(navigator, /GmGame: \{ quickStart\?: boolean; gameId\?: string \} \| undefined;/);
  const orb = read('components', 'GmOrb.tsx');
  assert.match(orb, /'gm-game': 'game-controller-outline'/);
  assert.match(orb, /navPage\('gm-game'\)/);
  // Season Forecast stays a GM Plan tab.
  assert.ok(!('fantasy-sim' in ROUTE_BY_PAGE));
});

test('the Fantasy Sim upsell copy is registered for the Pro lock card', () => {
  const preview = paidPreview('fantasy_sim');
  assert.ok(preview && preview.bullets.length >= 3);
  assert.match(read('screens', 'GmGameScreen.tsx'), /feature="fantasy_sim"/);
});

test('the API methods hit /v1/sim/games* and advance sends the week', () => {
  const api = read('lib', 'api.ts');
  for (const path of ['/v1/sim/games/options', '"/v1/sim/games"', '/draft/pick', '/draft/auto', '/draft/queue', '/lineup/auto', '/waivers', '/trades/preview', '/inbox/', '/advance', '/revert-week', '/league`', '/result`']) {
    assert.ok(api.includes(path), path);
  }
  assert.match(api, /advanceSimGame: \(gameId: string, week: number\)[\s\S]*?jsonBody: \{ week \}/);
});

test('the screens render from the shared gating helpers, not private copies', () => {
  const screen = read('screens', 'GmGameScreen.tsx');
  for (const name of ['simFlowReducer', 'simGameGate', 'simNewGameBlock', 'simGamePaywalled', 'simAdvanceBlockers', 'simRecapsFromAdvance', 'useSimGameRequest']) {
    assert.ok(screen.includes(name), name);
  }
  // Advance sends the current week; a paywalled preview swaps Advance for Go Pro.
  assert.match(screen, /api\.advanceSimGame\(game\.id, game\.week\)/);
  assert.match(read('components', 'SimActionBar.tsx'), /paywalled \?[\s\S]*?label="Go Pro to continue"/);
  assert.match(screen, /disabled=\{Boolean\(block\)\}/);
  // Playoff rounds played in the same call (also_played) become extra recaps.
  assert.match(screen, /simRecapsFromAdvance\(res\.recap, res\.also_played\)/);
});

test('sim player photo helpers: Sleeper id or initials fallback', () => {
  assert.equal(simHeadshotId({ id: '4046', headshot_id: '4046' }), '4046');
  assert.equal(simHeadshotId({ id: '4046' }), '4046');
  assert.equal(simHeadshotId({ id: 'p0001', headshot_id: null }), null);
  assert.equal(simHeadshotId({ id: 'DEF-NYG' }), null);
  assert.equal(simPlayerInitials({ name: 'Patrick Mahomes II', pos: 'QB', team: 'KC' }), 'PI');
  assert.equal(simPlayerInitials({ name: 'NYG D/ST', pos: 'DEF', team: 'NYG' }), 'NYG');
});

test('every mobile sim list that names a player uses the shared chip or line', () => {
  for (const file of ['SimGameRecap.tsx', 'SimGameTeam.tsx', 'SimGameDraft.tsx']) {
    assert.match(read('components', file), /SimPlayerChip|SimPlayerLine/, file);
  }
  // The League feed names players only through the shared feed rows (a face avatar on a kit ListRow), never its own chip.
  assert.match(read('components', 'SimLeagueFeed.tsx'), /SimFeedList/);
  const parts = read('components', 'SimGameParts.tsx');
  assert.match(parts, /simHeadshotId\(player\)/);
  assert.doesNotMatch(parts, /PlayerAvatar playerId=\{player\.id\}/);
});

test('lineup rows drop the position chip only when the slot repeats it', () => {
  assert.equal(simSlotRepeatsPosition('RB', 'RB'), true);
  assert.equal(simSlotRepeatsPosition('FLEX', 'RB'), false);
  for (const file of ['SimGameParts.tsx', 'SimGameRecap.tsx']) {
    assert.match(read('components', file), /simSlotRepeatsPosition\(/, file);
  }
});

test('saved-game delete: limit copy, confirm names the game, failures classified', () => {
  assert.match(simNewGameBlock(3, 3, true) ?? '', /You have 3 of 3 saved games/);
  const g = { settings: { regular_weeks: 14 }, status: 'complete' as const, current_week: 17, grade_letter: 'B+' };
  assert.match(simGameDeleteConfirm(g), /Finished · Grade B\+.*cannot be undone/);
  assert.equal(simGameDeleteFailure({ status: 404 }).remove, true);
  assert.equal(simGameDeleteFailure({ status: 409 }).refresh, true);
  assert.match(simGameDeleteFailure({ status: 503 }).message, /busy/);
});

test('a successful action hands its delta to the screen; a failed one does not', async () => {
  const deltas: unknown[] = [];
  const h = harness();
  const handlers = { ...h.handlers, onDelta: (d: unknown) => deltas.push(d) };
  const delta = { status: 'in_season', week: 4, can_trade: true, pending: { claims: 1 } };
  const ok = await runSimGameCall(async () => ({ ok: true, delta }) as never, handlers);
  assert.ok(ok);
  assert.deepEqual(deltas, [delta]);
  await runSimGameCall(async () => ({ ok: false, reason: 'premium_required', is_premium: false, delta }) as never, handlers);
  assert.equal(deltas.length, 1);
});

test('deltas apply to the game header only for the same week and phase; optimistic helpers', () => {
  const game = { id: 'g', status: 'in_season', week: 4, can_trade: true, pending: { claims: 0 } } as never;
  const delta = { status: 'in_season', week: 4, can_trade: false, pending: { claims: 1 } } as never;
  const next = simApplyDelta(game, delta) as { pending: { claims: number }; can_trade: boolean };
  assert.equal(next.pending.claims, 1);
  assert.equal(next.can_trade, false);
  assert.equal(simApplyDelta(game, { ...(delta as object), week: 5 } as never), game);
  assert.equal(simApplyDelta(game, undefined), game);
  const items = [{ id: 'a' }, { id: 'b' }];
  assert.deepEqual(simWithout(items, 'a'), [{ id: 'b' }]);
  assert.equal(simWithout(items, 'zzz'), items);
  const claim = simOptimisticClaim({ id: '1' } as never, null, null);
  assert.equal(claim.id, 'pending-1');
});

test('the sim is standalone: a connect-league link exists only inside the Use my league option; Start from is optional and league-only', () => {
  const screen = read('screens', 'GmGameScreen.tsx');
  assert.equal((screen.match(/Connect a Sleeper league/g) ?? []).length, 1);
  assert.match(screen, /canImport && \(custom \|\| league\)/); // the choice is in Customize (or already chosen), never in Quick start
  assert.match(screen, /leagues !== null && leagues\.length === 0 \? \(\s*<>\s*<SetupNote>\{SIM_START_CONNECT_NOTE\}/);
  assert.match(screen, /label="Start from" note=\{SIM_START_POINT_NOTE\}/);
  const defaults = simSetupDefaults(null);
  const league = { ...defaults, start: 'league' as const, leagueId: '1', rosterId: '2' };
  assert.equal('start_point' in simSetupBody(league), false);
  assert.equal((simSetupBody({ ...league, startPoint: 'current' }) as { start_point?: string }).start_point, 'current');
  assert.equal('start_point' in simSetupBody({ ...defaults, startPoint: 'current' }), false);
  const ask = { start: 'league', start_point: 'current' } as const;
  assert.match(simStartNotice({ settings: { start_week: 6 } as never }, ask) ?? '', /Started at Week 6/);
  assert.match(simStartNotice({ settings: {} as never }, ask) ?? '', /Week 1 of the preseason/);
  assert.equal(simStartNotice({ settings: {} as never }, { start: 'league' }), null);
});

test('a full trade side or a full draft queue can be told apart from a no-op, so adding never fails silently', async () => {
  const { simSeedBlockedSide, simTradeSideFullText, SIM_QUEUE_FULL_TEXT, SIM_QUEUE_MAX, simQueueReducer } = await import('./simGame.ts');
  const draft = { partner: 'a', give: ['p1', 'p2', 'p3'], get: ['q1'] };
  assert.equal(simSeedBlockedSide(draft, { partner: 'a', give: 'p4' }, 3), 'give');
  assert.equal(simSeedBlockedSide(draft, { partner: 'a', give: 'p2' }, 3), null);
  assert.equal(simSeedBlockedSide(draft, { partner: 'a', get: 'q2' }, 3), null);
  assert.equal(simSeedBlockedSide(draft, { partner: 'b', get: 'q2' }, 3), null);
  assert.match(simTradeSideFullText(3), /full \(3\)/);
  const ids = Array.from({ length: SIM_QUEUE_MAX }, (_, i) => `p${i}`);
  assert.equal(simQueueReducer({ ids }, { type: 'add', id: 'extra' }).ids.length, SIM_QUEUE_MAX);
  assert.match(SIM_QUEUE_FULL_TEXT, /full \(30\)/);
});

test('sim delete prompt: Free is told there is no new free season; Pro unchanged; unknown plan claims nothing false', () => {
  assert.match(simGameDeletePrompt(false, true), /does not give you another free season/);
  assert.equal(simGameDeletePrompt(true, false), "Delete this game? It can't be undone.");
  assert.match(simGameDeletePrompt(undefined), /If you are on Free/);
  assert.equal(simCanManageGames(true), true);
  assert.equal(simCanManageGames(false), false);
  assert.equal(simCanManageGames(undefined), false);
  assert.doesNotMatch(simNewGameBlock(3, 3, undefined) ?? '', /delete one/);
});
