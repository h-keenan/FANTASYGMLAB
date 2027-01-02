import type { CSSProperties, ReactNode } from "react";

import { OvrGauge } from "@/components/OvrGauge";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { SkeletonBlock } from "@/components/Skeleton";
import { ValueRing } from "@/components/ValueRing";
import { TapForWhy, type TapForWhyProps } from "@/components/ui/TapForWhy";
import { TeamHelmet } from "@/components/ui/TeamHelmet";
import { AVATAR_BASE_SIZE } from "@/lib/playerAnatomy";
import { positionColorVar } from "@/lib/playerPresentation";
import { adviceDisplay, quickLabelParts, type QuickSnap } from "@/lib/playerQuickTop";
import { heroInitials } from "@/lib/playerQuickViewPresentation";

/** One of the three numbers under the name. `value` is "—" when the answer has none, so the row keeps its place while data loads. */
export interface QuickTopNumber {
  key: string;
  value: string;
  /** The small line under the figure ("Value · #6", "Wk 10 · soft"). */
  label: string;
  /** Each part of the label on its own line, without the dot (a caption too long for one). */
  stack?: boolean;
  testId?: string;
  /** What a screen reader hears for the tile, e.g. "Next game: vs SEA, Wk 10, soft". */
  spoken: string;
  /** Tapping the figure explains it (the registry copy, plus the chart) */
  why?: Pick<TapForWhyProps, "metric" | "chart" | "extra" | "title" | "testId">;
}

/**
 * The top of the Player Quick View (design A, 2026-12-31): photo, full name (two lines at most), "WR · helmet DET · 24", the injury chip
 * and the rating ring; then the three numbers, ONE advice sentence and the action row (`children`). The tabs follow at once, so at half
 * height on the smallest phone the name, ring, numbers and tab bar are all on screen (the sentence is one faded line there).
 *
 * Every part degrades on its own and keeps its place: no value, no schedule or no rating shows a dash in the same tile, never a
 * shorter row. The ring is the one rating ring (number in the primary text colour); in the Fantasy Sim `ring` is the letter-grade ring.
 */
