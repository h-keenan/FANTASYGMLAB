// Run with: node --experimental-strip-types --test src/lib/simNotifications.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { simNotifBadge, simNotifGroups, simNotifKey, simNotifMarkAllRead, simNotifParseCursor, simNotifReconcile, simNotifTargetTab, simNotifTime, simNotifUnread, simBannerAdvanceCursor, simBannerCursorKey, simWaiverBannerItems, simWaiverNotice, type SimNotification } from './simNotifications.ts';

const n = (seq: number, week: number): SimNotification => ({ id: `k:${seq}`, seq, week, kind: 'k', icon: 'trade', headline: `h${seq}`, target: { screen: 'home' } });

test('unread against the read cursor, mark-all-read, badge', () => {
  const items = [n(30, 3), n(20, 2), n(10, 1)];
  assert.equal(simNotifUnread(items, 0), 3);
  assert.equal(simNotifUnread(items, 20), 1);
  assert.equal(simNotifMarkAllRead(40, 30), 40);
  assert.equal(simNotifParseCursor('junk'), 0);
  assert.equal(simNotifBadge(12), '9+');
  assert.equal(simNotifBadge(0), '');
});

test('groups by week newest first, deep links, refetch key', () => {
  const groups = simNotifGroups([n(10, 1), n(31, 3), n(30, 3), n(5, 0)]);
  assert.deepEqual(groups.map((g) => g.label), ['Week 3', 'Week 1', 'Draft']);
  assert.deepEqual(groups[0].items.map((i) => i.seq), [31, 30]);
  assert.equal(simNotifTime({ week: 7 }), 'Wk 7');
  assert.equal(simNotifTargetTab({ screen: 'draft' }), 'home');
  assert.equal(simNotifTargetTab({ screen: 'trades' }), 'trades');
  const g = { status: 'in_season', week: 4, pending: { inbox: 2, lineup_warnings: 1, claims: 0 } };
  assert.equal(simNotifKey(g), simNotifKey({ ...g }));
  assert.notEqual(simNotifKey(g), simNotifKey({ ...g, week: 5 }));
});

const claim = (seq: number, kind: 'claim_won' | 'claim_lost', extra: Partial<SimNotification> = {}): SimNotification => ({
  id: `${kind}:${seq}:0`, seq, week: 3, kind, icon: 'waiver', headline: kind === 'claim_won' ? "Claim won: Ja'Marr Chase" : "Claim lost: Ja'Marr Chase (taken)", target: { screen: 'team', player_id: 'p1' },
  player: { id: 'p1', name: "Ja'Marr Chase", pos: 'WR', team: 'CIN', headshot_id: '1' }, ...extra,
});

test('only new claim results banner, oldest first, past the banner cursor', () => {
  const items = [claim(30, 'claim_won'), n(25, 3), claim(20, 'claim_lost', { reason: 'taken' }), claim(5, 'claim_won')];
  assert.deepEqual(simWaiverBannerItems(items, 5).map((i) => i.seq), [20, 30]);
  assert.deepEqual(simWaiverBannerItems(items, 30), []);
  assert.equal(simBannerAdvanceCursor(10, 30), 30);
  assert.equal(simBannerAdvanceCursor(40, 30), 40);
  assert.equal(simBannerCursorKey('g1'), 'fgl:sim-banner-seen:g1');
});

test('claim won / lost banner words carry J. Surname and the real reason', () => {
  const won = simWaiverNotice(claim(30, 'claim_won'));
  assert.equal(won.title, 'Claim won: J. Chase');
  assert.equal(won.tone, 'success');
  assert.equal(won.player?.headshot_id, '1');
  const lost = simWaiverNotice(claim(20, 'claim_lost', { reason: 'taken' }));
  assert.equal(lost.title, 'Claim lost: J. Chase');
  assert.equal(lost.line, 'Another team got him first');
  assert.equal(simWaiverNotice(claim(21, 'claim_lost', { reason: 'roster_full' })).line, 'Your roster was full');
  const old = simWaiverNotice({ ...claim(23, 'claim_lost'), player: undefined, reason: undefined });
  assert.equal(old.title, "Claim lost: Ja'Marr Chase");
  assert.equal(old.line, undefined);
});

const recapAt = (seq: number, at?: string) => ({ seq, at });

test('after an Undo the cursor drops to just before the first replayed item and what was read stays read', () => {
  const items = [recapAt(30, 'T9'), recapAt(20, 'T9'), recapAt(10, 'T1')];
  assert.equal(simNotifReconcile(50, 'T5', items, { seq: 31, at: 'T9' }), 19);
  assert.equal(simNotifReconcile(19, 'T5', items, { seq: 31, at: 'T9' }), 19);
  assert.equal(simNotifReconcile(50, 'T5', [recapAt(40, 'T4'), recapAt(10, 'T1')], { seq: 51, at: 'T4' }), 50);
});

test('without a stamp a cursor above the newest number is reset to it', () => {
  assert.equal(simNotifReconcile(50, '', [recapAt(30), recapAt(20)], { seq: 31 }), 31);
  assert.equal(simNotifReconcile(20, '', [recapAt(30)], { seq: 31 }), 20);
});
