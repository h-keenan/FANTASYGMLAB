import React, { useEffect, useMemo, useState } from 'react';
import { closeOverlaysThen } from '../lib/afterOverlays';
import { StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import AppText from './AppText';
import Button from './Button';
import CompactModule from './CompactModule';
import RefreshFailedStrip from './RefreshFailedStrip';
import { api, type TrackRecordResponse } from '../lib/api';
import {
  basicSummary,
  calibrationNote,
  compareLine,
  plural,
  reliabilityLabel,
  type TrackLevel,
} from '../lib/trackRecordView';
import { useThemeMode } from '../context/ThemeModeContext';
import { usePlanVersion } from '../lib/planChange';
import { spacing, type ThemeColors, FS } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';

/**
 * "Your track record": how our advice did for you, and how your own calls did. Compact, tap to expand.
 * Basic outcome history is free; advice-vs-your-own-calls and confidence calibration are Pro (`planOf`, and the
 * server withholds them too). Every number carries its sample size; below the minimum it says "too early".
 * Web twin: web-next/src/components/TrackRecordModule.tsx; wording: lib/trackRecordView.ts.
 */
export function TrackRecordView({ record, onUpgrade }: { record: TrackRecordResponse; onUpgrade?: () => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { basic, advanced } = record;
  const parts = basicSummary(basic).map((text, index) => ({
    key: `b${index}`,
    text,
    strong: index === 0,
    tone:
      index > 0 && text.endsWith('net')
        ? basic.net_points_total > 0
          ? ('success' as const)
          : undefined // a net loss is muted, never red
        : undefined,
  }));
  // The response says whether the advanced block was withheld (`is_pro`), so the lock never depends on a second /me call.
  const showLock = !advanced && !record.is_pro;
  const levels: TrackLevel[] = ['high', 'medium', 'low'];

  return (
    <CompactModule id="track-record" title="Your track record" parts={parts} testID="track-record">
      <AppText style={styles.secondary}>
        {basic.trades_graded > 0
          ? `${plural(basic.trades_graded, 'confirmed trade')} graded on real points. ${reliabilityLabel(basic.reliability)}: a few weeks of games is a small sample, so luck still plays a part.`
          : 'Confirm a trade and, a few weeks later, its real points show up here.'}
      </AppText>

      {advanced ? (
        <View style={styles.block} testID="track-record-advanced">
          <AppText style={styles.primary}>{compareLine(advanced)}</AppText>
          {levels.map((level) => {
            const note = calibrationNote(level, advanced);
            return note ? (
              <AppText key={level} style={styles.secondary}>
                {note}
              </AppText>
            ) : null;
          })}
          <AppText style={styles.muted}>{advanced.caveat}</AppText>
        </View>
      ) : null}

      {showLock ? (
        <View style={styles.lock} testID="track-record-lock">
          <AppText style={styles.secondary}>Pro: advice vs your own calls and confidence calibration</AppText>
          {onUpgrade ? <Button label="See Pro" variant="primary" size="sm" onPress={onUpgrade} /> : null}
        </View>
      ) : null}
    </CompactModule>
  );
}

export default function TrackRecordModule() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [record, setRecord] = useState<TrackRecordResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // A purchase made anywhere re-reads the record (the rows stay on screen meanwhile), so the Pro lock clears at once.
  const planVersion = usePlanVersion();

  useEffect(() => {
    let cancelled = false;
    api
      .getTrackRecord()
      .then((body) => {
        if (cancelled) return;
        // The server says so when it could not read the trades: zeros then are not a record.
        if (body.could_not_read) {
          setFailed(true);
          return;
        }
        setRecord(body);
        setFailed(false);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [planVersion, attempt]);

  // The module stays visible when the read fails: a short error line with Try again, never a blank where it used to be.
  if (failed) {
    return (
      <CompactModule id="track-record" title="Your track record" parts={[{ key: 'err', text: 'Could not load right now', strong: true }]} testID="track-record-error">
        <RefreshFailedStrip text="Couldn't read your track record." onRetry={() => setAttempt((n) => n + 1)} />
      </CompactModule>
    );
  }
  return record ? <TrackRecordView record={record} onUpgrade={() => closeOverlaysThen(() => navigation.navigate('Paywall'))} /> : null;
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    block: { gap: spacing.xs },
    lock: { gap: spacing.sm, alignItems: 'flex-start' },
    primary: { fontSize: FS.bodySm, color: colors.textPrimary },
    secondary: { fontSize: FS.bodySm, color: colors.textSecondary },
    muted: { fontSize: FS.caption, color: colors.textTertiary },
  });
}
