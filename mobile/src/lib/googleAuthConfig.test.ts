import { test } from 'node:test';
import assert from 'node:assert/strict';

import { googleAndroidRedirect, googleConfigured, googleIosRedirect, googleIosUrlScheme, pickGoogleClientId } from './googleAuthConfig.ts';

test('iOS redirect is the reversed client id, never the app scheme', () => {
  const id = '123-abc.apps.googleusercontent.com';
  assert.equal(googleIosRedirect(id), 'com.googleusercontent.apps.123-abc:/oauthredirect');
  assert.equal(googleIosUrlScheme(id), 'com.googleusercontent.apps.123-abc');
  assert.equal(googleIosRedirect('not-a-google-id'), null);
  assert.equal(googleIosRedirect('.apps.googleusercontent.com'), null);
});

test('android redirect uses the package name', () => {
  assert.equal(googleAndroidRedirect('com.fantasygmlab.app'), 'com.fantasygmlab.app:/oauthredirect');
});

test('client id falls back to web; unset or malformed hides the button', () => {
  assert.equal(pickGoogleClientId('ios', { web: 'w' }), 'w');
  assert.equal(pickGoogleClientId('ios', { ios: 'i', web: 'w' }), 'i');
  assert.equal(googleConfigured('ios', {}), false);
  assert.equal(googleConfigured('android', { android: 'a' }), true);
  assert.equal(googleConfigured('ios', { ios: 'garbage' }), false);
  assert.equal(googleConfigured('ios', { ios: '1-x.apps.googleusercontent.com' }), true);
});
