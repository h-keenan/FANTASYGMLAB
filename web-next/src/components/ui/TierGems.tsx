import { resolvePlayerTier, tierGemCount } from "@/lib/playerTier";

/** Gem pips: the non-colour cue of the tier ramp (filled = the tier's level out of 4). Decorative; the tier name is always printed beside it. */
export function TierGems({ tier, size = 6 }: { tier: string | null | undefined; size?: number }) {
  const identity = resolvePlayerTier(tier);
  const filled = tierGemCount(identity.tierId);
  return (
    <span className="inline-flex items-center gap-0.5 align-middle" aria-hidden="true" data-testid="tier-gems" data-gems={filled} style={{ color: `var(${identity.colorVar})` }}>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} style={{ width: size, height: size, borderRadius: 1, transform: "rotate(45deg)", background: i < filled ? "currentColor" : "transparent", border: "1px solid currentColor", opacity: i < filled ? 1 : 0.4 }} />
      ))}
    </span>
  );
}
