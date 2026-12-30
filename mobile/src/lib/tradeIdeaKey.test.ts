import assert from 'node:assert/strict';
import { test } from 'node:test';

import { tradeIdeaKey, tradeIdeaKeys } from './tradeIdeaKey.ts';

const idea = (partner: string, send: string[], receive: string[]) =>
  ({ partner_team_name: partner, partner_roster_id: null, package: { send: send.map((player_id) => ({ asset_type: 'player' as const, player_id })), receive: receive.map((player_id) => ({ asset_type: 'player' as const, player_id })), value_edge: '', confidence: '' } }) as never;

test('the key follows the idea, not its position in the list', () => {
  const a = idea('Team A', ['1'], ['2']);
  const b = idea('Team B', ['3'], ['4']);
  assert.equal(tradeIdeaKeys([a, b])[0], tradeIdeaKeys([b, a])[1]);
  assert.notEqual(tradeIdeaKey(a), tradeIdeaKey(b));
});

test('asset order does not change the key; a different asset does', () => {
  assert.equal(tradeIdeaKey(idea('T', ['2', '1'], ['9'])), tradeIdeaKey(idea('T', ['1', '2'], ['9'])));
  assert.notEqual(tradeIdeaKey(idea('T', ['1'], ['9'])), tradeIdeaKey(idea('T', ['1'], ['8'])));
});

test('the same idea twice still gets two distinct keys', () => {
  const a = idea('T', ['1'], ['2']);
  const keys = tradeIdeaKeys([a, a]);
  assert.equal(new Set(keys).size, 2);
});
