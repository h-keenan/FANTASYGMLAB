import test from 'node:test';
import assert from 'node:assert/strict';
import { highlightOverlayStyle, highlightWrapperStyle } from './highlightFrameStyle.ts';

test('wrapper style is identical active vs inactive (no layout change)', () => {
  assert.deepEqual(highlightWrapperStyle(true), highlightWrapperStyle(false));
  const s = highlightWrapperStyle(true) as Record<string, unknown>;
  for (const k of ['borderWidth', 'padding', 'margin', 'paddingHorizontal', 'paddingVertical']) {
    assert.equal(k in s, false);
  }
});

test('overlay is absent when inactive', () => {
  assert.equal(highlightOverlayStyle(false, '#fff', 20), null);
});

test('overlay is absolute, fills the wrapper, uses accent and card radius', () => {
  const o = highlightOverlayStyle(true, '#abc', 20)!;
  assert.equal(o.position, 'absolute');
  assert.deepEqual([o.top, o.right, o.bottom, o.left], [0, 0, 0, 0]);
  assert.equal(o.borderColor, '#abc');
  assert.equal(o.borderRadius, 20);
});