export function PlayerQuickTop({
  playerId,
  avatarId,
  name,
  nameId,
  contextLabel,
  position,
  team,
  ageText,
  tier,
  nameAccessory,
  belowIdentity,
  ring,
  overallRating,
  ovrChart,
  loadingIdentity = false,
  numbers,
  numbersLoading = false,
  advice,
  adviceLoading = false,
  snap,
  teamLogo = null,
  children,
}: {
  playerId: string;
  /** Photo id when it differs from playerId; null = no photo exists (initials). */
  avatarId?: string | null;
  name: string;
  nameId: string;
  contextLabel?: string | null;
  position?: string | null;
  team?: string | null;
  /** "24" (or a prospect's "Class of 2027 · 6'4"): the age part of the meta line. */
  ageText: string | null;
  tier?: string | null;
  /** On the meta line after the team (the injury chip). It takes the age's place; the age then opens the Overview line. */
  nameAccessory?: ReactNode;
  /** Directly under the identity row (the injury panel). */
  belowIdentity?: ReactNode;
  /** Replaces the rating ring (the Fantasy Sim's grade ring, a prospect's projected ring); null = no ring at all. Undefined = the player score ring. */
  ring?: ReactNode;
  overallRating: number | null;
  /** Shown in the tap-the-ring popover (the model radar). */
  ovrChart?: ReactNode;
  loadingIdentity?: boolean;
  numbers: QuickTopNumber[];
  numbersLoading?: boolean;
  advice: string | null;
  /** The sentence arrives with the detail: one line's room is kept until it does (no jump). */
  adviceLoading?: boolean;
  snap: QuickSnap;
  /** College prospect: the school's logo instead of a helmet. */
  teamLogo?: string | null;
  children?: ReactNode;
}) {
  const posVar = position ? positionColorVar(position) : null;
  const display = adviceDisplay(snap, advice);
  return (
    <div className="pqv-hero-shell" data-testid="pqv-top">
      <div className="pqv-topbar">{contextLabel ? <span className="pqv-source-label">{contextLabel}</span> : null}</div>
      <header className="pqv-ident">
        <span className="pqv-avatar-glow">
          <PlayerAvatar playerId={avatarId === undefined ? playerId : avatarId} tier={tier} size={AVATAR_BASE_SIZE.sheet} name={name} fallbackLabel={heroInitials(name)} eager />
        </span>
        <div className="pqv-ident-copy">
          <h2 id={nameId} className="pqv-name">
            {name}
          </h2>
          <p className="pqv-meta-line" data-testid="pqv-meta-line">
            {position ? (
              <span className="pqv-meta-pos" style={posVar ? ({ color: `var(${posVar})` } as CSSProperties) : undefined}>
                {position}
              </span>
            ) : null}
            {position ? <span className="pqv-meta-dot" aria-hidden="true">·</span> : null}
            <span className="pqv-meta-team">
              {teamLogo ? <img src={teamLogo} alt="" width={16} height={16} style={{ width: 16, height: 16, objectFit: "contain", maxWidth: "none" }} data-testid="pqv-team-logo" /> : <TeamHelmet team={team} size={18} />}
              <span>{team || (loadingIdentity ? "—" : "FA")}</span>
            </span>
            {ageText && !nameAccessory ? <span className="pqv-meta-dot" aria-hidden="true">·</span> : null}
            {ageText && !nameAccessory ? <span className="pqv-meta-age">{ageText}</span> : null}
            {nameAccessory ? <span className="pqv-ident-chip">{nameAccessory}</span> : null}
          </p>
        </div>
        <div className="pqv-ring">
          {ring !== undefined
            ? ring
            : (overallRating != null ? (
              <TapForWhy metric="ovr" variant="chip" spoken={`Player score ${overallRating}`} chart={ovrChart} testId="pqv-ovr-why">
                <OvrGauge rating={overallRating} size="lg" />
              </TapForWhy>
            ) : (
              <ValueRing percent={null} display="—" ariaLabel="Player score, none yet" size="md" />
            ))}
        </div>
      </header>
      {belowIdentity}

      {/* One joined panel, two thin dividers; every figure the same size and weight, one label line each (a long label may break at the dot on the smallest phones). */}
      <div className="pqv-numbers nested-tile" aria-busy={numbersLoading || undefined} data-testid="pqv-numbers" style={{ gridTemplateColumns: `repeat(${Math.max(1, numbers.length)}, minmax(0, 1fr))` }}>
        {numbers.map((n) => {
          const parts = quickLabelParts(n.label);
          const cell = (
            <>
              <span className="pqv-number-value">{n.value}</span>
              <span className="pqv-number-label" data-parts={parts.length} data-stack={n.stack || undefined}>
                {parts.map((part, i) => (
                  <span key={i} className="pqv-number-part">
                    {i > 0 ? <span className="pqv-number-sep" aria-hidden="true">{" · "}</span> : null}
                    {part}
                  </span>
                ))}
              </span>
            </>
          );
          return n.why ? (
            <TapForWhy key={n.key} metric={n.why.metric} variant="tile" className="pqv-number" spoken={n.spoken} chart={n.why.chart} extra={n.why.extra} title={n.why.title} testId={n.why.testId}>
              {cell}
            </TapForWhy>
          ) : (
            <div key={n.key} className="pqv-number" role="group" aria-label={n.spoken} data-testid={n.testId ?? `pqv-number-${n.key}`}>
              {cell}
            </div>
          );
        })}
      </div>

      {display ? (
        <p className="pqv-advice" data-lines={display.lines} data-fade={display.fade || undefined} data-testid="pqv-advice">
          {advice}
        </p>
      ) : adviceLoading ? (
        <div className="pqv-advice-skeleton" aria-hidden="true">
          <SkeletonBlock width="80%" height="0.8rem" />
        </div>
      ) : null}

      {children}
    </div>
  );
}
