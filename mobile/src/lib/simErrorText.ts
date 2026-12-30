import { isTransportError } from "./transportError.ts";

/**
 * Plain words for a failed Fantasy Sim request (app and web, byte-identical twin). A dropped connection, timeout or abort says
 * "Couldn't connect"; an error the server (or the API client) wrote for the person is shown as written; anything else, such as a
 * raw "Network request failed" or a programming error, becomes the caller's own sentence. Never shows an exception string.
 */
export const SIM_OFFLINE_TEXT = "Couldn't connect. Check your connection and try again.";
export const SIM_GENERIC_ERROR_TEXT = "Something went wrong. Try again.";

export function simErrorText(error: unknown, fallback: string = SIM_GENERIC_ERROR_TEXT): string {
  if (isTransportError(error)) return SIM_OFFLINE_TEXT;
  const e = (typeof error === "object" && error !== null ? error : {}) as { status?: unknown; message?: unknown };
  // Only an API error (it carries a status) has a message written for people.
  if (typeof e.status === "number" && typeof e.message === "string" && e.message && !/^Request failed/.test(e.message)) return e.message;
  return fallback;
}
