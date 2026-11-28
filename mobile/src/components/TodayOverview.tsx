import React, { useEffect, useMemo, type ReactNode } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import { ExpandRow, ExpandRowGroup } from './ExpandRow';
import FreeLimitNote from './FreeLimitNote';
import InfoMark from './InfoMark';
import PlayerAvatarSlot from './PlayerAvatarSlot';
import PressableScale from './PressableScale';
import SectionHeading from './SectionHeading';
import { SkeletonCard } from './Skeleton';
import { useExperienceCopy } from '../context/ExperienceLevelContext';
import { useThemeMode } from '../context/ThemeModeContext';
import type { DashboardEntitlementInfo } from '../lib/api';
import { trackUse } from '../lib/analytics';
import type { DecisionSwap } from '../lib/decisionQueue';
import type { OverviewAction, OverviewDetail, OverviewPlayer, OverviewRow, OverviewState, TodayOverview as Overview } from '../lib/todayOverview';
import { LINK_HIT_SLOP, radii, spacing, type ThemeColors } from '../theme';

const STATE_GLYPH: Record<OverviewState, string> = { ok: '✓', act: '!', muted: '–' };
const STATE_NAME: Record<OverviewState, string> = { ok: 'Handled', act: 'Needs action', muted: 'Unavailable' };

function ref(p: OverviewPlayer) {
  return { id: p.id, name: p.name, position: p.position, team: p.team, tier: p.tier };
}

/** The Matchup params that open the lineup planner on this swap (or on every suggested move when `swap` is null). */
function swapParams(leagueId: string, leagueName: string, swap: DecisionSwap | null): object {
  return swap?.out?.id && swap.replacement?.id ? { leagueId, leagueName, plan: 'swap', out: swap.out.id, in: swap.replacement.id } : { leagueId, leagueName, plan: 'all' };
}

/**
 * Today's "This week" overview (docs/ui-patterns.md, "This week overview"): ALWAYS the same six rows (Lineup, Waiver adds,
 * Trades, News, Next week, Playoffs) under the matchup card; each is a status mark, a label, one line, avatars where a
 * player is involved and at most one action. Rows never disappear: unavailable data is a muted reason. What the rows do not
 * cover sits behind "See all" -> GM Plan. The model is lib/todayOverview.ts (byte-identical twin of the web's).
 * `newsBody` is the full roster-news feed behind the News row's tap (`forceNewsOpen` opens it, for the `alerts` focus).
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
}: {
  overview: Overview;
  leagueId: string;
  leagueName: string;
  onNavigate: (name: string, params?: object) => void;
  /** Marks a news item read (its action was tapped). */
  onReadAlert?: (alertKey: string) => void;
  newsBody?: ReactNode;
  forceNewsOpen?: boolean;
  /** The matchup read has not settled: hold the place so nothing jumps when the rows fill in. */
  pending?: boolean;
  proUpsell?: { hidden: number } | null;
  entitlement?: DashboardEntitlementInfo | null;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const copy = useExperienceCopy();
  const hidden = proUpsell?.hidden ?? 0;
  useEffect(() => {
    if (hidden > 0) trackUse('more_next_moves', 'gate_seen', { tier: 'free' });
  }, [hidden]);

  if (pending) return <SkeletonCard rows={6} />;

  const stateColor = (state: OverviewState) => (state === 'ok' ? colors.success : state === 'act' ? colors.warning : colors.textTertiary);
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

  const renderRow = (r: OverviewRow) => {
    const color = stateColor(r.state);
    const details = r.details.map(renderDetail);
    const body = r.key === 'news' && newsBody ? newsBody : null;
    const hasBody = details.length > 0 || body != null;
    const row = (
      <ExpandRow
        key={r.key === 'news' && forceNewsOpen ? 'news-open' : r.key}
        defaultOpen={r.key === 'news' && forceNewsOpen}
        testID={`overview-${r.key}`}
        label={`${r.label}: ${r.status}`}
        leading={
          <View style={styles.leading}>
            <View accessibilityRole="image" accessibilityLabel={STATE_NAME[r.state]} testID="overview-state" style={[styles.mark, { borderColor: color, backgroundColor: `${color}1F` }]}>
              <AppText style={[styles.markGlyph, { color }]}>{STATE_GLYPH[r.state]}</AppText>
            </View>
            {r.players.map((p) => (
              <PlayerAvatarSlot key={p.id ?? p.name} player={ref(p)} tier="row" nonInteractive="the row's toggle is the tap target" />
            ))}
            {r.drop ? (
              <>
                <AppText style={styles.arrow}>→</AppText>
                <PlayerAvatarSlot player={ref(r.drop)} tier="row" nonInteractive="the row's toggle is the tap target" />
              </>
            ) : null}
          </View>
        }
        title={r.status}
        caption={`${r.label.toUpperCase()}${r.note ? ` · ${r.note}` : ''}`}
        action={r.action ? <Button label={r.action.label} size="sm" variant={r.state === 'act' ? 'primary' : 'secondary'} onPress={() => act(r.action as OverviewAction)} /> : undefined}
      >
        {hasBody ? (
          <>
            {details}
            {body}
          </>
        ) : null}
      </ExpandRow>
    );
    return row;
  };

  const { overflow } = overview;
  const anyAct = overview.rows.some((r) => r.state === 'act');
  return (
    <View style={styles.block} testID="today-overview">
      <SectionHeading
        title="This week"
        info={
          <InfoMark
            label="Your week at a glance"
            beginnerOnly
            lines={[copy.help('dashboardGamePlan'), anyAct ? null : copy.help('dashboardNothingUrgent')]}
          />
        }
      />
      <ExpandRowGroup accent={anyAct ? colors.warning : colors.success} testID="overview-rows">
        {overview.rows.map(renderRow)}
      </ExpandRowGroup>
      <PressableScale accessibilityRole="link" onPress={() => onNavigate('GmPlan', { leagueId, leagueName })} hitSlop={LINK_HIT_SLOP} style={styles.seeAll} testID="overview-see-all">
        {overflow.count > 0 && overflow.lead ? (
          <AppText style={styles.lead} numberOfLines={1}>
            {overflow.lead}
          </AppText>
        ) : null}
        <AppText style={styles.link}>{overflow.count > 0 ? `See all (${overflow.count}) ›` : 'Full GM Plan ›'}</AppText>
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
          <AppText style={styles.upsellCta}>Upgrade ›</AppText>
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
    leading: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    mark: { width: 22, height: 22, borderRadius: 11, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
    markGlyph: { fontSize: 12, fontWeight: '800' },
    arrow: { color: colors.textTertiary },
    detail: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    detailText: { flex: 1, minWidth: 0, color: colors.textSecondary, fontSize: 14 },
    seeAll: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    lead: { flex: 1, minWidth: 0, color: colors.textSecondary, fontSize: 14 },
    link: { color: colors.accent, fontWeight: '700', fontSize: 14 },
    upsell: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, minHeight: 44, paddingHorizontal: spacing.md, borderRadius: radii.md, borderWidth: 1, borderColor: colors.premium, backgroundColor: colors.surface },
    upsellText: { color: colors.textPrimary, fontWeight: '700', flexShrink: 1 },
    upsellCta: { color: colors.premium, fontWeight: '700' },
  });
}
