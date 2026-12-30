import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { PACKAGE_TYPE, type PurchasesPackage } from 'react-native-purchases';

import AppText from './AppText';
import Button from './Button';
import GlassCard from './GlassCard';
import GuestCreateAccountModal from './GuestCreateAccountModal';
import PressableScale from './PressableScale';
import { SkeletonCard } from './Skeleton';
import { useAuth } from '../context/AuthContext';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import { trackUse } from '../lib/analytics';
import type { IntroEligibility } from '../lib/freeTrial';
import { GUEST_PURCHASE_HINT } from '../lib/guestConversion';
import {
  ONBOARDING_CARDS,
  PLANS_BEST_VALUE,
  PLANS_CONTINUE_FREE,
  PLANS_FREE_TITLE,
  PLANS_LOAD_ERROR,
  PLANS_PRO_TITLE,
  PLANS_RESTORE_LABEL,
  PLANS_RETRY_LABEL,
} from '../lib/onboardingFlow';
import { planCtaLabel, plansTitle, termsLine, trialFor } from '../lib/onboardingPlans';
import { packagePeriodLabel, packagePriceSuffix } from '../lib/paywallPackages';
import { annualSavingsPercent } from '../lib/paywallCopy';
import { FALLBACK_PREMIUM_COMPARISON, normalizePremiumComparison, type PremiumComparisonRow } from '../lib/premiumComparison';
import TrialNote from './TrialNote';
import { trialStatusFor } from '../lib/freeTrial';
import { STILL_LOCKED_MESSAGE, UNLOCKING_MESSAGE } from '../lib/purchaseSync';
import { getCurrentOffering, getIntroEligibility, purchasePackage, restorePurchases } from '../lib/revenuecat';
import { LINK_HIT_SLOP, radii, spacing, type ThemeColors, FS } from '../theme';

type Status = 'idle' | 'loading' | 'ready' | 'failed';

/**
 * The onboarding plans step (app). Shows Free next to Pro (the server's `premium_comparison` rows), then ONLY the
 * packages the store really returns, with the store's own price strings. A trial is named only when `freeTrialForUser`
 * says the store grants it to this user (never a typed promise), and the line under the button always shows the price
 * and renewal after the trial. If no package loads, Free stays usable with a Try again button and no invented price.
 * Restore purchases, Terms of Use, Subscription Terms and Privacy Policy are always on the card. Skipping never blocks.
 */
