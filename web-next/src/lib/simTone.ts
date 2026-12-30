/**
 * The one place the Sim picks a tone for a non-injury meaning. Red ("danger") is for injuries and destructive actions only;
 * a shortfall, a reach, a cut that must be made or a player who fell is amber, a hot streak is positive (green), a cold one is the accent.
 * Twin of web-next/src/lib/simTone.ts (byte-identical, scripts/check_lib_twins.mjs).
 */
export type SimTone = "success" | "accent" | "warning" | "danger" | "muted";

/** Anything negative that is not an injury. */
export const SIM_NEGATIVE_TONE: SimTone = "warning";
export const SIM_HOT_TONE: SimTone = "success";
export const SIM_COLD_TONE: SimTone = "accent";
/** An injury or a player ruled out: the only red in the Sim. */
export const SIM_INJURY_TONE: SimTone = "danger";
