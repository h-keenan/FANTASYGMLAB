import { Fragment, type CSSProperties, type ReactNode } from "react";

import type { UsageTrend } from "@/lib/api";
import { OvrGauge } from "@/components/OvrGauge";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { PlayerBadge, SymbolKeyTap } from "@/components/ui/PlayerBadge";
import { ToneBadge } from "@/components/ToneBadge";
import { PositionBadge } from "@/components/PositionBadge";
import { formatScore } from "@/lib/leagueRankingsPresentation";
import { HERO_PHOTO_SIZE, HERO_TILE_CAPTIONS, heroRankLine } from "@/lib/playerHeroView";
import { PlayerName } from "@/components/PlayerName";
import { teamBlockColor, teamBlockInk } from "@/lib/teamBlockColors";
import { byePillText } from "@/lib/playerAvailabilityPresentation";
import { resolvePlayerTier } from "@/lib/playerTier";
import { heroInitials, sentenceCase, usageConfidenceBars, usageTrendSummary, usageTrendTone } from "@/lib/playerQuickViewPresentation";
import { SkeletonBlock } from "@/components/Skeleton";
import { TapForWhy } from "@/components/ui/TapForWhy";

type ArchetypeStyle = CSSProperties & { "--archetype-color"?: string };

/**
 * The player header shared by Player Quick View and the full Player
 * Profile page. Owner concept, 2026-10-21 ("closer to what I want"):
 * context label top-left level with a round X, a larger name, team and age
 * in a bordered pill beside the position badge, three equal stat tiles
 * (player score ring, value, usage trend with its confidence inside), and
 * the archetype as a rounded pill under a softly glowing headshot.
 *
 * Every value degrades on its own: no rating, no value or no usage read
 * shows a dash in that tile instead of dropping the tile, so the row never
 * reflows; a long name wraps to two lines instead of truncating.
 */