export default function OnboardingPlans({
  active,
  onContinue,
  onOpenLegal,
  onShown,
}: {
  active: boolean;
  /** Leave the step: after a purchase, a restore, or "Continue with Free". */
  onContinue: () => void;
  onOpenLegal: (pageKey: 'terms' | 'subscription_terms' | 'privacy') => void;
  /** Called once when the card is first shown (the trial offer must not be repeated later). */
  onShown?: () => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { isGuest } = useAuth();
  const [status, setStatus] = useState<Status>('idle');
  const [packages, setPackages] = useState<PurchasesPackage[]>([]);
  const [eligibility, setEligibility] = useState<Record<string, IntroEligibility>>({});
  const [eligibilityReady, setEligibilityReady] = useState(false);
  const [comparison, setComparison] = useState<PremiumComparisonRow[]>(FALLBACK_PREMIUM_COMPARISON);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [purchasing, setPurchasing] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createAccountOpen, setCreateAccountOpen] = useState(false);
  const mounted = useRef(true);
  const shown = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const offering = await getCurrentOffering();
      if (!mounted.current) return;
      const list = offering?.availablePackages ?? [];
      setPackages(list);
      const preferred = list.find((p) => p.packageType === PACKAGE_TYPE.ANNUAL) ?? list[0] ?? null;
      setSelectedId(preferred?.identifier ?? null);
      setStatus(list.length > 0 ? 'ready' : 'failed');
      void getIntroEligibility(list.map((p) => p.product.identifier)).then((r) => {
        if (!mounted.current) return;
        setEligibility(r);
        setEligibilityReady(true);
      });
    } catch {
      if (mounted.current) setStatus('failed');
    }
    try {
      const me = await api.getMe();
      if (mounted.current) setComparison(normalizePremiumComparison(me.premium_comparison));
    } catch {
      // Keep the static rows (they equal the server's output).
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    if (!shown.current) {
      shown.current = true;
      onShown?.();
      trackUse('paywall', 'viewed', { tier: 'free', props: { source_surface: 'onboarding_plans' } });
    }
    if (status === 'idle') void load();
  }, [active, status, load, onShown]);

  const isAnnual = (p: PurchasesPackage) => p.packageType === PACKAGE_TYPE.ANNUAL;
  const ordered = [...packages].sort((a, b) => Number(isAnnual(b)) - Number(isAnnual(a)));
  const monthly = packages.find((p) => p.packageType === PACKAGE_TYPE.MONTHLY);
  const selected = packages.find((p) => p.identifier === selectedId) ?? null;
  const trial = selected ? trialFor(selected.product, eligibility[selected.product.identifier], Platform.OS) : null;
  const trialStatus = selected ? trialStatusFor(selected.product, eligibility[selected.product.identifier], Platform.OS) : null;
  const suffix = selected ? packagePriceSuffix(selected.packageType) : '';

  const buy = async () => {
    if (!selected) return;
    if (isGuest) {
      setCreateAccountOpen(true);
      return;
    }
    setError(null);
    setPurchasing(true);
    trackUse('paywall', 'purchase_started', { tier: 'free', props: { source_surface: 'onboarding_plans' } });
    const outcome = await purchasePackage(selected);
    if (!mounted.current) return;
    setPurchasing(false);
    trackUse('paywall', 'purchase_finished', {
      props: { result: outcome.purchased ? 'purchased' : outcome.cancelled ? 'cancelled' : 'error' },
    });
    if (outcome.purchased) onContinue();
    else if (outcome.cancelled) return;
    else if (outcome.followUp === 'unlocking') setError(UNLOCKING_MESSAGE);
    else if (outcome.followUp === 'still_locked') setError(STILL_LOCKED_MESSAGE);
    else setError(outcome.errorMessage ?? 'Purchase failed. Please try again.');
  };

  const restore = async () => {
    setError(null);
    setRestoring(true);
    try {
      const restored = await restorePurchases();
      if (!mounted.current) return;
      setRestoring(false);
      trackUse('paywall', 'restore', { props: { result: restored.active ? 'restored' : 'none' } });
      if (restored.active && restored.followUp && restored.followUp !== 'unlocked') setError(restored.followUp === 'unlocking' ? UNLOCKING_MESSAGE : STILL_LOCKED_MESSAGE);
      else if (restored.active) onContinue();
      else setError('No active purchase found for this account.');
    } catch {
      if (!mounted.current) return;
      setRestoring(false);
      setError('Could not reach the store. Check your connection and try again.');
    }
  };

  const headline = status === 'ready' ? plansTitle(trial, ONBOARDING_CARDS.plans.title) : ONBOARDING_CARDS.plans.title;
  const rows = comparison;

  return (
    <View testID="onboarding-plans">
      <AppText style={styles.headline} accessibilityRole="header">
        {headline}
      </AppText>
      <AppText style={styles.body}>{ONBOARDING_CARDS.plans.body}</AppText>

      <GlassCard padding="none" style={styles.table}>
        <View style={styles.tableRow}>
          <View style={styles.labelCell} />
          <AppText style={[styles.cell, styles.headCell]}>{PLANS_FREE_TITLE}</AppText>
          <AppText style={[styles.cell, styles.headCell, styles.proHead]}>{PLANS_PRO_TITLE}</AppText>
        </View>
        {rows.map((row) => (
          <View key={row.key} style={[styles.tableRow, styles.tableRowRule]}>
            <AppText style={[styles.labelCell, styles.label]}>{row.label}</AppText>
            <AppText style={styles.cell}>{row.free}</AppText>
            <AppText style={[styles.cell, styles.proCell]}>{row.pro}</AppText>
          </View>
        ))}
      </GlassCard>

      {status === 'loading' || status === 'idle' ? <SkeletonCard /> : null}

      {status === 'ready' ? (
        <View style={styles.plans} accessibilityRole="radiogroup">
          {ordered.map((pack) => {
            const isSel = pack.identifier === selectedId;
            const suf = packagePriceSuffix(pack.packageType);
            const saving = isAnnual(pack) && monthly ? annualSavingsPercent(monthly.product.price, pack.product.price) : null;
            const period = packagePeriodLabel(pack.packageType) || pack.product.title || pack.identifier;
            return (
              <PressableScale
                key={pack.identifier}
                onPress={() => setSelectedId(pack.identifier)}
                accessibilityRole="radio"
                accessibilityState={{ selected: isSel, checked: isSel }}
                accessibilityLabel={`${period}, ${pack.product.priceString}${suf}`}
              >
                <GlassCard padding="none" style={isSel ? [styles.plan, styles.planOn] : styles.plan}>
                  <View style={styles.planMain}>
                    <AppText style={styles.planTitle}>{period}</AppText>
                    {isAnnual(pack) ? <AppText style={styles.planBadge}>{saving ? `${PLANS_BEST_VALUE}, save ${saving}%` : PLANS_BEST_VALUE}</AppText> : null}
                  </View>
                  <AppText style={styles.planPrice}>
                    {pack.product.priceString}
                    <AppText style={styles.planSuffix}>{suf}</AppText>
                  </AppText>
                </GlassCard>
              </PressableScale>
            );
          })}
        </View>
      ) : null}

      {status === 'failed' ? (
        <View style={styles.failed} accessibilityRole="alert">
          <AppText style={styles.note}>{PLANS_LOAD_ERROR}</AppText>
          <Button label={PLANS_RETRY_LABEL} variant="secondary" onPress={() => void load()} />
        </View>
      ) : null}

      {error ? (
        <AppText style={styles.error} accessibilityRole="alert">
          {error}
        </AppText>
      ) : null}

      {status === 'ready' && selected ? (
        <>
          {trialStatus ? <TrialNote status={trialStatus} ready={eligibilityReady} priceString={selected.product.priceString} priceSuffix={suffix} /> : null}
          <Button label={planCtaLabel(trial)} onPress={() => void buy()} loading={purchasing} />
          <AppText style={styles.terms} testID="onboarding-plans-terms">
            {termsLine({ priceString: selected.product.priceString, priceSuffix: suffix, trial, platform: Platform.OS })}
          </AppText>
          <Button label={PLANS_CONTINUE_FREE} variant="ghost" onPress={onContinue} />
        </>
      ) : (
        <Button label={PLANS_CONTINUE_FREE} onPress={onContinue} />
      )}

      <PressableScale
        onPress={restoring ? undefined : () => void restore()}
        accessibilityRole="button"
        accessibilityState={{ busy: restoring, disabled: restoring }}
        hitSlop={LINK_HIT_SLOP}
        style={styles.restore}
      >
        <AppText style={styles.link}>{restoring ? 'Restoring…' : PLANS_RESTORE_LABEL}</AppText>
      </PressableScale>

      <AppText style={styles.legal}>
        By subscribing you agree to the{' '}
        <AppText style={styles.legalLink} onPress={() => onOpenLegal('terms')} accessibilityRole="link">
          Terms of Use
        </AppText>
        ,{' '}
        <AppText style={styles.legalLink} onPress={() => onOpenLegal('subscription_terms')} accessibilityRole="link">
          Subscription Terms
        </AppText>{' '}
        and{' '}
        <AppText style={styles.legalLink} onPress={() => onOpenLegal('privacy')} accessibilityRole="link">
          Privacy Policy
        </AppText>
        . Free needs no card.
      </AppText>

      <GuestCreateAccountModal visible={createAccountOpen} onClose={() => setCreateAccountOpen(false)} hint={GUEST_PURCHASE_HINT} />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    headline: { fontSize: FS.display, lineHeight: 40, fontWeight: '800', letterSpacing: -0.5, color: colors.textPrimary, marginBottom: spacing.md },
    body: { fontSize: FS.bodyLg, color: colors.textSecondary, lineHeight: 24, marginBottom: spacing.lg },
    table: { padding: spacing.md, marginBottom: spacing.lg },
    tableRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingVertical: spacing.sm },
    tableRowRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    labelCell: { flex: 1.1 },
    label: { fontSize: FS.bodySm, fontWeight: '600', color: colors.textPrimary },
    cell: { flex: 1, fontSize: FS.bodySm, color: colors.textSecondary },
    proCell: { color: colors.textPrimary, fontWeight: '700' },
    headCell: { fontSize: FS.bodyLg, fontWeight: '800', color: colors.textPrimary },
    proHead: { color: colors.accent },
    plans: { gap: spacing.sm, marginBottom: spacing.lg },
    plan: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, padding: spacing.md, borderRadius: radii.sm, borderWidth: 1, borderColor: colors.border },
    planOn: { borderColor: colors.accent },
    planMain: { flex: 1, flexShrink: 1 },
    planTitle: { fontSize: FS.bodyLg, fontWeight: '700', color: colors.textPrimary },
    planBadge: { fontSize: FS.bodySm, color: colors.accent, marginTop: spacing.xs },
    planPrice: { fontSize: FS.titleSm, fontWeight: '800', color: colors.textPrimary },
    planSuffix: { fontSize: FS.bodySm, fontWeight: '400', color: colors.textSecondary },
    note: { fontSize: FS.body, color: colors.textSecondary, marginBottom: spacing.md },
    failed: { gap: spacing.sm, marginBottom: spacing.md },
    error: { fontSize: FS.body, color: colors.warning, marginBottom: spacing.sm },
    terms: { fontSize: FS.bodySm, color: colors.textSecondary, textAlign: 'center', marginVertical: spacing.sm },
    restore: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    link: { fontSize: FS.body, fontWeight: '600', color: colors.accent },
    legal: { fontSize: FS.label, color: colors.textTertiary, textAlign: 'center', marginTop: spacing.sm },
    legalLink: { color: colors.accent, textDecorationLine: 'underline' },
  });
}
