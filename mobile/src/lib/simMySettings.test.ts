import assert from 'node:assert/strict';
import { test } from 'node:test';

import { badgeFromTag, BADGES } from './playerBadges.ts';
import { simUntouchableTag } from './simGame.ts';
import { hasMySettings, mySettingsRows, mySettingsSummary, seatAwayLine, untouchableBuilderNote, untouchableLine, type SimMySettings } from './simMySettings.ts';

const ON = { on: true, by_commissioner: false };
const ALL: SimMySettings = { ai_cover: ON, ai_trades: ON, best_lineup: ON, ai_running: false };

test('three switches, all on and enabled by default', () => {
  const rows = mySettingsRows(ALL);
  assert.deepEqual(rows.map((r) => r.key), ['ai_cover', 'ai_trades', 'best_lineup']);
  assert.ok(rows.every((r) => r.checked && !r.disabled));
  assert.deepEqual(rows.map((r) => r.glyph), ['helmet', 'shuffle', 'bench']);
});

test('trades is disabled while cover is off, and cover shows off by the Commissioner when the league turned it off', () => {
  assert.equal(mySettingsRows({ ...ALL, ai_cover: { on: false, by_commissioner: false } })[1].disabled, true);
  assert.equal(mySettingsRows(ALL, { ai_cover: false })[1].disabled, true);
  const row = mySettingsRows({ ...ALL, best_lineup: { on: false, by_commissioner: true } })[2];
  assert.ok(row.disabled && !row.checked && row.reason.includes('Commissioner'));
});

test('the summary reads back what the AI does', () => {
  assert.equal(mySettingsSummary(ALL), 'AI covers for you and can trade');
  assert.equal(mySettingsSummary(ALL, { ai_trades: false }), 'AI covers for you, no trades');
  assert.equal(hasMySettings(undefined), false);
  assert.equal(hasMySettings(ALL), true);
});

test('untouchable players: the line and the chip', () => {
  assert.equal(untouchableLine({ untouchable: ['a', 'b', 'c'] }), '3 untouchable players');
  assert.equal(untouchableLine({}), '');
  assert.equal(simUntouchableTag({ untouchable: true })?.label, 'Untouchable');
  assert.equal(simUntouchableTag({}), null);
});

test('the shield badge: label, tag mapping and the builder line', () => {
  assert.equal(BADGES.untouchable.label, 'Untouchable');
  const marked = { untouchable: true };
  const plain = {};
  const tag = simUntouchableTag(marked);
  assert.deepEqual(badgeFromTag(tag!), { kind: 'untouchable' });
  assert.equal(simUntouchableTag(plain), null);
  assert.equal(untouchableBuilderNote([marked, plain]), '1 player is untouchable');
  assert.equal(untouchableBuilderNote([marked, marked]), '2 players are untouchable');
  assert.equal(untouchableBuilderNote([plain]), '');
});

test('AI trades is left out of a league where AI teams never trade', () => {
  assert.deepEqual(mySettingsRows(ALL, {}, false, false).map((r) => r.key), ['ai_cover', 'best_lineup']);
  assert.equal(mySettingsSummary(ALL, {}, false), 'AI covers for you');
});

test('the Autosub row is the fourth row only when the league sent it', () => {
  const WITH: SimMySettings = { ...ALL, autosub: ON };
  assert.deepEqual(mySettingsRows(WITH).map((r) => r.key), ['ai_cover', 'ai_trades', 'best_lineup', 'autosub']);
  assert.equal(mySettingsRows(WITH)[3].glyph, 'shield');
  assert.deepEqual(mySettingsRows(ALL).map((r) => r.key), ['ai_cover', 'ai_trades', 'best_lineup']);
});

test('Autosub is disabled with the Commissioner wording when the league turned it off', () => {
  const row = mySettingsRows({ ...ALL, autosub: { on: false, by_commissioner: true } })[3];
  assert.equal(row.checked, false);
  assert.equal(row.disabled, true);
  assert.equal(row.reason, 'The Commissioner turned this off for the whole league.');
});

test('Autosub needs no AI cover, a pending flip shows at once, and the summary mentions subs only when present', () => {
  const WITH: SimMySettings = { ...ALL, autosub: ON };
  assert.equal(mySettingsRows({ ...WITH, ai_cover: { on: false, by_commissioner: false } })[3].disabled, false);
  assert.equal(mySettingsRows(WITH, { autosub: false })[3].checked, false);
  assert.equal(mySettingsSummary(WITH), 'AI covers for you and can trade, subs on');
  assert.equal(mySettingsSummary(WITH, { autosub: false }), 'AI covers for you and can trade, subs off');
  assert.equal(mySettingsSummary(ALL), 'AI covers for you and can trade');
  assert.equal(hasMySettings(ALL), true);
});

test('the quiet line under This week\'s buttons says what is true for this person', () => {
  const NO_LINEUP = { ...ALL, best_lineup: { on: false, by_commissioner: false } };
  assert.equal(seatAwayLine(null, false), 'Your lineup sets itself if you are away.');
  assert.equal(seatAwayLine(ALL, false), 'Your lineup sets itself if you are away.');
  assert.equal(seatAwayLine(NO_LINEUP, false), 'Your last lineup stays if you are away.');
  assert.equal(seatAwayLine(ALL, true), 'Moves are closed until the games are played.');
  assert.equal(seatAwayLine(ALL, false, true), '');
});
