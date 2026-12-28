import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ZOOM_SPRING, zoomFrame } from './zoomMath.ts';

const W = 390;
const H = 844;
const rect = { x: 20, y: 300, w: 350, h: 120 };
const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

test('spring is the approved one', () => {
  assert.deepEqual(ZOOM_SPRING, { stiffness: 105, damping: 21, mass: 1 });
});

test('x = 0: the page sits exactly on the window and is invisible, the desk is unscaled', () => {
  const f = zoomFrame(0, rect, W, H);
  near(f.pageScaleX * W, rect.w);
  near(f.pageScaleY * H, rect.h);
  near(f.pageTx, rect.x + rect.w / 2 - W / 2);
  near(f.pageTy, rect.y + rect.h / 2 - H / 2);
  assert.equal(f.pageOpacity, 0);
  near(f.deskScale, 1);
  near(f.deskTx, 0);
  near(f.deskTy, 0);
});

test('x = 1: full screen, content fully visible, square corners, desk pushed in by W / rw', () => {
  const f = zoomFrame(1, rect, W, H);
  near(f.pageScaleX, 1);
  near(f.pageScaleY, 1);
  near(f.pageTx, 0);
  near(f.pageTy, 0);
  assert.equal(f.pageOpacity, 1);
  assert.equal(f.radius, 0);
  near(f.deskScale, W / rect.w);
  // the window's own center lands on the screen center
  near(W / 2 + f.deskScale * (rect.x + rect.w / 2 - W / 2) + f.deskTx, W / 2);
  near(H / 2 + f.deskScale * (rect.y + rect.h / 2 - H / 2) + f.deskTy, H / 2);
});

test('width is geometric and content fades in from 0.28', () => {
  const half = zoomFrame(0.5, rect, W, H);
  near(half.pageScaleX * W, rect.w * Math.pow(W / rect.w, 0.5));
  assert.equal(zoomFrame(0.28, rect, W, H).pageOpacity, 0);
  assert.ok(zoomFrame(0.64, rect, W, H).pageOpacity > 0.49 && zoomFrame(0.64, rect, W, H).pageOpacity < 0.51);
});

test('progress outside 0..1 is clamped (a spring never leaves the frame)', () => {
  near(zoomFrame(1.2, rect, W, H).pageScaleX, 1);
  near(zoomFrame(-0.1, rect, W, H).pageScaleX * W, rect.w);
});
