"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

import { BestSwapCard } from "@/components/MatchupSummary";
import { LineupComparison, MatchupHero } from "@/components/MatchupContent";
import { RangeCompare } from "@/components/RangeCompare";
import { SampleConnectModule } from "@/components/SampleLeagueBanner";
import { SectionHeading } from "@/components/SectionHeading";
import { DroppablePlayersSection, SharedDropNote } from "@/components/SuggestedDrop";
import { RecommendedRow, StatStrip, TopWaiverTargetCard } from "@/components/WaiversContent";
import { CompactModule } from "@/components/ui/CompactModule";
import { PlayerOpenContext } from "@/components/ui/PlayerOpenContext";
import { Surface } from "@/components/ui/kit";
import { SectionTitle } from "@/components/ui/TitleKit";
import { Toast, ToastSlot } from "@/components/ui/Toast";
import { PlayerQuickViewHold } from "@/context/PlayerQuickViewContext";
import { needsHeadline, teamNeedStat } from "@/lib/dropsPresentation";
import { rosterRoomChip } from "@/lib/computedSurface";
import { bestSwapOf, matchupSwapView, resolveLineupView } from "@/lib/matchupView";
import { moveSlotLabel } from "@/lib/matchupPresentation";
import { Money } from "@/components/Money";
import { sampleFaabLabel, sampleMatchupResponse, sampleWaiversResponse } from "@/lib/sampleMatchup";
import { SAMPLE_BLOCKED_MESSAGE, SAMPLE_OPPONENT_NAME, SAMPLE_TEAM_NAME } from "@/lib/sampleLeague";
import { rangeDisplayRows } from "@/lib/startSitRange";
import { sharedDropCandidate } from "@/lib/waiverGroups";
import { WAIVER_COPY } from "@/lib/waiverHeroView";
import { waiversHeaderParts } from "@/lib/waiversHeader";

/**
 * The sample league's Matchup and Waivers views: the REAL Matchup hero, best swap and lineup comparison, and the REAL
 * Waivers top target, "More on the wire" rows and drop list, fed made-up data in the API's own shapes (lib/sampleMatchup.ts).
 * Nothing here calls the server: a tap that would open a player page, plan a lineup or place a claim shows the same
 * "Connect your league to use this." note the Today view shows. Mobile twin: components/SampleMatchupWaivers.tsx.
 */

/** The shared "needs a league" note: one tap counter, shown for a few seconds over the page. */
function useBlockedNote() {
  const [blocked, setBlocked] = useState(0);
  useEffect(() => {
    if (!blocked) return;
    const timer = window.setTimeout(() => setBlocked(0), 4000);
    return () => window.clearTimeout(timer);
  }, [blocked]);
  const block = useCallback(() => setBlocked((n) => n + 1), []);
  const note = (
    <ToastSlot show={blocked > 0}>
      <div data-testid="sample-blocked">
        <Toast message={SAMPLE_BLOCKED_MESSAGE} />
      </div>
    </ToastSlot>
  );
  return { block, note };
}

/** Every player tap under it (avatars, names, "Review add") is the blocked note, never a player page or a request. */
function Inert({ onBlocked, children }: { onBlocked: () => void; children: ReactNode }) {
  return (
    <PlayerQuickViewHold onOpen={onBlocked}>
      <PlayerOpenContext.Provider value={onBlocked}>{children}</PlayerOpenContext.Provider>
    </PlayerQuickViewHold>
  );
}

