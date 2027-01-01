import type { ReactNode } from "react";

import { PlayerAvatar } from "@/components/PlayerAvatar";
import { PositionBadge } from "@/components/PositionBadge";
import { ValueRing } from "@/components/ValueRing";
import { heroInitials } from "@/lib/playerQuickViewPresentation";
import { hasTeamColor, teamColor } from "@/lib/teamColors";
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
  const longestWord = Math.max(1, ...name.replace(/-/g, "- ").split(/\s+/).map((word) => word.length));
  const Heading = headingLevel === 1 ? "h1" : "h2";
  const clamped = rating != null ? Math.max(0, Math.min(99, Math.round(rating))) : null;
  const ringNode = clamped != null ? <ValueRing percent={clamped} tint={tier ? `var(${resolvePlayerTier(tier).colorVar})` : "var(--color-accent)"} display={String(clamped)} ariaLabel={`${clamped} overall rating`} size="lg" /> : null;
  const teamTint = hasTeamColor(team) ? teamColor(team) : null;
  const ring = wrapRing && ringNode ? wrapRing(ringNode) : ringNode;
  return (
    <section
      className={`glass-surface glass-surface--primary pp-hero pp-order-1${teamTint ? " team-hero" : ""}`}
      style={teamTint ? ({ "--tm": teamTint } as CSSProperties) : undefined}
      aria-label={`${name} summary`}
      data-testid="player-hero"
      data-team-glow={teamTint ? team : undefined}
    >
      {/* Team colour is decoration only: a faint edge + corner glow, never text or status (lib/teamColors.ts). */}
      {teamTint ? <span className="team-hero-edge" aria-hidden="true" /> : null}
      <PlayerAvatar playerId={playerId} tier={tier} size={72} name={name} position={position} team={team} fallbackLabel={heroInitials(name)} />
      <div className="pp-hero-id">
        {kicker ? (
          <p className="text-label font-bold  tracking-[0.08em]" style={{ color: "var(--color-accent)" }}>
            {kicker}
          </p>
        ) : null}
        <Heading id={nameId} className="text-headline font-extrabold lg:text-display pp-hero-name" style={{ "--longest-word": longestWord } as CSSProperties}>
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
              {teamTint ? <span className="team-crest" style={{ "--tm": teamTint } as CSSProperties} aria-hidden="true" /> : null}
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
