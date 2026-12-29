/**
 * Opening a link that leaves the app (a mail draft, Sleeper, the pricing page). Pure, so `node --test` covers it; the
 * hook in components/useOpenExternal.ts binds it to Linking and the in-app notice.
 *
 * App Review 2.1(a) rule: a tap must never look dead. On a phone with no mail app set up, `Linking.openURL("mailto:...")`
 * rejects, and the old handlers swallowed that. Now the person is told, and for mail they are given the address.
 */
import { SUPPORT_EMAIL } from "./support.ts";

export function externalOpenFailureMessage(url: string): string {
  if (url.startsWith("mailto:")) return `No mail app is set up on this phone. Email us at ${SUPPORT_EMAIL}.`;
  return "We could not open that link. Check your connection and try again.";
}

/** Runs `open(url)`; on any failure reports `externalOpenFailureMessage` through `onFail`. Never throws. Resolves true if it opened. */
export async function openExternalWith(
  open: (url: string) => Promise<unknown>,
  url: string,
  onFail: (message: string) => void,
): Promise<boolean> {
  try {
    await open(url);
    return true;
  } catch {
    onFail(externalOpenFailureMessage(url));
    return false;
  }
}
