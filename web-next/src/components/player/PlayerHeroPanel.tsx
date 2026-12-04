import type { ReactNode } from "react";

import { PlayerAvatar } from "@/components/PlayerAvatar";
import { PositionBadge } from "@/components/PositionBadge";
import { ValueRing } from "@/components/ValueRing";
import { heroInitials } from "@/lib/playerQuickViewPresentation";
import { hasTeamColor, teamColor } from "@/lib/teamColors";
import { resolvePlayerTier } from "@/lib/playerTier";
import type { CSSProperties } from "react";

/**
 * The player page hero, shared by the public SEO page and the in-app profile: a large real headshot (Sleeper CDN,
 * initials when there is none), the name as the page heading, position / team / age chips, then the big numbers: a
 * rating ring and the positional rank (plus overall rank and dynasty value when known). Every number is optional and
 * simply absent when the data is; nothing is invented. Mobile twin: mobile/src/components/PlayerHeroPanel.tsx.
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
  overallRank,
  valueScore,
  valueLabel = "Dynasty value",
  sub,
  kicker,
  headingSuffix,
  wrapRing,
  wrapValue,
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
  overallRank?: number | null;
  valueScore?: number | null;
  valueLabel?: string;
  /** One quiet line under the chips (tier, a fact). */
  sub?: ReactNode;
  kicker?: ReactNode;
  /** Visible second line inside the heading (the public page's "Dynasty value: WR3, #5 overall" so the h1 keeps its keywords). */
  headingSuffix?: ReactNode;
  /** Wraps the rating ring (the in-app profile makes it a tap-for-why trigger). */
  wrapRing?: (ring: ReactNode) => ReactNode;
  /** Wraps the dynasty value block. */
  wrapValue?: (value: ReactNode) => ReactNode;
  /** Extra content inside the glass card, under the numbers (e.g. an injury chip). */
  children?: ReactNode;
}) {
  const Heading = headingLevel === 1 ? "h1" : "h2";
  const pos = (position ?? "").toUpperCase();
  const clamped = rating != null ? Math.max(0, Math.min(99, Math.round(rating))) : null;
  const ringNode = clamped != null ? <ValueRing percent={clamped} tint={tier ? `var(${resolvePlayerTier(tier).colorVar})` : "var(--color-accent)"} display={String(clamped)} ariaLabel={`${clamped} overall rating`} size="xl" /> : null;
  const teamTint = hasTeamColor(team) ? teamColor(team) : null;
  const ring = wrapRing && ringNode ? wrapRing(ringNode) : ringNode;
  const valueBlock =
    valueScore != null ? (
      <>
        <span className="text-title font-extrabold tabular-nums">{Math.round(valueScore).toLocaleString("en-US")}</span>
        <span className="text-caption" style={{ color: "var(--color-text-muted)" }}>
          {valueLabel}
        </span>
      </>
    ) : null;
  return (
    <section
      className={`glass-surface glass-surface--primary pp-hero${teamTint ? " team-hero" : ""}`}
      style={teamTint ? ({ "--tm": teamTint } as CSSProperties) : undefined}
      aria-label={`${name} summary`}
      data-testid="player-hero"
      data-team-glow={teamTint ? team : undefined}
    >
      {/* Team colour is decoration only: a faint edge + corner glow, never text or status (lib/teamColors.ts). */}
      {teamTint ? <span className="team-hero-edge" aria-hidden="true" /> : null}
      <PlayerAvatar playerId={playerId} tier={tier} size={112} name={name} position={position} team={team} fallbackLabel={heroInitials(name)} />
      <div className="pp-hero-id">
        {kicker ? (
          <p className="text-label font-bold uppercase tracking-[0.08em]" style={{ color: "var(--color-accent)" }}>
            {kicker}
          </p>
        ) : null}
        <Heading id={nameId} className="text-headline font-extrabold lg:text-display" style={{ overflowWrap: "anywhere" }}>
          {name}
          {headingSuffix ? (
            <>
              {" "}
              <span className="block text-body-lg font-bold" style={{ color: "var(--color-text-secondary)" }}>
                {headingSuffix}
              </span>
            </>
          ) : null}
        </Heading>
        <div className="pp-hero-chips">
          <PositionBadge position={position} size="md" />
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
      <div className="pp-hero-nums" data-testid="player-hero-numbers">
        {clamped != null ? (
          <div className="flex flex-col items-center gap-1">
            {ring}
            <span className="text-caption font-bold uppercase tracking-[0.08em]" style={{ color: "var(--color-text-muted)" }}>
              Rating
            </span>
          </div>
        ) : null}
        {positionRank ? (
          <div className="pp-hero-nums-rank">
            <span className="text-display font-extrabold tabular-nums" style={{ color: "var(--color-accent)", lineHeight: 1.1 }}>
              {pos || "Pos"}
              {positionRank}
            </span>
            {overallRank ? (
              <span className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>
                #{overallRank} overall
              </span>
            ) : null}
          </div>
        ) : null}
        {valueScore != null ? <div className="pp-hero-nums-extra">{wrapValue ? wrapValue(valueBlock) : valueBlock}</div> : null}
      </div>
      {children ? <div style={{ gridColumn: "1 / -1" }}>{children}</div> : null}
    </section>
  );
}
