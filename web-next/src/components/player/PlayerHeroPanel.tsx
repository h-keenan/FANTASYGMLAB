import type { ReactNode } from "react";

import { PlayerAvatar } from "@/components/PlayerAvatar";
import { PositionBadge } from "@/components/PositionBadge";
import { ValueRing } from "@/components/ValueRing";
import { heroInitials } from "@/lib/playerQuickViewPresentation";
import { teamBlockColor, teamBlockInk } from "@/lib/teamBlockColors";
import { resolvePlayerTier } from "@/lib/playerTier";
import type { CSSProperties } from "react";

/**
 * The player page hero, shared by the public SEO page and the in-app profile: the real headshot (Sleeper CDN, initials
 * when there is none) with its position-coloured ring, the name as the page heading, position+rank / team / age chips,
 * one quiet line (tier, NFL years, overall rank) and the 0-99 overall rating ring. Value, trade gap, workload and peak
 * live in the stat strip under it. Every number is optional and simply absent when the data is; nothing is invented.
 * Mobile twin: mobile/src/components/PlayerHero.tsx.
 */
export function PlayerHeroPanel({
  playerId,
  name,
  nameId,
  headingLevel = 1,
  position,
  team,
  age,
  tier,
  rating,
  positionRank,
  sub,
  kicker,
  headingSuffix,
  wrapRing,
  children,
}: {
  playerId: string | null | undefined;
  name: string;
  nameId?: string;
  headingLevel?: 1 | 2;
  position?: string | null;
  team?: string | null;
  age?: number | null;
  tier?: string | null;
  /** 0-99 overall rating for the ring. */
  rating?: number | null;
  positionRank?: number | null;
  /** One quiet line under the chips (tier, a fact). */
  sub?: ReactNode;
  kicker?: ReactNode;
  /** Visible second line inside the heading (the public page's "Dynasty value: WR3, #5 overall" so the h1 keeps its keywords). */
  headingSuffix?: ReactNode;
  /** Wraps the rating ring (the in-app profile makes it a tap-for-why trigger). */
  wrapRing?: (ring: ReactNode) => ReactNode;
  /** Extra content inside the glass card, under the numbers (e.g. an injury chip). */
  children?: ReactNode;
}) {
  const Heading = headingLevel === 1 ? "h1" : "h2";
  const clamped = rating != null ? Math.max(0, Math.min(99, Math.round(rating))) : null;
  const ringNode = clamped != null ? <ValueRing percent={clamped} tint={tier ? `var(${resolvePlayerTier(tier).colorVar})` : "var(--color-accent)"} display={String(clamped)} ariaLabel={`${clamped} overall rating`} size="lg" /> : null;
  // The photo and name sit on the team colour with computed readable ink (as in the Today lead story); no team: the plain surface.
  const block = teamBlockColor(team);
  const ink = block ? teamBlockInk(block) : null;
  const ring = wrapRing && ringNode ? wrapRing(ringNode) : ringNode;
  return (
    <section
      className={`pp-hero pp-order-1${block ? " pp-hero--team" : ""}`}
      style={block && ink ? ({ background: block, color: ink, "--color-text-primary": ink, "--color-text-secondary": ink, "--color-text-muted": ink, "--color-accent": ink } as CSSProperties) : undefined}
      aria-label={`${name} summary`}
      data-testid="player-hero"
      data-team-block={block ? team : undefined}
    >
      <PlayerAvatar playerId={playerId} tier={tier} size={72} name={name} position={position} team={team} fallbackLabel={heroInitials(name)} />
      <div className="pp-hero-id">
        {kicker ? (
          <p className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>
            {kicker}
          </p>
        ) : null}
        <Heading id={nameId} className="text-headline font-extrabold lg:text-display" style={{ overflowWrap: "anywhere" }}>
          {name}
          {headingSuffix ? (
            <>
              {" "}
              <span className="sr-only">
                {headingSuffix}
              </span>
            </>
          ) : null}
        </Heading>
        <div className="pp-hero-chips">
          <PositionBadge position={position} size="md" rank={positionRank} />
          {team ? (
            <span className="pqv-meta-pill inline-flex items-center gap-1.5">
              {team}
            </span>
          ) : null}
          {age != null ? <span className="pqv-meta-pill">Age {age}</span> : null}
        </div>
        {sub ? (
          <p className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>
            {sub}
          </p>
        ) : null}
      </div>
      {ring ? (
        <div className="pp-hero-nums" data-testid="player-hero-numbers">
          {ring}
        </div>
      ) : null}
      {children ? <div style={{ gridColumn: "1 / -1" }}>{children}</div> : null}
    </section>
  );
}
