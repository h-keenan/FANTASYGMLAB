import assert from "node:assert/strict";
import test from "node:test";

import { checkSource } from "./check_player_tap.mjs";

const OLD_TODAY_ROW = `
<View key={r.key} style={styles.lineupRow} testID="today-lineup-row">
  <PlayerAvatarSlot player={{ id: r.playerId, name: r.name, position: r.position, team: r.team, tier: null }} tier="row" />
  <View style={styles.lineupText}>
    <AppText style={styles.lineupName}>{shortPlayerName(r.name)}</AppText>
    <AppText style={styles.muted}>{r.slot}</AppText>
  </View>
</View>`;

test("a tappable photo beside a dead name fails (the old Today Your lineup row)", () => {
  const errors = checkSource("mobile/src/components/TodayHome.tsx", OLD_TODAY_ROW);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /outside a <PlayerTap>/);
});

test("the same row wrapped in PlayerTap passes", () => {
  const fixed = `<PlayerTap player={p}>${OLD_TODAY_ROW}</PlayerTap>`;
  assert.deepEqual(checkSource("mobile/src/components/TodayHome.tsx", fixed), []);
});

test("a photo that is deliberately plain (with its reason) passes", () => {
  const plain = OLD_TODAY_ROW.replace('tier="row" />', 'tier="row" nonInteractive="the row is a picker that selects the player" />');
  assert.deepEqual(checkSource("mobile/src/components/TodayHome.tsx", plain), []);
});

test("a photo with no name beside it (a face stack) passes", () => {
  const faces = `<View><PlayerAvatarSlot player={p} tier="dense" /></View><Icon name="x" />`;
  assert.deepEqual(checkSource("mobile/src/components/TodayHome.tsx", faces), []);
});

test("the rule is mobile only until the web tree is brought in line", () => {
  assert.deepEqual(checkSource("web-next/src/components/TodayHome.tsx", OLD_TODAY_ROW), []);
});
