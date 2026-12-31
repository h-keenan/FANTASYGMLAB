import StructuredRow, { StructuredRowList } from '../components/StructuredRow';
import { useValuationLens } from '../context/ValuationLensContext';
import TeamNameLink from '../components/TeamNameLink';
import TeamAvatar from '../components/TeamAvatar';
import { cardRows, signalPills, signalSpokenLabel, strategyTone } from '../lib/draftSignals';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import AppText from '../components/AppText';
import { picksUnknown, scopePicks, showsScopeToggle } from '../lib/draftPicksView';
import RefreshFailedStrip from '../components/RefreshFailedStrip';
import ErrorState from '../components/ErrorState';
import SectionHeading from '../components/SectionHeading';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useHeaderHeight } from '@react-navigation/elements';
import { Ionicons } from '@expo/vector-icons';
import Icon from '../components/Icon';

import AccentCard from '../components/AccentCard';
import CompactModule from '../components/CompactModule';
import CircularProgressRing from '../components/CircularProgressRing';
import EmptyState from '../components/EmptyState';
import IconRow from '../components/IconRow';
import ToneBadge from '../components/ToneBadge';
import { SkeletonPage } from '../components/Skeleton';
import DraftPickAssetRow from '../components/DraftPickAssetRow';
import GridBackground from '../components/GridBackground';
import SegmentedTabBar from '../components/SegmentedTabBar';
import PickGroupList from '../components/PickGroupList';
import LiveDraftRoom from '../components/LiveDraftRoom';
import { hasLiveDraft, resolveDraftTab } from '../lib/liveDraft';
import { pickProvenance } from '../lib/pickGroups';
import ValuesCredit from '../components/ValuesCredit';
import RookieAdpBoard from '../components/RookieAdpBoard';
import CollegeScoutingPanel from '../components/CollegeScoutingPanel';
import TopProspectsAtPick from '../components/TopProspectsAtPick';
import { needPositionsFrom, type ScoutingLens } from '../lib/scoutingLens';
import { api, type RookieAdpBoard as RookieAdpBoardData, type DraftCard, type DraftPickAsset, type DraftPosture } from '../lib/api';
import { toUserErrorMessage } from '../lib/errorMessages';
import {
  DRAFT_CENTER_NOT_READY_ACTION,
  DRAFT_CENTER_NOT_READY_SUBTITLE,
  DRAFT_CENTER_NOT_READY_TITLE,
  draftCenterNotReady,
} from '../lib/draftCenterReason';
import { useOrbClearance } from '../lib/orbLayout';
import { formatRank, metricRingColor, percentileFromRank } from '../lib/percentile';
import { useScreenHeaderTitle } from '../lib/useScreenHeaderTitle';
import { useThemeMode } from '../context/ThemeModeContext';
import PremiumLock from '../components/PremiumLock';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import { openInsight } from '../lib/insightNav';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { FOOTER_SCROLL } from '../lib/footerScroll';

type Props = NativeStackScreenProps<RootStackParamList, 'DraftCenter'>;

type PickScope = 'mine' | 'league';
type DraftTab = 'overview' | 'picks' | 'prospects' | 'live';

function toneColorMap(colors: ThemeColors): Record<string, string> {
  return {
    power: colors.accent,
    strength: colors.success,
    opportunity: colors.success,
    strategy: colors.accent,
    franchise: colors.accent,
    need: colors.warning,
    health: colors.warning,
    warning: colors.warning,
    weakness: colors.warning,
    risk: colors.warning,
  };
}

const POSTURE_REASON_MESSAGE: Record<string, string> = {
  no_sleeper_username_linked: "Link your Sleeper account and join this league from Home to see your own draft stance.",
  sleeper_user_not_found: "We couldn't find your linked Sleeper account in this league.",
  not_a_member_of_league: "You don't appear to have a roster in this league.",
  no_draft_capital_row: "Your roster's draft-capital data isn't available yet.",
};

