import { plural } from '../lib/displayFormat';
import StructuredRow, { StructuredRowList } from '../components/StructuredRow';
import { useValuationLens } from '../context/ValuationLensContext';
import TeamNameLink from '../components/TeamNameLink';
import TeamAvatar from '../components/TeamAvatar';
import { cardRows, signalPills, signalSpokenLabel, strategyTone } from '../lib/draftSignals';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import AppText from '../components/AppText';
import { picksUnknown, scopePicks, showsScopeToggle } from '../lib/draftPicksView';
import RefreshFailedStrip from '../components/RefreshFailedStrip';
import ErrorState from '../components/ErrorState';
import SectionHeading from '../components/SectionHeading';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useHeaderHeight } from '@react-navigation/elements';
import { Ionicons } from '@expo/vector-icons';

import AccentCard from '../components/AccentCard';
import CompactModule from '../components/CompactModule';
import DashboardStatRow, { type StatStripItem } from '../components/DashboardStatRow';
import EmptyState from '../components/EmptyState';
import IconRow from '../components/IconRow';
import ToneBadge from '../components/ToneBadge';
import { SkeletonPage } from '../components/Skeleton';
import { useSettleGate } from '../lib/useSettle';
import { SettleReveal } from '../components/SettleGate';
import DraftPickAssetRow from '../components/DraftPickAssetRow';
import GridBackground from '../components/GridBackground';
import SegmentedTabBar from '../components/SegmentedTabBar';
import PickGroupList from '../components/PickGroupList';
import LiveDraftRoom from '../components/LiveDraftRoom';
import { hasLiveDraft, resolveDraftTab } from '../lib/liveDraft';
import { pickProvenance } from '../lib/pickGroups';
import ValuesCredit from '../components/ValuesCredit';
import RookieAdpBoard from '../components/RookieAdpBoard';
import TopProspectsAtPick from '../components/TopProspectsAtPick';
import { needPositionsFrom } from '../lib/scoutingLens';
import { api, type RookieAdpBoard as RookieAdpBoardData, type DraftCard, type DraftPickAsset, type DraftPosture } from '../lib/api';
import { toUserErrorMessage } from '../lib/errorMessages';
import {
  DRAFT_CENTER_NOT_READY_ACTION,
  DRAFT_CENTER_NOT_READY_SUBTITLE,
  DRAFT_CENTER_NOT_READY_TITLE,
  draftCenterNotReady,
} from '../lib/draftCenterReason';
import { useOrbClearance } from '../lib/orbLayout';
import { formatRank, percentileFromRank } from '../lib/percentile';
import { useScreenHeaderTitle } from '../lib/useScreenHeaderTitle';
import { useThemeMode } from '../context/ThemeModeContext';
import PremiumLock from '../components/PremiumLock';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import { openInsight } from '../lib/insightNav';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { FOOTER_SCROLL } from '../lib/footerScroll';

type Props = NativeStackScreenProps<RootStackParamList, 'DraftCenter'>;