export function PlayerHeroHeader({
  playerId,
  avatarId,
  name,
  nameId,
  headingLevel = 2,
  contextLabel,
  position,
  team,
  age,
  tier,
  score,
  overallRating,
  overallRank,
  positionRank,
  usageTrend,
  simTiles = null,
  usageLoading = false,
  usageLocked = false,
  depthChartNote,
  valueNote,
  valueLabel,
  loadingIdentity = false,
  byeWeek = null,
  onByeThisWeek = false,
  unavailable = false,
  nameAccessory,
  rookie = null,
  valueChart = null,
  ovrChart = null,
  gradeTile = null,
  metaLine = null,
  teamLogo = null,
}: {
  /** College prospect: replaces "Age N" in the meta pill with his class / size line (the one place his header differs). */
  metaLine?: string | null;
  /** College prospect: the school's logo beside the school name. */
  teamLogo?: string | null;
  /** Shown in the tap-the-Value popover (for example the value history chart). */
  valueChart?: ReactNode;
  /** Shown in the tap-the-Player-score popover (for example the model radar). */
  ovrChart?: ReactNode;
  /** Fantasy Sim: a letter-grade tile that REPLACES the Player score ring (no numeric rating in the sim). */
  gradeTile?: ReactNode;
  /** ROOKIE badge from rookieBadge(bio); null for everyone else. */
  rookie?: { label: string; detail: string | null } | null;
  /** Team bye week (null when unknown / free agent). */
  byeWeek?: number | null;
  /** True when the current NFL week is that bye. */
  onByeThisWeek?: boolean;
  /** Player is out/IR/doubtful: the bye then stays secondary (pill only). */
  unavailable?: boolean;
  /** Beside the name (the injury chip). */
  nameAccessory?: ReactNode;
  /** Why the Value tile is empty (server-provided), e.g. "No market value yet". */
  valueNote?: string | null;
  /** Overrides the "Value" caption (and explainer) when the number is not the real market value: Fantasy Sim passes "Trade value". */
  valueLabel?: string | null;
  /** True while server-resolved identity may still fill team/value. */
  loadingIdentity?: boolean;
  playerId: string;
  /** Photo id when it differs from playerId; null = no photo exists (initials). */
  avatarId?: string | null;
  name: string;
  nameId: string;
  headingLevel?: 1 | 2;
  contextLabel?: string | null;
  position?: string | null;
  team?: string | null;
  age?: number | null;
  tier?: string | null;
  score?: number | null;
  overallRating: number | null;
  overallRank?: number | null;
  positionRank?: number | null;
  usageTrend: UsageTrend | null;
  /** Fantasy Sim: replaces the Value and Usage tiles (the sim shows neither the model's value nor a real usage feed). */
  simTiles?: { label: string; value: string; note: string }[] | null;
  /** True while the quick-view detail (which carries the usage read) is
   * still loading, so the tile shows a placeholder, not "no trend". */
  usageLoading?: boolean;
  /** Free: the server withheld the usage read (Pro); the empty tile says so instead of "No clear trend". */
  usageLocked?: boolean;
  depthChartNote?: string | null;
}) {
  const Heading = headingLevel === 1 ? "h1" : "h2";
  // One-line stand-in for the tiles at peek: "Score 64 · Value 60 · ▼ 22%". Sim shows its own tiles' values only.
  const summaryBits = simTiles && simTiles.length > 0
    ? [...(gradeTile ? [] : overallRating != null ? [`Score ${overallRating}`] : []), ...simTiles.map((t) => `${t.label} ${t.value}`)]
    : [
        overallRating != null ? `Score ${overallRating}` : null,
        score != null ? `${valueLabel ?? "Value"} ${formatScore(score)}` : null,
        usageTrend ? usageTrendSummary(usageTrend) : null,
      ].filter((b): b is string => b != null);
  // Each figure stays whole ("▲ 8% last 4 gm" never splits); the line wraps between figures.
  const compactSummary = summaryBits.length > 0 ? summaryBits.map((bit, i) => <Fragment key={bit}>{i > 0 ? " · " : ""}<span className="whitespace-nowrap">{bit}</span></Fragment>) : null;
  const tierIdentity = tier ? resolvePlayerTier(tier) : null;
  const rankLine = heroRankLine({ position, overallRank, positionRank });
  // The photo sits on the player's team colour (as in the Today lead story); unknown team: the plain surface.
  const block = teamBlockColor(team);
  const ink = block ? teamBlockInk(block) : null;
  const topStyle = block && ink ? ({ background: block, color: ink, "--color-text-primary": ink, "--color-text-secondary": ink, "--color-text-muted": ink } as CSSProperties) : undefined;

  return (
    <div className="pqv-hero-shell">
      <div className="pqv-topbar">
        {contextLabel ? <span className="pqv-source-label">{contextLabel}</span> : null}
      </div>
      <header className="pqv-hero">
        <div className={`pqv-hero-top${block ? " pqv-hero-top--team" : ""}`} style={topStyle} data-testid={block ? "pqv-team-block" : undefined}>
        <div className="pqv-hero-avatar-col">
          <span className="pqv-avatar-glow">
            <PlayerAvatar playerId={avatarId === undefined ? playerId : avatarId} tier={tier} size={HERO_PHOTO_SIZE} fallbackLabel={heroInitials(name)} eager />
          </span>
          {tier ? (
            <span
              className="pqv-archetype-pill pqv-peek-fold"
              style={{ "--archetype-color": tierIdentity ? `var(${tierIdentity.colorVar})` : undefined } as ArchetypeStyle}
            >
              <PersonGlyph />
              {tier}
            </span>
          ) : null}
        </div>

        <div className="pqv-hero-copy">
          {nameAccessory ? (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Heading id={nameId} className="pqv-name" title={name}>
                <PlayerName name={name} short />
              </Heading>
              {nameAccessory}
            </div>
          ) : (
            <Heading id={nameId} className="pqv-name" title={name}>
              <PlayerName name={name} short />
            </Heading>
          )}
          <div className="pqv-meta">
            {position ? (
              <SymbolKeyTap id="position" label="Position">
                <PositionBadge position={position} />
              </SymbolKeyTap>
            ) : null}
            <span className="pqv-meta-pill">
              {teamLogo ? <img src={teamLogo} alt="" width={16} height={16} style={{ width: 16, height: 16, objectFit: "contain", maxWidth: "none" }} data-testid="pqv-team-logo" /> : null}
              <span>{team || (loadingIdentity ? "—" : "FA")}</span>
              <span aria-hidden="true">•</span>
              <span>{metaLine ?? `Age ${age ?? (loadingIdentity ? "—" : "N/A")}`}</span>
              {byeWeek != null ? (
                <>
                  <span aria-hidden="true">•</span>
                  <span data-testid="pqv-bye-pill">{byePillText(byeWeek, onByeThisWeek, unavailable)}</span>
                </>
              ) : null}
            </span>
            {rookie ? (
              <span data-testid="pqv-rookie-badge" title={rookie.detail ?? undefined}><PlayerBadge kind="rookie" detail={rookie.detail} /></span>
            ) : null}
            {byeWeek != null && onByeThisWeek && !unavailable ? (
              <SymbolKeyTap id="bye" label="On bye">
                <ToneBadge label="On bye this week" color="var(--color-text-muted)" />
              </SymbolKeyTap>
            ) : null}
          </div>
          {/* Peek (phone sheet at half height): the three stat tiles collapse to this one dense line; the tiles come back at full. */}
          {compactSummary ? <p className="pqv-peek-summary" data-testid="pqv-peek-summary">{compactSummary}</p> : null}
          {rookie?.detail ? (
            <p className="pqv-rookie-line pqv-peek-fold" data-testid="pqv-rookie-line">
              Rookie · {rookie.detail}
            </p>
          ) : null}
        </div>

        </div>
        <div className="pqv-peek-fold pqv-fold--tiles"><div className="pqv-stat-tiles">
          {gradeTile ? (
            gradeTile
          ) : overallRating != null ? (
            <TapForWhy metric="ovr" variant="tile" className="pqv-stat-tile" spoken={`Player score ${overallRating}`} chart={ovrChart}>
              <OvrGauge rating={overallRating} size="lg" />
              <span className="pqv-stat-tile-caption">{HERO_TILE_CAPTIONS.score}</span>
            </TapForWhy>
          ) : (
            <div className="pqv-stat-tile">
              <span className="pqv-stat-tile-value pqv-stat-tile-value--empty">—</span>
              <span className="pqv-stat-tile-caption">{HERO_TILE_CAPTIONS.score}</span>
            </div>
          )}
          {simTiles && simTiles.length > 0 ? (
            simTiles.map((t) => (
              <div key={t.label} className="pqv-stat-tile" data-testid="pqv-sim-tile">
                <span className="pqv-stat-tile-value">{t.value}</span>
                <span className="pqv-stat-tile-caption">{t.label}</span>
                <span className="pqv-stat-tile-note">{t.note}</span>
              </div>
            ))
          ) : (
            <>
          {score != null ? (
            <TapForWhy metric={valueLabel ? "trade_value" : "value"} variant="tile" className="pqv-stat-tile" spoken={`${valueLabel ?? "Value"} ${formatScore(score)}`} chart={valueChart}>
              <span className="pqv-stat-tile-value">{formatScore(score)}</span>
              <span className="pqv-stat-tile-caption">{valueLabel ?? "Value"}</span>
            </TapForWhy>
          ) : (
            loadingIdentity ? (
              <div className="pqv-stat-tile">
                <span className="pqv-stat-tile-value pqv-stat-tile-value--empty">—</span>
                <span className="pqv-stat-tile-caption">{valueLabel ?? "Value"}</span>
              </div>
            ) : (
              <TapForWhy
                metric={valueLabel ? "trade_value" : "value"}
                variant="tile"
                className="pqv-stat-tile"
                spoken="Value, none yet"
                title="Why there is no value"
                extra={[valueNote || "No market value yet", "A player gets a value once the market prices him. Until then the tile stays empty rather than showing a made-up number."]}
                testId="pqv-value-empty"
              >
                <span className="pqv-stat-tile-value pqv-stat-tile-value--empty">—</span>
                <span className="pqv-stat-tile-caption">{valueLabel ?? "Value"}</span>
                <span className="pqv-stat-tile-note">{valueNote || "No market value yet"}</span>
              </TapForWhy>
            )
          )}
          <UsageTile trend={usageTrend} loading={usageLoading} locked={usageLocked} />
            </>
          )}
        </div></div>

        {rankLine || depthChartNote ? (
          <div className="pqv-hero-footnote pqv-peek-fold">
            {rankLine ? <p className="pqv-rank-line">{rankLine}</p> : null}
            {/* coridian_, 2026-10-19: a depth-chart move is a leading
                indicator games-played/injury signals can't catch. */}
            {depthChartNote ? <p className="pqv-tier-mismatch-note">{depthChartNote}</p> : null}
          </div>
        ) : null}
      </header>
    </div>
  );
}

