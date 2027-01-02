"use client";

import { useState, type ReactNode } from "react";

import { Button } from "@/components/Button";
import { ScoreCard, ScoreHeadline, type ScoreCardSide } from "@/components/ui/ScoreCard";
import { PhotoRow, type PhotoRowPlayer } from "@/components/ui/PhotoRow";
import { Tag } from "@/components/ui/Tag";
import { SectionTitle } from "@/components/ui/TitleKit";
import { TeamNameLink } from "@/components/TeamNameLink";
import { MATCHUP_COPY, type MatchupHeroView, type MatchupPlayerLike, type MatchupSwapView } from "@/lib/matchupView";
import { scoreCardView } from "@/lib/scoreCard";
import type { MatchupSide } from "@/lib/api";

/**
 * The Matchup hero and the best-swap card (twins of mobile/src/components/MatchupSummary.tsx; logic in lib/matchupView.ts).
 * Hero: the headline ("You lead by 8.6") with the rest of the sentence under it, then the shared score card (lib/scoreCard.ts). Best swap: Start and Sit photo rows, the gain in green, the full reason, Plan this swap and Range.
 */
/** "3-6" or "3-6-1"; null when the league has not reported a record (never a dash placeholder). */
function sideRecord(team: MatchupSide): string | null {
  return team.wins == null || team.losses == null ? null : `${team.wins}-${team.losses}${team.ties ? `-${team.ties}` : ""}`;
}

/** Both sides of the score card for a real matchup: the crest and the name (with the record) each open the team sheet. */
export function matchupScoreSides(mine: MatchupSide, opponent: MatchupSide, leagueId?: string, leagueName?: string): { mine: ScoreCardSide; theirs: ScoreCardSide } {
  const side = (team: MatchupSide, shown: string, you: boolean): ScoreCardSide => ({
    name: shown,
    record: sideRecord(team),
    crest: (size) => (
      <TeamNameLink leagueId={leagueId} leagueName={leagueName} rosterId={team.roster_id} name={team.team_name} ownerName={team.owner_name} avatarUrl={team.avatar_url} avatarOnly avatarSize={size} ringColor={you ? "var(--color-accent)" : "var(--color-border-strong)"} />
    ),
    wrapName: (content) => (
      <TeamNameLink leagueId={leagueId} leagueName={leagueName} rosterId={team.roster_id} name={team.team_name} ownerName={team.owner_name} className={`max-w-full no-underline! ${you ? "" : "justify-end text-right"}`}>
        {content}
      </TeamNameLink>
    ),
  });
  return { mine: side(mine, "You", true), theirs: side(opponent, opponent.team_name || "Opponent", false) };
}

export function MatchupSummaryHero({
  hero,
  week,
  mine,
  opponent,
  leagueId,
  leagueName,
}: {
  hero: MatchupHeroView;
  /** "Week 10"; null when the league has no current week. */
  week: string | null;
  mine: MatchupSide;
  opponent: MatchupSide;
  leagueId?: string;
  leagueName?: string;
}) {
  const view = scoreCardView({
    week,
    status: hero.stateTag,
    mineScore: hero.myProjected != null ? Number(hero.myProjected) : null,
    theirsScore: hero.opponentProjected != null ? Number(hero.opponentProjected) : null,
    winPercent: hero.barPercent,
    decided: hero.stateTag === "Final",
    basis: "projected",
    mineName: "You",
    theirsName: opponent.team_name || "Opponent",
  });
  const sides = matchupScoreSides(mine, opponent, leagueId, leagueName);
  return (
    <section
      data-testid="matchup-hero"
      className="enter-hero glass-surface glass-surface--primary flex flex-col gap-4 p-4"
      style={{ backgroundImage: "linear-gradient(180deg, color-mix(in srgb, var(--color-accent) 14%, transparent), transparent 60%), var(--glass-under-tint)" }}
    >
      <ScoreHeadline title={hero.headline} detail={hero.detail} testId="matchup-headline" />
      <ScoreCard
        view={view}
        mine={sides.mine}
        theirs={sides.theirs}
        emptyText={MATCHUP_COPY.notProjected}
        ids={{ root: "matchup-score-card", bar: "matchup-win-bar", win: "matchup-win-chance", score: "matchup-my-score", oppScore: "matchup-opp-score", week: "matchup-kicker", status: "matchup-state" }}
      />
    </section>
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
        <div className="flex flex-wrap gap-2">
          <div className="min-w-[min(100%,9rem)] flex-1">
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
