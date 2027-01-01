import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  autosubParts, autosubSwitchNote, backupChoices, backupSummary, recapAutosubCount, recapRowAutosub, recapSubLines, recapSubNote, slotAutosubLine, slotAutosubSpoken, subShortName,
  type SimSlotAutosub,
} from './simAutosub.ts';

const ON = { on: true, by_commissioner: false };
const OFF = { on: false, by_commissioner: false };
const KELLER = { id: 'k', name: 'Austin Keller Jr.', pos: 'WR' };
const STONE = { id: 's', name: 'Elijah Stone', pos: 'WR' };
const out = (over: Partial<SimSlotAutosub> = {}): SimSlotAutosub => ({ player: { status: 'out' }, ...over });
const SUB = { player: KELLER, reason: 'out', note: 'Out (ankle)' };

test('short names keep the whole surname and any suffix', () => {
  assert.equal(subShortName('Austin Keller Jr.'), 'A. Keller Jr.');
  assert.equal(subShortName('Malik Ross'), 'M. Ross');
  assert.equal(subShortName('Ravens'), 'Ravens');
});

test('an out starter with a sub lined up shows the sub', () => {
  const line = slotAutosubLine(out({ sub: SUB }), ON);
  assert.equal(line?.kind, 'sub');
  assert.equal(line?.text, 'Sub: A. Keller Jr.');
  assert.equal(slotAutosubSpoken('Malik Ross', line!), 'Malik Ross is not expected to play. Sub: A. Keller Jr.');
});

test('a healthy starter with his own backup shows the backup, and the sub wins when both exist', () => {
  assert.equal(slotAutosubLine({ player: { status: 'healthy' }, backup: STONE }, ON)?.text, 'Backup: E. Stone');
  assert.equal(slotAutosubLine(out({ backup: STONE, sub: SUB }), ON)?.kind, 'sub');
});

test('an out or bye starter nobody can replace says No sub available; healthy and Questionable rows say nothing', () => {
  assert.deepEqual(slotAutosubLine(out(), ON), { kind: 'no_sub', text: 'No sub available', player: null });
  assert.equal(slotAutosubLine({ player: { status: 'bye' } }, ON)?.kind, 'no_sub');
  assert.equal(slotAutosubLine({ player: { status: 'healthy' } }, ON), null);
  assert.equal(slotAutosubLine({ player: { status: 'questionable' } }, ON), null);
});

test('missing fields draw nothing (older game, ranked, real league)', () => {
  assert.equal(slotAutosubLine(out(), undefined), null);
  assert.equal(slotAutosubLine(out(), null), null);
  assert.equal(slotAutosubLine({}, ON), null);
});

test('with autosub off only a chosen backup is named', () => {
  assert.equal(slotAutosubLine(out({ sub: SUB }), OFF), null);
  assert.equal(slotAutosubLine(out(), OFF), null);
  assert.equal(slotAutosubLine({ backup: STONE }, OFF)?.kind, 'backup');
});

test('the Backup line says the chosen name, Auto with the sub, or just Auto', () => {
  assert.deepEqual(backupSummary({ backup: STONE }), { text: 'Elijah Stone', chosen: true });
  assert.deepEqual(backupSummary(out({ sub: SUB })), { text: 'Auto: Austin Keller Jr.', chosen: false });
  assert.deepEqual(backupSummary({}), { text: 'Auto', chosen: false });
});

test('backup choices use the caller slot rule', () => {
  const bench = [{ id: 'a', pos: 'WR' }, { id: 'b', pos: 'RB' }, { id: 'c', pos: 'TE' }];
  const accepts = (slot: string, pos: string) => (slot === 'FLEX' ? pos !== 'QB' : slot === pos);
  assert.deepEqual(backupChoices('WR', bench, accepts).map((p) => p.id), ['a']);
  assert.deepEqual(backupChoices('FLEX', bench, accepts).map((p) => p.id), ['a', 'b', 'c']);
  assert.deepEqual(backupChoices('QB', bench, accepts), []);
});

test('header parts: sub in, a count, No sub available, and nothing when absent or off', () => {
  assert.deepEqual(autosubParts([out({ sub: SUB }), { player: { status: 'healthy' } }], ON), [{ key: 'sub', text: 'sub in', tone: 'success' }]);
  assert.equal(autosubParts([out({ sub: SUB }), out({ sub: SUB })], ON)[0].text, '2 subs in');
  assert.deepEqual(autosubParts([out()], ON), [{ key: 'nosub', text: 'No sub available', tone: 'warning' }]);
  assert.deepEqual(autosubParts([out()], undefined), []);
  assert.deepEqual(autosubParts([out()], OFF), []);
  assert.deepEqual(autosubParts([{ player: { status: 'healthy' } }], ON), []);
});

test('switch note', () => {
  assert.match(autosubSwitchNote(true), /^On\./);
  assert.match(autosubSwitchNote(false), /^Off\./);
});

const RSUB = { sub_for: { name: 'Malik Ross' }, sub_reason: 'out', sub_note: 'Out (ankle)', player: { name: 'Austin Keller Jr.' } };

test('a recap sub row has a Sub tag and "In for M. Ross, out (ankle)"', () => {
  assert.equal(recapSubNote(RSUB), 'In for M. Ross, out (ankle)');
  assert.deepEqual(recapRowAutosub(RSUB), { tag: 'Sub', note: 'In for M. Ross, out (ankle)', tone: 'success' });
  assert.equal(recapSubNote({ ...RSUB, sub_reason: 'bye', sub_note: 'On a bye' }), 'In for M. Ross, on a bye');
  assert.equal(recapSubNote({ sub_reason: 'empty', sub_note: 'Empty spot', player: { name: 'Austin Keller Jr.' } }), 'In an empty spot');
});

test('no_sub rows say so; ordinary rows and old recaps carry nothing', () => {
  assert.deepEqual(recapRowAutosub({ no_sub: true }), { tag: null, note: 'No sub available', tone: 'muted' });
  assert.equal(recapRowAutosub({}), null);
  assert.equal(recapSubNote({}), '');
});

test('count and one story line per sub', () => {
  assert.equal(recapAutosubCount([RSUB, {}]), '1 autosub');
  assert.equal(recapAutosubCount([RSUB, RSUB]), '2 autosubs');
  assert.equal(recapAutosubCount([{}, { no_sub: true }]), '');
  assert.deepEqual(recapSubLines([RSUB, {}, RSUB]), ['Autosub put A. Keller Jr. in for M. Ross.', 'Autosub put A. Keller Jr. in for M. Ross.']);
  assert.deepEqual(recapSubLines([]), []);
});

test('no text uses a dash as punctuation', () => {
  const all = [recapSubNote(RSUB), ...recapSubLines([RSUB]), autosubSwitchNote(true), autosubSwitchNote(false)].join(' ');
  assert.doesNotMatch(all, /[–—]/);
});
