import React, { useEffect, useMemo, useState, type ReactNode } from 'react';
import { tradeHubRouteParams } from '../lib/tradeIdeaTarget';
import { quietReasonLine } from '../lib/computedSurface';
import { Linking, StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import FreeLimitNote from './FreeLimitNote';
import InfoMark from './InfoMark';
import PlayerAvatarSlot from './PlayerAvatarSlot';
import { PlayerTap } from './PlayerOpenContext';
import PlayerName from './PlayerName';
import PressableScale from './PressableScale';
import SectionHeading from './SectionHeading';
import { Collapse } from './Presence';
import { SkeletonAlsoToday, SkeletonBentoGrid } from './Skeleton';
import { StatusRingMark } from './StatusHeader';
import Tile, { CategoryTile } from './Tile';
import ToneBadge from './ToneBadge';
import Delta from './Delta';
import { useExperienceCopy } from '../context/ExperienceLevelContext';
import { useThemeMode } from '../context/ThemeModeContext';
import type { DashboardEntitlementInfo } from '../lib/api';
import { trackUse } from '../lib/analytics';
import type { Decision, DecisionSwap } from '../lib/decisionQueue';
import { alsoToday, foldedKeys, moreToday, type AlsoTodayRow, type MoreTodayRow } from '../lib/todayFirst';
import { overviewTermKeys } from '../lib/beginnerWeekly';
import { playerSurname } from '../lib/playerNameDisplay';
import { statusRing } from '../lib/statusHeader';
import { BENTO_GAP, BENTO_SLOTS } from '../lib/todayBento';
import { isQuietRow, quietLine, wordClamp, type OverviewAction, type OverviewDetail, type OverviewKey, type OverviewPlayer, type OverviewRow, type TodayOverview as Overview } from '../lib/todayOverview';
import { LINK_HIT_SLOP, layout, radii, spacing, type ThemeColors, FS } from '../theme';
import { cardSurface } from './GlassCard';
import { Icon } from './Icon';

function ref(p: OverviewPlayer) {
  return { id: p.id, name: p.name, position: p.position, team: p.team, tier: p.tier };
}

/** The Matchup params that open the lineup planner on this swap (or on every suggested move when `swap` is null). */
function swapParams(leagueId: string, leagueName: string, swap: DecisionSwap | null): object {
  return swap?.out?.id && swap.replacement?.id ? { leagueId, leagueName, plan: 'swap', out: swap.out.id, in: swap.replacement.id } : { leagueId, leagueName, plan: 'all' };
}

/** Which tiles carry their action inside the tile; the rest (no room on a half tile) open it in the tap panel. */
const INLINE_ACTION: ReadonlySet<OverviewKey> = new Set(['lineup', 'waivers', 'trades']);

/**
 * Today's "This week" overview (docs/ui-patterns.md, "This week overview"): ALWAYS the same six rows (Lineup, Waiver adds,
 * Trades, News, Next week, Playoffs) under the matchup hero as glass tiles (a two-column bento: Lineup + Playoffs, a wide
 * Waiver tile, a wide Trade tile, News + Next week); each has a status dot, a big figure or the player faces, and at most
 * one action. Tapping a tile opens its detail panel under its row. Rows never disappear: unavailable data is a muted reason. What the rows do not
 * cover sits behind "See all" -> GM Plan. The model is lib/todayOverview.ts (byte-identical twin of the web's).
 * `newsBody` is the full roster-news feed behind the News tile's tap (`forceNewsOpen` opens it, for the `alerts` focus).
 * Web twin: components/TodayOverview.tsx.
 */
export default function TodayOverview({
  overview,
  leagueId,
  leagueName,
  onNavigate,
  onReadAlert,
  newsBody,
  forceNewsOpen = false,
  pending = false,
  proUpsell,
  entitlement,
  quietReason,
  heroKind = null,
  showHandled: _showHandled,
  noFaces: _noFaces,
}: {
  /** The kind of the "Do this first" decision above (lib/todayFirst.ts): its row is not drawn again below. `null`: no hero, every act row is listed. */
  heroKind?: Decision['kind'] | null;
  /** Accepted for callers written for the flat look; the tiles always show their handled state. */
  showHandled?: boolean;
  /** The sample league: its made-up players have no photos. */
  noFaces?: boolean;
  /** The dashboard's `quiet_reason`: said as one muted line when every tile is quiet. */
  quietReason?: string | null;
  overview: Overview;
  leagueId: string;
  leagueName: string;
  onNavigate: (name: string, params?: object) => void;
  /** Marks a news item read (its action was tapped). */
  onReadAlert?: (alertKey: string) => void;
  newsBody?: ReactNode;
  forceNewsOpen?: boolean;
  /** The matchup read has not settled: hold the place so nothing jumps when the tiles fill in. */
  pending?: boolean;
  proUpsell?: { hidden: number } | null;
  entitlement?: DashboardEntitlementInfo | null;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const copy = useExperienceCopy();
  const hidden = proUpsell?.hidden ?? 0;
  // The one tile whose detail panel is open (a tap toggles it; the `alerts` focus opens News).
  const [openKey, setOpenKey] = useState<OverviewKey | null>(forceNewsOpen ? 'news' : null);
  useEffect(() => {
    if (forceNewsOpen) setOpenKey('news');
  }, [forceNewsOpen]);
  useEffect(() => {
    if (hidden > 0) trackUse('more_next_moves', 'gate_seen', { tier: 'free' });
  }, [hidden]);

  if (pending) {
    return (
      <View style={styles.block}>
        <SkeletonAlsoToday />
        <SkeletonBentoGrid />
      </View>
    );
  }

  const act = (a: OverviewAction) => {
    switch (a.target) {
      case 'matchup':
        if (a.alertKey) onReadAlert?.(a.alertKey);
        return onNavigate('Matchup', swapParams(leagueId, leagueName, a.swap));
      case 'waivers':
        return onNavigate('Waivers', { leagueId, leagueName, ...(a.playerId ? { playerId: a.playerId } : {}) });
      case 'trade_hub':
        return onNavigate('Trades', tradeHubRouteParams(leagueId, leagueName, a.playerId));
      case 'gm_plan':
        return onNavigate('GmPlan', { leagueId, leagueName });
      case 'my_team':
        return onNavigate('MyTeam', { leagueId, leagueName });
      default:
        if (a.alertKey) onReadAlert?.(a.alertKey);
        if (a.link) void Linking.openURL(a.link);
    }
  };

  const renderDetail = (d: OverviewDetail, i: number) => (
    <View key={`${d.text}-${i}`} style={styles.detail} testID="overview-detail">
      {d.player ? (
        <PlayerTap player={ref(d.player)} style={styles.detailTap}>
          <PlayerAvatarSlot player={ref(d.player)} tier="row" />
          <AppText style={styles.detailText}>{d.text}</AppText>
        </PlayerTap>
      ) : (
        <AppText style={styles.detailText}>{d.text}</AppText>
      )}
      {d.swap ? <Button label="Swap" size="sm" variant="secondary" onPress={() => onNavigate('Matchup', swapParams(leagueId, leagueName, d.swap))} /> : null}
    </View>
  );

  /** Overlapped player faces (the shared avatar slot) with a "+N" bubble. */
  const faces = (players: OverviewPlayer[], more = 0) =>
    players.length === 0 ? null : (
      <View style={styles.faces} testID="overview-faces">
        {players.map((p, i) => (
          <View key={p.id ?? `${p.name}-${i}`} style={{ marginLeft: i === 0 ? 0 : -8 }}>
            <PlayerAvatarSlot player={ref(p)} tier="dense" nonInteractive="the tile's toggle is the tap target" />
          </View>
        ))}
        {more > 0 ? (
          <View style={styles.more}>
            <AppText style={styles.moreText}>+{more}</AppText>
          </View>
        ) : null}
      </View>
    );

  const status = (r: OverviewRow) => (
    <AppText style={[styles.statusText, r.state === 'muted' && { color: colors.textSecondary }]} testID="overview-status">
      {r.status}
    </AppText>
  );
  // The status the header dot used to carry, now a small chip under the figure (a check + "Set", a chevron + "Bye": the shared Icon, never a typed glyph). Only rows with a real status.
  const statusChip = (r: OverviewRow) => {
    let chip: { text: string; up: boolean; icon: 'check' | 'chevron-down' } | null = null;
    // A lineup in trouble says so ONCE, through the swap it shows (never again as a chip); only "Set" is a chip.
    if (r.key === 'lineup' && r.big && r.state === 'ok') chip = { text: 'Set', up: true, icon: 'check' };
    if (r.key === 'nextWeek' && r.big) chip = r.state === 'ok' ? { text: 'Clear', up: true, icon: 'check' } : r.state === 'act' ? { text: 'Bye', up: false, icon: 'chevron-down' } : null;
    if (!chip) return null;
    const color = chip.up ? colors.deltaUp : colors.deltaDown;
    return (
      <View testID="overview-status-chip" style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.xs, backgroundColor: `${color}26`, borderColor: `${color}61`, borderWidth: 1, borderRadius: radii.pill, paddingHorizontal: spacing.sm, paddingVertical: 1 }}>
        <Icon name={chip.icon} size="sm" color={color} />
        <AppText style={{ color, fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.1 }} numberOfLines={1}>
          {chip.text.toUpperCase()}
        </AppText>
      </View>
    );
  };
  // A "+14 value" trade chip is a real value delta: the shared Delta pill. Any other chip ("Bid $3-$6") stays a badge.
  const headChip = (r: OverviewRow) => {
    const m = r.key === 'trades' ? /^([+\u2212-])\s?(\d[\d,]*(?:\.\d+)?)\s+value\b/i.exec(r.chip ?? '') : null;
    if (m) {
      const n = Number(m[2].replace(/,/g, ''));
      return <Delta value={m[1] === '+' ? n : -n} pill label="value" size={FS.caption} testID="overview-chip" />;
    }
    return <ToneBadge label={r.chip ?? ''} color={r.key === 'waivers' ? colors.money : colors.accent} size="xs" shrink />;
  };
  const big = (r: OverviewRow, color?: string) => (
    <View style={styles.bigWrap}>
      <AppText style={[styles.big, color ? { color } : null]} numberOfLines={1} testID="overview-big">
        {r.big}
      </AppText>
      {r.caption ? (
        <AppText style={styles.caption} testID="overview-caption">
          {r.caption}
        </AppText>
      ) : null}
      {statusChip(r)}
    </View>
  );
  const actionButton = (r: OverviewRow) => (r.action ? <Button label={r.action.label} size="sm" variant={r.state === 'act' ? 'primary' : 'secondary'} onPress={() => act(r.action as OverviewAction)} /> : null);

  const renderBody = (r: OverviewRow): ReactNode => {
    const inline = INLINE_ACTION.has(r.key) ? actionButton(r) : null;
    switch (r.key) {
      case 'lineup': {
        if (!r.big && !r.reason) return status(r);
        if (r.state !== 'act') {
          // Fine: "6/6 starters active" + "Set" chip, with a compact stack of the starters' faces on the right.
          return (
            <View style={styles.lineupRow}>
              {big(r)}
              {faces(r.faces, r.facesMore)}
            </View>
          );
        }
        const swap = r.swap;
        const pair = swap?.out && swap.replacement ? { out: swap.out, rep: swap.replacement } : null;
        const gain = swap?.gain != null && swap.gain > 0 ? `+${swap.gain.toFixed(1)} pts` : null;
        return (
          <>
            {r.big ? (
              <View style={styles.lineupRow} testID="overview-issue">
                <AppText style={styles.issueFigure} numberOfLines={1} testID="overview-big">
                  {r.big}
                </AppText>
                <AppText style={[styles.caption, { color: colors.accent, fontWeight: '700' }]} testID="overview-see-all-issues">
                  see all
                </AppText>
              </View>
            ) : null}
            <View style={styles.tradeRow} testID={r.big ? undefined : 'overview-issue'}>
              {pair ? (
                <View style={styles.tradeFaces} testID="overview-swap-faces">
                  <PlayerAvatarSlot player={ref(pair.out)} tier="card" nonInteractive="the tile's toggle is the tap target" />
                  <Icon name="arrow-right" size="sm" color={colors.textTertiary} />
                  <PlayerAvatarSlot player={ref(pair.rep)} tier="card" nonInteractive="the tile's toggle is the tap target" />
                </View>
              ) : (
                faces(r.faces.slice(0, 3), Math.max(0, r.faces.length - 3) + r.facesMore)
              )}
              <View style={styles.leadText}>
                <AppText style={styles.swapLine} testID="overview-swap">
                  {pair ? `${playerSurname(pair.out.name)} \u2192 ${playerSurname(pair.rep.name)}` : r.reason}
                </AppText>
                {gain ? (
                  <AppText style={[styles.caption, { color: colors.deltaUp, fontWeight: '800' }]} testID="overview-swap-gain">
                    {gain}
                  </AppText>
                ) : null}
              </View>
              {inline}
            </View>
          </>
        );
      }
      case 'playoffs': {
        if (!r.big) return status(r);
        const tone = r.state === 'ok' ? 'success' : r.state === 'act' ? 'warning' : 'muted';
        return (
          <>
            <View style={styles.ringRow}>
              {r.ring != null ? <StatusRingMark ring={statusRing(r.ring, `${r.ring}%`, `Playoff odds ${r.ring}%`, tone)} size={52} /> : null}
              {big(r)}
            </View>
            {r.reason ? (
              <AppText style={[styles.reason, { marginTop: 'auto' }]} testID="overview-reason">
                {r.reason}
              </AppText>
            ) : null}
          </>
        );
      }
      case 'waivers': {
        const lead = r.players[0];
        if (!lead) return status(r);
        return (
          <>
            <View style={styles.leadRow}>
              <PlayerAvatarSlot player={ref(lead)} tier="card" nonInteractive="the tile's toggle is the tap target" />
              <View style={styles.leadText}>
                <PlayerName name={lead.name} short style={styles.leadName} />
                {r.caption ? (
                  <AppText style={styles.caption} numberOfLines={1}>
                    {r.caption}
                  </AppText>
                ) : null}
              </View>
              {r.drop ? (
                <View style={styles.drop} testID="overview-drop">
                  <Icon name="arrow-right" size="sm" color={colors.textTertiary} />
                  <PlayerAvatarSlot player={ref(r.drop)} tier="dense" nonInteractive="the tile's toggle is the tap target" />
                  <View style={styles.dropText}>
                    <AppText style={styles.dropLabel}>drop</AppText>
                    <PlayerName name={r.drop.name} short style={styles.dropName} />
                  </View>
                </View>
              ) : null}
            </View>
            <View style={styles.bottomRow}>
              <AppText style={[styles.reason, { flex: 1 }]} testID="overview-reason">
                {r.reason ?? r.status}
              </AppText>
              {inline}
            </View>
          </>
        );
      }
      case 'trades': {
        if (r.state !== 'act') {
          return (
            <>
              {status(r)}
              {r.caption ? (
                <AppText style={styles.caption} numberOfLines={1} testID="overview-caption">
                  {r.caption}
                </AppText>
              ) : null}
            </>
          );
        }
        return (
          <View style={styles.tradeRow}>
            <View style={styles.tradeFaces}>
              {faces(r.give)}
              <Icon name="swap" size="sm" color={colors.textTertiary} />
              {faces(r.get)}
            </View>
            <View style={styles.leadText}>
              <AppText style={styles.leadNameText} numberOfLines={1}>
                {r.partner ? `with ${r.partner}` : r.status}
              </AppText>
              {r.caption ? (
                <AppText style={styles.caption} testID="overview-caption">
                  {r.caption}
                </AppText>
              ) : null}
            </View>
            {inline}
          </View>
        );
      }
      case 'news': {
        const p = r.players[0];
        if (!p) return status(r);
        return (
          <View style={styles.newsRow}>
            <PlayerAvatarSlot player={ref(p)} tier="row" nonInteractive="the tile's toggle is the tap target" />
            <View style={styles.leadText}>
              <AppText style={styles.newsHeadline} testID="overview-status">
                {wordClamp(r.status)}
              </AppText>
              {r.reason ? (
                <AppText style={[styles.reason, { paddingTop: 2, fontWeight: '600' }]} testID="overview-relevance">
                  {r.reason}
                </AppText>
              ) : null}
              {r.caption ? (
                <AppText style={[styles.caption, { paddingTop: 2 }]} numberOfLines={1} testID="overview-caption">
                  {r.caption}
                </AppText>
              ) : null}
            </View>
          </View>
        );
      }
      default:
        // nextWeek
        if (!r.big) return status(r);
        return (
          <>
            {big(r, r.state === 'act' ? colors.warning : undefined)}
            <View style={styles.bottomRow}>{faces(r.faces)}</View>
          </>
        );
    }
  };

  const byKey = new Map(overview.rows.map((r) => [r.key, r] as const));
  // Rows with something to do live in the hero or the Also today group below; their tiles are not drawn.
  const also = alsoToday(overview, heroKind);
  const more = moreToday(overview);
  const folded = new Set([...foldedKeys(overview, heroKind), ...more.map((m) => m.key)]);
  // The detail panel opens full width under the tile's grid row: after the second half tile, or right after a wide one.
  const tiles: ReactNode[] = [];
  let panel: ReactNode = null;
  let col = 0;
  // A run of quiet wide tiles is ONE glass card of rows (web .tile-group).
  let run: ReactNode[] = [];
  const flushRun = () => {
    if (run.length === 0) return;
    tiles.push(<View key={`group-${tiles.length}`} style={styles.tileGroup} testID="overview-status-rows">{run}</View>);
    run = [];
  };
  for (const slot of BENTO_SLOTS) {
    const r = byKey.get(slot.key);
    if (!r || folded.has(r.key)) continue;
    const body = r.key === 'news' && newsBody ? newsBody : null;
    const panelAction = r.action && !INLINE_ACTION.has(r.key) ? actionButton(r) : null;
    const hasPanel = r.details.length > 0 || body != null || panelAction != null;
    const open = openKey === r.key && hasPanel;
    const wideQuiet = slot.span === 2 && isQuietRow(r);
    const tile = (
      <Tile
        key={r.key}
        grouped={wideQuiet}
        kicker={r.key === 'waivers' && r.label === 'Waiver adds' ? 'Waiver add' : r.label}
        state={r.state}
        span={slot.span}
        quiet={isQuietRow(r)}
        summary={quietLine(r)}
        testID={`overview-${r.key}`}
        label={`${r.label}: ${r.status}`}
        onToggle={hasPanel ? () => setOpenKey((cur) => (cur === r.key ? null : r.key)) : undefined}
        expanded={hasPanel ? open : undefined}
        category={slot.key}
        info={overviewTermKeys(r).length > 0 ? <InfoMark label={r.label} glossary={overviewTermKeys(r)} beginnerOnly /> : undefined}
        trailing={r.chip && r.state === 'act' ? headChip(r) : undefined}
      >
        {renderBody(r)}
      </Tile>
    );
    if (wideQuiet) {
      if (run.length > 0) run.push(<View key={`sep-${r.key}`} style={styles.alsoDivider} />);
      run.push(tile);
    } else {
      flushRun();
      tiles.push(tile);
    }
    if (open) {
      panel = (
        <View key={`${r.key}-panel`} style={styles.panel} testID={`overview-${r.key}-panel`}>
          {r.details.map(renderDetail)}
          {panelAction ? <View style={styles.panelAction}>{panelAction}</View> : null}
          {body}
        </View>
      );
    }
    col += slot.span;
    if (col >= 2) {
      col = 0;
      if (panel) {
        flushRun();
        tiles.push(panel);
        panel = null;
      }
    }
  }
  flushRun();
  if (panel) tiles.push(panel);

  const alsoChip = (chip: NonNullable<AlsoTodayRow['chip']>) =>
    chip.kind === 'value' && chip.value != null ? (
      <Delta value={chip.value} pill label="value" size={FS.caption} testID="today-also-chip" />
    ) : (
      <ToneBadge label={chip.label} color={chip.kind === 'bid' ? colors.money : colors.accent} size="xs" shrink />
    );
  /** What a tapped Also today row opens: the reason, the cut, the swap faces, every other swap, the news feed and the one action. */
  const alsoPanel = (r: OverviewRow) => {
    const action = r.action ? actionButton(r) : null;
    const body = r.key === 'news' ? newsBody : null;
    return (
      <View style={styles.alsoPanel} testID={`today-also-${r.key}-panel`}>
        {r.key === 'trades' && (r.give.length > 0 || r.get.length > 0) ? (
          <View style={styles.tradeFaces}>
            {faces(r.give)}
            <Icon name="swap" size="sm" color={colors.textTertiary} />
            {faces(r.get)}
          </View>
        ) : null}
        {r.key !== 'lineup' && r.reason ? (
          <AppText style={styles.reason} testID="overview-reason">
            {r.reason}
          </AppText>
        ) : null}
        {r.key === 'waivers' && r.drop ? (
          <View style={styles.detail} testID="overview-drop">
            <PlayerAvatarSlot player={ref(r.drop)} tier="row" nonInteractive="the row is the toggle" />
            <AppText style={styles.detailText}>Drop</AppText>
            <PlayerName name={r.drop.name} short style={styles.dropName} />
          </View>
        ) : null}
        {r.details.map(renderDetail)}
        {action ? <View style={styles.panelAction}>{action}</View> : null}
        {body}
      </View>
    );
  };
  const renderGroup = (heading: string, prefix: string, rows: ReadonlyArray<AlsoTodayRow | MoreTodayRow>) =>
    rows.length > 0 ? (
      <View style={styles.also} testID={prefix}>
        <SectionHeading title={heading} icon={heading === 'More' ? 'ellipsis-horizontal-circle-outline' : 'list-outline'} topic="today" />
        <View style={styles.alsoSurface}>
          {rows.map((row, i) => {
            const r = byKey.get(row.key) as OverviewRow;
            const open = openKey === row.key;
            const expandable = r.details.length > 0 || r.action != null || Boolean(r.reason) || (r.key === 'news' && newsBody != null);
            return (
              <View key={row.key} style={i > 0 ? styles.alsoDivider : null} testID={`${prefix}-row`}>
                <PressableScale
                  accessibilityRole="button"
                  accessibilityState={expandable ? { expanded: open } : undefined}
                  accessibilityLabel={[row.title, row.sub, row.chip?.label].filter(Boolean).join('. ')}
                  onPress={expandable ? () => setOpenKey(open ? null : row.key) : undefined}
                  style={styles.alsoRow}
                  testID={`today-also-${row.key}-toggle`}
                >
                  <CategoryTile category={row.key} />
                  {faces(row.players)}
                  <View style={styles.leadText}>
                    <View style={styles.alsoTitle} testID="today-also-title">
                      {row.parts.map((part, j) =>
                        'player' in part ? <PlayerName key={j} name={part.player} short style={styles.alsoTitleText} /> : <AppText key={j} style={styles.alsoTitleText}>{part.text.trim()}</AppText>,
                      )}
                    </View>
                    {row.sub ? <AppText style={styles.caption}>{row.sub}</AppText> : null}
                  </View>
                  {row.chip ? alsoChip(row.chip) : null}
                  {expandable ? <Icon name={open ? 'chevron-down' : 'chevron-right'} size="md" color={colors.textTertiary} /> : null}
                </PressableScale>
                <Collapse open={open}>{open ? alsoPanel(r) : null}</Collapse>
              </View>
            );
          })}
        </View>
      </View>
    ) : null;
  const alsoGroup = renderGroup('Also today', 'today-also', also);
  const moreGroup = renderGroup('More', 'today-more', more);

  const { overflow } = overview;
  const anyAct = overview.rows.some((r) => r.state === 'act');
  const quietReasonText = quietReasonLine(quietReason, overview.rows.length > 0 && overview.rows.every((r) => r.state !== 'act'));
  return (
    <View style={styles.block} testID="today-overview">
      {alsoGroup}
      {moreGroup}
      {also.length > 0 || more.length > 0 ? null : (
        <SectionHeading
          title="This week"
          icon="calendar-outline"
          topic="today"
          info={
            <InfoMark
              label="Your week at a glance"
              beginnerOnly
              glossary={['playoffs']}
              lines={[copy.help('dashboardGamePlan'), anyAct ? null : copy.help('dashboardNothingUrgent')]}
            />
          }
        />
      )}
      <View style={styles.grid} testID="overview-rows">
        {tiles}
      </View>
      {quietReasonText ? (
        <AppText style={styles.quietReason} testID="overview-quiet-reason">
          {quietReasonText}
        </AppText>
      ) : null}
      <PressableScale accessibilityRole="link" accessibilityLabel={overflow.count > 0 ? `See all ${overflow.count} more in the GM Plan` : 'Open the full GM Plan'} onPress={() => onNavigate('GmPlan', { leagueId, leagueName })} hitSlop={LINK_HIT_SLOP} style={styles.seeAll} testID="overview-see-all">
        <View style={styles.leadText}>
          <AppText style={styles.link}>{overflow.count > 0 ? `${overflow.count} more in GM Plan` : 'Full GM Plan'}</AppText>
          {overflow.count > 0 && overflow.lead ? (
            <AppText style={styles.lead} testID="overview-overflow-lead">
              {overflow.lead}
            </AppText>
          ) : null}
        </View>
        <Icon name="chevron-right" size="md" color={colors.accent} />
      </PressableScale>
      {proUpsell ? (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={`${hidden} more move${hidden === 1 ? '' : 's'} on Pro. Upgrade`}
          onPress={() => onNavigate('Paywall')}
          style={styles.upsell}
          testID="more-moves-upsell"
        >
          <AppText style={styles.upsellText}>
            {hidden} more move{hidden === 1 ? '' : 's'} on Pro
          </AppText>
          <AppText style={styles.upsellCta}>Upgrade <Icon name="chevron-right" size="sm" color={colors.premium} /></AppText>
        </PressableScale>
      ) : entitlement ? (
        <FreeLimitNote kind="window" noun="next moves" limit={entitlement.free_limit} total={entitlement.visible_count + entitlement.hidden_count} shown={entitlement.visible_count} isPremium={entitlement.is_premium} />
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    block: { gap: spacing.sm },
    grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: BENTO_GAP },
    panel: { width: '100%', gap: spacing.sm, padding: layout.cardPadding, ...cardSurface(colors) },
    panelAction: { flexDirection: 'row' },
    detail: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    detailTap: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    detailText: { flex: 1, minWidth: 0, color: colors.textSecondary, fontSize: FS.bodySm },
    statusText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
    bigWrap: { minWidth: 0, flexShrink: 1 },
    big: { fontSize: FS.display, fontWeight: '800', lineHeight: 40, color: colors.textPrimary },
    caption: { fontSize: FS.label, color: colors.textTertiary },
    reason: { fontSize: FS.label, color: colors.textSecondary },
    bottomRow: { marginTop: 'auto', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    ringRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    faces: { flexDirection: 'row', alignItems: 'center' },
    more: { marginLeft: -spacing.sm, width: 28, height: 28, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceSolid, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder },
    moreText: { fontSize: FS.caption, fontWeight: '800', color: colors.textSecondary },
    leadRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    leadText: { flex: 1, minWidth: 0 },
    leadName: { fontSize: FS.bodyLg, fontWeight: '800', color: colors.textPrimary },
    leadNameText: { fontSize: FS.bodyLg, fontWeight: '800', color: colors.textPrimary },
    drop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 0, maxWidth: 130 },
    dropText: { minWidth: 0, flexShrink: 1 },
    dropLabel: { fontSize: FS.caption, color: colors.textTertiary },
    dropName: { fontSize: FS.caption, color: colors.textSecondary },
    tradeRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    tradeFaces: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 0 },
    newsRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    lineupRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    issue: { minWidth: 0, gap: 4 },
    issueFigure: { fontSize: FS.title, fontWeight: '800', lineHeight: 24, color: colors.warning },
    swapLine: { fontSize: FS.body, fontWeight: '800', lineHeight: 20, color: colors.textPrimary },
    newsHeadline: { minWidth: 0, fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
    seeAll: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    also: { gap: spacing.sm },
    tileGroup: { width: '100%', overflow: 'hidden', ...cardSurface(colors) },
    alsoSurface: { overflow: 'hidden', ...cardSurface(colors) },
    alsoDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    alsoRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
    alsoTitle: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 4 },
    alsoTitleText: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
    alsoPanel: { gap: spacing.sm, paddingHorizontal: spacing.md, paddingBottom: spacing.md },
    quietReason: { fontSize: FS.bodySm, color: colors.textTertiary },
    lead: { color: colors.textSecondary, fontSize: FS.bodySm },
    link: { color: colors.accent, fontWeight: '700', fontSize: FS.body },
    upsell: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, minHeight: 44, paddingHorizontal: spacing.md, ...cardSurface(colors), borderColor: colors.premium },
    upsellText: { color: colors.textPrimary, fontWeight: '700', flexShrink: 1 },
    upsellCta: { color: colors.premium, fontWeight: '700' },
  });
}