type PickScope = 'mine' | 'league';
type DraftTab = 'overview' | 'picks' | 'live';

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
  // Prospects live only under Players: an old link to the Draft Prospects tab (or Scouting) goes there, and the two links on Overview open it too.
  const openProspects = useCallback(() => navigation.navigate('Players', { leagueId, leagueName, tab: 'prospects' }), [navigation, leagueId, leagueName]);
  useEffect(() => {
    const asked = requestedTab as string | undefined;
    if (asked === 'prospects' || asked === 'scouting') navigation.replace('Players', { leagueId, leagueName, tab: 'prospects' });
  }, [requestedTab, navigation, leagueId, leagueName]);
  const [locked, setLocked] = useState<{ title: string; body: string; cta?: string } | null>(null);
  // Free callers only get Overview: a requested Picks or Live room tab lands on Overview.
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
  // The picks + roster read and the needs read have answered (data or failure): the screen waits for them with the rest (components/SettleGate.tsx).
  const [picksDone, setPicksDone] = useState(false);
  const [needsDone, setNeedsDone] = useState(false);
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
          // Free callers: the top-prospects module stays free (it opens Players > Prospects), so keep loading what they need.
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
          setPicksDone(true);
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
          .catch(() => {})
          .finally(() => {
            if (!cancelled) setNeedsDone(true);
          });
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

  const pickReads = { picksFailed, rosterFailed, myRosterId };
  // The screen settles together: the posture cards, the pick values, your roster, the live-room check and your needs all land, then it shows once.
  const settle = useSettleGate(!loading && (error !== null || (discoveryDone && picksDone && needsDone)));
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

  if (loading || !settle.settled) {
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

  // Not ready (the draft read has no board yet): the tabs stay, so Picks remains reachable; Overview carries the note.
  const notReady = draftCenterNotReady({ reason, is_premium: locked ? false : undefined });

  return (
    <SettleReveal animate={settle.animate} style={styles.root}>
      <GridBackground />
      <ScrollView {...FOOTER_SCROLL} style={styles.container} contentContainerStyle={[styles.content, { paddingBottom: orbClearance, paddingTop: headerHeight }]}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => { setPulling(true); setReloadToken((n) => n + 1); }} tintColor={colors.textSecondary} progressViewOffset={headerHeight} />}>
        {error && hasData ? <RefreshFailedStrip onRetry={retry} /> : null}
        {!error && (picksFailed || rosterFailed) ? <RefreshFailedStrip onRetry={retry} text={picksFailed ? "Couldn't load the draft picks." : "Couldn't load your roster, so your picks can't be shown."} testID="draft-picks-failed-strip" /> : null}
        <View style={styles.scopeRow}>
          {locked ? null : !discoveryDone ? <View style={styles.tabPlaceholder} /> : <SegmentedTabBar<DraftTab> topic="draft"
            options={[
              { key: 'overview', label: 'Overview', glyph: 'overview' },
              { key: 'picks' as const, label: 'Picks', glyph: 'picks' as const },
              ...(liveDraft ? [{ key: 'live' as const, label: 'Live room', glyph: 'scores' as const }] : []),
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
              onSeeAll={openProspects}
            />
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
            parts={[{ key: 'firsts', text: plural(posture.first_rounders ?? 0, 'first') }, { key: 'picks', text: plural(posture.pick_count ?? 0, 'pick') }]}
          >
            <AppText style={styles.postureNote}>{posture.note}</AppText>
            <DashboardStatRow
              topic="draft"
              items={[
                capitalItem({ label: 'Draft Capital', icon: 'trophy-outline', rank: posture.draft_capital_rank, tied: posture.draft_capital_rank_tied, leagueSize, note: posture.draft_capital != null ? `${Math.round(posture.draft_capital)} total` : '', onPress: openInsight(navigation.navigate as never, 'draft_capital', leagueId, leagueName) }),
                capitalItem({ label: 'Future Capital', icon: 'calendar-outline', rank: posture.future_draft_capital_rank, tied: posture.future_draft_capital_rank_tied, leagueSize, note: posture.future_draft_capital != null ? `${Math.round(posture.future_draft_capital)} beyond this draft` : '', onPress: openInsight(navigation.navigate as never, 'future_capital', leagueId, leagueName) }),
                {
                  label: 'Strategy',
                  icon: 'flash-outline',
                  value: posture.strategy_display || 'N/A',
                  note: `Power ${formatRank(posture.power_rank, posture.power_rank_tied)} · Franchise ${formatRank(posture.franchise_rank, posture.franchise_rank_tied)}`,
                  onPress: openInsight(navigation.navigate as never, 'strategy', leagueId, leagueName),
                },
              ]}
            />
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
            <RookieAdpBoard board={rookieBoard} onOpenProspects={openProspects} />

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
    </SettleReveal>
  );
}

/** One capital metric as a stat strip item: rank as the headline, the league percentile as the thin meter when the league size is known. */
function capitalItem({ label, icon, rank, tied, leagueSize, note, onPress }: { label: string; icon: React.ComponentProps<typeof Ionicons>['name']; rank: number | null; tied: boolean; leagueSize: number | null; note: string; onPress?: () => void }): StatStripItem {
  const percentile = leagueSize ? percentileFromRank(rank, leagueSize) : null;
  return {
    label,
    icon,
    value: formatRank(rank, tied),
    tone: rank === 1 ? 'positive' : undefined,
    note: [note, percentile !== null ? `Beats ${Math.round(percentile)}%` : ''].filter(Boolean).join(' · '),
    fill: percentile === null ? null : percentile / 100,
    onPress,
  };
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
