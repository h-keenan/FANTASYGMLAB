import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import HoldWhileClosing from './HoldWhileClosing';
import AppText from './AppText';
import Button from './Button';
import SimGlyph from './SimGlyph';
import {
  SimFold,
  SimPlayerChip,
  SimSeeAll,
  SimSectionTitle,
  SimSheet,
  SimTeamLink,
  SimToneBadge,
  createSimStyles,
  type SimCtx,
} from './SimGameParts';
import ListRow from './ListRow';
import { SimTeamLogo } from './SimTeamIdentity';
import { SimFace, SimFeedList } from './SimHomeParts';
import ToneBadge from './ToneBadge';
import { DASHED_BORDER } from '../lib/dashedBorder';
import { useThemeMode } from '../context/ThemeModeContext';
import {
  simMarginLine,
  simPlayoffStatusLabel,
  simStandingsWindow,
  type SimByeAlert,
  type SimGamePlayer,
  type SimHomeResponse,
  type SimTrendRow,
  type SimWaiverSuggestion,
} from '../lib/simGame';
import { compactCount } from '../lib/compactModule';
import { simByeParts, simInboxParts, simInjuryParts, simStandingsParts, simWaiverParts } from '../lib/simSummaries';
import type { SimTab } from '../lib/simGameFlow';
import {
  simByeRowView,
  simCoverRowView,
  simInjuryRowView,
  simOfferRowView,
  simRowName,
  simSpotlightPlayerView,
  simSpotlightRowView,
  simStandingRowView,
  simTransactionFeedItem,
  simTrendRowView,
  simWaiverRowView,
} from '../lib/simHomeView';
import { simPreview } from '../lib/simLayout';
import { spacing, type ThemeColors } from '../theme';
import { metaPartsFromLine } from '../lib/playerMetaFit';

type OnTab = (tab: SimTab) => void;

function LinkButton({ label, onPress }: { label: string; onPress: () => void }) {
  return <Button label={label} variant="ghost" onPress={onPress} style={{ alignSelf: 'flex-start' }} />;
}

/** The claim as a small button at the end of the player's own row (it used to take a whole row under it); the row still opens the player. */
/** Which player's Claim is reading the roster right now (that button shows its busy state; set by the Home page). */
export const SimClaimBusyContext = React.createContext<string | null>(null);

function ClaimAction({ player, onClaim }: { player: SimGamePlayer; onClaim: (p: SimGamePlayer) => void }) {
  const busyId = React.useContext(SimClaimBusyContext);
  return <Button label="Claim" accessibilityLabel={`Claim ${simRowName(player)}`} size="sm" variant="secondary" loading={busyId === player.id} onPress={() => onClaim(player)} />;
}

const styles0 = StyleSheet.create({ note: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xs } });

/** Upcoming byes that leave a starter hole, with the bench cover or free agents to claim. */
export function SimByeCard({ ctx, alerts, onTab, onClaim }: { ctx: SimCtx; alerts: SimByeAlert[]; onTab: OnTab; onClaim: (p: SimGamePlayer) => void }) {
  const { colors } = useThemeMode();
  const [all, setAll] = useState(false);
  if (alerts.length === 0) return null;
  const uncovered = alerts.filter((a) => !a.covered).length;
  const { shown, hidden } = simPreview(alerts, all, 2);
  return (
    <SimFold
      id="home.bye"
      glyph="bye"
      tone={uncovered ? 'warning' : 'success'}
      title="Bye-week cover"
      parts={simByeParts(alerts)}
    >
      {shown.map((a) => {
        const v = simByeRowView(a);
        const fill = a.covered ? [] : a.replacements.slice(0, all ? undefined : 1);
        return (
          <View key={`${a.week}-${a.player.id}`} testID="bye-alert">
            <ListRow
              avatar={<SimFace player={a.player} />}
              title={v.title}
              metaParts={metaPartsFromLine(a.player.pos, v.subtitle)}
              trailing={<ToneBadge label={v.badge ?? ''} color={colors.warning} size="xs" />}
              stackNarrow
              onPress={() => ctx.openPlayer(a.player)}
              accessibilityLabel={v.spoken}
              divider={Boolean(a.covered_by) || fill.length > 0}
            />
            {a.covered && a.covered_by ? (
              <ListRow
                avatar={<SimFace player={a.covered_by} />}
                {...simCoverRowView(a.covered_by, 'Covers')}
                  metaParts={metaPartsFromLine(a.covered_by.pos, simCoverRowView(a.covered_by, 'Covers').subtitle)}
                onPress={() => ctx.openPlayer(a.covered_by as SimGamePlayer)}
                accessibilityLabel={simCoverRowView(a.covered_by, 'Covers').spoken}
              />
            ) : (
              fill.map((r) => (
                <ListRow
                  key={r.id}
                  avatar={<SimFace player={r} />}
                  {...simCoverRowView(r, 'Free agent')}
                  metaParts={metaPartsFromLine(r.pos, simCoverRowView(r, 'Free agent').subtitle)}
                  action={<ClaimAction player={r} onClaim={onClaim} />}
                  onPress={() => ctx.openPlayer(r)}
                  accessibilityLabel={simCoverRowView(r, 'Free agent').spoken}
                  divider={false}
                />
              ))
            )}
          </View>
        );
      })}
      <SimSeeAll hidden={hidden} expanded={all} onToggle={() => setAll((v) => !v)} />
      {uncovered ? <LinkButton label="Open the waiver wire" onPress={() => onTab('players')} /> : null}
    </SimFold>
  );
}

