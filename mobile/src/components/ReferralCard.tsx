import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, Share, StyleSheet, View } from 'react-native';

import AnimatedCard from './AnimatedCard';
import AppText from './AppText';
import Button from './Button';
import ErrorState from './ErrorState';
import SectionHeading from './SectionHeading';
import SkeletonBlock from './Skeleton';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { api, type ReferralStatusResponse } from '../lib/api';
import { toUserErrorMessage } from '../lib/errorMessages';
import { referralShareContent } from '../lib/referralShare';
import { REFERRAL_COUNTED_LABEL, referralHasData, referralProgressCopy, referralRewardCopy } from '../lib/referralCopy';
import { spacing, type ThemeColors, FS, radii } from '../theme';

/**
 * Account "Invite friends" card (port of web-next's ReferralCard), backed by
 * GET /v1/referrals/my-code. Differs from web only in the action: the native
 * share sheet (which offers Copy) replaces the readonly input + clipboard
 * button, since no clipboard module ships in the app.
 */
export default function ReferralCard() {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [referral, setReferral] = useState<ReferralStatusResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api
      .getMyReferralCode()
      .then((result) => {
        if (cancelled) return;
        setReferral(result);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) setError(toUserErrorMessage(err, 'Could not load your invite link.'));
      });
    return () => {
      cancelled = true;
    };
  }, [tick]);

  const onShare = useCallback(async () => {
    if (!referral?.link) return;
    try {
      await Share.share(referralShareContent(referral.link, Platform.OS));
    } catch {
      // User dismissed or sharing unavailable; nothing to recover.
    }
  }, [referral]);

  // A loaded answer without a link or reward numbers is not an invite: hide the block rather than print "undefined".
  if (referral && !error && !referralHasData(referral)) return null;

  return (
    <View>
      <SectionHeading title="Invite friends" icon="gift-outline" />
      <AnimatedCard style={styles.card}>
        {error ? (
          <ErrorState
            compact
            title="Couldn't load your invite link"
            message={error}
            onRetry={() => {
              setError(null);
              setTick((n) => n + 1);
            }}
          />
        ) : !referral ? (
          <SkeletonBlock height={72} />
        ) : (
          <>
            <AppText style={styles.body}>{referralRewardCopy(referral)}</AppText>
            <View style={styles.linkBox}>
              <AppText style={styles.link} numberOfLines={1} selectable>
                {referral.link}
              </AppText>
            </View>
            <Button label="Share invite link" onPress={onShare} />
            <View style={styles.statRow}>
              <AppText style={styles.label}>{REFERRAL_COUNTED_LABEL}</AppText>
              <AppText style={styles.value}>
                {referral.connected_count === 0 ? 'None yet, share your link' : referral.connected_count}
              </AppText>
            </View>
            <AppText style={styles.label}>{referralProgressCopy(referral)}</AppText>
            <View style={styles.statRow}>
              <AppText style={styles.label}>Free months earned</AppText>
              <AppText style={styles.value}>
                {referral.comp_months_granted} / {referral.max_comp_months}
              </AppText>
            </View>
            {referral.comp_is_active ? (
              <View style={styles.statRow}>
                <AppText style={styles.label}>Reward status</AppText>
                <ToneBadge
                  label={`Active${referral.comp_until ? ` through ${new Date(referral.comp_until).toLocaleDateString()}` : ''}`}
                  color={colors.success}
                />
              </View>
            ) : null}
          </>
        )}
      </AnimatedCard>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: { padding: spacing.md, gap: spacing.md },
    body: { fontSize: FS.bodySm, color: colors.textSecondary, lineHeight: 20 },
    linkBox: { borderWidth: 1, borderColor: colors.border, borderRadius: radii.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
    link: { fontSize: FS.bodySm, color: colors.textPrimary },
    statRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    label: { fontSize: FS.bodySm, color: colors.textSecondary },
    value: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary, flexShrink: 1, textAlign: 'right' },
  });
}
