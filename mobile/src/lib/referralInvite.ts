import { Platform, Share } from 'react-native';

import { api } from './api';
import { referralHasData } from './referralCopy';
import { referralShareContent } from './referralShare';

/**
 * Opens the phone's share sheet with the person's own FantasyDesk invite link (the same link and message as the Account page's
 * Invite friends card). Returns false when there is no link to share (not loaded, or the server sent none), so the caller can say so.
 */
export async function shareReferralInvite(): Promise<boolean> {
  const referral = await api.getMyReferralCode();
  if (!referralHasData(referral) || !referral.link) return false;
  try {
    await Share.share(referralShareContent(referral.link, Platform.OS));
  } catch {
    // Dismissed or sharing unavailable: nothing to recover.
  }
  return true;
}
