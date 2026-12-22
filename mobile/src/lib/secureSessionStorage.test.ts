// Run with: node --experimental-strip-types --test src/lib/secureSessionStorage.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SECURE_CHUNK_CHARS,
  createSecureSessionStorage,
  secureKeyFor,
  splitIntoChunks,
  type AsyncKeyValueStore,
} from './secureSessionStorage.ts';

function memoryStore(initial: Record<string, string> = {}) {
  const data: Record<string, string> = { ...initial };
  const store: AsyncKeyValueStore & { data: Record<string, string>; failWrites: boolean; failReads: boolean } = {
    data,
    failWrites: false,
    failReads: false,
    async getItem(key) {
      if (store.failReads) throw new Error('keychain unavailable');
      return key in data ? data[key] : null;
    },
    async setItem(key, value) {
      if (store.failWrites) throw new Error('keychain write failed');
      data[key] = value;
    },
    async removeItem(key) {
      delete data[key];
    },
  };
  return store;
}

const KEY = 'sb-abcdefgh-auth-token';
const session = JSON.stringify({ access_token: 'a'.repeat(900), refresh_token: 'r'.repeat(40), user: { name: 'Zoë 😀' }, pad: 'x'.repeat(2500) });

test('secureKeyFor keeps only SecureStore-legal characters', () => {
  assert.equal(secureKeyFor('sb:proj/auth token'), 'sb_proj_auth_token');
  assert.equal(secureKeyFor(KEY), KEY);
});

test('splitIntoChunks round-trips and never splits a surrogate pair', () => {
  const text = '😀'.repeat(50);
  for (const size of [3, 5, 7]) {
    const chunks = splitIntoChunks(text, size);
    assert.equal(chunks.join(''), text);
    for (const c of chunks) assert.ok(!/^[\udc00-\udfff]/.test(c) && !/[\ud800-\udbff]$/.test(c));
  }
});

test('a large session is chunked under the 2 KB guidance and round-trips', async () => {
  const secure = memoryStore();
  const legacy = memoryStore();
  const storage = createSecureSessionStorage({ secure, legacy });
  await storage.setItem(KEY, session);
  assert.equal(await storage.getItem(KEY), session);
  for (const [k, v] of Object.entries(secure.data)) {
    if (k.endsWith('.n')) continue;
    assert.ok(Buffer.byteLength(v, 'utf8') <= 2048, `${k} too large`);
  }
  assert.ok(Object.keys(secure.data).filter((k) => /\.c\d+$/.test(k)).length > 1);
  assert.deepEqual(legacy.data, {}); // nothing in plain AsyncStorage
});

test('existing signed-in users are migrated, not logged out', async () => {
  const secure = memoryStore();
  const legacy = memoryStore({ [KEY]: session });
  const storage = createSecureSessionStorage({ secure, legacy });
  assert.equal(await storage.getItem(KEY), session); // still signed in
  assert.deepEqual(legacy.data, {}); // plaintext copy removed after verified copy
  assert.equal(await storage.getItem(KEY), session); // now served from secure storage
  assert.ok(secure.data[`${KEY}.n`]);
});

test('migration keeps the legacy copy when the secure write fails, and retries later', async () => {
  const secure = memoryStore();
  const legacy = memoryStore({ [KEY]: session });
  const storage = createSecureSessionStorage({ secure, legacy });
  secure.failWrites = true;
  assert.equal(await storage.getItem(KEY), session);
  assert.equal(legacy.data[KEY], session);
  secure.failWrites = false;
  assert.equal(await storage.getItem(KEY), session);
  assert.deepEqual(legacy.data, {});
});

test('an unavailable secure store falls back to the legacy copy for reads and writes', async () => {
  const secure = memoryStore();
  const legacy = memoryStore({ [KEY]: 'old' });
  const storage = createSecureSessionStorage({ secure, legacy });
  secure.failReads = true;
  assert.equal(await storage.getItem(KEY), 'old');
  secure.failWrites = true;
  await storage.setItem(KEY, 'new');
  assert.equal(legacy.data[KEY], 'new');
});

test('setItem replaces the session, deletes stale chunks and the legacy copy', async () => {
  const secure = memoryStore();
  const legacy = memoryStore({ [KEY]: 'stale-plaintext' });
  const storage = createSecureSessionStorage({ secure, legacy, chunkChars: 100 });
  await storage.setItem(KEY, 'a'.repeat(450)); // 5 chunks
  assert.deepEqual(legacy.data, {});
  await storage.setItem(KEY, 'b'.repeat(150)); // 2 chunks
  assert.equal(await storage.getItem(KEY), 'b'.repeat(150));
  assert.deepEqual(Object.keys(secure.data).sort(), [`${KEY}.c0`, `${KEY}.c1`, `${KEY}.n`]);
});

test('a torn write (missing chunk) reads as no session, never a partial one', async () => {
  const secure = memoryStore();
  const storage = createSecureSessionStorage({ secure, legacy: memoryStore(), chunkChars: 100 });
  await storage.setItem(KEY, 'z'.repeat(450));
  delete secure.data[`${KEY}.c2`];
  assert.equal(await storage.getItem(KEY), null);
});

test('removeItem signs out everywhere (secure and legacy)', async () => {
  const secure = memoryStore();
  const legacy = memoryStore({ [KEY]: 'x' });
  const storage = createSecureSessionStorage({ secure, legacy, chunkChars: 100 });
  await storage.setItem(KEY, 'y'.repeat(250));
  legacy.data[KEY] = 'leftover';
  await storage.removeItem(KEY);
  assert.deepEqual(secure.data, {});
  assert.deepEqual(legacy.data, {});
  assert.equal(await storage.getItem(KEY), null);
});

test('default chunk size stays within the guidance', () => {
  assert.ok(SECURE_CHUNK_CHARS * 3 <= 2048);
});
