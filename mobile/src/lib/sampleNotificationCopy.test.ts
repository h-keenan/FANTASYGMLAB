import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { SAMPLE_NOTIFICATION_FAILED, SAMPLE_NOTIFICATION_LABEL, SAMPLE_NOTIFICATION_SENT } from './sampleNotificationCopy.ts';

test('the notification row is a sample, never a test, in its label and in both answers', () => {
  assert.equal(SAMPLE_NOTIFICATION_LABEL, 'Send a sample notification');
  for (const text of [SAMPLE_NOTIFICATION_LABEL, SAMPLE_NOTIFICATION_SENT.title, SAMPLE_NOTIFICATION_FAILED.title]) {
    assert.ok(!/\btest\b/i.test(text), text);
  }
});

test('More uses the shared words and has no "test notification" text of its own', () => {
  const more = readFileSync(join(process.cwd(), 'src/screens/MoreScreen.tsx'), 'utf8');
  assert.ok(more.includes('label={SAMPLE_NOTIFICATION_LABEL}'));
  assert.ok(!/test notification/i.test(more));
});
