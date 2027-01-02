import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AnimatedCard from './AnimatedCard';
import AppText from './AppText';
import CompactModule from './CompactModule';
import DashboardStatRow from './DashboardStatRow';
import RangeCompare from './RangeCompare';
import { SampleConnectModule } from './SampleLeagueBanner';
import SectionHeading from './SectionHeading';
import { BestSwapCard } from './MatchupSummary';
import { SectionTitle } from './TitleKit';
import { DroppablePlayersSection, SharedDropNote } from './SuggestedDrop';
import WaiverRecommendationCard from './WaiverRecommendationCard';
import { PlayerQuickViewHold } from '../context/PlayerQuickViewContext';
import { useThemeMode } from '../context/ThemeModeContext';
import { LineupComparison, MatchupHero } from '../screens/MatchupScreen';
import { rosterRoomChip } from '../lib/computedSurface';
import { needsHeadline, teamNeedStat } from '../lib/dropsPresentation';
import { bestSwapOf, matchupSwapView, resolveLineupView } from '../lib/matchupView';
import { moveSlotLabel } from '../lib/matchupPresentation';
import Money from './Money';
import { sampleFaabLabel, sampleMatchupResponse, sampleWaiversResponse } from '../lib/sampleMatchup';
import { SAMPLE_BLOCKED_MESSAGE, SAMPLE_OPPONENT_NAME, SAMPLE_TEAM_NAME } from '../lib/sampleLeague';
import { rangeDisplayRows } from '../lib/startSitRange';
import { sharedDropCandidate } from '../lib/waiverGroups';
import { WAIVER_COPY } from '../lib/waiverHeroView';
import { waiversHeaderParts } from '../lib/waiversHeader';
import { spacing, type ThemeColors, FS } from '../theme';

/**
 * The sample league's Matchup and Waivers views: the REAL Matchup hero, best swap and lineup comparison, and the REAL
 * Waivers top target, "More on the wire" rows and drop list, fed made-up data in the API's own shapes (lib/sampleMatchup.ts).
 * Nothing here calls the server: a tap that would open a player page, plan a lineup or place a claim shows the same
 * "Connect your league to use this." note the Today view shows. Web twin: components/SampleMatchupWaivers.tsx.
 */

/** The shared "needs a league" note, shown over the view after a blocked tap. */
function useBlockedNote(styles: ReturnType<typeof createStyles>) {
  const [blocked, setBlocked] = useState(0);
  useEffect(() => {
    if (!blocked) return undefined;
    const timer = setTimeout(() => setBlocked(0), 4000);
    return () => clearTimeout(timer);
  }, [blocked]);
  const block = useCallback(() => setBlocked((n) => n + 1), []);
  const note =
    blocked > 0 ? (
      <AppText style={styles.blocked} accessibilityRole="alert" testID="sample-blocked">
        {SAMPLE_BLOCKED_MESSAGE}
      </AppText>
    ) : null;
  return { block, note };
}

export function SampleMatchup({ onConnect }: { onConnect: () => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const matchup = useMemo(() => sampleMatchupResponse(), []);
  const { block, note } = useBlockedNote(styles);
  const [view, setView] = useState<'suggested' | 'actual' | null>(null);
  const mine = matchup.my_team!;
  const opponent = matchup.opponent!;
  const move = bestSwapOf(matchup.suggested_moves);
  return (
    <PlayerQuickViewHold onOpen={block}>
      <View style={styles.stack} testID="sample-matchup">
        <SectionHeading title="Matchup" caption={`Sample week ${matchup.week} against ${SAMPLE_OPPONENT_NAME}`} />
        {note}
        <MatchupHero matchup={matchup} mine={mine} opponent={opponent} onOpenPlayer={block} />
        {move ? (
          <BestSwapCard
            swap={matchupSwapView(move, moveSlotLabel(move, mine.real_starters))}
            moveCount={matchup.suggested_moves?.length ?? 0}
            onPlan={block}
            onAllMoves={block}
            onOpenPlayer={block}
            range={
              <RangeCompare
                rows={rangeDisplayRows(
                  [
                    { key: 'start', label: 'Start', range: move.range?.start ?? null },
                    { key: 'over', label: 'Over', range: move.range?.over ?? null },
                  ],
                  move.range?.lean?.favors ?? null,
                )}
                lean={move.range?.lean ?? null}
                hideCaption
              />
            }
          />
        ) : null}
        <LineupComparison
          matchup={matchup}
          view={resolveLineupView(view, Boolean(mine.has_live_data && opponent.has_live_data))}
          onViewChange={setView}
          onPressPlayer={block}
        />
        <SampleConnectModule onConnect={onConnect} />
      </View>
    </PlayerQuickViewHold>
  );
}

export function SampleWaivers({ onConnect }: { onConnect: () => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const data = useMemo(() => sampleWaiversResponse(), []);
  const { block, note } = useBlockedNote(styles);
  const [openRowId, setOpenRowId] = useState<string | null>(null);
  const [top, ...rest] = data.priority_adds;
  const sharedDrop = sharedDropCandidate(rest);
  const faab = sampleFaabLabel();
  const need = teamNeedStat(data);
  return (
    <PlayerQuickViewHold onOpen={block}>
      <View style={styles.stack} testID="sample-waivers">
        <SectionHeading title="Waivers" caption={`Sample free agents for ${SAMPLE_TEAM_NAME}`} />
        {note}
        <CompactModule
          id="sample.waivers.header"
          testID="waivers-header-module"
          title={WAIVER_COPY.headerModuleTitle}
          icon="addDrop"
          tone="accent"
          parts={waiversHeaderParts({ available: data.available_count, faabLabel: 'FAAB', faab, need, room: rosterRoomChip(data.roster_state) })}
          persist={false}
        >
          <View style={styles.headerBody}>
            <DashboardStatRow
              topic="waivers"
              items={[
                { label: 'Available', value: String(data.available_count) },
                { label: 'FAAB', value: faab, amount: data.faab_remaining ?? null },
                { label: 'Team need', value: need },
              ]}
            />
            <AppText style={styles.muted}>
              {needsHeadline(data)} You have <Money>{faab}</Money> left to bid.
            </AppText>
          </View>
        </CompactModule>
        <WaiverRecommendationCard player={top} variant="primary" onPress={block} />
        <View>
          <SectionTitle icon="moves" topic="waivers">
            {WAIVER_COPY.moreOnTheWire}
          </SectionTitle>
          <AnimatedCard style={styles.group}>
            {sharedDrop ? <SharedDropNote drop={sharedDrop.first.drop_suggestion!.drop!} count={sharedDrop.count} /> : null}
            {rest.map((player, index) => (
              <WaiverRecommendationCard
                key={player.player_id}
                player={player}
                variant="compact"
                rank={index + 2}
                showDivider={index < rest.length - 1}
                onPress={block}
                open={openRowId === player.player_id}
                onToggle={() => setOpenRowId((id) => (id === player.player_id ? null : player.player_id))}
                sharedDropId={sharedDrop?.playerId ?? null}
              />
            ))}
          </AnimatedCard>
        </View>
        <DroppablePlayersSection data={data.droppable_players} />
        <SampleConnectModule onConnect={onConnect} />
      </View>
    </PlayerQuickViewHold>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    stack: { gap: spacing.lg },
    group: { marginTop: spacing.sm, padding: spacing.sm },
    headerBody: { gap: spacing.sm },
    muted: { fontSize: FS.label, color: colors.textSecondary, lineHeight: 18 },
    blocked: { fontSize: FS.label, fontWeight: '700', color: colors.accent },
  });
}
