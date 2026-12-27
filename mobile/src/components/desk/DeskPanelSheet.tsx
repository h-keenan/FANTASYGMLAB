import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from '../AppText';
import Button from '../Button';
import GlassCard from '../GlassCard';
import PressableScale from '../PressableScale';
import { Sheet } from '../Sheet';
import { ActionRowView, DestinationRowView, IdeaRowView, LeagueRowView, PlayerOnRow, deskRows } from './DeskParts';
import ListRow from '../ListRow';
import PlayerAvatar from '../PlayerAvatar';
import { useThemeMode } from '../../context/ThemeModeContext';
import type { DeskPanel } from '../../lib/deskPanels';
import type { DeskRouteKind } from '../../lib/deskRoutes';
import { fontWeights, spacing, type ThemeColors, FS } from '../../theme';

interface Deeper {
  title: string;
  text: string;
  cta: string;
  open: () => void;
}

/**
 * A panel's rows in the shared Sheet (bottom sheet: swipe down and Android back close it). A row may go one level deeper inside
 * the same sheet, with Back and Done, and that level links to the full page. Rows load nothing: they come from the glance
 * response the Desk already has. Twin of web's DeskPanelSheet.
 */
export default function DeskPanelSheet({
  panel,
  onClose,
  go,
  onRetry,
  onLearn,
}: {
  panel: DeskPanel | null;
  onClose: () => void;
  go: (kind: DeskRouteKind, leagueId: string, leagueName: string, playerId?: string) => void;
  onRetry: () => void;
  onLearn: () => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [deeper, setDeeper] = useState<Deeper | null>(null);
  const close = () => {
    setDeeper(null);
    onClose();
  };
  const leave = (fn: () => void) => () => {
    close();
    fn();
  };
  const d = panel?.detail;
  let body: React.ReactNode = null;
  if (deeper) {
    body = (
      <View style={styles.deeper} testID="desk-deeper">
        <AppText style={styles.text}>{deeper.text}</AppText>
        <Button label={deeper.cta} onPress={leave(deeper.open)} />
        <View style={styles.bar}>
          <PressableScale onPress={() => setDeeper(null)} accessibilityRole="button" accessibilityLabel="Back" style={styles.barBtn} testID="desk-deeper-back">
            <AppText style={styles.barText}>Back</AppText>
          </PressableScale>
          <PressableScale onPress={close} accessibilityRole="button" accessibilityLabel="Done" style={styles.barBtn} testID="desk-deeper-done">
            <AppText style={styles.barText}>Done</AppText>
          </PressableScale>
        </View>
      </View>
    );
  } else if (d) {
    switch (d.kind) {
      case 'leagues':
        body = <GlassCard padding="none">{deskRows(d.rows, (row, divider) => <LeagueRowView key={row.leagueId} row={row} divider={divider} onRetry={onRetry} onOpen={(x) => leave(() => go('home', x.leagueId, x.name))()} />)}</GlassCard>;
        break;
      case 'actions':
        body = (
          <GlassCard padding="none">
            {deskRows(d.rows, (a, divider) => (
              <ActionRowView
                key={a.id}
                item={a}
                divider={divider}
                onOpen={(x) => setDeeper({ title: x.headline, text: x.why || x.headline, cta: `Open in ${x.leagueName}`, open: () => go(x.route, x.leagueId, x.leagueName, x.playerId) })}
              />
            ))}
          </GlassCard>
        );
        break;
      case 'players':
        body = <GlassCard padding="none">{deskRows(d.rows, (p, divider) => <PlayerOnRow key={p.playerId} player={p} divider={divider} />)}</GlassCard>;
        break;
      case 'trades':
      case 'waivers':
      case 'news': {
        const kind: DeskRouteKind = d.kind === 'trades' ? 'trade_hub' : d.kind === 'waivers' ? 'waivers' : 'news';
        body = (
          <GlassCard padding="none">
            {deskRows(d.rows, (i, divider) => (
              <IdeaRowView key={i.id} item={i} divider={divider} onOpen={(x) => setDeeper({ title: x.title, text: `${x.title}. ${x.detail}`, cta: `Open in ${x.leagueName}`, open: () => go(kind, x.leagueId, x.leagueName, x.playerId) })} />
            ))}
          </GlassCard>
        );
        break;
      }
      case 'score':
        body = (
          <GlassCard padding="none">
            <DestinationRowView title={d.score.numbers} subtitle={d.score.leagueName} onPress={leave(() => go('home', d.score.leagueId, d.score.leagueName))} divider={false} />
          </GlassCard>
        );
        break;
      case 'todo':
        body = (
          <GlassCard padding="none">
            {deskRows(d.rows, (t, divider) => (
              <ListRow
                key={t.key}
                avatar={t.playerId ? <PlayerAvatar playerId={t.playerId} size={40} /> : undefined}
                title={t.title}
                subtitle={t.done ? 'Done' : t.why}
                divider={divider}
                onPress={() => setDeeper({ title: t.title, text: t.why, cta: `Open in ${t.leagueName}`, open: () => go(t.route === 'trade_hub' ? 'trade_hub' : t.route, t.leagueId, t.leagueName) })}
              />
            ))}
          </GlassCard>
        );
        break;
      case 'learn':
        body = (
          <View style={styles.deeper}>
            <AppText style={styles.heading}>{d.item.title}</AppText>
            <AppText style={styles.text}>{d.item.body}</AppText>
            <Button label="See all lessons" onPress={leave(onLearn)} />
          </View>
        );
        break;
    }
  }
  return (
    <Sheet open={panel !== null} onClose={close} title={deeper ? deeper.title : (panel?.title ?? '')} testID="desk-sheet">
      {body}
    </Sheet>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    deeper: { gap: spacing.lg, paddingVertical: spacing.sm },
    heading: { fontSize: FS.titleSm, fontWeight: fontWeights.semibold, color: colors.textPrimary },
    text: { fontSize: FS.bodyLg, lineHeight: 24, color: colors.textPrimary },
    bar: { flexDirection: 'row', justifyContent: 'space-between' },
    barBtn: { minHeight: 44, justifyContent: 'center' },
    barText: { fontSize: FS.bodyLg, fontWeight: fontWeights.semibold, color: colors.accent },
  });
}
