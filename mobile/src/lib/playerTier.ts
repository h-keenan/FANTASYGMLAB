/**
 * Canonical player-tier ladder — ported from modules/player_tier_identity.py
 * so mobile shows the same "prestige level" language and colors as the web
 * app (Elite, Contributor, etc.), not a re-invented label set. Presentation
 * mapping only: never changes valuation, ranks, or the underlying score.
 */

export interface PlayerTierIdentity {
  tierId: string;
  semanticLabel: string;
  shortLabel: string;
  abbrLabel: string;
  rankOrder: number;
  color: string;
}

// Colour with meaning (2026-12-04): ONE ice hue ramp, brighter = higher tier; the gem pips (tierGemCount) are the non-colour cue.
// No magenta / orange / lime / red (the old ladder's copper read as red-adjacent). Mirrors web globals.css --color-tier-*.
export const PLAYER_TIER_LADDER: PlayerTierIdentity[] = [
  { tierId: 'generational', semanticLabel: 'Generational', shortLabel: 'GENERATIONAL', abbrLabel: 'GEN', rankOrder: 1, color: '#7FF5C9' },
  { tierId: 'elite', semanticLabel: 'Elite', shortLabel: 'ELITE', abbrLabel: 'ELT', rankOrder: 2, color: '#67D4EE' },
  { tierId: 'impact_starter', semanticLabel: 'Impact Starter', shortLabel: 'IMPACT STARTER', abbrLabel: 'IMPACT', rankOrder: 3, color: '#86B8E6' },
  { tierId: 'starter', semanticLabel: 'Starter', shortLabel: 'STARTER', abbrLabel: 'STR', rankOrder: 4, color: '#A3B6CF' },
  { tierId: 'contributor', semanticLabel: 'Contributor', shortLabel: 'CONTRIBUTOR', abbrLabel: 'CONTRIB', rankOrder: 5, color: '#AAB4C2' },
  { tierId: 'committee_role', semanticLabel: 'Committee / Role', shortLabel: 'COMMITTEE/ROLE', abbrLabel: 'COMMITTEE', rankOrder: 6, color: '#9AA4B4' },
  { tierId: 'depth_developmental', semanticLabel: 'Depth / Developmental', shortLabel: 'DEPTH/DEV', abbrLabel: 'DEPTH', rankOrder: 7, color: '#8793A3' },
];

// Light-mode values: same ice hue ramp, darkened to clear AA on a light card. Keyed by tierId.
const TIER_COLOR_LIGHT: Record<string, string> = {
  generational: '#0C7D6E',
  elite: '#0B6A85',
  impact_starter: '#245D8F',
  starter: '#3F5A78',
  contributor: '#475569',
  committee_role: '#4D5967',
  depth_developmental: '#52525B',
};

const DEFAULT_TIER = PLAYER_TIER_LADDER[6];

const STORED_TIER_TO_ID: Record<string, string> = {
  elite: 'generational',
  star: 'elite',
  'core starter': 'impact_starter',
  core_starter: 'impact_starter',
  starter: 'starter',
  contributor: 'contributor',
  depth: 'committee_role',
  developmental: 'depth_developmental',
  development: 'depth_developmental',
  generational: 'generational',
  'impact starter': 'impact_starter',
  impact_starter: 'impact_starter',
  'committee / role': 'committee_role',
  'committee / role player': 'committee_role',
  committee: 'committee_role',
  'role player': 'committee_role',
  'depth / developmental': 'depth_developmental',
  'elite contributor': 'elite',
};

const ROLE_OPPORTUNITY_LABELS = new Set([
  'committee back',
  'backup with upside',
  'workhorse',
  'elite opportunity',
  'strong opportunity',
  'starter at risk',
  'opportunity unclear',
]);

const TIER_BY_ID = new Map(PLAYER_TIER_LADDER.map((tier) => [tier.tierId, tier]));

function normalize(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase().replace(/_/g, ' ').split(/\s+/).filter(Boolean).join(' ');
}

export type TierGlowIntensity = 'strong' | 'medium' | 'subtle' | null;

// coridian_, 2026-10-19 (queued cosmetic, lowest priority): "an effect
// around the prestige ring ... different for different tiers. Obviously
// lower tiers don't need one." Only the top three tiers glow at all —
// everyone from `starter` down keeps the plain ring unchanged, same as
// today. Same tierId -> intensity mapping as web-next's playerTier.ts.
const GLOW_INTENSITY_BY_TIER: Record<string, TierGlowIntensity> = {
  generational: 'strong',
  elite: 'medium',
  impact_starter: 'subtle',
  starter: null,
  contributor: null,
  committee_role: null,
  depth_developmental: null,
};

const TIER_GEMS: Record<string, number> = { generational: 4, elite: 4, impact_starter: 3, starter: 2, contributor: 1, committee_role: 1, depth_developmental: 0 };

/** Filled gem pips (0-4) for a tier: the non-colour cue of the tier ramp. Twin of web-next/src/lib/playerTier.ts. */
export function tierGemCount(tierId: string): number {
  return TIER_GEMS[tierId] ?? 0;
}

export function tierGlowIntensity(tierId: string): TierGlowIntensity {
  return GLOW_INTENSITY_BY_TIER[tierId] ?? null;
}

/** Plain-text name for a stored tier ("Elite" -> "Generational"), or null when the
 * string is not a tier name. The one place text labels come from on this side;
 * mirrors modules/player_tier_identity.tier_display_label. */
export function tierTextLabel(storedTier: string | null | undefined): string | null {
  const key = normalize(storedTier);
  if (!key || ROLE_OPPORTUNITY_LABELS.has(key)) return null;
  const id = STORED_TIER_TO_ID[key];
  return id ? (TIER_BY_ID.get(id)?.semanticLabel ?? null) : null;
}

export function resolvePlayerTier(storedTier: string | null | undefined, isDark = true): PlayerTierIdentity {
  const key = normalize(storedTier);
  const base =
    !key || ROLE_OPPORTUNITY_LABELS.has(key)
      ? DEFAULT_TIER
      : TIER_BY_ID.get(STORED_TIER_TO_ID[key]) ?? DEFAULT_TIER;
  if (isDark) return base;
  return { ...base, color: TIER_COLOR_LIGHT[base.tierId] ?? base.color };
}

/** Black or white, whichever reads on a solid fill of this color — the
 * tier ladder spans light cyans/grays through dark slate, so a single
 * hardcoded text color washes out on half of them. Used for the
 * high-emphasis solid-fill tier pill (Player Detail hero); the dense-list
 * TierBadge chip stays translucent-on-dark and doesn't need this. */
export function contrastTextColor(hex: string): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.substring(0, 2), 16);
  const g = parseInt(clean.substring(2, 4), 16);
  const b = parseInt(clean.substring(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.55 ? '#0D1117' : '#F2F4F7';
}
