import HelpLink from '../components/HelpLink';
import {
  PAYWALL_BEST_VALUE,
  PAYWALL_COMPARISON_TITLE,
  PAYWALL_PREVIEW_NOTE,
  PAYWALL_PREVIEW_SAMPLES,
  PAYWALL_PREVIEW_TITLE,
  PAYWALL_HERO_SUB,
  PAYWALL_HERO_TITLE,
  PAYWALL_TRIAL_REASSURANCE,
  annualSavingsPercent,
  proPreviewRows,
} from '../lib/paywallCopy';
import { useQueryClient } from '@tanstack/react-query';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import PressableScale from '../components/PressableScale';
import AppText from '../components/AppText';
import GridBackground from '../components/GridBackground';
import PhotoRow from '../components/PhotoRow';
import SectionHeading from '../components/SectionHeading';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useHeaderHeight } from '@react-navigation/elements';
import { PACKAGE_TYPE, type PurchasesOffering, type PurchasesPackage } from 'react-native-purchases';
import { Ionicons } from '@expo/vector-icons';

import AnimatedCard from '../components/AnimatedCard';
import { api } from '../lib/api';
import {
  FALLBACK_PREMIUM_COMPARISON,
  normalizePremiumComparison,
  type PremiumComparisonRow,
} from '../lib/premiumComparison';
import { trackUse } from '../lib/analytics';
import { useOrbClearance } from '../lib/orbLayout';
import {
  getCurrentOffering,
  getIntroEligibility,
  purchasePackage,
  restorePurchases,
} from '../lib/revenuecat';
import { useAuth } from '../context/AuthContext';
import Button from '../components/Button';
import GuestCreateAccountModal from '../components/GuestCreateAccountModal';
import { GUEST_PURCHASE_CTA, GUEST_PURCHASE_HINT } from '../lib/guestConversion';
import { leaveOnboarding } from '../lib/onboardingExit';
import { useOnboarding } from '../context/OnboardingContext';
import { useThemeMode } from '../context/ThemeModeContext';
import { freeTrialForUser, thenPriceLine, trialCtaLabel, type IntroEligibility } from '../lib/freeTrial';
import { disabledOpacity, LINK_HIT_SLOP, radii, spacing, type ThemeColors, FS } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SkeletonList } from '../components/Skeleton';

type Props = NativeStackScreenProps<RootStackParamList, 'Paywall'>;

// Attempts (including the first) before loadOffering gives up and shows the
// error state, and the delay multiplier between them (attempt 1 waits 1x,
// attempt 2 waits 2x, …). Kept short — this is a foreground wait on a screen
// the user is actively looking at, not a background job.
// Room under the scrolling content for the sticky purchase bar (price row + button + terms line).
const STICKY_BAR_CLEARANCE = 150;
const INITIAL_LOAD_MAX_ATTEMPTS = 3;
const INITIAL_LOAD_BACKOFF_MS = 900;

// The Free-vs-Pro rows come from GET /v1/me `premium_comparison`, built from the
// enforced limits in modules/premium_benefits.py. lib/premiumComparison.ts holds
// the static fallback used only when that request fails. Every row corresponds
// to a real server-enforced gate; don't add one that Free is not actually held to.

// Apple App Store Review Guideline 3.1.2 requires a subscription's length to
// be clearly displayed. `pack.product.title` is whatever display name is
// configured in App Store Connect/Play Console — it is not guaranteed to
// spell out the billing period, so the period shown on this screen is
// derived deterministically from RevenueCat's own `packageType` instead of
// trusting store-side copy to mention it. Keeps LIFETIME/CUSTOM/UNKNOWN safe
// (no current FantasyDesk offering uses them, but this must never render
// blank or throw if one is ever added).
function packagePeriodLabel(type: PurchasesPackage['packageType']): string {
  switch (type) {
    case PACKAGE_TYPE.ANNUAL:
      return 'Annual';
    case PACKAGE_TYPE.SIX_MONTH:
      return '6 Months';
    case PACKAGE_TYPE.THREE_MONTH:
      return '3 Months';
    case PACKAGE_TYPE.TWO_MONTH:
      return '2 Months';
    case PACKAGE_TYPE.MONTHLY:
      return 'Monthly';
    case PACKAGE_TYPE.WEEKLY:
      return 'Weekly';
    case PACKAGE_TYPE.LIFETIME:
      return 'Lifetime';
    default:
      return '';
  }
}

