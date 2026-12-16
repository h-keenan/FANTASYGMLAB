import type { TradeCardAsset } from "@/components/ui/TradeCompactCard";

/**
 * The illustrative trade on the landing hero. Placeholder players and values, never live data; the card is labelled
 * "Sample" and the footnote says so. Ids are null so the shared avatar slot stays on initials (no photo request).
 */
export const LANDING_SAMPLE = {
  give: { name: "Sample Receiver", position: "WR", age: 26, value: 3100 },
  get: { name: "Sample Runner", position: "RB", age: 23, value: 4000 },
} as const;

export const LANDING_SAMPLE_BALANCE = LANDING_SAMPLE.get.value - LANDING_SAMPLE.give.value;
export const LANDING_SAMPLE_LABEL = "Sample";
export const LANDING_SAMPLE_FOOTNOTE = "Illustrative placeholder players and values, not live data.";

export function landingSampleAsset(side: keyof typeof LANDING_SAMPLE, value: number, valueNode?: TradeCardAsset["valueNode"]): TradeCardAsset {
  const p = LANDING_SAMPLE[side];
  return {
    key: side,
    player: { id: null, name: p.name, position: p.position, age: p.age },
    detail: `${p.position} · Age ${p.age}`,
    value,
    valueNode,
    nonInteractive: "illustrative sample card",
  };
}

/** Event the landing CTAs send once the visitor picked "connect" (after the quiz), so the connect step is counted as viewed. */
export const LANDING_CONNECT_EVENT = "fd:landing-connect";

/** Event the landing header's "Sign in" button sends: opens the (collapsed) connect section with its sign-in form expanded. */
export const LANDING_SIGNIN_EVENT = "fd:landing-signin";
