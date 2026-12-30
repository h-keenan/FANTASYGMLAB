/**
 * Where "back" goes inside the first-run cards. A first run starts at its second card (the sign-in screen already showed the
 * welcome, and the welcome card is still rendered in the pager so the step order stays the approved one), so the first real card
 * has nothing before it: back there is not a step, and never lands on a second "Welcome". A replay starts at its own first slide.
 */
export function onboardingBackTarget(index: number, firstIndex: number): number | null {
  return index > firstIndex ? index - 1 : null;
}
