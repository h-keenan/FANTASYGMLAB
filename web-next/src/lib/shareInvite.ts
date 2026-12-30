/**
 * The ONE way an invite (a friends league, a sim lobby) is handed to someone: the phone's own share sheet when the browser has
 * one, otherwise the clipboard. Closing the share sheet is not a failure. The caller shows `failed` as "copy it by hand".
 */
export type ShareInviteResult = "shared" | "copied" | "cancelled" | "failed";

export async function shareInvite(text: string): Promise<ShareInviteResult> {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      await navigator.share({ text });
      return "shared";
    }
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch (e) {
    return e instanceof DOMException && e.name === "AbortError" ? "cancelled" : "failed";
  }
}

export const INVITE_COPIED_NOTE = "Link copied. Paste it into a message to invite people.";

/** What to tell the person after a share: a note when the link was only copied (no share sheet here) or could not be shared, else nothing. */
export function inviteShareNote(result: ShareInviteResult, failedText: string): string | null {
  if (result === "copied") return INVITE_COPIED_NOTE;
  return result === "failed" ? failedText : null;
}
