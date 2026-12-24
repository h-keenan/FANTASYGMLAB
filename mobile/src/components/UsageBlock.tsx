import React, { useMemo, useState } from 'react';
import PressableScale from './PressableScale';
import { Collapse } from './Presence';
import { usageWhy, type UsageWhy } from '../lib/computedSurface';
import { Linking, StyleSheet, View } from 'react-native';

import AppText from './AppText';
import PremiumLock from './PremiumLock';
import { StatRowsCard, type ExploreHandler } from './StatRows';
import { useThemeMode } from '../context/ThemeModeContext';
import type { UsageProfile } from '../lib/api';
import { poolCaption, usageRows } from '../lib/statRows';
import { hasUsageContent, usageDataNote } from '../lib/usageProfile';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import { toneColor } from '../lib/verdictToneTheme';

/** "Why this flag": the numbers behind a role flag, one tap away. Web twin: PlayerUsageBlock's WhyThisFlag. */
function WhyThisFlag({ why }: { why: UsageWhy | undefined }) {
  const { colors } = useThemeMode();
  const [open, setOpen] = useState(false);
  if (!why) return null;
  return (
    <View testID="usage-why">
      <PressableScale onPress={() => setOpen((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={{ minHeight: 44, justifyContent: 'center' }}>
        <AppText style={{ fontSize: FS.label, fontWeight: '700', color: colors.accent }}>{open ? 'Hide why' : 'Why this flag'}</AppText>
      </PressableScale>
      <Collapse open={open}>
        <View style={{ gap: spacing.xs }} testID="usage-why-rows">
          {why.rows.map((row) => (
            <AppText key={row.key} style={{ fontSize: FS.label, lineHeight: 18, color: colors.textSecondary }}>
              <AppText style={{ fontWeight: '700' }}>{`${row.label}: `}</AppText>
              {row.text}
            </AppText>
          ))}
          {why.sample ? (
            <AppText style={{ fontSize: FS.caption, color: colors.textTertiary }} testID="usage-why-sample">
              {why.sample}
            </AppText>
          ) : null}
        </View>
      </Collapse>
    </View>
  );
}

/**
 * Usage card for the quick view sheet and player detail: the role flag in plain
 * English, then the five usage numbers as the same percentile rows every other
 * stat uses (tap for the Percentile Explorer), each with its last-4 trend and
 * the nflverse (CC BY 4.0) credit. Mobile twin of web-next's PlayerUsageBlock;
 * everything shown is decided server-side (modules/usage_trends.py).
 */
export default function UsageBlock({
  profile,
  position,
  onExplore,
}: {
  profile: UsageProfile | null | undefined;
  position?: string | null;
  onExplore?: ExploreHandler;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (!hasUsageContent(profile)) return null;
  const rows = usageRows(profile, position);
  const why = usageWhy(profile);
  const showNote = !profile.gated && (profile.status === 'ok' || profile.status === 'building_sample' || profile.status === 'low_usage');
  const note = showNote ? usageDataNote(profile) : null;
  const caption = rows.some((row) => row.percentile != null) ? poolCaption(position, profile.season) : null;
  return (
    <View>
      <StatRowsCard title="Usage" caption={caption ? `Percentile ${caption}` : null} rows={rows} onExplore={onExplore} collapseAfter={5}>
        {profile.status === 'unavailable' ? (
          <AppText style={styles.note}>Usage trends could not be calculated right now.</AppText>
        ) : null}
        {profile.flags.map((flag) => {
          const tint = flag.tone === 'positive' ? colors.success : flag.tone === 'neutral' ? colors.textSecondary : toneColor(colors, 'negative');
          return (
            <View key={flag.key} style={[styles.flag, { borderColor: tint }]}>
              <AppText style={[styles.flagLabel, { color: tint }]}>{flag.label.toUpperCase()}</AppText>
              <AppText style={styles.flagText}>{flag.explanation}</AppText>
              <WhyThisFlag why={why.find((w) => w.flagKey === flag.key)} />
            </View>
          );
        })}
        {profile.flags.length === 0 && profile.status_note ? <AppText style={styles.note}>{profile.status_note}</AppText> : null}
      </StatRowsCard>
      {note ? <AppText style={styles.noteOut}>{note}</AppText> : null}
      {profile.gated && profile.gating ? (
        <PremiumLock
          feature="advanced_usage"
          title={profile.gating.upsell.title}
          description={`${profile.gating.upsell.body} Unlocks: ${profile.gating.unlocks.join('; ')}.`}
        />
      ) : null}
      {!profile.gated && profile.not_available?.length ? (
        <AppText style={styles.noteOut}>
          Not shown: {profile.not_available.map((item) => item.label).join(', ')}. No free data source we can use in a paid
          app publishes it.
        </AppText>
      ) : null}
      {profile.attribution ? (
        <AppText
          style={styles.credit}
          accessibilityRole="link"
          onPress={() => void Linking.openURL(profile.attribution!.url)}
        >
          {profile.attribution.text}
        </AppText>
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    flag: { borderWidth: 1, borderRadius: radii.sm, padding: spacing.sm, marginVertical: spacing.sm, gap: spacing.xs },
    flagLabel: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 1 },
    flagText: { fontSize: FS.bodySm, lineHeight: 20, color: colors.textSecondary },
    note: { fontSize: FS.label, lineHeight: 19, color: colors.textTertiary, marginVertical: spacing.xs },
    noteOut: { fontSize: FS.caption, lineHeight: 18, color: colors.textTertiary, marginBottom: spacing.xs },
    credit: { fontSize: FS.caption, color: colors.textTertiary, textDecorationLine: 'underline', marginBottom: spacing.md },
  });
}
