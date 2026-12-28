import React, { useState } from 'react';
import { View } from 'react-native';

import AppText from '../AppText';
import Button from '../Button';
import Input from '../Input';
import PressableScale from '../PressableScale';
import { Surface } from '../kit';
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

/**
 * Step 3 of the beginner path ("How do you want to play?"), shown in place of the practice card only when the server says friends
 * leagues are on. Three ways in, the practice note, and a small "I already have a league" link that goes on to the connect card.
 * Web twin: web-next/src/components/friends/ModeChoice.tsx.
 */
export function ModeChoice({ onStartLeague, onJoinCode, onPractice, onHaveLeague }: { onStartLeague: () => void; onJoinCode: (code: string) => void; onPractice: () => void; onHaveLeague: () => void }) {
  const styles = useFriendStyles();
  const [joining, setJoining] = useState(false);
  const [code, setCode] = useState('');

  return (
    <View style={styles.stack} testID="onboarding-mode">
      <Surface open>
        <View style={styles.stack}>
          <View style={styles.tight}>
            <AppText style={styles.cardTitle}>{MODE_LEAGUE.title}</AppText>
            <AppText style={styles.body}>{MODE_LEAGUE.body}</AppText>
          </View>
          <Button label={MODE_LEAGUE.cta} onPress={onStartLeague} />
        </View>
      </Surface>
      <Surface open onPress={() => setJoining((v) => !v)} accessibilityLabel={`${MODE_JOIN.title}. ${MODE_JOIN.body}`}>
        <View style={styles.tight}>
          <AppText style={styles.cardTitle}>{MODE_JOIN.title}</AppText>
          <AppText style={styles.body}>{MODE_JOIN.body}</AppText>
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
        <View style={styles.tight}>
          <AppText style={styles.cardTitle}>{MODE_PRACTICE.title}</AppText>
          <AppText style={styles.body}>{MODE_PRACTICE.body}</AppText>
        </View>
      </Surface>
      <PracticeNote />
      <PressableScale onPress={onHaveLeague} accessibilityRole="button" accessibilityLabel={MODE_HAVE_LEAGUE.label} style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
        <AppText style={styles.link}>{MODE_HAVE_LEAGUE.label}</AppText>
      </PressableScale>
      <AppText style={[styles.body, { textAlign: 'center' }]}>{MODE_HAVE_LEAGUE.note}</AppText>
    </View>
  );
}
