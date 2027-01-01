import { api } from "@/lib/api";
import { clearPendingReferralCode, getPendingReferralCode } from "@/lib/attribution";
import { redeemPendingReferral } from "@/lib/referralRedeem";

/** Redeem the invite code waiting in this browser (lib/referralRedeem.ts). Safe to call often; a guest asks nothing. */
export function redeemWaitingReferral(isGuest: boolean): Promise<boolean> {
  return redeemPendingReferral(
    { getCode: getPendingReferralCode, clearCode: clearPendingReferralCode, redeem: (code) => api.redeemReferral(code) },
    { isGuest },
  );
}
