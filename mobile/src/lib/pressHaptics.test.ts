import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { createHaptics, HAPTIC_INTENTS, type HapticStep } from './hapticCore.ts';
import { buttonHaptic, pressHaptic } from './pressHaptics.ts';

const src = (file: string) => readFileSync(path.resolve(import.meta.dirname, '..', file), 'utf8');

describe('pressHaptic (the shared pressable rule)', () => {
  it('plays a selection tick for tabs, radios, switches and toggles; nothing for plain buttons and rows', () => {
    for (const role of ['tab', 'radio', 'switch', 'togglebutton']) assert.equal(pressHaptic({ role }), 'select');
    assert.equal(pressHaptic({ role: 'button' }), null);
    assert.equal(pressHaptic({ role: undefined }), null);
  });
  it('an explicit intent wins, and false opts out', () => {
    assert.equal(pressHaptic({ explicit: 'success', role: 'tab' }), 'success');
    assert.equal(pressHaptic({ explicit: false, role: 'tab' }), null);
  });
  it('primary buttons play a light impact; secondary and ghost stay quiet; a prop overrides', () => {
    for (const v of ['primary', 'premium', 'danger', 'accentOutline']) assert.equal(buttonHaptic(v), 'tap');
    for (const v of ['secondary', 'ghost', 'dangerOutline', 'premiumOutline']) assert.equal(buttonHaptic(v), false);
    assert.equal(buttonHaptic('primary', false), false);
    assert.equal(buttonHaptic('ghost', 'success'), 'success');
  });
  it('the intents they pick map to light impact / selection / success notification', () => {
    assert.deepEqual(HAPTIC_INTENTS.tap[0].step, { kind: 'impact', style: 'light' });
    assert.deepEqual(HAPTIC_INTENTS.select[0].step, { kind: 'selection' });
    assert.deepEqual(HAPTIC_INTENTS.success[0].step, { kind: 'notification', type: 'success' });
  });
  it('the haptics switch off (the Settings toggle) silences every intent, and a fast burst is throttled', () => {
    const played: HapticStep[] = [];
    let on = false;
    let t = 0;
    const fire = createHaptics({ driver: (s) => void played.push(s), isEnabled: () => on, now: () => t });
    fire('tap');
    assert.equal(played.length, 0);
    on = true;
    fire('tap');
    fire('select');
    assert.equal(played.length, 1);
    t = 100;
    fire('select');
    assert.equal(played.length, 2);
  });
});

describe('haptics are wired through the shared components (mocked driver: asserted at the call sites)', () => {
  it('PressableScale resolves a haptic and plays it before the caller onPress', () => {
    const s = src('components/PressableScale.tsx');
    assert.match(s, /pressHaptic\(/);
    assert.match(s, /haptic\(intent\)/);
    assert.ok(s.indexOf('haptic(intent)') < s.indexOf('onPress?.('), 'haptic plays before onPress');
  });
  it('Button passes its variant haptic to PressableScale', () => {
    const s = src('components/Button.tsx');
    assert.match(s, /buttonHaptic\(variant/);
    assert.match(s, /haptic=\{/);
  });
  it('SuccessCheck, CompactModule and ExpandRow fire haptics', () => {
    assert.match(src('components/Motion.tsx'), /haptic\('success'\)/);
    assert.match(src('components/CompactModule.tsx'), /haptic\('select'\)/);
    assert.match(src('components/ExpandRow.tsx'), /haptic="select"/);
  });
  it('nothing in a scroll handler fires a haptic', () => {
    for (const file of ['components/PressableScale.tsx', 'components/Button.tsx', 'components/Motion.tsx']) {
      assert.doesNotMatch(src(file), /onScroll[^\n]*haptic|haptic[^\n]*onScroll/);
    }
  });
});
