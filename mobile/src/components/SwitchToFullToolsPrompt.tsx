import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import GlassCard from './GlassCard';
import { useExperienceLevel } from '../context/ExperienceLevelContext';
import { useThemeMode } from '../context/ThemeModeContext';
import { trackSwitchAccepted, trackSwitchDismissed, trackSwitchOffered } from '../lib/beginnerAnalytics';
import { SWITCH_PROMPT, showsSwitchPrompt } from '../lib/beginnerBridge';
import { readSwitchOffer, settleSwitchOffer } from '../lib/bridgeOfferDevice';
import { radii, spacing, FS } from '../theme';

/**
 * "Switch to the full tools?" (twin of web-next's SwitchToFullToolsPrompt): ONE short prompt on Today, shown once after a
 * beginner connects a real league (the connect screens leave the offer via lib/bridgeOffer). "Switch" sets
 * experience_level to advanced through the existing setter; nothing switches silently. "Not now" is remembered. An
 * advanced or unanswered account never sees it.
 */
export default function SwitchToFullToolsPrompt() {
  const { level, setLevel } = useExperienceLevel();
  const { colors } = useThemeMode();
  const [offer, setOffer] = useState<{ stamp: string | null; dismissed: boolean; at: number } | null>(null);
  useEffect(() => {
    let cancelled = false;
    void readSwitchOffer().then((next) => {
      if (!cancelled) setOffer({ ...next, at: Date.now() });
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const visible = offer !== null && showsSwitchPrompt(level, offer.stamp, offer.dismissed, offer.at);
  useEffect(() => {
    if (visible && level) trackSwitchOffered(level);
  }, [visible, level]);
  const styles = useMemo(() => StyleSheet.create({ stack: { gap: spacing.sm }, row: { flexDirection: 'row', gap: spacing.sm } }), []);
  if (!visible || !level) return null;
  return (
    <GlassCard testID="switch-prompt" style={{ borderColor: colors.accent, borderRadius: radii.lg }}>
      <View style={styles.stack}>
        <AppText style={{ fontSize: FS.titleSm, fontWeight: '800', color: colors.textPrimary }}>{SWITCH_PROMPT.title}</AppText>
        <AppText style={{ fontSize: FS.body, color: colors.textSecondary }}>{SWITCH_PROMPT.body}</AppText>
        <View style={styles.row}>
          <Button
            label={SWITCH_PROMPT.accept}
            onPress={() => {
              setLevel('advanced').catch(() => {}); // the provider restores the previous level on failure
              trackSwitchAccepted(level);
              void settleSwitchOffer(false);
              setOffer(null);
            }}
          />
          <Button
            label={SWITCH_PROMPT.dismiss}
            variant="secondary"
            onPress={() => {
              trackSwitchDismissed(level);
              void settleSwitchOffer(true);
              setOffer(null);
            }}
          />
        </View>
      </View>
    </GlassCard>
  );
}
