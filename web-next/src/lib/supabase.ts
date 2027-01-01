import type { AuthChangeEvent, AuthClient as AuthClientClass, Session, Subscription } from "@supabase/auth-js";
import type { PostgrestClient } from "@supabase/postgrest-js";

import { OFFLINE_ERROR_MESSAGE, SLOW_REQUEST_MESSAGE } from "./badDayCopy";
import { loadWithRetry } from "./lazyChunk";
import { env } from "./env";
import { withReadTimeout } from "./requestTimeouts";
import { isRetryableSessionLookupError } from "./badDayCopy";
import { parseStoredSession } from "./sessionLookup";
import { baseUrl, storageKey } from "./supabaseKeys";

/**
 * Mirrors mobile/src/lib/supabase.ts, swapping AsyncStorage for localStorage
 * and enabling `detectSessionInUrl` (email-confirmation / password-recovery /
 * OAuth redirect links land in a real browser tab).
 *
 * Built from `@supabase/auth-js` + `@supabase/postgrest-js` directly instead
 * of `createClient()`: this app only uses `supabase.auth.*` and
 * `supabase.from(...)`, so the Realtime/Storage/Functions clients are never
 * bundled (see docs/performance-audit-client-2026-11.md).
 *
 * The GoTrue client itself (~100 KB, the second-largest piece of the shared
 * first-load JS after React) is no longer in that chunk. `supabase.auth` is a
 * facade with the same method surface; `lib/supabaseAuth.ts` is loaded with
 * `import()`:
 *  - immediately, the first time something needs the real client (sign in/out,
 *    a link callback in the URL, no usable stored session, an expired one);
 *  - otherwise when the browser is idle after first paint, so auth state
 *    changes (refresh, other-tab sign-out) are still observed.
 * Until then `getSession()` answers from the session auth-js itself persisted
 * (`sb-<ref>-auth-token`), but only while its access token has comfortably
 * more than the refresh margin left; an expired or near-expiry token always
 * goes through the real client, which refreshes it. After the real client
 * exists every call goes to it. The first API request therefore no longer
 * waits for the auth chunk to download and initialise.
 */

type Auth = InstanceType<typeof AuthClientClass>;

type AuthMethod =
  | "signInAnonymously"
  | "signInWithOAuth"
  | "signInWithPassword"
  | "signOut"
  | "signUp"
  | "linkIdentity"
  | "resetPasswordForEmail"
  | "updateUser";

let authPromise: Promise<Auth> | null = null;
/** Idle-deferred listeners waiting to learn that someone else already started the load. */
const loadWaiters: Array<() => void> = [];

/** Load (once) and return the real auth client. */
export function loadAuth(): Promise<Auth> {
  if (!authPromise) {
    const promise = import("./supabaseAuth").then((m) => m.auth);
    authPromise = promise;
    // A failed chunk load must be retryable, not cached forever.
    promise.catch(() => {
      if (authPromise === promise) authPromise = null;
    });
    loadWaiters.splice(0).forEach((wake) => wake());
  }
  return authPromise;
}

/**
 * Load the real client when the browser is idle after first paint, or as soon as
 * anything else starts the load (so a sign-in's own auth event is never missed).
 */
function loadAuthWhenIdle(): Promise<Auth> {
  if (authPromise || typeof window === "undefined") return loadAuth();
  return new Promise((resolve, reject) => {
    let done = false;
    const go = () => {
      if (done) return;
      done = true;
      loadAuth().then(resolve, reject);
    };
    loadWaiters.push(go);
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number })
      .requestIdleCallback;
    if (ric) ric.call(window, go, { timeout: 4000 });
    else window.setTimeout(go, 2000);
  });
}

