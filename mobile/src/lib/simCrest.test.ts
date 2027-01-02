// Run with: node --experimental-strip-types --test src/lib/simCrest.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { CREST_INK, CREST_PALETTE, crestArt, crestColor, crestInitials, crestSeat, crestSlotLook } from './simCrest.ts';
import { simChecklistProgress, simMarginLine, simRowEdge, simStandingsWindow, simStrengthNeedLine, simTrendText, simWinChanceLabel } from './simGame.ts';

const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].reduce((acc, v, i) => {
    const c = v / 255;
    return acc + (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][i];
  }, 0);
};

test('a key always gets the same crest colour, pinned like the web test so the platforms cannot drift', () => {
  assert.equal(crestColor('Gridiron Ghosts'), crestColor('  gridiron ghosts '));
  assert.deepEqual(['Granite Lake Otters', 'Work League', 'copperkid', '12345'].map(crestColor), ['#6068a0', '#107868', '#604020', '#287080']);
});

test('every palette colour holds white initials at 4.5:1', () => {
  for (const hex of CREST_PALETTE) assert.ok((lum(CREST_INK) + 0.05) / (lum(hex) + 0.05) >= 4.5, hex);
});

test('a seat picks the colour and the mark, pinned like the web test so the platforms cannot drift', () => {
  assert.deepEqual([1, 2, 3, 12, 13, 25].map((n) => crestSlotLook(n)), [
    { fill: '#2070c0', mark: 'none' },
    { fill: '#107868', mark: 'none' },
    { fill: '#684000', mark: 'none' },
    { fill: '#307048', mark: 'none' },
    { fill: '#2070c0', mark: 'split' },
    { fill: '#2070c0', mark: 'chevron' },
  ]);
  assert.deepEqual([crestSeat('t4'), crestSeat(4), crestSeat('x'), crestSeat(0)], [4, 4, null, null]);
});

test('12 seats are 12 different crests and 36 seats are 36, on the app copy too', () => {
  const look = (seat: number) => { const a = crestArt('team', 'same', 'Same Name', 28, seat); return `${a.fill}|${a.mark?.d ?? ''}`; };
  assert.equal(new Set(Array.from({ length: 12 }, (_, i) => look(i + 1))).size, 12);
  assert.equal(new Set(Array.from({ length: 36 }, (_, i) => look(i + 1))).size, 36);
});

test('shape per kind, initials rules and the 64 box', () => {
  const [team, league, person] = (['team', 'league', 'person'] as const).map((k) => crestArt(k, 'k', 'Granite Lake Otters', 40));
  assert.equal(new Set([team.outline, league.outline, person.outline]).size, 3);
  assert.equal(team.viewBox, '0 0 64 64');
  assert.equal(team.text, 'GL');
  assert.equal(person.text, 'G');
  assert.equal(crestInitials('team', 'Granite Lake Otters', 20), 'G');
  assert.equal(crestInitials('league', 'Work League'), 'WO');
  assert.equal(crestInitials('team', ''), '?');
});

test('home dashboard helpers', () => {
  assert.equal(simWinChanceLabel(0.624), '62%');
  assert.deepEqual(simTrendText(6.14), { text: '+6.1', arrow: '▲', tone: 'success' });
  assert.equal(simTrendText(-4).tone, 'warning');
  assert.equal(simRowEdge({ you: { projection: 20 } as never, opp: { projection: 10 } as never }), 'you');
  assert.deepEqual(simChecklistProgress([{ done: true }, { done: false }]), { done: 1, total: 2 });
  assert.equal(simStrengthNeedLine(['RB'], ['TE']), 'Strong at RB. Needs TE.');
  assert.equal(simMarginLine({ margin: -2, in_playoffs: false, playoff_spots: 6, games_left: 5 }), '2 wins behind the cut line, 5 games left.');
  const rows = Array.from({ length: 12 }, (_, i) => ({ rank: i + 1, team_id: String(i), name: `T${i}`, is_you: i === 9, wins: 0, losses: 0, ties: 0, pf: 0, pa: 0 }));
  assert.equal(simStandingsWindow(rows, 6).length, 6);
});
