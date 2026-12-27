/**
 * Keeping the Desk's layout and last read on the device and in step with the account. Pure over a tiny key-value store and two
 * functions, so it runs under node --test; the hook (lib/useDesk.ts) hands it AsyncStorage and the API.
 *
 * The device copy is always written first, so the Desk works offline and with a server that has never heard of `desk_layout`
 * (the CURRENT production server ignores the field: the layout then simply lives on this device). The newest `updated_at` wins
 * between device and account; a change made offline uploads on the next visit.
 */
import { defaultDeskLayout, needsUpload, newerLayout, normalizeDeskLayout, type DeskLayout } from './deskSections.ts';

export interface DeskKeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export const DESK_LAYOUT_KEY = 'fd.desk.layout.v1';
export const DESK_GLANCE_KEY = 'fd.desk.glance.v1';

async function readJson<T>(store: DeskKeyValueStore, key: string): Promise<T | null> {
  try {
    const raw = await store.get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

async function writeJson(store: DeskKeyValueStore, key: string, value: unknown): Promise<void> {
  try {
    await store.set(key, JSON.stringify(value));
  } catch {
    /* storage unavailable: the Desk is simply not remembered on this device */
  }
}

export async function readLocalLayout(store: DeskKeyValueStore): Promise<DeskLayout | null> {
  const raw = await readJson<DeskLayout>(store, DESK_LAYOUT_KEY);
  return raw ? normalizeDeskLayout(raw) : null;
}

export async function readCachedGlance<T>(store: DeskKeyValueStore): Promise<T | null> {
  const cached = await readJson<{ glance: T }>(store, DESK_GLANCE_KEY);
  return cached?.glance ?? null;
}

export async function cacheGlance(store: DeskKeyValueStore, glance: unknown, now: number): Promise<void> {
  await writeJson(store, DESK_GLANCE_KEY, { glance, at: now });
}

/**
 * The layout to show once the account has answered. `remote` is what /v1/preferences returned for `desk_layout`: a layout, null
 * (never saved) or undefined (an older server). The winner is kept on the device, and a device copy newer than the account's is
 * uploaded (a failed upload is fine: it is tried again next time).
 */
export async function reconcileLayout(opts: {
  store: DeskKeyValueStore;
  remote: unknown;
  upload: (layout: DeskLayout) => Promise<unknown>;
}): Promise<DeskLayout> {
  const local = await readLocalLayout(opts.store);
  const remote = opts.remote ? normalizeDeskLayout(opts.remote) : null;
  const winner = newerLayout(local, remote);
  await writeJson(opts.store, DESK_LAYOUT_KEY, winner);
  if (needsUpload(local, remote)) await opts.upload(local as DeskLayout).catch(() => {});
  return winner;
}

/** A change from Edit (or a reset): kept on the device at once, then saved to the account. Never throws; offline just means "later". */
export async function saveLayoutChange(opts: {
  store: DeskKeyValueStore;
  next: DeskLayout | 'reset';
  now: number;
  upload: (layout: DeskLayout | { reset: true }) => Promise<unknown>;
}): Promise<DeskLayout> {
  const value: DeskLayout = opts.next === 'reset' ? { ...defaultDeskLayout(), updated_at: opts.now } : { ...normalizeDeskLayout(opts.next), updated_at: opts.next.updated_at ?? opts.now };
  await writeJson(opts.store, DESK_LAYOUT_KEY, value);
  await opts.upload(opts.next === 'reset' ? { reset: true } : value).catch(() => {});
  return value;
}
