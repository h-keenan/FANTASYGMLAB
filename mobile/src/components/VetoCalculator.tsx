import ExpandingSearch from './ExpandingSearch';
import TeamNameLink from './TeamNameLink';
import React, { useEffect, useMemo, useState } from 'react';
import RefreshFailedStrip from './RefreshFailedStrip';
import { StyleSheet, View } from 'react-native';
import PressableScale from './PressableScale';
import { useMutation } from '@tanstack/react-query';

import AccentCard from './AccentCard';
import AppText from './AppText';
import { SkeletonList, SkeletonText } from './Skeleton';
import Button from './Button';
import DashboardStatRow from './DashboardStatRow';
import DraftPickAssetRow from './DraftPickAssetRow';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import PlayerIdentityRow from './PlayerIdentityRow';
import PremiumLock from './PremiumLock';
import SectionHeading from './SectionHeading';
import SegmentedTabBar from './SegmentedTabBar';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { mergeSearchMatches, useLeaguePlayerSearchState } from '../lib/leaguePlayerSearch';
import { api, type DraftPickAsset, type RankedPlayer, type TeamProfile, type ValuationLens } from '../lib/api';
import {
  buildVetoRequest,
  formatSigned,
  vetoBandTone,
  vetoHasResult,
  vetoSideDirection,
  vetoAssetLabel,
  vetoStandingLine,
  vetoDeltaTone,
  vetoMeterPercent,
  VETO_BAND_TICKS,
  vetoStatusMessage,
  vetoWorstPositionLine,
  VETO_BAND_LABEL,
  type VetoBand,
  type VetoCheckResponse,
  type VetoSide,
} from '../lib/commissionerIntegrity';
import { toUserErrorMessage } from '../lib/errorMessages';
import { spacing, type ThemeColors, FS } from '../theme';
import { teamPickerLabel } from '../lib/teamLabel';

/**
 * Commissioner: Trade veto calculator. The commissioner enters a proposed
 * two-team trade (Sleeper does not publish pending trades) and the server
 * (modules/trade_veto.py) grades it for BOTH whole rosters at each team's own
 * posture, so a rebuilding team that sells a vet for youth or picks can lose
 * market value and still read fine. Nothing is computed here. A decision aid:
 * the league's rules decide. Mirrors web-next's VetoCalculator.
 */

interface TeamOption {
  rosterId: string;
  label: string;
  playerIds: Set<string>;
}

interface PoolData {
  teams: TeamOption[];
  rankings: RankedPlayer[];
  picks: DraftPickAsset[];
}

const MAX_RESULTS = 40;

type Styles = ReturnType<typeof createStyles>;

function useToneColor() {
  const { colors } = useThemeMode();
  return (band: VetoBand): string => {
    const tone = vetoBandTone(band);
    return tone === 'success' ? colors.success : tone === 'warning' ? colors.warning : tone === 'danger' ? colors.danger : colors.textTertiary;
  };
}

function AssetChips({ label, items, fromTeam, styles }: { label: string; items: string[]; fromTeam: string; styles: Styles }) {
  return (
    <View style={styles.bullets}>
      <AppText style={styles.caption}>{label}</AppText>
      {items.length ? (
        <View style={styles.chipRow}>
          {items.map((name, i) => (
            <View key={`${name}-${i}`} style={styles.chip}>
              <AppText style={styles.chipText}>{vetoAssetLabel(name, fromTeam)}</AppText>
            </View>
          ))}
        </View>
      ) : (
        <AppText style={styles.muted}>Nothing</AppText>
      )}
    </View>
  );
}

function SideCard({ side, hurt, otherName, styles, leagueId }: { side: VetoSide; hurt: boolean; otherName: string; styles: Styles; leagueId?: string }) {
  const { colors } = useThemeMode();
  const posture = vetoSideDirection(side);
  const standing = vetoStandingLine(side);
  const worst = vetoWorstPositionLine(side);
  return (
    <AccentCard accent={hurt ? colors.warning : colors.glassDivider}>
      <View style={styles.cardHead}>
        <View style={styles.flex}>
          <TeamNameLink leagueId={leagueId} rosterId={side.roster_id} name={side.team_name} textStyle={styles.teamName} />
          {standing ? <AppText style={styles.muted}>{standing}</AppText> : null}
        </View>
        {posture ? <ToneBadge label={posture} color={colors.textTertiary} /> : null}
      </View>
      <AssetChips label="Gives" items={side.sends} fromTeam={side.team_name} styles={styles} />
      <AssetChips label="Gets" items={side.receives} fromTeam={otherName} styles={styles} />
      <DashboardStatRow
        topic="commissioner"
        items={[
          { label: 'Market value', icon: 'pricetag-outline', value: formatSigned(side.market_delta), tone: vetoTileTone(side.market_delta) },
          { label: 'Lineup pts/wk', icon: 'pulse-outline', value: formatSigned(side.points_per_week, 1), tone: vetoTileTone(side.points_per_week) },
        ]}
      />
      {worst ? <AppText style={styles.body}>{worst}</AppText> : null}
    </AccentCard>
  );
}

