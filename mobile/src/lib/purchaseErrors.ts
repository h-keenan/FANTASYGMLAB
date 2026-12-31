/**
 * What the Paywall says when a store purchase does not complete, in our own plain words instead of the SDK's developer text.
 * Pure (string codes, no react-native) so `node --test` covers it; the codes are RevenueCat's PURCHASES_ERROR_CODE values
 * (react-native-purchases 10.x) and purchaseErrors.test.ts checks them against the installed package.
 *
 * Cancelling is not an error: the person chose to stop, so nothing is said (`isPurchaseCancel`).
 */
export const PURCHASE_ERROR_CODES = {
  cancelled: '1',
  storeProblem: '2',
  notAllowed: '3',
  invalid: '4',
  productNotAvailable: '5',
  alreadyPurchased: '6',
  network: '10',
  pending: '20',
  productRequestTimedOut: '32',
  offline: '35',
} as const;

export const PURCHASE_MESSAGES = {
  pending: 'Waiting for approval. Once it is approved, Pro unlocks on its own.',
  declined: 'Your payment was declined. Check your payment method in your device settings, then try again.',
  notAllowed: 'Purchases are not allowed on this device. Check Screen Time or parental controls in Settings.',
  storeProblem: 'The store had a problem. Try again in a moment.',
  noConnection: 'No connection. Check your internet and try again.',
  alreadyPurchased: 'You already have this plan. Tap Restore purchases.',
  other: 'The purchase did not go through. Try again in a moment.',
} as const;

export function isPurchaseCancel(code: unknown): boolean {
  return String(code) === PURCHASE_ERROR_CODES.cancelled;
}

/** True when the store is holding the purchase for someone to approve (Ask to Buy): not a failure, and it unlocks later by itself. */
export function isPurchasePending(code: unknown): boolean {
  return String(code) === PURCHASE_ERROR_CODES.pending;
}

export function purchaseErrorMessage(code: unknown): string {
  switch (String(code)) {
    case PURCHASE_ERROR_CODES.pending:
      return PURCHASE_MESSAGES.pending;
    case PURCHASE_ERROR_CODES.invalid:
      return PURCHASE_MESSAGES.declined;
    case PURCHASE_ERROR_CODES.notAllowed:
      return PURCHASE_MESSAGES.notAllowed;
    case PURCHASE_ERROR_CODES.storeProblem:
    case PURCHASE_ERROR_CODES.productNotAvailable:
    case PURCHASE_ERROR_CODES.productRequestTimedOut:
      return PURCHASE_MESSAGES.storeProblem;
    case PURCHASE_ERROR_CODES.network:
    case PURCHASE_ERROR_CODES.offline:
      return PURCHASE_MESSAGES.noConnection;
    case PURCHASE_ERROR_CODES.alreadyPurchased:
      return PURCHASE_MESSAGES.alreadyPurchased;
    default:
      return PURCHASE_MESSAGES.other;
  }
}
