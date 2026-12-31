import { api } from './api';
import { clearPendingReferralCode, getPendingReferralCode } from './referralCapture';
import { redeemPendingReferral } from './referralRedeem';

/** Redeem the invite code waiting on this phone (lib/referralRedeem.ts). Safe to call often; a guest asks nothing. */
export function redeemWaitingReferral(isGuest: boolean): Promise<boolean> {
  return redeemPendingReferral(
    { getCode: getPendingReferralCode, clearCode: clearPendingReferralCode, redeem: (code) => api.redeemReferral(code) },
    { isGuest },
  );
}