/** Seconds of access-token life below which the stored session is not trusted (auth-js refreshes at ~10 s). */
const FAST_PATH_MIN_TTL_SECONDS = 120;
const AUTH_CALLBACK_PARAM = /[#&?](access_token|refresh_token|code|error|error_code|error_description|type)=/;

/** The session auth-js persisted, if it is safe to use without constructing the client. */
export function peekStoredSession(now: number = Date.now()): Session | null {
  if (typeof window === "undefined") return null;
  try {
    // A callback URL (OAuth / email-confirm / recovery) must be parsed by the real client first.
    if (AUTH_CALLBACK_PARAM.test(window.location.hash) || AUTH_CALLBACK_PARAM.test(window.location.search)) return null;
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const stored = JSON.parse(raw) as Partial<Session> | null;
    if (!stored || typeof stored.access_token !== "string" || !stored.access_token || !stored.refresh_token || !stored.user) {
      return null;
    }
    if (typeof stored.expires_at !== "number" || stored.expires_at - now / 1000 < FAST_PATH_MIN_TTL_SECONDS) return null;
    return stored as Session;
  } catch {
    return null;
  }
}

/** The saved sign-in whatever its age (lib/sessionLookup.ts): who the person is while their token cannot be renewed yet. Never a token to send. */
export function readStoredSession(): Session | null {
  try {
    return typeof window === "undefined" ? null : parseStoredSession<Session>(window.localStorage.getItem(storageKey));
  } catch {
    return null;
  }
}

/** Waits before trying to load the auth client again after a failed download (offline, or a release replaced the file). */
const LISTENER_RETRY_MS = [2000, 5000, 15000, 30000];

function lazyMethod<K extends AuthMethod>(name: K): Auth[K] {
  return (async (...args: unknown[]) => {
    const client = await loadAuth();
    return (client[name] as (...a: unknown[]) => unknown)(...args);
  }) as unknown as Auth[K];
}

const auth = {
  async getSession() {
    if (!authPromise) {
      const session = peekStoredSession();
      if (session) return { data: { session }, error: null } as Awaited<ReturnType<Auth["getSession"]>>;
    }
    return (await loadAuth()).getSession();
  },
  onAuthStateChange(callback: (event: AuthChangeEvent, session: Session | null) => void | Promise<void>) {
    let subscription: Subscription | null = null;
    let cancelled = false;
    const listen = (load: Promise<Auth>, attempt: number) => {
      load.then(
        (client) => {
          if (!cancelled) subscription = client.onAuthStateChange(callback).data.subscription;
        },
        () => {
          // Without the client nothing would renew the token or notice a sign-out, so a failed download is tried again.
          if (cancelled) return;
          window.setTimeout(() => {
            if (!cancelled) listen(loadAuth(), attempt + 1);
          }, LISTENER_RETRY_MS[Math.min(attempt, LISTENER_RETRY_MS.length - 1)]);
        },
      );
    };
    listen(loadAuthWhenIdle(), 0);
    const handle: Subscription = {
      id: "lazy",
      callback,
      unsubscribe() {
        cancelled = true;
        subscription?.unsubscribe();
      },
    };
    return { data: { subscription: handle } };
  },
  signInAnonymously: lazyMethod("signInAnonymously"),
  signInWithOAuth: lazyMethod("signInWithOAuth"),
  signInWithPassword: lazyMethod("signInWithPassword"),
  signOut: lazyMethod("signOut"),
  signUp: lazyMethod("signUp"),
  linkIdentity: lazyMethod("linkIdentity"),
  resetPasswordForEmail: lazyMethod("resetPasswordForEmail"),
  updateUser: lazyMethod("updateUser"),
};

const fetchWithSession: typeof fetch = async (input, init) => {
  const { data, error } = await auth.getSession();
  // The sign-in could not be renewed right now: fail like any lost connection, never read as a signed-out visitor.
  if (!data.session && isRetryableSessionLookupError(error)) throw new TypeError("Failed to fetch");
  const headers = new Headers(init?.headers);
  if (!headers.has("apikey")) headers.set("apikey", env.supabaseAnonKey);
  if (!headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${data.session?.access_token ?? env.supabaseAnonKey}`);
  }
  return fetch(input, { ...init, headers });
};

/**
 * The PostgREST client (~110 KB raw) only ever answers `supabase.from(...)` reads and writes, and pages that never call it (the landing
 * page, legal pages, the try-it demos) should not download it. `from` therefore returns a recording of the chained calls
 * (`.select(...).order(...)`), and the real client is loaded with `import()` the first time the chain is awaited, which replays them.
 * Callers see the same thenable builder they had before. A failed download answers like a failed request does (`{ data: null, error }`, never a throw) and
 * is not cached, so the next call asks again.
 */
const loadPostgrest = loadWithRetry(() => import("@supabase/postgrest-js"));
let restPromise: Promise<PostgrestClient> | null = null;

function loadRest(): Promise<PostgrestClient> {
  if (!restPromise) {
    const promise = loadPostgrest().then(
      (m) =>
        new m.PostgrestClient(new URL("rest/v1", baseUrl).href, {
          schema: "public",
          // The one place PostgREST reads get a client timeout (lib/requestTimeouts.ts); writes are never timed out.
          fetch: withReadTimeout(fetchWithSession, { message: SLOW_REQUEST_MESSAGE }),
        }),
    );
    restPromise = promise;
    promise.catch(() => {
      if (restPromise === promise) restPromise = null;
    });
  }
  return restPromise;
}

type RecordedCall = readonly [method: string, args: readonly unknown[]];

function recordChain(calls: readonly RecordedCall[]): unknown {
  return new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === "then") {
          return (onFulfilled?: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) =>
            loadRest()
              .then((rest): unknown => {
                let builder: unknown = rest;
                for (const [method, args] of calls) builder = (builder as Record<string, (...a: unknown[]) => unknown>)[method]!(...args);
                return builder; // a thenable: the promise settles with the request's own result
              }, () => ({ data: null, error: { message: OFFLINE_ERROR_MESSAGE, details: "", hint: "", code: "" }, count: null, status: 0, statusText: "" }))
              .then(onFulfilled, onRejected);
        }
        if (typeof prop === "symbol") return undefined;
        return (...args: unknown[]) => recordChain([...calls, [prop, args]]);
      },
    },
  );
}

export const supabase = {
  auth,
  from: ((table: string) => recordChain([["from", [table]]])) as unknown as PostgrestClient["from"],
};

/**
 * The person's own sign-out, on this device only: signing out of the website must not end the sign-in on the phone. It always
 * works: when the server cannot be reached the auth client keeps the saved sign-in, so it is removed here.
 */
export async function signOutHere(): Promise<void> {
  await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  try {
    window.localStorage.removeItem(storageKey);
  } catch {
    /* storage unavailable: nothing was saved */
  }
}
