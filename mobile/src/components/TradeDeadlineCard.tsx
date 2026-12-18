import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';
import PressableScale from './PressableScale';

import AccentCard from './AccentCard';
import AppText from './AppText';
import Button from './Button';
import { DismissibleModule } from './DismissibleModule';
import PhotoRow from './PhotoRow';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import {
  SEASON_MOMENT_COPY,
  deadlineCardView,
  deadlineIdeaRows,
  seasonCalendar,
  seasonMomentKey,
  type SeasonCalendar,
} from '../lib/seasonMomentsView';
import { dismissedIds, dismissModule, subscribeDismissed } from '../lib/todayDismiss';
import type { TodayTradeIdea } from '../lib/todayView';
import { spacing, type ThemeColors, FS } from '../theme';
import { Icon } from './Icon';

const MODULE_ID = 'deadline';

/**
 * Today card one week before the trade deadline (twin of web-next's TradeDeadlineCard; lib/seasonMomentsView.ts
 * deadlineCardDue: a real deadline week only, weeks not dates). The ideas are the real Trade Hub ideas with photos; with none
 * it shows without rows. Dismissing (the X or the Today swipe) hides it for this session through the shared Today dismiss
 * wrapper AND records the answer once per league and season (same store as the direction check-in).
 */
export default function TradeDeadlineCard({
  leagueId,
  ideas,
  totalIdeas,
  onOpen,
}: {
  leagueId: string;
  ideas: readonly (TodayTradeIdea | null | undefined)[];
  totalIdeas: number;
  onOpen: () => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [calendar, setCalendar] = useState<SeasonCalendar | null>(null);
  const dismissed = useSyncExternalStore(subscribeDismissed, () => dismissedIds(leagueId).includes(MODULE_ID), () => false);
  const recorded = useRef(false);

  useEffect(() => {
    let cancelled = false;
    api
      .getDirectionCheckin(leagueId)
      .then((response) => {
        if (!cancelled) setCalendar(seasonCalendar(response?.calendar));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [leagueId]);

  const season = calendar?.season ?? null;
  useEffect(() => {
    if (!dismissed || recorded.current || season === null) return;
    recorded.current = true;
    api.answerDirectionCheckin(leagueId, seasonMomentKey(season, 'deadline_card'), 'dismissed').catch(() => {});
  }, [dismissed, leagueId, season]);

  const view = calendar ? deadlineCardView(calendar, deadlineIdeaRows(ideas), totalIdeas) : null;
  if (!view) return null;

  return (
    <DismissibleModule leagueId={leagueId} id={MODULE_ID} label="trade deadline reminder">
      <AccentCard accent={colors.warning}>
        <View style={styles.header}>
          <View style={styles.grow}>
            <AppText style={styles.eyebrow}>{view.eyebrow}</AppText>
            <AppText style={styles.title}>{view.title}</AppText>
            <AppText style={styles.body}>{view.sub}</AppText>
          </View>
          <PressableScale
            onPress={() => dismissModule(leagueId, MODULE_ID)}
            accessibilityRole="button"
            accessibilityLabel={SEASON_MOMENT_COPY.deadlineDismiss}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <Icon name="close" size="sm" color={colors.textTertiary} />
          </PressableScale>
        </View>
        {view.ideas.map((row, i) => (
          <PhotoRow
            key={`${row.playerId ?? row.name}-${i}`}
            title={row.name}
            sub={row.sub}
            photo={{ playerId: row.playerId, name: row.name, position: row.position, team: row.team, tier: row.tier }}
            tags={row.position ? [{ label: row.position, tone: 'neutral' }] : undefined}
            trailingTag={row.gain ? { label: row.gain, tone: 'positive' } : undefined}
            last={i === view.ideas.length - 1}
          />
        ))}
        <Button label={view.primary} onPress={onOpen} />
      </AccentCard>
    </DismissibleModule>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    header: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
    grow: { flex: 1, minWidth: 0, gap: spacing.xs },
    eyebrow: { fontSize: FS.caption, fontWeight: '800', color: colors.warning },
    title: { fontSize: FS.bodyLg, fontWeight: '800', color: colors.textPrimary },
    body: { fontSize: FS.bodySm, lineHeight: 20, color: colors.textSecondary },
    close: { fontSize: FS.bodyLg, color: colors.textTertiary },
  });
}
