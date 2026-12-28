import React, { useState } from 'react';
import { View } from 'react-native';

import AppText from '../AppText';
import Button from '../Button';
import Chip from '../Chip';
import EmptyState from '../EmptyState';
import PlayerAvatarSlot from '../PlayerAvatarSlot';
import Tag from '../Tag';
import { ListRow, Surface } from '../kit';
import { useThemeMode } from '../../context/ThemeModeContext';
import { api } from '../../lib/api';
import {
  EXAMPLE_LABEL,
  TRY_IT_LABEL,
  lessonAnchor,
  lessonAnswer,
  lessonByKey,
  nextLessonKey,
  type Lesson,
  type LessonPlayer,
} from '../../lib/beginnerLessons';
import { FriendScroll, useFriendStyles } from './FriendParts';

function PlayerLine({ p }: { p: LessonPlayer }) {
  const sub = [p.pos, p.team, p.note].filter(Boolean).join(' · ');
  return (
    <ListRow
      avatar={<PlayerAvatarSlot player={{ id: p.id, name: p.name, position: p.pos, team: p.team }} nonInteractive="Lesson example, a made up lineup" />}
      title={p.name}
      subtitle={sub}
      value={p.value}
      trailing={p.tag ? <Tag label={p.tag} tone={p.tag === 'Free' ? 'positive' : 'neutral'} /> : undefined}
    />
  );
}

function Example({ lesson }: { lesson: Lesson }) {
  const styles = useFriendStyles();
  const { colors } = useThemeMode();
  const ex = lesson.example;
  return (
    <View style={styles.tight} accessibilityLabel={ex.heading}>
      <View style={[styles.wrap, { alignItems: 'center' }]}>
        <AppText style={styles.cardTitle} accessibilityRole="header">{ex.heading}</AppText>
        {ex.heading !== EXAMPLE_LABEL ? <Tag label={EXAMPLE_LABEL} tone="neutral" /> : null}
      </View>
      {ex.scoreboard ? (
        <Surface open>
          <View style={styles.stack} accessible accessibilityLabel={`${ex.scoreboard.week}. You ${ex.scoreboard.you.score}, ${ex.scoreboard.them.name} ${ex.scoreboard.them.score}. ${ex.scoreboard.chance} to win.`}>
            <View style={[styles.wrap, { alignItems: 'center' }]}>
              <AppText style={styles.body}>{ex.scoreboard.week}</AppText>
              <Tag label={EXAMPLE_LABEL} tone="neutral" />
            </View>
            <View style={styles.rowBetween}>
              <View><AppText style={styles.body}>{ex.scoreboard.you.name}</AppText><AppText style={[styles.score, { color: colors.success }]}>{ex.scoreboard.you.score}</AppText></View>
              <View style={styles.center}><AppText style={styles.cardTitle}>{ex.scoreboard.chance}</AppText><AppText style={styles.body}>to win</AppText></View>
              <View style={{ alignItems: 'flex-end' }}><AppText style={styles.body}>{ex.scoreboard.them.name}</AppText><AppText style={styles.score}>{ex.scoreboard.them.score}</AppText></View>
            </View>
          </View>
        </Surface>
      ) : null}
      {ex.groups?.map((g) => (
        <View key={g.label} style={styles.tight}>
          <AppText style={styles.label}>{g.label}</AppText>
          <Surface open padding="none">{g.players.map((p) => <PlayerLine key={p.name} p={p} />)}</Surface>
        </View>
      ))}
      {ex.players ? <Surface open padding="none">{ex.players.map((p) => <PlayerLine key={p.name} p={p} />)}</Surface> : null}
      {ex.facts ? (
        <Surface open>
          <View style={styles.stack}>
            {ex.facts.map((f) => (
              <View key={f.label} style={styles.rowBetween} accessible accessibilityLabel={`${f.label}, ${f.value}`}>
                <AppText style={f.strong ? [styles.strong, { color: colors.success }] : styles.body}>{f.label}</AppText>
                <AppText style={f.strong ? [styles.strong, { color: colors.success }] : styles.strong}>{f.value}</AppText>
              </View>
            ))}
          </View>
        </Surface>
      ) : null}
      {ex.fairness ? (
        <Surface open>
          <View style={styles.stack} accessible accessibilityLabel={`Fairness: ${ex.fairness.label}`}>
            <View style={styles.rowBetween}>
              <AppText style={styles.strong}>Fairness</AppText>
              <AppText style={[styles.strong, { color: colors.success }]}>{ex.fairness.label}</AppText>
            </View>
            <View style={styles.bar}><View style={[styles.barMark, { left: `${ex.fairness.at * 100}%` }]} /></View>
            <View style={styles.rowBetween}>
              <AppText style={styles.body}>{ex.fairness.left}</AppText>
              <AppText style={styles.body}>{ex.fairness.middle}</AppText>
              <AppText style={styles.body}>{ex.fairness.right}</AppText>
            </View>
          </View>
        </Surface>
      ) : null}
      {ex.footnote ? <AppText style={styles.body}>{ex.footnote}</AppText> : null}
    </View>
  );
}

/** One lesson, any of the five: reads its data block from lib/beginnerLessons.ts. Web twin: web-next/src/components/friends/LessonView.tsx. */
export function LessonView({ lessonKey, onOpenLesson, onFinish }: { lessonKey: string; onOpenLesson: (key: string) => void; onFinish: () => void }) {
  const styles = useFriendStyles();
  const { colors } = useThemeMode();
  const lesson = lessonByKey(lessonKey);
  const [picked, setPicked] = useState<string | null>(null);
  if (!lesson) return <FriendScroll><EmptyState icon="book-outline" title="Lesson not found" subtitle="Pick a lesson from your league." /></FriendScroll>;
  const answer = picked ? lessonAnswer(lesson, picked) : null;
  const next = nextLessonKey(lesson.key);

  const choose = (key: string) => {
    if (picked === null) void api.putLearnProgress(lesson.key).catch(() => undefined);
    setPicked(key);
  };

  return (
    <FriendScroll>
      <AppText style={styles.label}>{lessonAnchor(lesson.key)}</AppText>
      <View style={styles.tight}>
        <AppText style={styles.pageTitle} accessibilityRole="header">{lesson.title}</AppText>
        <AppText style={styles.body}>{lesson.intro}</AppText>
      </View>
      <Example lesson={lesson} />
      <View style={styles.tight}>
        <AppText style={styles.cardTitle} accessibilityRole="header">{TRY_IT_LABEL}</AppText>
        <Surface open>
          <View style={styles.stack}>
            <AppText style={styles.strong}>{lesson.tryIt.question}</AppText>
            <View style={styles.wrap}>
              {lesson.tryIt.choices.map((c) => (
                <Chip key={c.key} label={c.label} selected={picked === c.key} onPress={() => choose(c.key)} />
              ))}
            </View>
            {answer ? (
              <AppText style={[styles.body, answer.correct && { color: colors.success }]} accessibilityLiveRegion="polite">{answer.feedback}</AppText>
            ) : lesson.tryIt.hint ? (
              <AppText style={styles.body}>{lesson.tryIt.hint}</AppText>
            ) : null}
          </View>
        </Surface>
      </View>
      <Button label={lesson.next} onPress={() => (next ? onOpenLesson(next) : onFinish())} />
    </FriendScroll>
  );
}
