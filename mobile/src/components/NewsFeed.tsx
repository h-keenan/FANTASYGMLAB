import React, { useMemo } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import AppText from './AppText';
import HeroCard from './HeroCard';
import PhotoRow from './PhotoRow';
import PlayerAvatarSlot from './PlayerAvatarSlot';
import PressableScale from './PressableScale';
import ProgressiveRows from './ProgressiveRows';
import { Surface } from './kit';
import { SectionTitle } from './TitleKit';
import { useThemeMode } from '../context/ThemeModeContext';
import { NEWS_COPY, type NewsFeedView, type NewsStoryPlayer, type NewsStoryView } from '../lib/newsFeedView';
import { shortPlayerName } from '../lib/playerNameDisplay';
import { fontWeights, spacing, type ThemeColors, FS } from '../theme';

/**
 * The News feed (twin of web-next components/NewsFeed.tsx; logic in lib/newsFeedView.ts): one hero story for a player
 * on your roster, then photo rows grouped under Today and Yesterday. Headlines and summaries are shown in full, the
 * injury tag is amber, the quiet line under each story is source, time and who else reported it.
 */
function openStory(story: NewsStoryView) {
  if (story.link) void Linking.openURL(story.link);
}

function photoOf(player: NewsStoryPlayer) {
  return { playerId: player.id, name: player.name, position: player.position, team: player.team, tier: player.tier };
}

function Hero({ story }: { story: NewsStoryView }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const player = story.players[0];
  const meta = [player.position, player.team].filter(Boolean).join(' · ');
  return (
    <HeroCard
      testID="news-hero"
      player={{ id: player.id, name: player.name, position: player.position, team: player.team, tier: player.tier }}
      kicker={story.onRoster ? NEWS_COPY.onRoster : undefined}
      title={shortPlayerName(player.name)}
      subtitle={meta || undefined}
      leading={<PlayerAvatarSlot player={{ id: player.id, name: player.name, position: player.position, team: player.team, tier: player.tier }} tier="sheet" />}
      tag={story.eventTag ?? undefined}
    >
      <PressableScale accessibilityRole="button" onPress={() => openStory(story)} disabled={!story.link} style={styles.heroBody}>
        <AppText style={styles.heroTitle}>{story.title}</AppText>
        {story.summary ? <AppText style={styles.heroSummary}>{story.summary}</AppText> : null}
        {story.impact ? <AppText style={styles.heroImpact}>{story.impact}</AppText> : null}
        {story.anchor ? <AppText style={styles.anchor}>{story.anchor}</AppText> : null}
      </PressableScale>
    </HeroCard>
  );
}

export default function NewsFeed({ view }: { view: NewsFeedView }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.stack} testID="news-feed">
      {view.hero ? <Hero story={view.hero} /> : null}
      {view.sections.map((section) => (
        <View key={section.label} style={styles.section} testID="news-section">
          <SectionTitle>{section.label}</SectionTitle>
          <Surface padding="none" style={styles.card} testID="news-section-surface">
            {/* A feed runs to 30 stories: the rows arrive in small steps, in the same card, with their final height held. */}
            <ProgressiveRows items={section.stories} rowHeight={92} renderItem={(story, index) => {
              // An injury is the row's trailing chip (like the roster's status chip); other tags stay above the headline.
              const injury = story.eventTag?.tone === 'caution' ? story.eventTag : null;
              const tags = [...story.tags.filter((tag) => tag !== injury), ...(story.onRoster ? [{ label: NEWS_COPY.onRoster, tone: 'accent' as const }] : [])];
              return (
                <PhotoRow
                  key={story.key}
                  testID="news-story"
                  title={story.title}
                  sub={story.summary}
                  subSecondary={story.anchor || null}
                  tags={tags}
                  trailingTag={injury ?? undefined}
                  photo={story.players[0] ? photoOf(story.players[0]) : undefined}
                  extraPhoto={story.players[1] ? photoOf(story.players[1]) : undefined}
                  onPress={story.link ? () => openStory(story) : undefined}
                  last={index === section.stories.length - 1}
                />
              );
            }} />
          </Surface>
        </View>
      ))}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    stack: { gap: spacing.lg },
    section: { gap: spacing.sm },
    card: { paddingHorizontal: spacing.md, paddingVertical: 0 },
    heroBody: { gap: spacing.xs },
    heroTitle: { fontSize: FS.title, lineHeight: 26, fontWeight: fontWeights.bold, color: colors.textPrimary },
    heroSummary: { fontSize: FS.body, lineHeight: 22, color: colors.textSecondary },
    heroImpact: { fontSize: FS.bodySm, lineHeight: 20, color: colors.textSecondary },
    anchor: { fontSize: FS.caption, color: colors.textTertiary },
  });
}