function vetoTileTone(n: number): 'positive' | 'risk' | undefined {
  const tone = vetoDeltaTone(n);
  return tone === 'neutral' ? undefined : tone;
}

function OutrageMeter({ outrage, color, styles }: { outrage: number; color: string; styles: Styles }) {
  const pct = vetoMeterPercent(outrage);
  return (
    <View style={styles.meter} accessibilityRole="progressbar" accessibilityLabel="Outrage score" accessibilityValue={{ min: 0, max: 100, now: Math.round(pct) }}>
      <View style={styles.meterTrack} />
      <View style={[styles.meterFill, { width: `${pct}%`, backgroundColor: color }]} />
      {VETO_BAND_TICKS.map((tick) => (
        <View key={tick} style={[styles.meterTick, { left: `${tick}%` }]} />
      ))}
    </View>
  );
}

function VetoResult({ result, styles, leagueId }: { result: VetoCheckResponse; styles: Styles; leagueId?: string }) {
  const toneColor = useToneColor();
  const { colors } = useThemeMode();
  const [showLimits, setShowLimits] = useState(false);
  if (!vetoHasResult(result)) return null;
  const band = result.band as VetoBand;
  const color = toneColor(band);
  return (
    <View style={styles.stack}>
      <AccentCard accent={color}>
        <View style={styles.scoreRow}>
          <AppText style={[styles.score, { color }]} numberOfLines={1}>
            {Math.round(result.outrage ?? 0)}
            <AppText style={styles.muted}>{' / 100'}</AppText>
          </AppText>
          <View style={styles.badgeEnd}>
            <ToneBadge label={(VETO_BAND_LABEL[band] ?? result.label ?? band).split(':')[0]} color={color} />
          </View>
        </View>
        <OutrageMeter outrage={result.outrage ?? 0} color={color} styles={styles} />
        {result.advice ? <AppText style={styles.body}>{result.advice}</AppText> : null}
      </AccentCard>
      {(result.sides ?? []).map((side, i, all) => (
        <SideCard
          key={side.roster_id}
          side={side}
          hurt={String(side.roster_id) === String(result.hurt_roster_id)}
          otherName={all[1 - i]?.team_name ?? ''}
          styles={styles}
          leagueId={leagueId}
        />
      ))}
      {result.reasons?.length ? (
        <AccentCard accent={colors.glassDivider}>
          <SectionHeading title="Why" />
          {result.reasons.map((reason) => (
            <AppText key={reason} style={styles.bullet}>
              {'•'} {reason}
            </AppText>
          ))}
        </AccentCard>
      ) : null}
      {result.limits?.length ? (
        <View style={styles.bullets}>
          <PressableScale onPress={() => setShowLimits((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: showLimits }}>
            <AppText style={styles.link}>{showLimits ? 'Hide how this is calculated' : 'How this is calculated'}</AppText>
          </PressableScale>
          {showLimits
            ? result.limits.map((limit) => (
                <AppText key={limit} style={styles.muted}>
                  {limit}
                </AppText>
              ))
            : null}
        </View>
      ) : null}
    </View>
  );
}

function VetoBuilder({ leagueId, lens, pool, styles }: { leagueId: string; lens: string; pool: PoolData; styles: Styles }) {
  const [teamA, setTeamA] = useState('');
  const [teamB, setTeamB] = useState('');
  const [side, setSide] = useState<'a' | 'b'>('a');
  const [assetType, setAssetType] = useState<'players' | 'picks'>('players');
  const [search, setSearch] = useState('');
  const [aPlayers, setAPlayers] = useState<RankedPlayer[]>([]);
  const [bPlayers, setBPlayers] = useState<RankedPlayer[]>([]);
  const [aPicks, setAPicks] = useState<DraftPickAsset[]>([]);
  const [bPicks, setBPicks] = useState<DraftPickAsset[]>([]);

  const check = useMutation({
    mutationFn: (request: NonNullable<ReturnType<typeof buildVetoRequest>>) => api.postCommissionerVetoCheck(leagueId, request),
  });
  const { reset } = check;

  const activeTeam = pool.teams.find((t) => t.rosterId === (side === 'a' ? teamA : teamB));
  const nameOf = (id: string) => pool.teams.find((t) => t.rosterId === id)?.label ?? '';

  function chooseTeam(which: 'a' | 'b', id: string) {
    if (which === 'a') {
      setTeamA(id);
      setAPlayers([]);
      setAPicks([]);
      if (teamB === id) setTeamB('');
    } else {
      setTeamB(id);
      setBPlayers([]);
      setBPicks([]);
      if (teamA === id) setTeamA('');
    }
    reset();
  }

  const selectedPlayerIds = useMemo(() => new Set([...aPlayers, ...bPlayers].map((p) => p.player_id)), [aPlayers, bPlayers]);
  const selectedPickIds = useMemo(() => new Set([...aPicks, ...bPicks].map((p) => p.pick_id)), [aPicks, bPicks]);

  // `pool.rankings` is the top-300 window; a rostered player ranked below it
  // must still be findable, so server search matches are merged in.
  const [searchAttempt, setSearchAttempt] = useState(0);
  const searchState = useLeaguePlayerSearchState(leagueId, lens as ValuationLens, search, { attempt: searchAttempt });
  const searchMatches = searchState.players;
  const searchablePlayers = useMemo(() => mergeSearchMatches(pool.rankings, searchMatches), [pool.rankings, searchMatches]);

  const playerResults = useMemo(() => {
    if (!activeTeam) return [];
    const q = search.trim().toLowerCase();
    return searchablePlayers
      .filter((p) => activeTeam.playerIds.has(p.player_id) && !selectedPlayerIds.has(p.player_id))
      .filter((p) => !q || (p.name ?? '').toLowerCase().includes(q))
      .slice(0, MAX_RESULTS);
  }, [searchablePlayers, activeTeam, search, selectedPlayerIds]);

  const pickResults = useMemo(() => {
    if (!activeTeam) return [];
    const q = search.trim().toLowerCase();
    return pool.picks
      .filter((p) => String(p.owner_roster_id) === activeTeam.rosterId && !selectedPickIds.has(p.pick_id))
      .filter((p) => !q || (p.label ?? '').toLowerCase().includes(q))
      .slice(0, MAX_RESULTS);
  }, [pool.picks, activeTeam, search, selectedPickIds]);

  const request = buildVetoRequest({
    rosterA: teamA,
    rosterB: teamB,
    aPlayers: aPlayers.map((p) => p.player_id),
    bPlayers: bPlayers.map((p) => p.player_id),
    aPicks: aPicks.map((p) => p.pick_id),
    bPicks: bPicks.map((p) => p.pick_id),
    lens,
  });

  const teamOptions = pool.teams.map((t) => ({ key: t.rosterId, label: t.label }));

  function sendList(which: 'a' | 'b') {
    const players = which === 'a' ? aPlayers : bPlayers;
    const picks = which === 'a' ? aPicks : bPicks;
    const setPlayers = which === 'a' ? setAPlayers : setBPlayers;
    const setPicks = which === 'a' ? setAPicks : setBPicks;
    const title = `${nameOf(which === 'a' ? teamA : teamB) || (which === 'a' ? 'Team A' : 'Team B')} sends`;
    return (
      <View style={[styles.sendBox, side === which && styles.sendBoxActive]}>
        <AppText style={styles.caption}>{title}</AppText>
        {players.length + picks.length === 0 ? <AppText style={styles.muted}>None selected yet</AppText> : null}
        {players.map((p, i) => (
          <PlayerIdentityRow
            key={p.player_id}
            playerId={p.player_id}
            name={p.name}
            position={p.position}
            team={p.team}
            tier={p.tier}
            overallRating={p.overall_rating}
            onPress={() => {
              setPlayers((prev) => prev.filter((x) => x.player_id !== p.player_id));
              reset();
            }}
            showDivider={i < players.length - 1 || picks.length > 0}
          />
        ))}
        {picks.map((p, i) => (
          <DraftPickAssetRow
            key={p.pick_id}
            pickId={p.pick_id}
            round={p.round}
            label={vetoAssetLabel(p.label, p.owner_team_name)}
            projectedRange={p.projected_pick_range}
            pickTier={p.pick_tier}
            onPress={() => {
              setPicks((prev) => prev.filter((x) => x.pick_id !== p.pick_id));
              reset();
            }}
            showDivider={i < picks.length - 1}
          />
        ))}
      </View>
    );
  }

  const result = check.data;
  let outcome: React.ReactNode = null;
  if (check.isPending) {
    outcome = <SkeletonText label="the league’s teams" lines={3} />;
  } else if (check.error) {
    outcome = (
      <ErrorState
        title="Couldn't check this trade"
        message={toUserErrorMessage(check.error, 'Could not check this trade.')}
        onRetry={request ? () => check.mutate(request) : undefined}
      />
    );
  } else if (result) {
    if (result.status === 'locked') {
      outcome = (
        <PremiumLock
          feature="commissioner"
          title={result.upsell?.title || 'Check a trade before it processes'}
          cta={result.upsell?.cta}
          description={result.upsell?.body || 'The trade veto calculator is a Pro feature: it grades a proposed trade for both whole rosters.'}
        />
      );
    } else if (result.status === 'ok' && vetoHasResult(result)) {
      outcome = <VetoResult result={result} styles={styles} leagueId={leagueId} />;
    } else if (result.status === 'error' || result.status === 'unavailable') {
      outcome = (
        <ErrorState
          title="Couldn't check this trade"
          message={vetoStatusMessage(result)}
          onRetry={request ? () => check.mutate(request) : undefined}
        />
      );
    } else {
      outcome = <EmptyState icon="swap-horizontal-outline" title="Can't check this trade" subtitle={vetoStatusMessage(result)} />;
    }
  }

  return (
    <View style={styles.stack}>
      <AppText style={styles.caption}>Team A</AppText>
      <SegmentedTabBar scrollable options={teamOptions} active={teamA} onChange={(k) => chooseTeam('a', k)} />
      <AppText style={styles.caption}>Team B</AppText>
      <SegmentedTabBar scrollable options={teamOptions.filter((o) => o.key !== teamA)} active={teamB} onChange={(k) => chooseTeam('b', k)} />

      {teamA && teamB ? (
        <>
          {sendList('a')}
          {sendList('b')}
          <SegmentedTabBar<'a' | 'b'>
            scrollable
            options={[
              { key: 'a', label: `${nameOf(teamA)} sends` },
              { key: 'b', label: `${nameOf(teamB)} sends` },
            ]}
            active={side}
            onChange={(k) => {
              setSide(k);
              setSearch('');
            }}
          />
          <SegmentedTabBar<'players' | 'picks'>
            options={[
              { key: 'players', label: 'Players' },
              { key: 'picks', label: 'Picks' },
            ]}
            active={assetType}
            onChange={setAssetType}
          />
          <AppText style={styles.muted}>Tap an asset to add it. Tap a selected one to remove it.</AppText>
          <ExpandingSearch field value={search} onChange={setSearch} label={assetType === 'picks' ? 'Search picks' : 'Search players'} placeholder={assetType === 'picks' ? 'Search picks' : 'Search players'} />
          <View>
            {assetType === 'picks'
              ? pickResults.length
                ? pickResults.map((p, i) => (
                    <DraftPickAssetRow
                      key={p.pick_id}
                      pickId={p.pick_id}
                      round={p.round}
                      label={vetoAssetLabel(p.label, p.owner_team_name)}
                      projectedRange={p.projected_pick_range}
                      pickTier={p.pick_tier}
                      onPress={() => {
                        (side === 'a' ? setAPicks : setBPicks)((prev) => [...prev, p]);
                        reset();
                      }}
                      showDivider={i < pickResults.length - 1}
                    />
                  ))
                : <AppText style={styles.muted}>No picks to add.</AppText>
              : playerResults.length
                ? playerResults.map((p, i) => (
                    <PlayerIdentityRow
                      key={p.player_id}
                      playerId={p.player_id}
                      name={p.name}
                      position={p.position}
                      team={p.team}
                      tier={p.tier}
                      overallRating={p.overall_rating}
                      onPress={() => {
                        (side === 'a' ? setAPlayers : setBPlayers)((prev) => [...prev, p]);
                        reset();
                      }}
                      showDivider={i < playerResults.length - 1}
                    />
                  ))
                : searchState.pending
                  ? <SkeletonList label="matching players" count={3} />
                  : searchState.failed
                    ? <RefreshFailedStrip text="Couldn't search every player." onRetry={() => setSearchAttempt((n) => n + 1)} testID="veto-search-failed" />
                    : <AppText style={styles.muted}>No players to add.</AppText>}
          </View>
          <Button label="Check this trade" onPress={() => request && check.mutate(request)} disabled={!request} loading={check.isPending} />
        </>
      ) : (
        <AppText style={styles.muted}>Pick the two teams in the trade, then add what each one sends.</AppText>
      )}
      {outcome}
    </View>
  );
}

export default function VetoCalculator({ leagueId, lens }: { leagueId: string; lens: ValuationLens | string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  const [pool, setPool] = useState<PoolData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const [rankings, picks, rosters, profiles] = await Promise.all([
          api.getLeagueRankings(leagueId, { lens: lens as ValuationLens, limit: 300 }),
          api.getLeagueDraftPicks(leagueId, { lens: lens as ValuationLens }).catch(() => ({ picks: [] as DraftPickAsset[] })),
          api.getLeagueRosters(leagueId),
          api.getLeagueTeamProfiles(leagueId).catch(() => ({ profiles: {} as Record<string, TeamProfile> })),
        ]);
        if (cancelled) return;
        const teams = rosters.rosters
          .map((roster) => {
            const rosterId = String(roster.roster_id ?? '');
            const players = Array.isArray(roster.players) ? roster.players : [];
            const profile = profiles.profiles?.[rosterId];
            const label = teamPickerLabel(profile?.team_name, profile?.owner_name, `Team ${rosterId}`);
            return { rosterId, label, playerIds: new Set(players.map(String)) };
          })
          .filter((t) => t.rosterId)
          .sort((a, b) => a.label.localeCompare(b.label));
        setPool({ teams, rankings: rankings.players, picks: picks.picks });
      } catch (err) {
        if (!cancelled) setError(err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, leagueId, lens, attempt]);

  let body: React.ReactNode;
  if (!open) {
    body = <Button label="Check a proposed trade" variant="secondary" onPress={() => setOpen(true)} />;
  } else if (error) {
    body = (
      <ErrorState
        title="Couldn't load the league's teams"
        message={toUserErrorMessage(error, 'Could not load the league’s teams.')}
        onRetry={() => setAttempt((n) => n + 1)}
      />
    );
  } else if (loading || !pool) {
    body = <SkeletonText label="both rosters" lines={3} />;
  } else if (pool.teams.length < 2) {
    body = <EmptyState icon="people-outline" title="Not enough teams" subtitle="This league needs at least two teams with rosters." />;
  } else {
    body = <VetoBuilder leagueId={leagueId} lens={lens} pool={pool} styles={styles} />;
  }

  return (
    <View style={styles.section}>
      <SectionHeading
        title="Trade veto calculator"
        icon="calculator-outline"
        topic="commissioner"
        caption="Enter a proposed trade and see how lopsided it reads for each team's whole roster, at that team's own direction. A decision aid: the league's rules decide."
      />
      {body}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    section: { marginTop: spacing.xl, marginBottom: spacing.xl, paddingTop: spacing.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.glassDivider, gap: spacing.md },
    stack: { gap: spacing.md },
    flex: { flex: 1 },
    spinner: { padding: spacing.xl },
    cardHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm },
    badgeEnd: { flex: 1, alignItems: 'flex-end' },
    scoreRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
    meter: { height: 8, justifyContent: 'center' },
    meterTrack: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: 4, backgroundColor: colors.glassDivider },
    meterFill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 4 },
    meterTick: { position: 'absolute', top: -2, bottom: -2, width: 2, backgroundColor: colors.textTertiary, opacity: 0.6 },
    sendBox: { gap: spacing.xs, padding: spacing.md, borderRadius: 12, backgroundColor: colors.glass, borderColor: colors.glassBorder, borderWidth: 1, },
    sendBoxActive: { borderColor: colors.accent },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
    chip: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder, backgroundColor: colors.glass },
    chipText: { fontSize: FS.bodySm, color: colors.textPrimary },
    link: { fontSize: FS.label, fontWeight: '700', color: colors.accent },
    score: { fontSize: FS.hero, fontWeight: '900', lineHeight: 46 },
    teamName: { fontSize: FS.titleSm, fontWeight: '800', color: colors.textPrimary },
    body: { fontSize: FS.body, color: colors.textSecondary },
    muted: { fontSize: FS.label, color: colors.textTertiary },
    caption: { fontSize: FS.caption, fontWeight: '700', letterSpacing: 0.1, color: colors.textTertiary },
    bullets: { gap: spacing.xs },
    bullet: { fontSize: FS.bodySm, color: colors.textSecondary },
  });
}