/** Free agents who would improve your lineup, each with the factors behind the suggestion. */
export function SimWaiverCard({ ctx, suggestions, onClaim, onTab }: { ctx: SimCtx; suggestions: SimWaiverSuggestion[]; onClaim: (p: SimGamePlayer) => void; onTab: OnTab }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const [all, setAll] = useState(false);
  const { shown, hidden } = simPreview(suggestions, all, 2);
  return (
    <SimFold
      id="home.waivers"
      glyph="waiver"
      tone="success"
      title="Waiver targets"
      openOnPhone={suggestions.length > 0}
      parts={simWaiverParts(suggestions)}
    >
      {suggestions.length === 0 ? (
        <AppText style={common.small}>Nothing on the wire beats your roster right now. Check back after the next games.</AppText>
      ) : (
        shown.map((s) => {
          const v = simWaiverRowView(s, all);
          return (
            <View key={s.player.id} testID="waiver-suggestion">
              <ListRow
                avatar={<SimFace player={s.player} />}
                title={v.title}
                metaParts={metaPartsFromLine(s.player.pos, v.subtitle)}
                value={v.value}
                valueLabel={v.valueLabel}
                stackNarrow
                action={<ClaimAction player={s.player} onClaim={onClaim} />}
                onPress={() => ctx.openPlayer(s.player)}
                accessibilityLabel={v.spoken}
                divider={false}
              />
              {s.drop ? <AppText style={[common.muted, styles0.note]}>{`Your roster is full: drop ${simRowName(s.drop)} (${s.drop.pos})`}</AppText> : null}
            </View>
          );
        })
      )}
      <SimSeeAll hidden={hidden} expanded={all} onToggle={() => setAll((v) => !v)} />
      <LinkButton label="Browse every free agent" onPress={() => onTab('players')} />
    </SimFold>
  );
}

/** Trade offers waiting on you: one compact line each (who, give/get names, expiry); the Trades tab has the detail. */
export function SimInboxCard({ inbox, onTab }: { ctx?: SimCtx; inbox: SimHomeResponse['inbox']; onTab: OnTab }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const [all, setAll] = useState(false);
  if (!inbox || !inbox.open) return null;
  const { count, items } = inbox;
  const { shown, hidden } = simPreview(items, all, 2);
  return (
    <SimFold
      id="home.inbox"
      glyph="trade"
      tone={count ? 'accent' : 'muted'}
      title="Trade inbox"
      openOnPhone={count > 0}
      parts={simInboxParts(inbox)}
    >
      {count === 0 ? (
        <AppText style={common.small}>No offers waiting. AI managers send new ones most weeks.</AppText>
      ) : (
        shown.map((o) => {
          const v = simOfferRowView(o);
          return (
            <ListRow
              key={o.id}
              avatar={<SimTeamLogo name={o.from.name} seat={o.from.team_id} size="row" />}
              title={v.title}
              subtitle={v.subtitle}
              value={v.value}
              onPress={() => onTab('trades')}
              accessibilityLabel={v.spoken}
              testID="home-offer"
            />
          );
        })
      )}
      <SimSeeAll hidden={hidden} expanded={all} onToggle={() => setAll((v) => !v)} />
      <Button label={count ? 'Review offers' : 'Open Trades'} size="sm" variant={count ? 'primary' : 'secondary'} onPress={() => onTab('trades')} />
    </SimFold>
  );
}