export default function DraftCenterScreen({ route, navigation }: Props) {
  const orbClearance = useOrbClearance();
  const headerHeight = useHeaderHeight();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { leagueId, leagueName } = route.params;
  const { lens, lensReady } = useValuationLens(leagueId);
  // The "Live room" tab exists only while a Sleeper draft is in progress or paused (best-effort discovery;
  // null until known, so a requested 'live' tab shows Overview first and switches once a live draft is found).
  const [liveDraft, setLiveDraft] = useState(false);
  const [tab, setTab] = useState<DraftTab>(resolveDraftTab(route.params.tab, false));
  // Picked from the GM orb (or a legacy Live Draft link) while Draft Center is already open.
  const requestedTab = route.params.tab;
  useEffect(() => {
    if (requestedTab) setTab(resolveDraftTab(requestedTab, liveDraft));
  }, [requestedTab, liveDraft]);
  useEffect(() => {
    // Draft ended while the room was open: fall back to Overview.
    if (tab === 'live' && !liveDraft) setTab('overview');
  }, [tab, liveDraft]);
  const [locked, setLocked] = useState<{ title: string; body: string; cta?: string } | null>(null);
  // Free callers only get Overview and Prospects: a requested Picks or Live room tab lands on Overview.
  useEffect(() => {
    if (locked) setTab((current) => resolveDraftTab(current, false, true) as DraftTab);
  }, [locked, tab]);
  const [posture, setPosture] = useState<DraftPosture | null>(null);
  const [postureReason, setPostureReason] = useState('');
  const [decisionCards, setDecisionCards] = useState<DraftCard[]>([]);
  const [partnerCards, setPartnerCards] = useState<DraftCard[]>([]);
  const [rookieBoard, setRookieBoard] = useState<RookieAdpBoardData | undefined>(undefined);
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [pulling, setPulling] = useState(false);
  // True once Draft Center has data on screen: a later failed re-read then keeps it instead of swapping in an error page.
  const [hasData, setHasData] = useState(false);
  // The Live room tab is decided by a best-effort discovery read; the strip waits for it (placeholder of the same height) so it never changes width after painting.
  const [discoveryDone, setDiscoveryDone] = useState(false);
  const [picks, setPicks] = useState<DraftPickAsset[]>([]);
  const [myRosterId, setMyRosterId] = useState('');
  const [pickScope, setPickScope] = useState<PickScope>('mine');
  // A failed picks or roster read is its own state: never "you hold no picks", never a control that quietly disappears.
  const [picksFailed, setPicksFailed] = useState(false);
  const [rosterFailed, setRosterFailed] = useState(false);
  const [needPositions, setNeedPositions] = useState<ReadonlySet<string> | null>(null);

  useScreenHeaderTitle(navigation, 'Draft', leagueName);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      // The page waits only for the Draft Center read itself. Picks, your roster, the live-draft check and your needs are
      // best-effort extras: each fills in when it arrives and none can blank or delay the cards already painted.
      if (!lensReady) return undefined;
      (async () => {
        try {
          const result = await api.getLeagueDraftCenter(leagueId, { lens });
          if (cancelled) return;
          setError(null);
          // Free callers: the Prospects tab and the pick module stay free, so keep loading what they need.
          const isLocked = result.is_premium === false;
          setLocked(isLocked ? (result.upsell ?? { title: '', body: '' }) : null);
          if (!isLocked) {
            setPosture(result.posture);
            setPostureReason(result.posture_reason);
            setDecisionCards(result.decision_cards);
            setRookieBoard(result.rookie_adp_board);
            setPartnerCards(result.partner_cards);
            setReason(result.reason);
          }
          setHasData(true);
          setLoading(false);
          setPulling(false);
        } catch (err) {
          if (!cancelled) {
            setError(toUserErrorMessage(err, 'Failed to load Draft Center.'));
            setLoading(false);
            setPulling(false);
            setDiscoveryDone(true);
          }
          return;
        }
        // Neither the pick browser nor the roster may blank the posture/insight cards. A failed read keeps what was loaded
        // before and is flagged, so it is never shown as "you hold no picks".
        const picksRead = api.getLeagueDraftPicks(leagueId, { lens }).then(
          (result) => ({ failed: false, picks: result.picks }),
          () => ({ failed: true, picks: null as DraftPickAsset[] | null }),
        );
        const rosterRead = api.getMyRoster(leagueId).then(
          (roster) => ({ failed: false, roster }),
          () => ({ failed: true, roster: null }),
        );
        void Promise.all([picksRead, rosterRead]).then(([picksResult, rosterResult]) => {
          if (cancelled) return;
          setPicksFailed(picksResult.failed);
          setRosterFailed(rosterResult.failed);
          if (picksResult.picks) setPicks(picksResult.picks);
          if (rosterResult.failed) return;
          const resolvedRosterId = String(rosterResult.roster?.roster?.roster_id ?? '');
          setMyRosterId(resolvedRosterId);
          // Nothing to scope to without a resolved roster: don't strand the user on an empty "My Picks" tab they can't fill.
          if (!resolvedRosterId) setPickScope('league');
        });
        // Best-effort: decides whether the Live room tab is shown.
        void api
          .getLiveDraftDiscovery(leagueId)
          .catch(() => null)
          .then((discovery) => {
            if (cancelled) return;
            setLiveDraft(hasLiveDraft(discovery?.drafts));
            setDiscoveryDone(true);
          });
        // Best-effort roster needs for the Top prospects module's fit tags; no needs just means no tags.
        void api
          .getLeagueMyTeamNeeds(leagueId, { lens })
          .then((r) => {
            if (!cancelled && r?.position_groups) setNeedPositions(needPositionsFrom(r.position_groups));
          })
          .catch(() => {});
      })();
      return () => {
        cancelled = true;
      };
    }, [leagueId, lens, lensReady, reloadToken]),
  );
  const retry = useCallback(() => {
    setError(null);
    if (!hasDataRef.current) setLoading(true);
    setReloadToken((n) => n + 1);
  }, []);
  const hasDataRef = useRef(false);
  hasDataRef.current = hasData;

  // The Prospects tab's league overlay: your needs (when loaded) and your own pick slots.
  const prospectsLens = useMemo<ScoutingLens | null>(() => {
    const mine = myRosterId ? picks.filter((pick) => pick.owner_roster_id === myRosterId) : [];
    return needPositions || mine.length ? { needPositions: needPositions ?? new Set<string>(), myPicks: mine } : null;
  }, [needPositions, picks, myRosterId]);

  const pickReads = { picksFailed, rosterFailed, myRosterId };
  const visiblePicks = useMemo(() => {
    const scoped = scopePicks(picks, pickScope, myRosterId);
    return [...scoped].sort(
      (a, b) =>
        (a.season ?? 0) - (b.season ?? 0) ||
        (a.round ?? 0) - (b.round ?? 0) ||
        (b.score ?? 0) - (a.score ?? 0),
    );
  }, [picks, pickScope, myRosterId]);


  // Distinct pick-owning rosters stand in for league size (rank -> percentile); null under 2.
  const leagueSize = useMemo(() => {
    const owners = new Set<string>();
    for (const pick of picks) {
      if (pick.owner_roster_id) owners.add(String(pick.owner_roster_id));
      if (pick.original_roster_id) owners.add(String(pick.original_roster_id));
    }
    return owners.size >= 2 ? owners.size : null;
  }, [picks]);

  if (loading) {
    return <SkeletonPage label="Draft" layout="list" topInset={headerHeight} />;
  }

  if (error && !hasData) {
    return (
      <View style={[styles.center, { paddingTop: headerHeight }]}>
        <GridBackground />
        <ErrorState title="Couldn't load the draft center" message={error} onRetry={retry} />
      </View>
    );
  }

  // Not ready (the draft read has no board yet): the tabs stay, so Prospects and Picks remain reachable; Overview carries the note.
  const notReady = draftCenterNotReady({ reason, is_premium: locked ? false : undefined });

  return (
    <View style={styles.root}>
      <GridBackground />
      <ScrollView {...FOOTER_SCROLL} style={styles.container} contentContainerStyle={[styles.content, { paddingBottom: orbClearance, paddingTop: headerHeight }]}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => { setPulling(true); setReloadToken((n) => n + 1); }} tintColor={colors.textSecondary} progressViewOffset={headerHeight} />}>
        {error && hasData ? <RefreshFailedStrip onRetry={retry} /> : null}
        {!error && (picksFailed || rosterFailed) ? <RefreshFailedStrip onRetry={retry} text={picksFailed ? "Couldn't load the draft picks." : "Couldn't load your roster, so your picks can't be shown."} testID="draft-picks-failed-strip" /> : null}
        <View style={styles.scopeRow}>
          {!discoveryDone ? <View style={styles.tabPlaceholder} /> : <SegmentedTabBar<DraftTab> topic="draft"
            options={[
              { key: 'overview', label: 'Overview', glyph: 'overview' },
              ...(locked ? [] : [{ key: 'picks' as const, label: 'Picks', glyph: 'picks' as const }]),
              { key: 'prospects', label: 'Prospects', glyph: 'prospects' },
              ...(liveDraft && !locked ? [{ key: 'live' as const, label: 'Live room', glyph: 'scores' as const }] : []),
            ]}
            active={tab}
            onChange={setTab}
          />}
        </View>
        {tab === 'overview' ? (
          <View style={styles.prospectsModule}>
            <TopProspectsAtPick
              myPicks={myRosterId ? picks.filter((pick) => pick.owner_roster_id === myRosterId) : []}
              needPositions={needPositions}
              onSeeAll={() => setTab('prospects')}
            />
          </View>
        ) : null}

        {tab === 'prospects' ? (
          <View style={styles.prospectsModule}>
            <CollegeScoutingPanel lens={prospectsLens} />
          </View>
        ) : null}

        {tab === 'overview' && locked ? (
          <View style={styles.lockedModule}>
            <PremiumLock
              feature="draft_center"
              leagueName={leagueName}
              title={locked.title || 'Know where you stand on draft capital'}
              cta={locked?.cta}
              description={
                locked.body ||
                'Your draft stance, league-wide pick decision signals, pick values and the best trade partners for your picks are Pro. Go Pro to unlock them.'
              }
            />
          </View>
        ) : null}

        {tab === 'overview' && notReady ? (
          <View style={styles.center}>
            <EmptyState icon="time-outline" title={DRAFT_CENTER_NOT_READY_TITLE} subtitle={DRAFT_CENTER_NOT_READY_SUBTITLE} actionLabel={DRAFT_CENTER_NOT_READY_ACTION} onPressAction={retry} />
          </View>
        ) : null}

        {tab === 'overview' && !locked && !notReady ? (
          <>
        {posture ? (
          <CompactModule
            id="draft.stance"
            title="Your draft stance"
            icon="picks"
            tone="accent"
            defaultOpen
            value={posture.label}
            parts={[{ key: 'firsts', text: `${posture.first_rounders ?? 0} firsts` }, { key: 'picks', text: `${posture.pick_count ?? 0} picks` }]}
          >
            <View style={styles.postureHead}>
              <ToneBadge label={posture.label} color={toneColorMap(colors)[posture.tone] ?? colors.accent} />
              <View style={styles.postureChips}>
                <ToneBadge label={`${posture.first_rounders ?? 0} firsts`} color={colors.accent} />
                <ToneBadge label={`${posture.pick_count ?? 0} picks`} color={colors.accent} />
              </View>
            </View>
            <AppText style={styles.postureNote}>{posture.note}</AppText>
            <View style={styles.tileRow}>
              <CapitalCell
                label="Draft Capital"
                onPress={openInsight(navigation.navigate as never, 'draft_capital', leagueId, leagueName)}
                icon="trophy-outline"
                rank={posture.draft_capital_rank}
                tied={posture.draft_capital_rank_tied}
                leagueSize={leagueSize}
                note={posture.draft_capital != null ? `${Math.round(posture.draft_capital)} total capital` : ''}
              />
              <CapitalCell
                label="Future Capital"
                onPress={openInsight(navigation.navigate as never, 'future_capital', leagueId, leagueName)}
                icon="calendar-outline"
                rank={posture.future_draft_capital_rank}
                tied={posture.future_draft_capital_rank_tied}
                leagueSize={leagueSize}
                note={posture.future_draft_capital != null ? `${Math.round(posture.future_draft_capital)} beyond this draft` : ''}
              />
              <PostureTile
                label="Strategy"
                onPress={openInsight(navigation.navigate as never, 'strategy', leagueId, leagueName)}
                value={posture.strategy_display || '—'}
                note={`Roster Power ${formatRank(posture.power_rank, posture.power_rank_tied)} · Franchise ${formatRank(posture.franchise_rank, posture.franchise_rank_tied)}`}
              />
            </View>
          </CompactModule>
        ) : (
          <EmptyState
            icon="information-circle-outline"
            title={POSTURE_REASON_MESSAGE[postureReason] ?? "Your draft stance isn't available right now."}
          />
        )}

          </>
        ) : null}

        {tab === 'picks' && !locked ? (
          <CompactModule
            id="draft.pick-values"
            title="Pick Values"
            persist={false}
            defaultOpen
            parts={[
              { key: 'n', text: `${visiblePicks.length} ${pickScope === 'league' ? 'league ' : ''}pick${visiblePicks.length === 1 ? '' : 's'}`, strong: true },
              visiblePicks[0] ? { key: 'first', text: [visiblePicks[0].season, visiblePicks[0].round ? `Rd ${visiblePicks[0].round}` : null].filter(Boolean).join(' ') || 'Top pick listed first' } : null,
              { key: 'scope', text: pickScope === 'mine' ? 'Your picks' : 'Whole league', tone: 'muted' },
            ]}
          >
            {/* Only worth a toggle once there's a resolved roster to scope
                to — otherwise pickScope is already pinned to 'league' and a
                one-option control would just be dead chrome. */}
            {showsScopeToggle(pickReads) ? (
              <View style={styles.scopeRow}>
                <SegmentedTabBar<PickScope>
                  options={[
                    { key: 'mine', label: 'My Picks' },
                    { key: 'league', label: 'League' },
                  ]}
                  active={pickScope}
                  onChange={setPickScope}
                />
              </View>
            ) : null}
            {visiblePicks.length ? (
              <PickGroupList
                picks={visiblePicks}
                renderPick={(pick, isLast) => {
                  const confidence =
                    typeof pick.projection_confidence === 'number' ? pick.projection_confidence : null;
                  return (
                    <DraftPickAssetRow
                      pickId={pick.pick_id}
                      round={pick.round}
                      label={pick.label}
                      projectedRange={pick.projected_pick_range}
                      pickTier={pick.pick_tier}
                      contextLine={pickProvenance(pick, { showOwner: pickScope === 'league' })}
                      trailingValue={pick.score != null ? String(Math.round(pick.score)) : '—'}
                      trailingCaption={confidence !== null ? `${Math.round(confidence * 100)}% conf` : null}
                      showChevron
                      onPress={() => navigation.navigate('PickDetail', { pick, leagueId, leagueName })}
                      showDivider={!isLast}
                    />
                  );
                }}
              />
            ) : picksUnknown(pickScope, pickReads) ? null : (
              <EmptyState
                icon="information-circle-outline"
                title={
                  pickScope === 'mine'
                    ? "You don't hold any tracked picks in this league right now."
                    : 'No draft pick assets available for this league yet.'
                }
              />
            )}
          </CompactModule>
        ) : null}

        {tab === 'overview' && !locked ? (
          <>
            <RookieAdpBoard board={rookieBoard} onOpenProspects={() => setTab('prospects')} />

            <SectionHeading title="League Draft Decision Signals" topGap={16} />
            {decisionCards.map((card) => (
              <DraftInsightCard key={card.label} card={card} myRosterId={myRosterId} leagueId={leagueId} leagueName={leagueName} />
            ))}

            <SectionHeading title="Draft Partner Discovery" topGap={16} />
            {partnerCards.map((card) => (
              <DraftInsightCard key={card.label} card={card} myRosterId={myRosterId} leagueId={leagueId} leagueName={leagueName} />
            ))}
          </>
        ) : null}

        {tab === 'live' && !locked ? <LiveDraftRoom leagueId={leagueId} leagueName={leagueName} /> : null}
        <ValuesCredit />
      </ScrollView>
    </View>
  );
}