export function SampleMatchupTab() {
  const matchup = useMemo(() => sampleMatchupResponse(), []);
  const { block, note } = useBlockedNote();
  const [view, setView] = useState<"suggested" | "actual" | null>(null);
  const mine = matchup.my_team!;
  const opponent = matchup.opponent!;
  const move = bestSwapOf(matchup.suggested_moves);
  return (
    <section className="flex flex-col gap-[var(--page-gap)]" aria-labelledby="sample-matchup-heading" data-testid="sample-matchup">
      {note}
      <SectionHeading id="sample-matchup-heading" note={`Sample week ${matchup.week} against ${SAMPLE_OPPONENT_NAME}`}>
        Matchup
      </SectionHeading>
      <Inert onBlocked={block}>
        <MatchupHero matchup={matchup} leagueName={SAMPLE_TEAM_NAME} />
        {move ? (
          <BestSwapCard
            swap={matchupSwapView(move, moveSlotLabel(move, mine.real_starters))}
            moveCount={matchup.suggested_moves?.length ?? 0}
            onPlan={block}
            onAllMoves={block}
            range={
              <RangeCompare
                rows={rangeDisplayRows(
                  [
                    { key: "start", label: "Start", range: move.range?.start ?? null },
                    { key: "over", label: "Over", range: move.range?.over ?? null },
                  ],
                  move.range?.lean?.favors ?? null,
                )}
                lean={move.range?.lean ?? null}
                hideCaption
              />
            }
          />
        ) : null}
        <LineupComparison matchup={matchup} view={resolveLineupView(view, Boolean(mine.has_live_data && opponent.has_live_data))} onViewChange={setView} />
      </Inert>
      <div className="lg:hidden">
        <SampleConnectModule />
      </div>
    </section>
  );
}

export function SampleWaiversTab() {
  const data = useMemo(() => sampleWaiversResponse(), []);
  const { block, note } = useBlockedNote();
  const [openRowId, setOpenRowId] = useState<string | null>(null);
  const [top, ...rest] = data.priority_adds;
  const sharedDrop = sharedDropCandidate(rest);
  const faab = sampleFaabLabel();
  const need = teamNeedStat(data);
  return (
    <section className="flex flex-col gap-[var(--page-gap)]" aria-labelledby="sample-waivers-heading" data-testid="sample-waivers">
      {note}
      <SectionHeading id="sample-waivers-heading" note={`Sample free agents for ${SAMPLE_TEAM_NAME}`}>
        Waivers
      </SectionHeading>
      <Inert onBlocked={block}>
        <CompactModule
          id="sample.waivers.header"
          testId="waivers-header-module"
          title={WAIVER_COPY.headerModuleTitle}
          icon="addDrop"
          topic="waivers"
          parts={waiversHeaderParts({ available: data.available_count, faabLabel: "FAAB", faab, need, room: rosterRoomChip(data.roster_state) })}
          persist={false}
        >
          <div className="flex flex-col gap-3">
            <StatStrip items={[{ label: "Available", value: String(data.available_count) }, { label: "FAAB", value: faab, amount: data.faab_remaining ?? null }, { label: "Team need", value: need }]} />
            <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
              {needsHeadline(data)} You have <Money>{faab}</Money> left to bid.
            </p>
          </div>
        </CompactModule>
        <TopWaiverTargetCard player={top} addNowHref={null} />
        <section className="flex flex-col gap-3" aria-labelledby="sample-more-adds-heading">
          <SectionTitle id="sample-more-adds-heading" icon="moves" topic="waivers">
            {WAIVER_COPY.moreOnTheWire}
          </SectionTitle>
          <Surface padding="none">
            {sharedDrop ? (
              <div className="flex flex-col gap-0.5 px-4 py-1" style={{ borderBottom: "var(--border-width-default) solid var(--color-border)" }}>
                <SharedDropNote drop={sharedDrop.first.drop_suggestion!.drop!} count={sharedDrop.count} />
              </div>
            ) : null}
            {rest.map((player, index) => (
              <RecommendedRow
                key={player.player_id}
                addNowHref={null}
                player={player}
                showDivider={index < rest.length - 1}
                sharedDropId={sharedDrop?.playerId ?? null}
                open={openRowId === player.player_id}
                onToggle={() => setOpenRowId((id) => (id === player.player_id ? null : player.player_id))}
              />
            ))}
          </Surface>
        </section>
        <DroppablePlayersSection data={data.droppable_players} />
      </Inert>
      <div className="lg:hidden">
        <SampleConnectModule />
      </div>
    </section>
  );
}