/** Injured players on your roster, starters first. */
export function SimInjuriesCard({ ctx, injuries }: { ctx: SimCtx; injuries: SimHomeResponse['injuries'] }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const list = injuries ?? [];
  return (
    <SimFold
      id="home.injuries"
      glyph="injury"
      tone={list.length ? 'warning' : 'muted'}
      title="Injury report"
      parts={simInjuryParts(list)}
    >
      {list.length === 0 ? (
        <View style={common.row}>
          <SimGlyph name="check" color={colors.success} size={14} />
          <AppText style={[common.small, { color: colors.success }]}>Everyone on your roster is healthy.</AppText>
        </View>
      ) : (
        list.map((i, idx) => {
          const v = simInjuryRowView(i);
          return (
            <View key={i.player.id} testID="home-injury">
              <ListRow
                avatar={<SimFace player={i.player} />}
                title={v.title}
                metaParts={metaPartsFromLine(i.player.pos, v.subtitle)}
                trailing={<SimToneBadge label={v.badge ?? ''} tone="danger" />}
                onPress={() => ctx.openPlayer(i.player)}
                accessibilityLabel={v.spoken}
                divider={idx < list.length - 1}
              />
            </View>
          );
        })
      )}
    </SimFold>
  );
}

/** Where you sit and the playoff cut line: the six rows around the cut. */
export function SimStandingsCard({ ctx, standings, onTab }: { ctx: SimCtx; standings: SimHomeResponse['standings']; onTab: OnTab }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  if (!standings) return null;
  const rows = simStandingsWindow(standings.rows, 6);
  const margin = simMarginLine(standings);
  return (
    <SimFold
      id="home.standings"
      glyph="standings"
      tone={standings.in_playoffs ? 'success' : 'warning'}
      title="Playoff picture"
      openOnPhone
      parts={simStandingsParts(standings)}
    >
      {margin ? <AppText style={[common.small, { fontWeight: '800', color: standings.margin != null && standings.margin >= 0 ? colors.success : colors.warning }]}>{margin}</AppText> : null}
      <View accessibilityLabel="Standings snapshot">
        {rows.map((r) => {
          const v = simStandingRowView(r, standings.playoff_spots, simPlayoffStatusLabel(r.playoff_status));
          return (
            <View
              key={r.team_id}
              style={[
                r.is_you && { backgroundColor: colors.accentMuted },
                v.cut && { borderBottomWidth: 2, borderStyle: DASHED_BORDER, borderBottomColor: colors.success },
              ]}
            >
              <ListRow
                avatar={<SimTeamLogo name={r.name} seat={r.team_id} size="row" />}
                title={v.title}
                subtitle={v.subtitle}
                value={v.value}
                onPress={() => ctx.openTeam(r.team_id)}
                accessibilityLabel={v.spoken}
                divider={!v.cut}
                testID="home-standing-row"
              />
            </View>
          );
        })}
      </View>
      <AppText style={common.muted}>Dashed line: top {standings.playoff_spots} make the playoffs.</AppText>
      <LinkButton label="Full standings" onPress={() => onTab('league')} />
    </SimFold>
  );
}

/** Your hottest and coldest players, and who is hot on the wire: three short lists of kit rows. */
export function SimHotColdCard({ ctx, hotCold, onClaim }: { ctx: SimCtx; hotCold: SimHomeResponse['hot_cold']; onClaim: (p: SimGamePlayer) => void }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const [all, setAll] = useState(false);
  if (!hotCold) return null;
  const { hot, cold, wire } = hotCold;
  if (hot.length + cold.length + wire.length === 0) return null;
  const hidden = [hot, cold, wire].reduce((n, list) => n + Math.max(0, list.length - 3), 0);
  const strip = (list: SimTrendRow[], glyph: 'hot' | 'cold' | 'waiver', title: string, tone: 'danger' | 'accent' | 'success', claim = false) =>
    list.length === 0 ? null : (
      <View style={common.tight} key={title}>
        <SimSectionTitle glyph={glyph} tone={tone} title={title} />
        {(all ? list : list.slice(0, 3)).map((t, idx, arr) => {
          const v = simTrendRowView(t);
          return (
            <View key={t.player.id} testID="trend-row">
              <ListRow
                avatar={<SimFace player={t.player} />}
                title={v.title}
                metaParts={metaPartsFromLine(t.player.pos, v.subtitle)}
                value={v.value}
                valueLabel={v.valueLabel}
                action={claim ? <ClaimAction player={t.player} onClaim={onClaim} /> : undefined}
                onPress={() => ctx.openPlayer(t.player)}
                accessibilityLabel={v.spoken}
                divider={idx < arr.length - 1}
              />
            </View>
          );
        })}
      </View>
    );
  return (
    <SimFold id="home.hotcold" glyph="hot" tone="success" title="Hot and cold" parts={[{ key: 'hot', text: `${hot.length} hot`, tone: 'success' }, { key: 'cold', text: `${cold.length} cold`, tone: 'accent' }, { key: 'wire', text: wire.length ? `${wire.length} on the wire` : '' }]}>
      {strip(hot, 'hot', 'Heating up', 'success')}
      {strip(cold, 'cold', 'Cooling off', 'accent')}
      {strip(wire, 'waiver', 'Hot on the wire', 'success', true)}
      <SimSeeAll hidden={hidden} expanded={all} onToggle={() => setAll((v) => !v)} />
    </SimFold>
  );
}

