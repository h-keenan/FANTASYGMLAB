import React, { useState } from 'react';
import { View } from 'react-native';

import AppText from '../AppText';
import Button from '../Button';
import Input from '../Input';
import PressableScale from '../PressableScale';
import { Ionicons } from '@expo/vector-icons';
import { Surface } from '../kit';
import { GlyphWell } from './FriendGlyph';
import { useThemeMode } from '../../context/ThemeModeContext';
import {
  JOIN_FIND_LABEL,
  MODE_HAVE_LEAGUE,
  MODE_JOIN,
  MODE_LEAGUE,
  MODE_PRACTICE,
  friendCodeReady,
  friendNormalizeCode,
} from '../../lib/friendLeagues';
import { PracticeNote, useFriendStyles } from './FriendParts';
import { spacing } from '../../theme';

/**
 * Step 3 of the beginner path ("How do you want to play?"), shown in place of the practice card only when the server says friends
 * leagues are on. Three ways in, the practice note, and a small "I already have a league" link that goes on to the connect card.
 * Web twin: web-next/src/components/friends/ModeChoice.tsx.
 */
export function ModeChoice({ onStartLeague, onJoinCode, onPractice, onHaveLeague }: { onStartLeague: () => void; onJoinCode: (code: string) => void; onPractice: () => void; onHaveLeague: () => void }) {
  const styles = useFriendStyles();
  const { colors } = useThemeMode();
  const [joining, setJoining] = useState(false);
  const [code, setCode] = useState('');

  return (
    <View style={styles.stack} testID="onboarding-mode">
      <Surface open variant="primary">
        <View style={styles.stack}>
          <View style={styles.choiceRow}>
            <GlyphWell name="people" tone="accent" />
            <View style={styles.flex}>
              <AppText style={styles.cardTitle}>{MODE_LEAGUE.title}</AppText>
              <AppText style={styles.body}>{MODE_LEAGUE.body}</AppText>
            </View>
          </View>
          <Button label={MODE_LEAGUE.cta} onPress={onStartLeague} />
        </View>
      </Surface>
      <Surface open onPress={() => setJoining((v) => !v)} accessibilityLabel={`${MODE_JOIN.title}. ${MODE_JOIN.body}`}>
        <View style={styles.choiceRow}>
          <GlyphWell name="ticket" />
          <View style={styles.flex}>
            <AppText style={styles.cardTitle}>{MODE_JOIN.title}</AppText>
            <AppText style={styles.body}>{MODE_JOIN.body}</AppText>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
        </View>
      </Surface>
      {joining ? (
        <Surface open>
          <View style={styles.stack}>
            <Input value={code} maxLength={12} autoCapitalize="characters" autoCorrect={false} placeholder="K7M2QX" accessibilityLabel="League code" onChangeText={(t) => setCode(friendNormalizeCode(t))} />
            <Button label={JOIN_FIND_LABEL} variant="secondary" disabled={!friendCodeReady(code)} onPress={() => onJoinCode(friendNormalizeCode(code))} />
          </View>
        </Surface>
      ) : null}
      <Surface open onPress={onPractice} accessibilityLabel={`${MODE_PRACTICE.title}. ${MODE_PRACTICE.body}`}>
        <View style={styles.choiceRow}>
          <GlyphWell name="practice" />
          <View style={styles.flex}>
            <AppText style={styles.cardTitle}>{MODE_PRACTICE.title}</AppText>
            <AppText style={styles.body}>{MODE_PRACTICE.body}</AppText>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
        </View>
      </Surface>
      <PracticeNote />
      <PressableScale onPress={onHaveLeague} accessibilityRole="button" accessibilityLabel={MODE_HAVE_LEAGUE.label} style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: spacing.xl }}>
        <AppText style={styles.link}>{MODE_HAVE_LEAGUE.label}</AppText>
      </PressableScale>
      <AppText style={[styles.body, { textAlign: 'center' }]}>{MODE_HAVE_LEAGUE.note}</AppText>
    </View>
  );
}
