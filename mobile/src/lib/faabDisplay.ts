import type { WaiverFaabGuidance } from './api';
import { formatMoney, formatMoneyRange } from './money.ts';
import { faabBand } from './computedSurface.ts';

/**
 * Display text for a waiver recommendation's FAAB guidance. Mirrors
 * modules/faab.py's FaabGuidance.as_label(): dollars when the league's
 * remaining budget is known, a percent-of-pool range otherwise, and — in
 * leagues without FAAB (Sleeper rolling / reverse-standings waivers) or when
 * the bid is missing — a claim label with no dollar figure at all.
 */
export function faabDisplayText(
  faab: WaiverFaabGuidance | null | undefined,
  acquisition?: string | null,
): {
  isBid: boolean;
  primary: string;
  secondary: string;
} {
  // A free agent is an instant add: no bid, whatever the league's waiver system is.
  if (acquisition === 'free_agent_now') return { isBid: false, primary: 'No bid', secondary: 'Free agent' };
  if (faab == null || faab.applicable === false) {
    const secondary =
      faab?.waiver_mode === 'rolling'
        ? 'Rolling waivers · no FAAB'
        : faab?.waiver_mode === 'reverse_standings'
          ? 'Reverse-standings waivers · no FAAB'
          : 'No FAAB bid';
    return { isBid: false, primary: 'Waiver claim', secondary };
  }
  const hasDollars = faab.dollars_known && faab.remaining != null;
  const band = faabBand(faab);
  return {
    isBid: true,
    primary: hasDollars ? formatMoneyRange(band.low, band.high) : `${faab.pct_low}–${faab.pct_high}%`,
    secondary: hasDollars && faab.remaining != null ? `of ${formatMoney(faab.remaining)} remaining` : 'of remaining FAAB',
  };
}