// Matches the billing cadence a periodLabel implies, for an explicit
// "$X.XX / year" (etc.) price line rather than a bare currency amount with
// no stated interval.
function packagePriceSuffix(type: PurchasesPackage['packageType']): string {
  switch (type) {
    case PACKAGE_TYPE.ANNUAL:
      return '/yr';
    case PACKAGE_TYPE.SIX_MONTH:
      return '/6mo';
    case PACKAGE_TYPE.THREE_MONTH:
      return '/3mo';
    case PACKAGE_TYPE.TWO_MONTH:
      return '/2mo';
    case PACKAGE_TYPE.MONTHLY:
      return '/mo';
    case PACKAGE_TYPE.WEEKLY:
      return '/wk';
    default:
      return '';
  }
}

export default function PaywallScreen({ navigation, route }: Props) {
  // The long Free-vs-Pro table folds behind one "Compare plans" row; it is still rendered when opened.
  const [compareOpen, setCompareOpen] = useState(false);
  // Set when this is the first-run trial offer right after the intro
  // carousel (web-next's OnboardingPaywall step). Leaving it, by Skip,
  // Close, or after a purchase, finishes onboarding; RootNavigator then
  // remounts its stack onto Home, so no goBack is needed in that mode.
  const fromOnboarding = route.params?.fromOnboarding;
  const { completeOnboarding, completeOnboardingViaGetStarted } = useOnboarding();
  // Every cached screen (plan marker, dashboard/waivers limits, Sim gate) was fetched as Free.
  // A purchase or restore changes the plan, so drop them or Pro would look locked for minutes.
  const queryClient = useQueryClient();
  const refreshAfterPlanChange = useCallback(() => {
    void queryClient.invalidateQueries();
  }, [queryClient]);
  const exit = useCallback(() => {
    refreshAfterPlanChange(); // the webhook has usually landed by the time they tap Done

    if (fromOnboarding === 'getStarted') {
      leaveOnboarding(navigation, { isReplay: false, complete: completeOnboardingViaGetStarted });
      return;
    }
    if (fromOnboarding === 'skip') {
      leaveOnboarding(navigation, { isReplay: false, complete: completeOnboarding });
      return;
    }
    leaveOnboarding(navigation, { isReplay: true });
  }, [fromOnboarding, completeOnboarding, completeOnboardingViaGetStarted, navigation, refreshAfterPlanChange]);
  // Guests (Supabase anonymous users) may not buy: they must create an
  // account first (owner decision 2026-10-25, mirrors web TrialAccountGate).
  // Restore purchases stays available to everyone (Apple 3.1.1).
  const { isGuest } = useAuth();
  const [createAccountOpen, setCreateAccountOpen] = useState(false);
  const orbClearance = useOrbClearance();
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [offering, setOffering] = useState<PurchasesOffering | null>(null);
  const [comparison, setComparison] = useState<PremiumComparisonRow[]>(FALLBACK_PREMIUM_COMPARISON);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [introEligibility, setIntroEligibility] = useState<Record<string, IntroEligibility>>({});
  const [purchasing, setPurchasing] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const [purchased, setPurchased] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const mountedRef = useRef(true);

  // Shared by the initial load, pull-to-refresh, and the explicit Retry
  // button below. This screen is purchase-blocking when it fails, so a
  // transient cold-start network blip (cellular handoff, slow DNS, a brief
  // RevenueCat backend hiccup) shouldn't permanently strand the user on an
  // error that only an undiscoverable pull-down gesture — easy to miss on a
  // screen most people don't expect to need to scroll — could clear.
  // Instead every call retries a couple of times with a short backoff
  // before giving up and surfacing the error state (which still offers both
  // the gesture and a real button).
  const loadOffering = useCallback(async (attempt = 1): Promise<void> => {
    try {
      const current = await getCurrentOffering();
      if (!mountedRef.current) return;
      setOffering(current);
      void getIntroEligibility((current?.availablePackages ?? []).map((pkg) => pkg.product.identifier)).then(
        (result) => {
          if (mountedRef.current) setIntroEligibility(result);
        },
      );
      // Keyed off packageType (RevenueCat's own predefined-package enum), not
      // the offering's custom `identifier` string — the identifier is just
      // whatever this one offering happens to be named in the RevenueCat
      // dashboard, while packageType is the stable signal for "this is the
      // annual plan" regardless of naming.
      const preferred =
        current?.availablePackages.find((p) => p.packageType === PACKAGE_TYPE.ANNUAL) ??
        current?.availablePackages.find((p) => p.identifier === 'annual') ??
        current?.availablePackages[0] ??
        null;
      setSelectedId(preferred?.identifier ?? null);
      setLoadError(null);
    } catch {
      if (!mountedRef.current) return;
      if (attempt < INITIAL_LOAD_MAX_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, attempt * INITIAL_LOAD_BACKOFF_MS));
        if (!mountedRef.current) return;
        return loadOffering(attempt + 1);
      }
      setLoadError('Could not load subscription options.');
    }
  }, []);

  // Independent of loadOffering: the benefit copy comes from the FantasyGM
  // Lab API (shared with web's Premium page), not the store, so one failing
  // shouldn't block the other. Any failure — network, auth, empty list —
  // silently keeps FALLBACK_PREMIUM_COMPARISON so the paywall never renders empty.
  const loadFeatures = useCallback(async () => {
    try {
      const me = await api.getMe();
      if (!mountedRef.current) return;
      setComparison(normalizePremiumComparison(me.premium_comparison));
    } catch {
      // Keep the static fallback rows.
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    (async () => {
      await Promise.allSettled([loadOffering(), loadFeatures()]);
      if (mountedRef.current) setLoading(false);
    })();
    return () => {
      mountedRef.current = false;
    };
  }, [loadOffering, loadFeatures]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.allSettled([loadOffering(), loadFeatures()]);
    if (mountedRef.current) setRefreshing(false);
  }, [loadOffering, loadFeatures]);

  // Same recovery as onRefresh, surfaced as a real button next to the error
  // text instead of only the pull-down gesture above — a user who just hit a
  // purchase-blocking error shouldn't have to know RefreshControl exists.
  const onRetry = useCallback(async () => {
    setRetrying(true);
    await Promise.allSettled([loadOffering(), loadFeatures()]);
    if (mountedRef.current) setRetrying(false);
  }, [loadOffering, loadFeatures]);

  const packages = offering?.availablePackages ?? [];
  // Annual first: it is the recommended plan.
  const isAnnualPack = (p: PurchasesPackage) => p.packageType === PACKAGE_TYPE.ANNUAL || p.identifier === 'annual';
  const orderedPackages = [...packages].sort((a, b) => Number(isAnnualPack(b)) - Number(isAnnualPack(a)));
  const selected = packages.find((p) => p.identifier === selectedId) ?? null;
  // Only promise a trial the store will actually grant for the selected
  // package (RevenueCat introPrice / Play free phase), never a hardcoded one.
  // On iOS the intro price exists whether or not this Apple ID already used it,
  // so the trial is only advertised once RevenueCat says the user is eligible.
  const trial = freeTrialForUser(
    selected?.product,
    selected ? introEligibility[selected.product.identifier] : undefined,
    Platform.OS,
  );

  useEffect(() => {
    trackUse('paywall', 'viewed', { tier: 'free' });
  }, []);

  const onPurchase = async (pack: PurchasesPackage) => {
    if (isGuest) {
      setCreateAccountOpen(true);
      return;
    }
    setPurchaseError(null);
    setPurchasing(true);
    trackUse('paywall', 'purchase_started', { tier: 'free' });
    const outcome = await purchasePackage(pack);
    setPurchasing(false);
    trackUse('paywall', 'purchase_finished', {
      props: { result: outcome.purchased ? 'purchased' : outcome.cancelled ? 'cancelled' : 'error' },
    });
    if (outcome.purchased) {
      refreshAfterPlanChange();
      setPurchased(true);
      return;
    }
    if (outcome.cancelled) return;
    setPurchaseError(outcome.errorMessage ?? 'Purchase failed. Please try again.');
  };

  const onRestore = async () => {
    setPurchaseError(null);
    setRestoring(true);
    let active = false;
    try {
      active = await restorePurchases();
    } catch {
      // Offline / store error: say so instead of leaving the button spinning.
      setRestoring(false);
      setPurchaseError('Could not reach the store. Check your connection and try again.');
      return;
    }
    setRestoring(false);
    trackUse('paywall', 'restore', { props: { result: active ? 'restored' : 'none' } });
    if (active) {
      refreshAfterPlanChange();
      setPurchased(true);
    } else {
      setPurchaseError('No active purchase found for this account.');
    }
  };

  if (purchased) {
    return (
      <View style={styles.root}>
        <GridBackground />
        <View style={[styles.center, { paddingTop: headerHeight }]}>
          <Ionicons name="checkmark-circle" size={56} color={colors.success} style={styles.successIcon} />
          <AppText style={styles.successTitle}>You're on Pro</AppText>
          <AppText style={styles.successSubtitle}>
            It may take a moment to reflect everywhere in the app.
          </AppText>
          <Button label="Done" onPress={exit} />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
    <GridBackground />
    <ScrollView
      style={styles.container}
      contentContainerStyle={[styles.content, { paddingBottom: orbClearance + STICKY_BAR_CLEARANCE, paddingTop: headerHeight }]}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor={colors.accent}
          colors={[colors.accent]}
        />
      }
    >
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={fromOnboarding ? 'Skip' : 'Close'}
        style={styles.closeButton}
        onPress={exit}
        hitSlop={LINK_HIT_SLOP}
      >
        <Ionicons name="close" size={22} color={colors.textTertiary} />
      </PressableScale>

      {/* Headline/subtitle match web-next: OnboardingPaywall ("Start your
          7-day free trial" / "Full access to the GM toolkit...") when a real
          store trial exists, otherwise the Pro page's "Unlock the full
          GM toolkit". */}
      <AppText style={styles.title}>
        {trial ? `Try Pro free for ${trial.lengthLabel.replace('-day', ' days')}` : PAYWALL_HERO_TITLE}
      </AppText>
      <AppText style={styles.subtitle}>{PAYWALL_HERO_SUB}</AppText>

      {/* The product, not a feature wall: the server's own Today / Trade Hub / Waiver rows, Free limit against Pro. */}
      <View testID="pro-preview">
        <View style={styles.previewHeader}>
          <AppText style={styles.previewTitle} accessibilityRole="header">{PAYWALL_PREVIEW_TITLE}</AppText>
          <AppText style={styles.previewHint}>Free, then Pro</AppText>
        </View>
        <View style={styles.preview}>
          {proPreviewRows(comparison).map((row, i, rows) => {
            const sample = PAYWALL_PREVIEW_SAMPLES[row.key];
            const [first, second] = sample?.photos ?? [];
            return (
              <PhotoRow
                key={row.key}
                title={row.label}
                sub={sample?.sub}
                subSecondary={`Free: ${row.free}`}
                photo={first ? { playerId: null, name: first.name, position: first.position } : undefined}
                extraPhoto={second ? { playerId: null, name: second.name, position: second.position } : undefined}
                trailingTag={{ label: row.pro, tone: 'accent' }}
                last={i === rows.length - 1}
              />
            );
          })}
        </View>
        <AppText style={styles.previewNote}>{PAYWALL_PREVIEW_NOTE}</AppText>
      </View>

      {loading ? (
        <SkeletonList label="plans" count={3} tier="card" />
      ) : loadError ? (
        <View style={styles.loadErrorBlock}>
          <AppText style={styles.error}>{loadError}</AppText>
          <Button variant="accentOutline" label="Try again" loading={retrying} onPress={onRetry} style={styles.retryButton} />
        </View>
      ) : packages.length === 0 ? (
        <AppText style={styles.error}>No subscription plans are available right now.</AppText>
      ) : (
        <>
          <SectionHeading title="Choose your plan" icon="card-outline" />
          <View style={styles.packages} accessibilityRole="radiogroup">
            {orderedPackages.map((pack) => {
              const monthlyPack = packages.find((p) => p.packageType === PACKAGE_TYPE.MONTHLY);
              const isSelected = pack.identifier === selectedId;
              // packageType (RevenueCat's predefined-package enum), not the
              // offering's custom `identifier` string — see loadOffering's
              // own note above.
              const isAnnual = pack.packageType === PACKAGE_TYPE.ANNUAL || pack.identifier === 'annual';
              // Percent from the two real store prices (never a typed number).
              const savingsPercent =
                isAnnual && monthlyPack ? annualSavingsPercent(monthlyPack.product.price, pack.product.price) : null;
              const periodLabel = packagePeriodLabel(pack.packageType);
              const priceSuffix = packagePriceSuffix(pack.packageType);
              return (
                <AnimatedCard
                  key={pack.identifier}
                  glow={isSelected}
                  glowColor={colors.premium}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: isSelected }}
                  onPress={() => setSelectedId(pack.identifier)}
                >
                  <View style={styles.packageRow}>
                    <Ionicons
                      name={isSelected ? 'radio-button-on' : 'radio-button-off'}
                      size={20}
                      color={isSelected ? colors.premium : colors.textTertiary}
                      style={styles.packageRadio}
                    />
                    <View style={styles.packageLabelGroup}>
                      <View style={styles.packageTitleRow}>
                        {/* Apple App Store Review Guideline 3.1.2: subscription
                            length must be clearly displayed — this is the bold,
                            primary label on every plan row, derived from
                            RevenueCat's own packageType rather than trusting
                            store-configured copy to mention it (see
                            packagePeriodLabel above). */}
                        <AppText style={styles.packageTitle}>
                          {periodLabel || pack.product.title || pack.identifier}
                        </AppText>
                        {isAnnual ? (
                          <View style={styles.bestValueBadge}>
                            <AppText style={styles.bestValueBadgeText}>
                              {savingsPercent ? `${PAYWALL_BEST_VALUE} · Save ${savingsPercent}%` : PAYWALL_BEST_VALUE}
                            </AppText>
                          </View>
                        ) : null}
                      </View>
                      {/* Store-configured subscription title (3.1.2's other
                          requirement, distinct from the length above) — shown
                          only when it adds information beyond the period
                          label already shown. */}
                      {pack.product.title && pack.product.title !== periodLabel ? (
                        <AppText style={styles.packageSubtitle}>
                          {pack.product.title}
                        </AppText>
                      ) : null}
                    </View>
                    <View style={styles.packagePriceGroup}>
                      <AppText style={styles.packagePrice}>
                        {pack.product.priceString}
                        {priceSuffix ? (
                          <AppText style={styles.packagePriceSuffix}>{priceSuffix}</AppText>
                        ) : null}
                      </AppText>
                      {/* Real SDK-provided equivalent monthly price (never a
                          client-computed approximation) — helps the annual
                          plan's value read clearly at a glance without
                          inventing a number RevenueCat didn't give us. */}
                      {isAnnual && pack.product.pricePerMonthString ? (
                        <AppText style={styles.packagePriceSub}>
                          {pack.product.pricePerMonthString}/mo
                        </AppText>
                      ) : null}
                    </View>
                  </View>
                </AnimatedCard>
              );
            })}
          </View>
        </>
      )}

      <PressableScale
        accessibilityRole="button"
        accessibilityState={{ expanded: compareOpen }}
        onPress={() => setCompareOpen((open) => !open)}
        style={styles.compareToggle}
      >
        <AppText style={styles.compareToggleText}>{PAYWALL_COMPARISON_TITLE}</AppText>
        <Ionicons name={compareOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textTertiary} />
      </PressableScale>
      {compareOpen ? (
        <View style={styles.featuresCard} accessibilityLabel="Free compared with Pro" testID="pro-comparison">
        <AppText style={styles.compareTitle}>Free vs Pro</AppText>
        <View style={[styles.compareRow, styles.compareHeaderRow]}>
          <AppText style={[styles.compareLabel, styles.compareHeaderText]}>What you get</AppText>
          <AppText style={[styles.compareCell, styles.compareHeaderText]}>Free</AppText>
          <AppText style={[styles.compareCell, styles.compareHeaderText, styles.compareProHeader]}>Pro</AppText>
        </View>
        {comparison.map((row) => (
          <View key={row.key} style={[styles.compareRow, styles.featureRowDivider]}>
            <AppText style={styles.compareLabel}>{row.label}</AppText>
            <AppText style={[styles.compareCell, styles.compareFree]}>{row.free}</AppText>
            <AppText style={[styles.compareCell, styles.comparePro]}>{row.pro}</AppText>
          </View>
        ))}
      </View>
      ) : null}

      {/* Upgraded from a bare text link to a real bordered secondary button
          (same recipe LoginScreen's socialButton already uses: 1px border +
          surfaceSolid fill) — an earlier audit confirmed Restore Purchases
          existed, but "exists" and "genuinely easy to find" aren't the same
          thing on a screen this conversion-critical. Still visually
          subordinate to the cyan primary Continue button above it (Magna
          Carta button hierarchy), just no longer easy to miss entirely. */}
      <PressableScale
        accessibilityRole="button"
        accessibilityState={{ busy: restoring, disabled: restoring }}
        onPress={restoring ? undefined : onRestore}
        style={styles.skipFree}
        hitSlop={LINK_HIT_SLOP}
      >
        <AppText style={styles.skipFreeText}>{restoring ? 'Restoring…' : 'Restore purchases'}</AppText>
      </PressableScale>

      {fromOnboarding ? (
        <PressableScale accessibilityRole="button" onPress={exit} style={styles.skipFree} hitSlop={LINK_HIT_SLOP}>
          <AppText style={styles.skipFreeText}>Skip for now: continue free</AppText>
        </PressableScale>
      ) : null}

      <HelpLink context={{ topic: 'paywall' }} />

      <AppText style={styles.disclosure}>
        Payment is charged to your account at confirmation of purchase. Your subscription
        automatically renews unless auto-renew is turned off at least 24 hours before the end of
        the current period. Manage or cancel anytime in your device's account settings. By
        continuing, you agree to our{' '}
        <AppText style={styles.disclosureLink} onPress={() => navigation.navigate('LegalPage', { pageKey: 'terms' })}>
          Terms of Use
        </AppText>{' '}
        and{' '}
        <AppText
          style={styles.disclosureLink}
          onPress={() => navigation.navigate('LegalPage', { pageKey: 'subscription_terms' })}
        >
          Subscription Terms
        </AppText>{' '}
        and{' '}
        <AppText style={styles.disclosureLink} onPress={() => navigation.navigate('LegalPage', { pageKey: 'privacy' })}>
          Privacy Policy
        </AppText>
        .
      </AppText>
    </ScrollView>
    <View style={[styles.stickyBar, { paddingBottom: Math.max(insets.bottom, spacing.md) }]} testID="paywall-sticky-bar">
      {purchaseError ? (
        <View style={styles.errorRow} accessibilityRole="alert">
          <Ionicons name="alert-circle-outline" size={18} color={colors.warning} />
          <AppText style={styles.errorText}>{purchaseError}</AppText>
        </View>
      ) : null}

      {isGuest ? (
        <View>
          <Button label={GUEST_PURCHASE_CTA} variant="premium" onPress={() => setCreateAccountOpen(true)} />
          <AppText style={styles.trialTerms}>{GUEST_PURCHASE_HINT}</AppText>
        </View>
      ) : (
        <>
      {selected ? (
        <View style={styles.stickyPriceRow}>
          <AppText style={styles.stickyPlan}>Pro {packagePeriodLabel(selected.packageType)}</AppText>
          <AppText style={styles.stickyPrice}>
            {selected.product.priceString}
            <AppText style={styles.packagePriceSuffix}>{packagePriceSuffix(selected.packageType)}</AppText>
          </AppText>
        </View>
      ) : null}
      <Button
        variant="premium"
        label={trial ? trialCtaLabel(trial) : 'Continue'}
        onPress={() => selected && onPurchase(selected)}
        disabled={!selected}
        loading={purchasing}
        style={styles.glowWrap}
      />
      {trial && selected ? (
        <AppText style={styles.trialTerms}>
          {thenPriceLine(selected.product.priceString, packagePriceSuffix(selected.packageType))}
        </AppText>
      ) : (
        <AppText style={styles.trialTerms}>{PAYWALL_TRIAL_REASSURANCE}</AppText>
      )}
        </>
      )}

    </View>
    <GuestCreateAccountModal
      visible={createAccountOpen}
      onClose={() => setCreateAccountOpen(false)}
      hint="Create your account to start your free trial. Your league carries over automatically."
    />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  container: { flex: 1, backgroundColor: 'transparent' },
  content: { padding: spacing.xl, paddingBottom: spacing.xl * 4 },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  closeButton: {
    alignSelf: 'flex-end',
    marginBottom: spacing.md,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.glass,
    borderWidth: StyleSheet.hairlineWidth * 1.5,
    borderColor: colors.glassBorder,
  },
    title: { fontSize: FS.headline, fontWeight: '700', color: colors.textPrimary, marginBottom: spacing.xs },
  subtitle: { fontSize: FS.body, color: colors.textSecondary, marginBottom: spacing.lg, lineHeight: 22 },
  featuresCard: {
    backgroundColor: colors.glass,
    borderRadius: radii.md,
    borderWidth: StyleSheet.hairlineWidth * 1.5,
    borderColor: colors.hairline,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.xl,
  },
  featuresIntro: {
    fontSize: FS.bodySm,
    color: colors.textSecondary,
    lineHeight: 20,
    marginBottom: spacing.sm,
  },
  compareRow: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: spacing.sm + 2, gap: spacing.sm },
  compareHeaderRow: { paddingVertical: spacing.sm },
  compareHeaderText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textSecondary },
  compareProHeader: { color: colors.premium },
  compareLabel: { flex: 1.1, color: colors.textPrimary, fontSize: FS.body, fontWeight: '700', lineHeight: 21 },
  compareCell: { flex: 1, fontSize: FS.bodySm, lineHeight: 20 },
  compareFree: { color: colors.textSecondary },
  comparePro: { color: colors.textPrimary, fontWeight: '700' },
  featureRow: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: spacing.sm + 2 },
  featureRowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  featureIcon: { marginRight: spacing.sm, marginTop: 1 },
  featureTextCol: { flex: 1 },
  featureText: { color: colors.textPrimary, fontSize: FS.bodyLg, lineHeight: 23 },
  // Reuses the same premium/premiumMuted tokens the "Best value" plan badge
  // below already draws from — no new colors, just applying the existing
  // "this is the standout option" semantic to the two most concretely
  // quantified benefits (50 vs. a 3-player cap; every idea vs. the first 2).
  featureTextHighImpact: { fontWeight: '700' },
  featureBadge: {
    alignSelf: 'flex-start',
    backgroundColor: colors.premiumMuted,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radii.pill,
    marginTop: spacing.xs,
  },
  featureBadgeText: { color: colors.premium, fontSize: FS.caption, fontWeight: '700' },
  previewHeader: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: spacing.sm },
  previewTitle: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary },
  previewHint: { fontSize: FS.bodySm, color: colors.textSecondary },
  preview: {
    backgroundColor: colors.glass,
    borderRadius: radii.lg,
    borderWidth: StyleSheet.hairlineWidth * 1.5,
    borderColor: colors.glassBorder,
    paddingHorizontal: spacing.md,
  },
  previewNote: { fontSize: FS.caption, color: colors.textSecondary, marginTop: spacing.xs, marginBottom: spacing.lg },
  compareToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.lg,
    borderRadius: radii.lg,
    borderWidth: StyleSheet.hairlineWidth * 1.5,
    borderColor: colors.glassBorder,
    backgroundColor: colors.glass,
  },
  compareToggleText: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary },
  compareTitle: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary, paddingTop: spacing.md },
  stickyBar: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    backgroundColor: colors.glass,
    borderTopWidth: StyleSheet.hairlineWidth * 1.5,
    borderTopColor: colors.glassBorder,
  },
  stickyPriceRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: spacing.sm },
  stickyPlan: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
  stickyPrice: { fontSize: FS.titleSm, fontWeight: '800', color: colors.success },
  loadingIndicator: { marginVertical: spacing.xl },
  packages: { gap: spacing.sm, marginBottom: spacing.lg },
  packageRow: { flexDirection: 'row', alignItems: 'center' },
  packageRadio: { marginRight: spacing.sm },
  packageLabelGroup: { flex: 1, marginRight: spacing.sm },
  packageTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  packageTitle: { fontSize: FS.titleSm, fontWeight: '600', color: colors.textPrimary },
  // Store-configured product title, shown under the period label — only
  // rendered when it says something the period label doesn't already.
  packageSubtitle: { fontSize: FS.label, color: colors.textSecondary, marginTop: 2 },
  packagePriceGroup: { alignItems: 'flex-end' },
  packagePrice: { fontSize: FS.titleSm, fontWeight: '800', color: colors.success },
  packagePriceSuffix: { fontSize: FS.label, fontWeight: '600', color: colors.textSecondary },
  // Real RevenueCat-provided per-month equivalent for the annual plan — never
  // a client-side computed approximation.
  packagePriceSub: { fontSize: FS.caption, color: colors.textSecondary, marginTop: 2 },
  bestValueBadge: {
    backgroundColor: colors.premiumMuted,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radii.pill,
  },
  bestValueBadgeText: { color: colors.premium, fontSize: FS.caption, fontWeight: '700' },
  primaryButton: {
    backgroundColor: colors.accent,
    borderRadius: radii.md,
    paddingVertical: spacing.md + 2,
    alignItems: 'center',
    marginTop: spacing.sm,
  },
  premiumButton: { backgroundColor: colors.premiumFill, marginTop: 0 },
  glowWrap: { marginTop: spacing.sm },
  primaryButtonDisabled: { opacity: disabledOpacity },
  primaryButtonText: { color: colors.onAccent, fontSize: FS.titleSm, fontWeight: '600' },
  trialTerms: { fontSize: FS.label, color: colors.textSecondary, textAlign: 'center', marginTop: spacing.sm, lineHeight: 19 },
  skipFree: { alignSelf: 'center', marginTop: spacing.lg },
  skipFreeText: { fontSize: FS.bodySm, color: colors.textSecondary, textDecorationLine: 'underline' },
  restoreButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 48,
    marginTop: spacing.md,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.premium,
    backgroundColor: 'transparent',
  },
  restoreButtonText: { color: colors.premium, fontSize: FS.bodyLg, fontWeight: '600' },
  disclosure: {
    fontSize: FS.caption,
    color: colors.textTertiary,
    lineHeight: 18,
    textAlign: 'center',
    marginTop: spacing.xl,
  },
  disclosureLink: { color: colors.accent, fontWeight: '600' },
  // Amber, never red: the purchase error and the load errors share one tone (alert icon on the purchase error).
  error: { color: colors.warning, marginBottom: spacing.md },
  errorRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, marginBottom: spacing.sm },
  errorText: { flex: 1, color: colors.warning, fontSize: FS.bodySm, lineHeight: 20 },
  loadErrorBlock: { marginBottom: spacing.md },
  retryButton: { alignSelf: 'flex-start' },
  successIcon: { marginBottom: spacing.md },
  successTitle: { fontSize: FS.headline, fontWeight: '700', color: colors.textPrimary, marginBottom: spacing.sm },
  successSubtitle: {
    fontSize: FS.body,
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: spacing.xl,
  },
  });
}
