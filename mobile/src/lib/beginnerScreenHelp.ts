/**
 * The beginner "?" lines for three screens that must read the same on web and app: My Team, the player quick view
 * (Value / Overall / Tier) and Trade Hub. Copy only, never features. Every sentence comes from the shared
 * BEGINNER_HELP map in experienceCopy.ts; this file only decides which lines show. Byte-identical twin:
 * mobile/src/lib/beginnerScreenHelp.ts.
 */
import type { ExperienceCopy } from "./experienceCopy";

/** My Team page help: empty for advanced accounts (no "?" at all). */
export function myTeamHelpLines(copy: ExperienceCopy): string[] {
  return [copy.help("myTeamIntro"), copy.help("myTeamValueTiers")].filter((line): line is string => Boolean(line));
}

/** Player quick view Value / Overall / Tier help. A line shows only when its figure is on screen. */
export function playerQuickViewHelpLines(
  copy: ExperienceCopy,
  shown: { value: boolean; overall: boolean; tier: boolean },
): string[] {
  return [
    shown.value ? copy.help("playerValue") : null,
    shown.overall ? copy.help("overallRating") : null,
    shown.tier ? copy.help("playerTier") : null,
  ].filter((line): line is string => Boolean(line));
}

/** What Trade Hub shows when an advanced account has no posture sentence yet. */
export const TRADE_HUB_PLAIN_INFO = "Ideas are built around your roster and your team plan.";

/** Trade Hub intro: the server's posture sentence, then the stance help (when a sentence exists) or the idea intro. */
export function tradeHubInfoLines(copy: ExperienceCopy, postureSentence?: string | null): string[] {
  const help = postureSentence ? copy.help("tradeHubPosture") : copy.help("tradeHubIntro");
  const lines = [postureSentence, help].filter((line): line is string => Boolean(line));
  return lines.length > 0 ? lines : [TRADE_HUB_PLAIN_INFO];
}
