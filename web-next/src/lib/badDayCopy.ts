/**
 * Bad-day copy and classification, one definition for web and app (byte-identical lib twin): what a user reads when the
 * network is gone, a request is slow, the server errors, the session ended or the league is gone. Pure, no imports.
 * Audit: docs/audits/2026-11-bad-day-and-words.md. Wording follows docs/ui-patterns.md "Copy casing and shared copy":
 * sentence case, no em-dashes.
 */

/** A page that is still loading after this long says so (skeleton stays, nothing spins forever). */
export const SLOW_LOAD_AFTER_MS = 8_000;
/** After this long the skeleton offers a retry; the request itself gives up at 30s and shows the shared error state. */
export const SLOW_LOAD_RETRY_AFTER_MS = 15_000;

export const OFFLINE_BANNER_TEXT = "You are offline. Showing what we last loaded.";
export const BACK_ONLINE_TEXT = "Back online";
export const SLOW_LOAD_TEXT = "Still loading. This is taking longer than usual.";
export const SLOW_LOAD_RETRY_LABEL = "Try again";

export const SESSION_EXPIRED_TITLE = "Your session ended";
export const SESSION_EXPIRED_BODY = "Sign in again to pick up where you left off. Your leagues and settings are saved.";
export const SESSION_EXPIRED_ACTION = "Sign in again";

export const LEAGUE_GONE_TITLE = "This league is not available";
export const LEAGUE_GONE_BODY = "It may have been deleted or archived on Sleeper. Choose another league to keep going.";
export const LEAGUE_GONE_ACTION = "Choose another league";

export const SERVER_ERROR_MESSAGE = "Our servers hit a snag. Try again in a moment.";
export const SERVICE_BUSY_MESSAGE = "We are busy right now. Try again in a moment.";
export const OFFLINE_ERROR_MESSAGE = "Could not reach the server. Check your connection and try again.";
export const FORBIDDEN_MESSAGE = "Your account cannot open this. If your plan just changed, refresh the page or sign in again.";
/** A data read (Supabase PostgREST) that got no answer in time: the read failed, nothing was changed. */
export const SLOW_REQUEST_MESSAGE = "This is taking too long. Check your connection and try again.";
/** A billing read (plan list) that got no answer in time. */
export const BILLING_SLOW_MESSAGE = "Billing is taking too long to respond. Try again in a moment.";
/** A billing write (checkout, portal, account deletion) that got no answer in time: it may or may not have gone through. */
export const BILLING_STATUS_UNKNOWN_MESSAGE =
  "We did not hear back in time, so we cannot say whether that went through. Refresh the page to check your plan before trying again.";
export const BAD_RESPONSE_MESSAGE = "We got an unexpected reply from the server. Try again in a moment.";
/** Codes the server attaches to auth failures: only `session_invalid` means the user must sign in again. */
export const AUTH_UNAVAILABLE_CODE = "auth_unavailable";
export const SESSION_INVALID_CODE = "session_invalid";

/**
 * A failed session lookup (supabase getSession error) that says nothing about whether the user is signed in: the token could
 * not be refreshed because the device is offline or the auth service is down. auth-js keeps the stored session in that case,
 * so this must read as "offline, retry", never "session ended" (which signs the user out).
 */
export function isRetryableSessionLookupError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { name?: unknown; status?: unknown; message?: unknown };
  if (e.name === "AuthRetryableFetchError") return true;
  if (typeof e.status === "number" && (e.status === 0 || e.status === 429 || e.status >= 500)) return true;
  return typeof e.message === "string" && /failed to fetch|network request failed|load failed|network error|timed? ?out/i.test(e.message);
}

export type ErrorKind = "session" | "league_gone" | "offline" | "server" | "other";

