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

/** "Invite 5 friends, get 1 free month of Pro. Up to 3 free months." */
export function referralRewardCopy(r: ReferralRule): string {
  return `Invite ${r.referrals_per_comp_month} friends, get 1 free month of Pro. Up to ${r.max_comp_months} free months.`;
}

/** "2 of 5 friends toward your next free month", or a done line at the cap. */
export function referralProgressCopy(r: ReferralProgress): string {
  if (r.comp_months_granted >= r.max_comp_months || r.referrals_needed_for_next_month <= 0) {
    return `You have earned all ${r.max_comp_months} free months`;
  }
  return `${r.progress_toward_next_month} of ${r.referrals_per_comp_month} friends toward your next free month`;
}
