import React, { useMemo, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';

import AppText from '../AppText';
import GlassCard from '../GlassCard';
import ListRow from '../ListRow';
import PressableScale from '../PressableScale';
import Icon from '../Icon';
import DeskScaffold from './DeskScaffold';
import { DeskNote, DeskSection, DeskSkeleton, DestinationRowView, deskRows } from './DeskParts';
import { useThemeMode } from '../../context/ThemeModeContext';
import { beginnerScore, beginnerThree, beginnerThreeTitle, learnOneThing } from '../../lib/beginnerDesk';
import type { DeskRouteKind } from '../../lib/deskRoutes';
import { requestOrbMenu } from '../../lib/orbEvents';
import type { DeskData } from '../../lib/useDesk';
import { fontWeights, spacing, type ThemeColors, FS } from '../../theme';

/**
 * The Beginner Desk (twin of web's BeginnerDesk): your score in plain words, "Your 3 things this week" with a check once one is
 * done, and "Learn one thing". Not customizable. With no league it points at the practice season. Same data as the advanced Desk.
 */
export default function BeginnerDesk({
  desk,
  header,
  go,
}: {
  desk: DeskData;
  header: (summary: string | undefined, editable: boolean) => ReactNode;
  go: (kind: DeskRouteKind, leagueId: string, leagueName: string, playerId?: string) => void;
}) {
  const navigation = useNavigation<any>();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const score = beginnerScore(desk.glance);
  const things = beginnerThree(desk.glance);
  const learn = useMemo(() => learnOneThing(Math.floor(Date.now() / 86_400_000)), []);
  const noLeague = desk.state === 'no_league';
  return (
    <DeskScaffold testID="desk-beginner">
      {header(noLeague ? 'Practice season' : undefined, false)}
      {desk.state === 'loading' ? <DeskSkeleton /> : null}
      {desk.state === 'offline' ? <DeskNote testID="desk-offline">You are offline. Your score will show here when you are back online.</DeskNote> : null}
      {noLeague ? (
        <GlassCard padding="none">
          <DestinationRowView title="Play a practice season" subtitle="Pick real players. When they play well, you score." onPress={() => navigation.navigate('GmGame')} />
          <DestinationRowView title="I already have a league" subtitle="We only read it, we never change your lineup" onPress={() => navigation.navigate('Home', { openAddLeague: true })} />
          <DestinationRowView title="Try the sample league" subtitle="Made-up league, no account needed" onPress={() => navigation.navigate('SampleLeague')} divider={false} />
        </GlassCard>
      ) : null}

      {score ? (
        <PressableScale onPress={() => go('home', score.leagueId, score.leagueName)} accessibilityRole="button" accessibilityLabel={`${score.headline}, ${score.numbers}`} testID="beginner-score">
          <GlassCard>
            <AppText style={[styles.scoreHead, score.tone === 'positive' && { color: colors.success }]}>{score.headline}</AppText>
            <AppText style={styles.scoreBig}>{score.numbers}</AppText>
          </GlassCard>
        </PressableScale>
      ) : null}

      {things.length > 0 ? (
        <DeskSection title={beginnerThreeTitle(things.length)} testID="beginner-things">
          {deskRows(things, (t, divider) => (
            <ListRow
              key={t.key}
              testID={`beginner-thing-${t.key}`}
              avatar={
                <View style={[styles.check, t.done && { backgroundColor: colors.success, borderColor: colors.success }]}>
                  {t.done ? <Icon name="check" size="sm" color={colors.onAccent} /> : null}
                </View>
              }
              title={t.title}
              subtitle={t.why}
              accessibilityLabel={`${t.title}. ${t.why}. ${t.done ? 'Done' : 'Not done yet'}`}
              onPress={() => go(t.route, t.leagueId, t.leagueName, t.playerId)}
              divider={divider}
            />
          ))}
        </DeskSection>
      ) : null}

      {learn ? (
        <DeskSection title="Learn one thing" testID="beginner-learn">
          <DestinationRowView title={`What is ${learn.title}?`} subtitle={learn.body} onPress={() => navigation.navigate('Learn', { term: learn.key })} divider={false} />
        </DeskSection>
      ) : null}

      <GlassCard padding="none">
        <DestinationRowView title="Menu" subtitle="Every page, in one list" onPress={requestOrbMenu} divider={false} />
      </GlassCard>
    </DeskScaffold>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    scoreHead: { fontSize: FS.bodyLg, fontWeight: fontWeights.semibold, color: colors.textSecondary },
    scoreBig: { fontSize: FS.display, lineHeight: 40, fontWeight: fontWeights.bold, color: colors.textPrimary, marginTop: spacing.xs },
    check: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
  });
}