/** What kind of bad day a user-facing error message describes (messages are all the shared ErrorState receives). */
export function classifyErrorMessage(message: string): ErrorKind {
  const text = message.trim();
  if (/^not signed in\.?$/i.test(text) || /\b(session (has )?expired|invalid (or expired )?token|jwt expired)\b/i.test(text)) return "session";
  if (/^league not found\.?$/i.test(text)) return "league_gone";
  if (/could not reach the server|couldn'?t connect|network request failed|failed to fetch|you are offline/i.test(text)) return "offline";
  if (/^request failed( with status |\s*\()\s*5\d\d/i.test(text) || /^our servers hit a snag/i.test(text)) return "server";
  return "other";
}

/** A saved Yahoo or private ESPN league whose login is missing, expired or refused. The server answers with the platform's own message. */
export type LoginNeededPlatform = "yahoo" | "espn";

export const LOGIN_NEEDED_COPY: Record<LoginNeededPlatform, { title: string; body: string; action: string }> = {
  yahoo: {
    title: "Reconnect Yahoo",
    body: "This league stops loading until you connect Yahoo again. Your saved leagues are still here.",
    action: "Reconnect Yahoo",
  },
  espn: {
    title: "Sign in to ESPN",
    body: "This league is private. It stops loading until you sign in to ESPN again. Your saved leagues are still here.",
    action: "Sign in to ESPN",
  },
};

/** Which platform's login a server message asks for (reconnect_needed, private_league, espn_login_rejected), or null for any other message. */
export function loginNeededFor(message: string): LoginNeededPlatform | null {
  const text = message.trim();
  if (/^your yahoo connection expired\b/i.test(text) || /^connect your yahoo account first\b/i.test(text)) return "yahoo";
  if (/^this espn league is private\b/i.test(text) || /^espn didn'?t accept your saved login\b/i.test(text)) return "espn";
  return null;
}

/**
 * A message for a failed response. A server-written `detail` is kept; the generic fallback a client builds ("Request
 * failed with status 502.") is replaced, since a bare status code tells a user nothing.
 */
export function friendlyStatusMessage(status: number, detail: string): string {
  const text = detail.trim();
  const generic = !text || /^request failed( with status |\s*\()\s*\d{3}/i.test(text) || /^request failed\.?$/i.test(text);
  // Whatever the server wrote for a 401, the client's one message routes to the shared "session ended" state.
  if (status === 401) return "Not signed in.";
  if (!generic) return text;
  if (status === 403) return FORBIDDEN_MESSAGE;
  if (status === 429 || status === 503) return SERVICE_BUSY_MESSAGE;
  if (status >= 500) return SERVER_ERROR_MESSAGE;
  // 4xx keeps the client's generic fallback: callers (Sim mutations) detect it to substitute their own sentence.
  return text || `Request failed with status ${status}.`;
}

/** "As of 3:42 PM" today, "As of Mon 3:42 PM" within a week, otherwise "As of Nov 9". `now` is injectable for tests. */
export function asOfLabel(updatedAtMs: number, now: number = Date.now()): string {
  if (!Number.isFinite(updatedAtMs) || updatedAtMs <= 0) return "";
  const then = new Date(updatedAtMs);
  const today = new Date(now);
  const time = then.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  if (then.toDateString() === today.toDateString()) return `As of ${time}`;
  if (now - updatedAtMs < 7 * 24 * 60 * 60 * 1000) return `As of ${then.toLocaleDateString("en-US", { weekday: "short" })} ${time}`;
  return `As of ${then.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
}

/** The one stale-content note: shown only when the data on screen is older than `staleAfterMs` or the device is offline. */
export function staleNote(updatedAtMs: number, opts: { offline?: boolean; now?: number; staleAfterMs?: number } = {}): string {
  const now = opts.now ?? Date.now();
  const stale = now - updatedAtMs > (opts.staleAfterMs ?? 10 * 60 * 1000);
  if (!opts.offline && !stale) return "";
  return asOfLabel(updatedAtMs, now);
}

/** The full-screen "cannot reach the server" state (web and app). Plain wording, no blame, no promised time. */
export const UNREACHABLE_TITLE = "Can't reach FantasyDesk";
export const UNREACHABLE_BODY = "We could not connect to our servers. It may be your connection, or we may be doing maintenance. Your data is safe.";
export const UNREACHABLE_RETRY_LABEL = "Try again";
export const UNREACHABLE_STILL_DOWN = "Still cannot connect. We will keep trying.";
export const UNREACHABLE_AUTO_NOTE = "This checks again on its own every 30 seconds.";
/** The slim offline banner's retry action. */
export const OFFLINE_BANNER_RETRY_LABEL = "Try again";
/** What the banner says while it checks, and when the check got no answer. */
export const OFFLINE_BANNER_CHECKING = "Trying again…";
export const OFFLINE_BANNER_STILL_OFFLINE = "Still offline. We will keep trying.";
