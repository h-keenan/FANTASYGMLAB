"use client";

import { useState, type ReactNode } from "react";

import { Button } from "@/components/Button";
import { HeroCard } from "@/components/ui/HeroCard";
import { PhotoRow, type PhotoRowPlayer } from "@/components/ui/PhotoRow";
import { Tag } from "@/components/ui/Tag";
import { SectionTitle } from "@/components/ui/TitleKit";
import { TeamNameLink } from "@/components/TeamNameLink";
import { MATCHUP_COPY, type MatchupHeroView, type MatchupPlayerLike, type MatchupSwapView } from "@/lib/matchupView";
import { recordLabel } from "@/lib/matchupPresentation";
import type { MatchupSide } from "@/lib/api";

/**
 * The Matchup hero and the best-swap card (twins of mobile/src/components/MatchupSummary.tsx; logic in lib/matchupView.ts).
 * Hero: win chance, both teams with the projected points, a win-chance bar whose opponent side is neutral grey, and the one
 * line that says who leads. Best swap: Start and Sit photo rows, the gain in green, the full reason, Plan this swap and Range.
 */
export function MatchupSummaryHero({
  hero,
  mine,
  opponent,
  leagueId,
  leagueName,
}: {
  hero: MatchupHeroView;
  mine: MatchupSide;
  opponent: MatchupSide;
  leagueId?: string;
  leagueName?: string;
}) {
  const side = (team: MatchupSide, projected: string | null, ring: string) => (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-0.5 text-center">
      <TeamNameLink
        leagueId={leagueId}
        leagueName={leagueName}
        rosterId={team.roster_id}
        name={team.team_name}
        ownerName={team.owner_name}
        avatarUrl={team.avatar_url}
        showAvatar
        avatarSize={56}
        ringColor={ring}
        className="w-full flex-col justify-center text-center text-body-lg font-semibold"
      />
      <span className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{recordLabel(team)}</span>
      {projected ? (
        <>
          <span className="font-bold tabular-nums" style={{ fontSize: "var(--text-display)", lineHeight: "var(--text-display--line-height)", color: "var(--color-text-primary)" }}>{projected}</span>
          <span className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{MATCHUP_COPY.projected}</span>
        </>
      ) : (
        <span className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{MATCHUP_COPY.notProjected}</span>
      )}
    </div>
  );
  return (
    <HeroCard testId="matchup-hero" kicker={hero.winChance ?? undefined} title={hero.summary} tag={{ label: hero.stateTag, tone: "neutral" }}>
      <div className="flex items-start justify-between gap-2">
        {side(mine, hero.myProjected, "var(--color-accent)")}
        <span className="mt-8 text-body-sm font-semibold" style={{ color: "var(--color-text-secondary)" }}>vs</span>
        {side(opponent, hero.opponentProjected, "var(--color-border-strong)")}
      </div>
      {hero.barPercent != null ? (
        <div role="img" aria-label={hero.winChance ?? undefined} data-testid="matchup-win-bar" className="h-2 w-full overflow-hidden" style={{ borderRadius: "var(--radius-pill)", background: "var(--color-border)" }}>
          <div className="h-2" style={{ width: `${hero.barPercent}%`, borderRadius: "var(--radius-pill)", background: "var(--color-accent)" }} />
        </div>
      ) : null}
    </HeroCard>
  );
}

function photoOf(player: MatchupPlayerLike): PhotoRowPlayer {
  return { playerId: player.player_id, name: player.name ?? "Player", position: player.position, team: player.team, tier: player.tier };
}

export function BestSwapCard({
  swap,
  moveCount,
  onPlan,
  onAllMoves,
  range,
}: {
  swap: MatchupSwapView;
  moveCount: number;
  onPlan: () => void;
  onAllMoves: () => void;
  /** The weekly-range comparison, drawn under the actions when Range is open. */
  range?: ReactNode;
}) {
  const [showRange, setShowRange] = useState(false);
  return (
    <section className="flex flex-col gap-2" data-testid="matchup-best-swap">
      <SectionTitle
        icon="moves"
        topic="matchup"
        right={
          moveCount > 1 ? (
            <button type="button" onClick={onAllMoves} className="text-body-sm font-semibold" style={{ color: "var(--color-accent)", minHeight: "var(--touch-target-min)" }} data-testid="matchup-all-moves">
              {`${MATCHUP_COPY.allMoves} (${moveCount})`}
            </button>
          ) : undefined
        }
      >
        {MATCHUP_COPY.bestSwap}
      </SectionTitle>
      <div className="glass-surface flex flex-col gap-2 p-3">
        <div className="flex items-center gap-2">
          <Tag label={swap.slot} tone="caution" />
          <span className="min-w-0 flex-1 text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{swap.headline}</span>
          {swap.gainText ? (
            <span className="flex shrink-0 flex-col items-end">
              <span className="text-headline font-bold tabular-nums" style={{ color: "var(--color-success)" }} data-testid="matchup-swap-gain">{swap.gainText}</span>
              <span className="text-label" style={{ color: "var(--color-text-secondary)" }}>{swap.gainLabel}</span>
            </span>
          ) : null}
        </div>
        <PhotoRow testId="matchup-swap-start" title={swap.start.title} sub={swap.start.sub} photo={photoOf(swap.start.player)} trailingTag={{ label: MATCHUP_COPY.start, tone: "neutral" }} last={!swap.sit} />
        {swap.sit ? (
          <PhotoRow testId="matchup-swap-sit" title={swap.sit.title} sub={swap.sit.sub} photo={photoOf(swap.sit.player)} trailingTag={{ label: MATCHUP_COPY.sit, tone: "caution" }} last />
        ) : null}
        <p className="text-body" style={{ color: "var(--color-text-primary)" }} data-testid="matchup-swap-reason">{swap.reason}</p>
        <div className="flex gap-2">
          <div className="flex-1">
            <Button fullWidth onClick={onPlan} data-testid="matchup-plan-swap">{MATCHUP_COPY.planSwap}</Button>
          </div>
          <Button variant="secondary" onClick={() => setShowRange((open) => !open)} aria-expanded={showRange} data-testid="matchup-swap-range">
            {showRange ? MATCHUP_COPY.hideRange : MATCHUP_COPY.range}
          </Button>
        </div>
        {showRange ? range : null}
      </div>
    </section>
  );
}
