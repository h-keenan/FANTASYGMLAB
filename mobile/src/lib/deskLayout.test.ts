import assert from 'node:assert/strict';
import { test } from 'node:test';

import { contentWidth, deskPictureLayout, heroMinHeight } from './deskLayout.ts';

test('phone: the picture is scaled to cover and the window ends 30% down its rendered height', () => {
  const l = deskPictureLayout(390, 844);
  assert.equal(l.tablet, false);
  assert.ok(l.height >= 844);
  assert.ok(Math.abs(l.windowEnd - l.height * 0.3) < 1e-9);
  assert.ok(l.deskStart > l.windowEnd);
});

test('a short, wide screen scales the picture up so the window still ends at the same share', () => {
  const tall = deskPictureLayout(390, 844);
  const short = deskPictureLayout(320, 480);
  assert.ok(short.height >= 480);
  assert.ok(short.windowEnd / short.height - tall.windowEnd / tall.height < 1e-9);
});

test('tablet uses the tablet picture and a centered column', () => {
  const l = deskPictureLayout(820, 1180);
  assert.equal(l.tablet, true);
  assert.equal(contentWidth(820), 640);
  assert.equal(contentWidth(390), 390);
});

test('hero is never negative', () => {
  assert.equal(heroMinHeight(deskPictureLayout(390, 844), 9999), 0);
  assert.ok(heroMinHeight(deskPictureLayout(390, 844), 100) > 0);
});
