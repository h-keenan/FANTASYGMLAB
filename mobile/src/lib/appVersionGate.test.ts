import test from 'node:test';
import assert from 'node:assert/strict';
import { currentBuildNumber, decideGate, fetchGate, parseBuildNumber } from './appVersionGate.ts';

test('parseBuildNumber: only positive whole numbers', () => {
  assert.equal(parseBuildNumber('75'), 75);
  assert.equal(parseBuildNumber(' 8 '), 8);
  for (const odd of ['', null, undefined, 'abc', '1.0.0', '0', '-2', '7.5', '1234567890123']) assert.equal(parseBuildNumber(odd), null);
});

test('currentBuildNumber: the native build wins, else the configured one for the platform', () => {
  assert.equal(currentBuildNumber({ platform: 'ios', nativeBuild: '74', iosBuildNumber: '10' }), 74);
  assert.equal(currentBuildNumber({ platform: 'ios', iosBuildNumber: '73' }), 73);
  assert.equal(currentBuildNumber({ platform: 'android', androidVersionCode: 14, iosBuildNumber: '73' }), 14);
  assert.equal(currentBuildNumber({ platform: 'ios' }), null);
});

test('decideGate: blocks only a lower build than a usable platform floor', () => {
  const cfg = { min_build: { ios: '75', android: '' }, store_urls: { ios: 'https://s', android: 'https://p' } };
  assert.deepEqual(decideGate(cfg, 'ios', 74), { updateRequired: true, storeUrl: 'https://s' });
  assert.equal(decideGate(cfg, 'ios', 75).updateRequired, false);
  assert.equal(decideGate(cfg, 'ios', 76).updateRequired, false);
  assert.equal(decideGate(cfg, 'android', 1).updateRequired, false);
  assert.equal(decideGate(cfg, 'web', 1).updateRequired, false);
  assert.equal(decideGate(null, 'ios', 1).updateRequired, false);
});

test('an unset or odd floor, or an unknown build, never blocks; the old version field is ignored', () => {
  for (const floor of ['', 'zzz', '1.2.0', '0', '-5', undefined]) {
    assert.equal(decideGate({ min_build: { ios: floor } }, 'ios', 1).updateRequired, false, String(floor));
  }
  assert.equal(decideGate({ min_build: { ios: '75' } }, 'ios', null).updateRequired, false);
  // a server that still sends a marketing-version floor (for old builds) must not block a current build
  assert.equal(decideGate({ min_app_version: { ios: '9.0.0' } } as never, 'ios', 73).updateRequired, false);
});

test('fetchGate fails open on network error, bad status, and garbage floor', async () => {
  const base = { apiBaseUrl: 'https://api.test/', platform: 'ios', currentBuild: 73 };
  assert.equal((await fetchGate({ ...base, fetchFn: async () => { throw new Error('offline'); } })).updateRequired, false);
  assert.equal((await fetchGate({ ...base, fetchFn: async () => ({ ok: false, json: async () => ({}) }) })).updateRequired, false);
  assert.equal((await fetchGate({ ...base, fetchFn: async () => ({ ok: true, json: async () => ({ min_build: { ios: 'zzz' } }) }) })).updateRequired, false);
  const blocked = await fetchGate({ ...base, fetchFn: async (u) => {
    assert.equal(u, 'https://api.test/v1/app-config');
    return { ok: true, json: async () => ({ min_build: { ios: '80' }, store_urls: { ios: 'https://s' } }) };
  } });
  assert.deepEqual(blocked, { updateRequired: true, storeUrl: 'https://s' });
});

test('no server store link: each platform falls back to its own listing; a server link wins', () => {
  const cfg = { min_build: { ios: '99', android: '99' } };
  assert.equal(decideGate(cfg, 'android', 1).storeUrl, 'https://play.google.com/store/apps/details?id=com.fantasygmlab.app');
  assert.equal(decideGate(cfg, 'ios', 1).storeUrl, 'https://apps.apple.com/app/id6812231762');
  assert.equal(decideGate({ ...cfg, store_urls: { ios: 'https://s' } }, 'ios', 1).storeUrl, 'https://s');
});
