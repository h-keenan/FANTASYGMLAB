import test from 'node:test';
import assert from 'node:assert/strict';

import { AUTH_OFFLINE_MESSAGE, continueWithEmail, normalizeEmail, WRONG_PASSWORD_MESSAGE } from './emailSignIn.ts';

const ok = async () => ({ error: null });
const bad = (message: string) => async () => ({ error: message });

test('emails are trimmed', () => assert.equal(normalizeEmail('  a@b.co \n'), 'a@b.co'));

test('a correct sign-in never tries to sign up', async () => {
  let signUps = 0;
  const out = await continueWithEmail({ confirmNewAccount: () => true, email: ' a@b.co ', password: 'secret1', signIn: async (e) => { assert.equal(e, 'a@b.co'); return { error: null }; }, signUp: async () => { signUps += 1; return { error: null }; } });
  assert.deepEqual(out, { kind: 'signed-in' });
  assert.equal(signUps, 0);
});

test('failed sign-in falls back to creating the account', async () => {
  assert.deepEqual(await continueWithEmail({ confirmNewAccount: () => true, email: 'a@b.co', password: 'secret1', signIn: bad('Invalid login credentials'), signUp: async () => ({ error: null, signedIn: true }) }), { kind: 'signed-in' });
  assert.deepEqual(await continueWithEmail({ confirmNewAccount: () => true, email: 'a@b.co', password: 'secret1', signIn: bad('x'), signUp: async () => ({ error: null, signedIn: false }) }), { kind: 'check-email' });
});

test('an existing account with a wrong password says so', async () => {
  const out = await continueWithEmail({ confirmNewAccount: () => true, email: 'a@b.co', password: 'nope', signIn: bad('Invalid login credentials'), signUp: bad('An account with this email already exists. Try signing in instead.') });
  assert.deepEqual(out, { kind: 'error', message: WRONG_PASSWORD_MESSAGE });
});

test('other sign-up errors pass through', async () => {
  const out = await continueWithEmail({ confirmNewAccount: () => true, email: 'a@b.co', password: '1', signIn: bad('x'), signUp: bad('Password should be at least 6 characters.') });
  assert.deepEqual(out, { kind: 'error', message: 'Password should be at least 6 characters.' });
  void ok;
});

test('offline at sign-in never goes on to create an account and reads in plain words', async () => {
  let signUps = 0;
  const signUp = async () => { signUps += 1; return { error: null, signedIn: true }; };
  const out = await continueWithEmail({ confirmNewAccount: () => true, email: 'a@b.co', password: 'secret1', signIn: async () => ({ error: 'Network request failed' }), signUp });
  assert.deepEqual(out, { kind: 'error', message: AUTH_OFFLINE_MESSAGE });
  assert.equal(signUps, 0);
});

test('without a confirmed age nothing is created: the caller is asked for it, then calls again', async () => {
  let signUps = 0;
  const signUp = async () => { signUps += 1; return { error: null, signedIn: true }; };
  let aged = false;
  const args = { email: 'a@b.co', password: 'secret1', signIn: bad('Invalid login credentials'), signUp, confirmNewAccount: () => aged };
  assert.deepEqual(await continueWithEmail(args), { kind: 'confirm-new-account' });
  assert.equal(signUps, 0);
  aged = true;
  assert.deepEqual(await continueWithEmail(args), { kind: 'signed-in' });
  assert.equal(signUps, 1);
});

test('the age question is skipped when the sign-in works or the device is offline', async () => {
  let asked = 0;
  const ask = () => { asked += 1; return false; };
  await continueWithEmail({ email: 'a@b.co', password: 'p', signIn: ok, signUp: ok, confirmNewAccount: ask });
  await continueWithEmail({ email: 'a@b.co', password: 'p', signIn: bad('Failed to fetch'), signUp: ok, confirmNewAccount: ask });
  assert.equal(asked, 0);
});