function UsageTile({ trend, loading, locked }: { trend: UsageTrend | null; loading: boolean; locked: boolean }) {
  if (!trend) {
    return (
      <div className="pqv-stat-tile" aria-busy={loading || undefined}>
        {loading ? (
          <SkeletonBlock width="45%" height="0.7rem" />
        ) : (
          <span className="pqv-stat-tile-value pqv-stat-tile-value--empty">—</span>
        )}
        <span className="pqv-stat-tile-caption">{HERO_TILE_CAPTIONS.usage}</span>
        {loading ? null : <span className="pqv-stat-tile-note">{locked ? "Pro" : "No clear trend"}</span>}
      </div>
    );
  }
  // Same tone everywhere the trend reads: green rising, red for a
  // confirmed decline (amber, never red), neutral for a mild one (usageTrendTone).
  const tone = usageTrendTone(trend);
  const magnitude = Math.abs(trend.trend_pct);
  const confidence = sentenceCase(trend.confidence_label);
  const directionWord = trend.direction === "up" ? "up" : "down";
  return (
    <TapForWhy
      metric="usage_trend"
      variant="tile"
      className={`pqv-stat-tile pqv-stat-tile--usage pqv-stat-tile--${tone}`}
      spoken={`Usage ${directionWord} ${magnitude}%, ${confidence.toLowerCase()}`}
      extra={trend.detail ? [trend.detail] : undefined}
      testId="pqv-usage-tile"
      dataAttrs={{ "data-tone": tone }}
    >
      <span className="pqv-stat-tile-value pqv-stat-tile-trend" aria-hidden="true">
        {trend.arrow} {magnitude}%
      </span>
      <span className="pqv-stat-tile-caption" aria-hidden="true">
        {HERO_TILE_CAPTIONS.usage}
      </span>
      <span className="pqv-stat-tile-divider" aria-hidden="true" />
      <span className="pqv-stat-tile-confidence" aria-hidden="true">
        <SignalBars lit={usageConfidenceBars(trend.confidence_label)} />
        {confidence}
      </span>
    </TapForWhy>
  );
}