function PostureTile({ label, value, note, onPress }: { label: string; value: string; note: string; onPress?: () => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <TileShell style={styles.tile} onPress={onPress} accessibilityLabel={`${label}, ${value}`}>
      <View style={styles.tileLabelRow}>
        <Ionicons name="flash-outline" size={11} color={colors.accent} />
        <AppText style={styles.tileLabel}>{label}</AppText>
        {onPress ? <View style={styles.tileChevron}><Icon name="chevron-right" size="sm" color={colors.textTertiary} /></View> : null}
      </View>
      <AppText style={styles.tileValue} numberOfLines={1}>
        {value}
      </AppText>
      {note ? (
        <AppText style={styles.tileNote}>
          {note}
        </AppText>
      ) : null}
    </TileShell>
  );
}

/** A posture tile: a plain view, or a pressable one when it has a destination (chevron drawn by the caller). */
function TileShell({
  style,
  onPress,
  accessibilityLabel,
  children,
}: {
  style: object | object[];
  onPress?: () => void;
  accessibilityLabel: string;
  children: React.ReactNode;
}) {
  if (!onPress) return <View style={style}>{children}</View>;
  return (
    <Pressable style={style} onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel}>
      {children}
    </Pressable>
  );
}

/** One capital metric: rank as the headline, a percentile ring when the league size is known. */
function CapitalCell({
  label,
  icon,
  rank,
  tied,
  leagueSize,
  note,
  onPress,
}: {
  onPress?: () => void;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  rank: number | null;
  tied: boolean;
  leagueSize: number | null;
  note: string;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const percentile = leagueSize ? percentileFromRank(rank, leagueSize) : null;
  const first = rank === 1;
  const ringColor = metricRingColor(percentile, colors);
  return (
    <TileShell style={[styles.tile, first && styles.tileFirst]} onPress={onPress} accessibilityLabel={`${label}, ${formatRank(rank, tied)}${note ? `, ${note}` : ''}`}>
      <View style={styles.tileLabelRow}>
        <Ionicons name={icon} size={11} color={first ? colors.accent : colors.accent} />
        <AppText style={styles.tileLabel}>{label}</AppText>
        {onPress ? <View style={styles.tileChevron}><Icon name="chevron-right" size="sm" color={colors.textTertiary} /></View> : null}
      </View>
      <View style={styles.capitalValueRow}>
        <AppText style={[styles.tileValue, first && styles.tileValueFirst]} numberOfLines={1}>
          {formatRank(rank, tied)}
        </AppText>
        {percentile !== null ? (
          <CircularProgressRing percent={percentile} size={34} strokeWidth={4} color={ringColor} valueLabel={`${percentile}`} valueFontScale={0.34} />
        ) : null}
      </View>
      {note ? (
        <AppText style={styles.tileNote}>
          {note}
        </AppText>
      ) : null}
    </TileShell>
  );
}

/**
 * One classification card ("Best Pick Buyers", "Pick-Rich Teams", ...): an
 * AccentCard railed and badged in the tone's semantic color, items as icon
 * rows. Mirrors web-next's DraftCardSection (PR #1696).
 */
function DraftInsightCard({ card, myRosterId, leagueId, leagueName }: { card: DraftCard; myRosterId: string; leagueId: string; leagueName: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const toneColor = toneColorMap(colors)[card.tone] ?? colors.accent;
  // Schema 2 responses carry structured rows; an older response still renders the legacy strings.
  const rows = cardRows(card);
  const signalColor = { success: colors.success, warning: colors.warning, accent: colors.accent, neutral: colors.textSecondary };
  return (
    <AccentCard accent={toneColor} style={styles.insightCard}>
      <ToneBadge label={card.label} color={toneColor} />
      <AppText style={styles.insightTitle}>{card.title}</AppText>
      {rows ? (
        <StructuredRowList
          items={rows}
          renderRow={(row) => (
            <StructuredRow
              // team-tap-exempt: the whole row is one tap target (opens the detail sheet, which holds the team sheet link)
              lead={<TeamAvatar avatarId={row.avatar_url} name={row.team_name} size={36} />}
              title={row.team_name}
              chip={{ label: row.strategy_display, color: signalColor[strategyTone(row.strategy)] }}
              pills={signalPills(row)}
              reason={row.reason_short}
              highlight={Boolean(myRosterId) && row.team_id === myRosterId}
              spoken={signalSpokenLabel(row)}
              detailTitle={row.team_name}
              detail={
                <>
                  <TeamNameLink leagueId={leagueId} leagueName={leagueName} rosterId={row.team_id} name={row.team_name} avatarId={row.avatar_url} showAvatar avatarSize={28} textStyle={styles.signalReason} />
                  <AppText style={styles.signalReason}>{row.reason_long}</AppText>
                  {row.evidence.map((entry) => (
                    <View key={entry.key} style={styles.signalEvidence}>
                      <AppText style={styles.signalEvidenceLabel}>{entry.label}</AppText>
                      <AppText style={styles.signalEvidenceValue}>{entry.value}</AppText>
                    </View>
                  ))}
                </>
              }
            />
          )}
        />
      ) : (
        card.items.map((item, index) => (
          <IconRow key={`${card.label}-${index}`} icon="arrow" color={toneColor}>
            {item}
          </IconRow>
        ))
      )}
    </AccentCard>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  headerButtonRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  root: { flex: 1, backgroundColor: 'transparent' },
  container: { flex: 1, backgroundColor: 'transparent' },
  content: { padding: spacing.lg, paddingBottom: spacing.xl * 4, gap: spacing.lg },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  notReadyText: { textAlign: 'center', color: colors.textSecondary, lineHeight: 20 },
  signalReason: { fontSize: FS.body, lineHeight: 22, color: colors.textSecondary },
  signalEvidence: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, minHeight: 40, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  signalEvidenceLabel: { fontSize: FS.bodySm, color: colors.textTertiary },
  signalEvidenceValue: { fontSize: FS.bodySm, fontWeight: '800', color: colors.textPrimary },
  error: { color: colors.danger, textAlign: 'center' },
  notice: {
    fontSize: FS.bodySm,
    color: colors.textSecondary,
    lineHeight: 21,
    marginBottom: spacing.lg,
  },
  sectionLabel: {
    fontSize: FS.label,
    fontWeight: '700',
    color: colors.textTertiary,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  tileRow: { gap: spacing.sm },
  tileChevron: { marginLeft: 'auto' },
  tile: {
    flexBasis: '30%',
    flexGrow: 1,
    minWidth: 100,
    backgroundColor: colors.glass,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    padding: spacing.sm,
    gap: 2,
  },
  tileLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  tileLabel: { fontSize: FS.caption, fontWeight: '700', color: colors.textTertiary },
  tileValue: { fontSize: FS.titleSm, fontWeight: '800', color: colors.textPrimary },
  capitalValueRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.xs },
  // League #1 in a capital rank keeps the premium/gold treatment.
  tileFirst: { backgroundColor: `${colors.accent}1F`, borderColor: `${colors.accent}80` },
  tileValueFirst: { color: colors.accent },
  tileNote: { fontSize: FS.caption, color: colors.textSecondary },
  postureHead: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  postureChips: { flexDirection: 'row', gap: spacing.xs, marginLeft: 'auto' },
  postureNote: { fontSize: FS.bodySm, color: colors.textSecondary, lineHeight: 21 },
  scopeRow: { marginBottom: spacing.sm },
  tabPlaceholder: { height: 44 },
  prospectsModule: { marginTop: spacing.sm },
  lockedModule: { marginTop: spacing.lg },
  pickSeasonLabel: {
    fontSize: FS.caption,
    fontWeight: '700',
    color: colors.textSecondary,
    marginTop: spacing.xs,
    marginBottom: spacing.xs,
  },
  pickCard: {
    backgroundColor: colors.glass,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.sm,
  },
  insightCard: { marginBottom: spacing.sm },
  insightTitle: { fontSize: FS.body, fontWeight: '600', color: colors.textPrimary, marginBottom: 0 },
  });
}
