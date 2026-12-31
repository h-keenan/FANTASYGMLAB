/** Invite-card copy for the referral reward. One module shared (byte-identical)
 * by web and app so the rule reads the same everywhere. Pure, no imports. */

export interface ReferralRule {
  referrals_per_comp_month: number;
  max_comp_months: number;
}

export interface ReferralProgress extends ReferralRule {
  comp_months_granted: number;
  progress_toward_next_month: number;
  referrals_needed_for_next_month: number;
}

/** What counts, said once for the card and everything else that talks about the invite. */
export const REFERRAL_COUNTS_WHEN = "friends who connect a Sleeper league";

/** The card's count label. */
export const REFERRAL_COUNTED_LABEL = "Friends counted";

/** "Invite 5 friends who connect a Sleeper league, get 1 free month of Pro. Up to 3 free months." */
export function referralRewardCopy(r: ReferralRule): string {
  return `Invite ${r.referrals_per_comp_month} ${REFERRAL_COUNTS_WHEN}, get 1 free month of Pro. Up to ${r.max_comp_months} free months.`;
}

/** "2 of 5 friends toward your next free month", or a done line at the cap. */
export function referralProgressCopy(r: ReferralProgress): string {
  if (r.comp_months_granted >= r.max_comp_months || r.referrals_needed_for_next_month <= 0) {
    return `You have earned all ${r.max_comp_months} free months`;
  }
  return `${r.progress_toward_next_month} of ${r.referrals_per_comp_month} friends toward your next free month`;
}

/** True only when the server sent a real invite: a link and the reward numbers. Anything less hides the block (no "undefined"). */
export function referralHasData(r: unknown): r is ReferralProgress & { link: string; connected_count: number } {
  if (!r || typeof r !== "object") return false;
  const x = r as Record<string, unknown>;
  const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
  return (
    typeof x.link === "string" &&
    x.link.length > 0 &&
    num(x.connected_count) &&
    num(x.comp_months_granted) &&
    num(x.max_comp_months) &&
    num(x.referrals_per_comp_month) &&
    num(x.progress_toward_next_month) &&
    num(x.referrals_needed_for_next_month)
  );
}
