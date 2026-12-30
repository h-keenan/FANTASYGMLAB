// The words for College Scouting when something does not go through, the same on the web and the app (identical twin:
// web-next/src/lib and mobile/src/lib).

/** Shown above the list when the person's own followed prospects or grades could not be read (an empty star then means "unknown"). */
export const PROSPECT_OWN_LISTS_DOWN = "Couldn't read your followed prospects and grades. Following and grading are paused.";

/** Shown inside a prospect's sheet in place of the follow button and grade form while the own lists cannot be read. */
export const PROSPECT_SHEET_PAUSED = "Your grades are not readable right now, so grading is paused. Try again from the list.";

/** A "Show more" read that failed. The rows already on screen stay. */
export const PROSPECT_MORE_FAILED = "Couldn't load more prospects.";

/** Why a follow or unfollow was put back. */
export function prospectFollowFailedMessage(reason: string | undefined, wasFollowing: boolean): string {
  if (reason === "premium_required") return "Following prospects is part of Pro.";
  return wasFollowing ? "Could not unfollow this prospect. Try again." : "Could not follow this prospect. Try again.";
}
