import React, { useEffect, useMemo, useState, type ReactNode } from 'react';
import { quietReasonLine } from '../lib/computedSurface';
import { Linking, StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import FreeLimitNote from './FreeLimitNote';
import InfoMark from './InfoMark';
import PlayerAvatarSlot from './PlayerAvatarSlot';
import PlayerName from './PlayerName';
import PressableScale from './PressableScale';
import SectionHeading from './SectionHeading';
import { Collapse } from './Presence';
import { SkeletonAlsoToday } from './Skeleton';
import Delta from './Delta';
import { useExperienceCopy } from '../context/ExperienceLevelContext';
import { useThemeMode } from '../context/ThemeModeContext';
import type { DashboardEntitlementInfo } from '../lib/api';
import { trackUse } from '../lib/analytics';
import type { Decision, DecisionSwap } from '../lib/decisionQueue';
import { alsoToday, foldedKeys, moreToday, type AlsoTodayRow, type MoreTodayRow } from '../lib/todayFirst';
import { type OverviewAction, type OverviewDetail, type OverviewKey, type OverviewPlayer, type OverviewRow, type TodayOverview as Overview } from '../lib/todayOverview';
import { LINK_HIT_SLOP, radii, spacing, type ThemeColors, FS } from '../theme';
import { Icon } from './Icon';

function ref(p: OverviewPlayer) {
  return { id: p.id, name: p.name, position: p.position, team: p.team, tier: p.tier };
}

/** The Matchup params that open the lineup planner on this swap (or on every suggested move when `swap` is null). */
function swapParams(leagueId: string, leagueName: string, swap: DecisionSwap | null): object {
  return swap?.out?.id && swap.replacement?.id ? { leagueId, leagueName, plan: 'swap', out: swap.out.id, in: swap.replacement.id } : { leagueId, leagueName, plan: 'all' };
}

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
  showHandled = false,
  noFaces = false,
}: {
  /** The kind of the "Do this first" decision above (lib/todayFirst.ts): its row is not drawn again below. `null`: no hero, every act row is listed. */
  heroKind?: Decision['kind'] | null;
  /** List handled rows under Status (no hero lists them under All clear). */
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
        return onNavigate('Trades', { leagueId, leagueName, ...(a.playerId ? { playerId: a.playerId } : {}) });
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
      {d.player ? <PlayerAvatarSlot player={ref(d.player)} tier="row" /> : null}
      <AppText style={styles.detailText}>{d.text}</AppText>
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

  const actionButton = (r: OverviewRow) => (r.action ? <Button label={r.action.label} size="sm" variant={r.state === 'act' ? 'primary' : 'secondary'} onPress={() => act(r.action as OverviewAction)} /> : null);

  const byKey = new Map(overview.rows.map((r) => [r.key, r] as const));
  // One list at every width: rows with something to do ("Also today"), the standing rows ("More"), then what is quiet.
  const also = alsoToday(overview, heroKind);
  const more = moreToday(overview);
  const shown = new Set<OverviewKey>([...also.map((r) => r.key), ...more.map((m) => m.key), ...foldedKeys(overview, heroKind)]);
  // Rows with nothing to do stay reachable as plain lines: an unavailable row says why; a handled row is here only when no hero lists it under "All clear".
  const quiet = overview.rows.filter((r) => !shown.has(r.key) && (r.state === 'muted' || (r.state === 'ok' && showHandled)));
  const weekHelp = (
    <InfoMark
      label="Your week at a glance"
      beginnerOnly
      glossary={['playoffs']}
      lines={[copy.help('dashboardGamePlan'), overview.rows.some((r) => r.state === 'act') ? null : copy.help('dashboardNothingUrgent')]}
    />
  );

  const alsoChip = (chip: NonNullable<AlsoTodayRow['chip']>) =>
    chip.kind === 'value' && chip.value != null ? (
      <Delta value={chip.value} label="value" size={FS.bodySm} testID="today-also-chip" />
    ) : (
      <AppText style={[styles.chipText, { color: chip.kind === 'bid' ? colors.money : colors.textSecondary }]} testID="today-also-chip">
        {chip.label}
      </AppText>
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
  const renderGroup = (heading: string, prefix: string, rows: readonly (AlsoTodayRow | MoreTodayRow)[], info?: ReactNode) =>
    rows.length > 0 ? (
      <View style={styles.also} testID={prefix}>
        <SectionHeading title={heading} sentenceCase info={info} />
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
                  {noFaces ? null : faces(row.players)}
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
  const alsoGroup = renderGroup('Also today', 'today-also', also, weekHelp);
  const moreGroup = renderGroup('More', 'today-more', more, also.length === 0 ? weekHelp : undefined);

  const { overflow } = overview;
  const quietReasonText = quietReasonLine(quietReason, overview.rows.length > 0 && overview.rows.every((r) => r.state !== 'act'));
  return (
    <View style={styles.block} testID="today-overview">
      {alsoGroup}
      {moreGroup}
      {quiet.length > 0 ? (
        <View style={styles.also} testID="today-quiet">
          <SectionHeading title="Status" sentenceCase />
          <View style={styles.alsoSurface}>
            {quiet.map((r, i) => (
              <View key={r.key} style={[styles.quietRow, i > 0 ? styles.alsoDivider : null]} testID={`overview-${r.key}`} accessible accessibilityLabel={`${r.label}: ${r.status}`}>
                <AppText style={styles.quietLabel}>{r.label}</AppText>
                <AppText style={styles.quietStatus} testID="overview-status">
                  {r.status}
                </AppText>
              </View>
            ))}
          </View>
        </View>
      ) : null}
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
    block: { gap: spacing.lg },
    detail: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    detailText: { flex: 1, minWidth: 0, color: colors.textSecondary, fontSize: FS.bodySm },
    caption: { fontSize: FS.label, color: colors.textSecondary },
    reason: { fontSize: FS.label, color: colors.textSecondary },
    chipText: { fontSize: FS.bodySm, fontWeight: '600' },
    panelAction: { flexDirection: 'row' },
    faces: { flexDirection: 'row', alignItems: 'center' },
    more: { marginLeft: -8, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceSolid, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
    moreText: { fontSize: FS.caption, fontWeight: '700', color: colors.textSecondary },
    leadText: { flex: 1, minWidth: 0 },
    dropName: { fontSize: FS.caption, color: colors.textSecondary },
    tradeFaces: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 0 },
    seeAll: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    also: { gap: spacing.sm },
    alsoSurface: { borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
    alsoDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    alsoRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingVertical: spacing.sm },
    alsoTitle: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 4 },
    alsoTitleText: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
    alsoPanel: { gap: spacing.sm, paddingBottom: spacing.md },
    quietRow: { minHeight: 44, paddingVertical: spacing.sm },
    quietLabel: { fontSize: FS.body, fontWeight: '600', color: colors.textPrimary },
    quietStatus: { fontSize: FS.bodySm, color: colors.textSecondary },
    quietReason: { fontSize: FS.bodySm, color: colors.textSecondary },
    lead: { color: colors.textSecondary, fontSize: FS.bodySm },
    link: { color: colors.accent, fontWeight: '700', fontSize: FS.body },
    upsell: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, minHeight: 44, paddingHorizontal: spacing.md, borderRadius: radii.md, borderWidth: 1, borderColor: colors.premium, backgroundColor: colors.surface },
    upsellText: { color: colors.textPrimary, fontWeight: '700', flexShrink: 1 },
    upsellCta: { color: colors.premium, fontWeight: '700' },
  });
}
