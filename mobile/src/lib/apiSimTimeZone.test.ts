import assert from 'node:assert/strict';
import test from 'node:test';

import { simDeviceTimeZone } from './deviceTimeZone.ts';

test('simDeviceTimeZone sends the device IANA zone with a friends league start', () => {
  assert.deepEqual(simDeviceTimeZone(), { time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
});