/** The most interesting trade this week, then the latest moves around the league. Every row opens its story. */
export function SimLeagueMovesCard({ ctx, league, names, onTab }: { ctx: SimCtx; league: SimHomeResponse['league']; names: Record<string, string>; onTab: OnTab }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [all, setAll] = useState(false);
  const [spotOpen, setSpotOpen] = useState(false);
  if (!league) return null;
  const spot = league.spotlight;
  if (!spot && league.recent.length === 0) return null;
  const { shown, hidden } = simPreview(league.recent, all, 3);
  const moves = shown.map((m, i) => simTransactionFeedItem(m, i, names));
  const spotTeams = spot ? (
    <View style={styles.spotTeams}>
      <SimTeamLink teamId={spot.team_a.team_id} name={spot.team_a.name} isYou={spot.team_a.is_you} size='row' stacked />
      <SimGlyph name="trade" color={colors.textSecondary} size={18} />
      <SimTeamLink teamId={spot.team_b.team_id} name={spot.team_b.name} isYou={spot.team_b.is_you} size='row' stacked />
    </View>
  ) : null;
  const spotRow = spot ? simSpotlightRowView(spot) : null;
  return (
    <SimFold id="home.leaguemoves" glyph="league" tone="accent" title="Around the league" openOnPhone={Boolean(spot)} parts={[spot ? { key: 'spot', text: 'Trade to know', tone: 'accent', strong: true } : null, { key: 'mv', text: compactCount(league.recent.length, 'move'), tone: 'muted' }]}>
      {spot && spotRow ? (
        <View testID="trade-spotlight">
          <ListRow
            avatar={<SimGlyph name="trade" color={colors.accent} size={20} />}
            title={spotRow.title}
            subtitle={spotRow.subtitle}
            value={spotRow.value}
            valueLabel="Trade to know"
            onPress={() => setSpotOpen(true)}
            accessibilityLabel={spotRow.spoken}
            testID="trade-spotlight-open"
            divider={false}
          />
          {spotTeams}
          {spot.players.map((p, idx) => {
            const v = simSpotlightPlayerView(p);
            return (
              <ListRow
                key={`${p.role}-${p.id}`}
                avatar={<SimFace player={{ ...p, team: p.team ?? null }} />}
                title={v.title}
                subtitle={v.subtitle}
                trailing={<ToneBadge label={v.badge ?? ''} color={p.role === 'get' ? colors.success : colors.textTertiary} size="xs" />}
                onPress={() => ctx.openPlayer(p as unknown as SimGamePlayer)}
                accessibilityLabel={v.spoken}
                divider={idx < spot.players.length - 1}
              />
            );
          })}
          <HoldWhileClosing>
            {spotOpen ? (
              <SimSheet title={spot.headline} onClose={() => setSpotOpen(false)}>
                <View style={common.stack} testID="trade-spotlight-sheet">
                  <AppText style={common.muted}>{`Trade to know · Week ${spot.week}`}</AppText>
                  <AppText style={common.body}>{spot.text}</AppText>
                  {spotTeams}
                  {spot.players.map((p) => (
                    <View key={`${p.role}-${p.id}`} style={common.row}>
                      <ToneBadge label={p.role} color={p.role === 'get' ? colors.success : colors.textTertiary} size="xs" />
                      <SimPlayerChip player={p} size={32} quick />
                    </View>
                  ))}
                </View>
              </SimSheet>
            ) : null}
          </HoldWhileClosing>
        </View>
      ) : null}
      <SimFeedList items={moves} names={names} onOpenPlayer={ctx.openPlayer} onOpenTeam={ctx.openTeam} showWeek />
      <SimSeeAll hidden={hidden} expanded={all} onToggle={() => setAll((v) => !v)} />
      <LinkButton label="See the full feed" onPress={() => onTab('league')} />
    </SimFold>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    spotTeams: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', gap: spacing.sm, paddingVertical: spacing.sm },
  });
}
