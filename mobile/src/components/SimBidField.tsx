import React, { useState } from 'react';
import { View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import Input from './Input';
import { useLeagueStyles } from './SimLeagueViews';
import { BID_LABEL, BID_STEP, bidFrom, bidHint, bidStep } from '../lib/simFriendWaivers';

/**
 * A waiver bid: a whole number from 0 to what is left, typed or stepped by 5. A number typed above the limit is held at the limit and the
 * line under the field says why, so nobody ends up with a bid the server would refuse. Web twin: web-next/src/components/SimBidField.tsx.
 */
export function SimBidField({ value, max, onChange }: { value: string; max: number; onChange: (text: string) => void }) {
  const styles = useLeagueStyles();
  const [message, setMessage] = useState('');
  const current = bidFrom(value, max).value;
  const change = (raw: string) => {
    const next = bidFrom(raw, max);
    setMessage(next.message);
    onChange(next.text);
  };
  const step = (dir: 1 | -1) => {
    setMessage('');
    onChange(String(bidStep(current, dir, max)));
  };
  return (
    <View style={styles.tight} testID="sim-bid-field">
      <AppText style={styles.strong}>{BID_LABEL}</AppText>
      <View style={styles.row}>
        <Button label="-" size="sm" variant="secondary" accessibilityLabel={`Lower the bid by ${BID_STEP}`} disabled={(current ?? 0) <= 0} onPress={() => step(-1)} />
        <Input
          style={[styles.flex, styles.centerText]}
          value={value}
          placeholder="0"
          accessibilityLabel={BID_LABEL}
          keyboardType="number-pad"
          invalid={message !== '' && current === null}
          onChangeText={change}
        />
        <Button label="+" size="sm" variant="secondary" accessibilityLabel={`Raise the bid by ${BID_STEP}`} disabled={(current ?? 0) >= max} onPress={() => step(1)} />
      </View>
      <AppText style={styles.body} accessibilityLiveRegion="polite" announce={false} testID="sim-bid-note">{message || bidHint(max)}</AppText>
    </View>
  );
}