function SignalBars({ lit }: { lit: 1 | 2 | 3 }) {
  return (
    <svg className="pqv-signal-bars" width="14" height="12" viewBox="0 0 14 12" aria-hidden="true">
      {[0, 1, 2].map((index) => (
        <rect
          key={index}
          x={index * 5}
          y={8 - index * 4}
          width="3.2"
          height={4 + index * 4}
          rx="1"
          fill="currentColor"
          opacity={index < lit ? 1 : 0.3}
        />
      ))}
    </svg>
  );
}

function PersonGlyph() {
  return (
    <svg className="pqv-archetype-glyph" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="5" r="3" fill="currentColor" />
      <path d="M2.5 14c0-3 2.5-5 5.5-5s5.5 2 5.5 5z" fill="currentColor" />
    </svg>
  );
}

function InsightGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <rect x="2.5" y="9" width="3" height="6.5" rx="1" fill="currentColor" />
      <rect x="7.5" y="5.5" width="3" height="10" rx="1" fill="currentColor" />
      <rect x="12.5" y="2.5" width="3" height="13" rx="1" fill="currentColor" />
    </svg>
  );
}

/** Decision Fit as its own card: icon on the left, accent label, then the
 * backend's one-sentence narrative. Shared by PQV and Player Profile. */
export function DecisionFitCard({ narrative }: { narrative: string }) {
  return (
    <section className="pqv-decision-fit">
      <span className="pqv-decision-fit-icon">
        <InsightGlyph />
      </span>
      <div className="pqv-decision-fit-copy">
        <h3>Decision Fit</h3>
        <p>{narrative}</p>
      </div>
    </section>
  );
}
