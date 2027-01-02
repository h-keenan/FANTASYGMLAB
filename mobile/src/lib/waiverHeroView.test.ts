import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { WAIVER_ROW_COPY, waiverHeroKicker, waiverHeroSub, waiverNeedTag, waiverPositionChipLabel, waiverRowSub, waiverSheetTitle, waiverWhyText } from './waiverHeroView.ts';

describe('waiverHeroView', () => {
  it('builds the sub line with age', () => {
    assert.equal(waiverHeroSub({ position: 'WR', team: 'TM', age: 24 }), 'WR · TM · Age 24');
    assert.equal(waiverHeroSub({ position: 'RB', team: null, age: null }), 'RB');
  });
  it('returns the why whole, falling back to the fit reason', () => {
    const long = '3 teams need a WR and 2 of them have more FAAB than you, so a bid near the high end gives you the best shot at winning the claim without overpaying for a depth piece.';
    assert.equal(waiverWhyText({ faab: { why: long } }), long);
    assert.equal(waiverWhyText({ faab: { why: ' ' }, recommendation_reason: 'Fits your WR2 hole' }), 'Fits your WR2 hole');
    assert.equal(waiverWhyText({}), null);
  });
  it('tags needs without red', () => {
    assert.equal(waiverNeedTag({ fills_need: true })?.tone, 'positive');
    assert.equal(waiverNeedTag({ stash_for_need: true })?.tone, 'accent');
    assert.equal(waiverNeedTag({}), null);
  });
  it('kicker switches for steals', () => {
    assert.equal(waiverHeroKicker(true), 'Steal available now');
    assert.equal(waiverHeroKicker(false), 'Best add for your roster');
  });
});

describe('waiver row copy', () => {
  it('builds the row sub line with injury and context and never uses an em-dash', () => {
    assert.equal(waiverRowSub({ position: 'WR', team: 'CIN', injuryLabel: 'Questionable', context: 'vs DAL' }), 'WR · CIN · Questionable · vs DAL');
    assert.equal(waiverRowSub({ position: 'RB', team: null }), 'RB · FA');
    for (const text of [...Object.values(WAIVER_ROW_COPY), waiverRowSub({ position: 'WR', team: 'CIN' })]) assert.ok(!text.includes('\u2014'));
  });
  it('labels the Any position chip and names the sheet', () => {
    assert.equal(waiverPositionChipLabel('ALL'), 'All');
    assert.equal(waiverPositionChipLabel('TE'), 'TE');
    assert.equal(waiverSheetTitle('  '), 'Player');
  });
});

describe('Waivers screen structure (static)', () => {
  const card = readFileSync(join(import.meta.dirname, '..', 'components', 'WaiverRecommendationCard.tsx'), 'utf8');
  const screen = readFileSync(join(import.meta.dirname, '..', 'screens', 'WaiversScreen.tsx'), 'utf8');
  const board = readFileSync(join(import.meta.dirname, '..', 'components', 'WaiverBoard.tsx'), 'utf8');
  it('renders the compact row as a kit ListRow that opens the Sheet', () => {
    assert.match(card, /<ListRow/);
    assert.match(card, /<Sheet/);
    assert.match(card, /testID="waiver-rec-toggle"/);
  });
  it('has at most one primary Button in the sheet footer (the other is ghost when Add now shows)', () => {
    const footer = card.slice(card.indexOf('<Sheet'), card.indexOf('</Sheet>'));
    assert.equal((footer.match(/<Button /g) ?? []).length, 2);
    assert.match(footer, /variant=\{addNow \? 'ghost' : 'primary'\}/);
  });
  it('filters with the shared list toolbar (search, one position control) and keeps the view toggle', () => {
    assert.match(screen, /<ListToolbar/);
    assert.match(screen, /Search free agents/);
    assert.match(screen, /waiverPositionChipLabel\(pos\)/);
    assert.match(screen, /<ViewModeToggle/);
  });
  it('has no raw Pressable disclosure on the board', () => {
    assert.doesNotMatch(board, /PressableScale/);
  });
});
