/**
 * Storage adapter for the Supabase session (access + refresh token): Keychain / Android Keystore via expo-secure-store
 * instead of plain AsyncStorage, which keeps tokens in an unencrypted file that lands in device backups.
 *
 * expo-secure-store values are meant to stay under ~2 KB on iOS, and a Supabase session JSON is usually larger, so the value is
 * split into small chunks (`<key>.c0`, `<key>.c1`, ...) with a count marker (`<key>.n`) written last. A torn write (no marker, or
 * a missing chunk) reads as "no secure value", never as a half session.
 *
 * Existing signed-in users are not logged out: when nothing is in secure storage the old AsyncStorage copy is read, copied
 * into secure storage, verified by reading it back, and only then deleted from AsyncStorage. If secure storage is unavailable
 * (locked keychain, keystore error) the adapter falls back to AsyncStorage rather than dropping the session.
 *
 * RN-free on purpose (stores are injected) so it runs under the repo's plain `node --test`; supabase.ts wires the real stores.
 */

export interface AsyncKeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

/** Worst case 3 UTF-8 bytes per UTF-16 unit => 2040 bytes, under the ~2 KB guidance. */
export const SECURE_CHUNK_CHARS = 680;

/** SecureStore keys may only contain letters, digits, ".", "-" and "_". */
export function secureKeyFor(key: string): string {
  return key.replace(/[^A-Za-z0-9._-]/g, '_');
}

export function splitIntoChunks(value: string, size: number = SECURE_CHUNK_CHARS): string[] {
  const chunks: string[] = [];
  let start = 0;
  while (start < value.length) {
    let end = Math.min(start + size, value.length);
    // Never cut a surrogate pair in half.
    if (end < value.length) {
      const code = value.charCodeAt(end - 1);
      if (code >= 0xd800 && code <= 0xdbff) end -= 1;
    }
    chunks.push(value.slice(start, end));
    start = end;
  }
  return chunks;
}

export function createSecureSessionStorage(options: {
  secure: AsyncKeyValueStore;
  legacy: AsyncKeyValueStore;
  chunkChars?: number;
}): AsyncKeyValueStore {
  const { secure, legacy } = options;
  const chunkChars = options.chunkChars ?? SECURE_CHUNK_CHARS;
  const countKey = (key: string) => `${secureKeyFor(key)}.n`;
  const chunkKey = (key: string, i: number) => `${secureKeyFor(key)}.c${i}`;

  async function readCount(key: string): Promise<number> {
    const raw = await secure.getItem(countKey(key));
    const n = raw === null ? 0 : Number.parseInt(raw, 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  /** The secure value, or null when absent or incomplete. Throws only if the secure store itself errors. */
  async function readSecure(key: string): Promise<string | null> {
    const n = await readCount(key);
    if (n === 0) return null;
    let out = '';
    for (let i = 0; i < n; i += 1) {
      const part = await secure.getItem(chunkKey(key, i));
      if (part === null) return null;
      out += part;
    }
    return out;
  }

  async function writeSecure(key: string, value: string): Promise<void> {
    const previous = await readCount(key).catch(() => 0);
    const chunks = splitIntoChunks(value, chunkChars);
    for (let i = 0; i < chunks.length; i += 1) await secure.setItem(chunkKey(key, i), chunks[i]);
    await secure.setItem(countKey(key), String(chunks.length)); // marker last: the write is only "visible" once complete
    for (let i = chunks.length; i < previous; i += 1) await secure.removeItem(chunkKey(key, i)).catch(() => {});
  }

  async function removeSecure(key: string): Promise<void> {
    const n = await readCount(key);
    await secure.removeItem(countKey(key));
    for (let i = 0; i < n; i += 1) await secure.removeItem(chunkKey(key, i)).catch(() => {});
  }

  return {
    async getItem(key) {
      let secureValue: string | null = null;
      try {
        secureValue = await readSecure(key);
      } catch {
        secureValue = null; // secure store unavailable: fall through to the legacy copy
      }
      if (secureValue !== null) return secureValue;

      const legacyValue = await legacy.getItem(key);
      if (legacyValue === null) return null;
      // One-time migration: copy, verify by reading back, then delete the plaintext copy.
      try {
        await writeSecure(key, legacyValue);
        if ((await readSecure(key)) === legacyValue) await legacy.removeItem(key);
      } catch {
        // Keep the legacy copy; the user stays signed in and migration is retried on the next read.
      }
      return legacyValue;
    },

    async setItem(key, value) {
      try {
        await writeSecure(key, value);
      } catch {
        await legacy.setItem(key, value); // never lose the session because the keychain hiccuped
        return;
      }
      await legacy.removeItem(key).catch(() => {});
    },

    async removeItem(key) {
      await removeSecure(key).catch(() => {});
      await legacy.removeItem(key);
    },
  };
}
