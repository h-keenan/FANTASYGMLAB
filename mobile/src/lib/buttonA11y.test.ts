import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buttonA11y } from './buttonA11y.ts';

test('a button keeps its name while it loads, and reports busy and disabled', () => {
  const a = buttonA11y({ label: 'Continue', loading: true });
  assert.equal(a.accessibilityLabel, 'Continue');
  assert.equal(a.accessibilityState.busy, true);
  assert.equal(a.accessibilityState.disabled, true);
});

test('an idle button is neither busy nor disabled', () => {
  const a = buttonA11y({ label: 'Save' });
  assert.equal(a.accessibilityLabel, 'Save');
  assert.deepEqual(a.accessibilityState, { disabled: false, busy: false });
});

test('an explicit accessibility label wins over the visible label, also while loading', () => {
  assert.equal(buttonA11y({ label: 'Restore', accessibilityLabel: 'Restore Jefferson', loading: true }).accessibilityLabel, 'Restore Jefferson');
});

test('a disabled button reports disabled but not busy', () => {
  const a = buttonA11y({ label: 'Send', disabled: true });
  assert.equal(a.accessibilityState.disabled, true);
  assert.equal(a.accessibilityState.busy, false);
});

test('a disclosure button reports expanded only when it is one', () => {
  assert.equal('expanded' in buttonA11y({ label: 'See all' }).accessibilityState, false);
  assert.equal(buttonA11y({ label: 'See all', expanded: false }).accessibilityState.expanded, false);
  assert.equal(buttonA11y({ label: 'See all', expanded: true }).accessibilityState.expanded, true);
});
