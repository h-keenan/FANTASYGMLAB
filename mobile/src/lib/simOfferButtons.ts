/** Which of an offer card's buttons spins and which are blocked: only the tapped one spins, every one is blocked while busy. */
export type SimOfferAction = 'accept' | 'decline';

export type SimOfferButtonState = {
  acceptLoading: boolean;
  declineLoading: boolean;
  acceptDisabled: boolean;
  counterDisabled: boolean;
  declineDisabled: boolean;
};

export function simOfferButtonState(busy: boolean, busyAction: SimOfferAction | null | undefined, canTrade: boolean): SimOfferButtonState {
  // A busy card with no action named is an accept (the older single-flag callers only ever spun Accept).
  const action = busy ? (busyAction ?? 'accept') : null;
  return {
    acceptLoading: action === 'accept',
    declineLoading: action === 'decline',
    acceptDisabled: busy || !canTrade,
    counterDisabled: busy || !canTrade,
    declineDisabled: busy,
  };
}
