import HelpLink from '../components/HelpLink';
import { keepSelectedPackage } from '../lib/paywallSelection';
import { PAYWALL_TRIAL_REASSURANCE, annualSavingsPercent } from '../lib/paywallCopy';
import { PRO_PAGE_COPY, haveRows, moreRowsStartOpen, planNote, proGroups, savingBadge } from '../lib/proPageView';
import { planOf } from '../lib/plan';
import { openStoreSubscriptionSettings } from '../lib/storeSubscriptions';
import { manageBilling, WEB_ACCOUNT_PATH } from '../lib/billingSource';
import { PUBLIC_SITE_URL } from '../lib/publicSite';
import { useQueryClient } from '@tanstack/react-query';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Linking,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import PressableScale from '../components/PressableScale';
import AppText from '../components/AppText';
import AppBackground from '../components/AppBackground';
import CardFrost from '../components/CardFrost';
import { Collapse } from '../components/Presence';
import { SectionTitle } from '../components/TitleKit';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useHeaderHeight } from '@react-navigation/elements';
import { PACKAGE_TYPE, type PurchasesOffering, type PurchasesPackage } from 'react-native-purchases';
import { Ionicons } from '@expo/vector-icons';
import Icon from '../components/Icon';

import { api } from '../lib/api';
import {
  FALLBACK_PREMIUM_COMPARISON,
  normalizePremiumComparison,
  type PremiumComparisonRow,
} from '../lib/premiumComparison';
import { trackUse } from '../lib/analytics';
import {
  checkoutIntervalOf,
  trackCheckoutCancelled,
  trackCheckoutCompleted,
  trackCheckoutStarted,
  trackPremiumCtaClicked,
  trackPremiumViewed,
} from '../lib/milestoneAnalytics';
import { useOrbClearance } from '../lib/orbLayout';
import { PURCHASE_MESSAGES } from '../lib/purchaseErrors';
import { STILL_LOCKED_MESSAGE, UNLOCKING_MESSAGE, UNLOCKING_RETRY_LABEL } from '../lib/purchaseSync';
import {
  getCurrentOffering,
  getIntroEligibility,
  purchasePackage,
  restorePurchases,
  syncPurchasesNow,
} from '../lib/revenuecat';
import { useAuth } from '../context/AuthContext';
import Button from '../components/Button';
import TrialNote from '../components/TrialNote';
import GuestCreateAccountModal from '../components/GuestCreateAccountModal';
import { GUEST_PURCHASE_CTA, GUEST_PURCHASE_HINT } from '../lib/guestConversion';
import { leaveOnboarding } from '../lib/onboardingExit';
import { useOnboarding } from '../context/OnboardingContext';
import { useThemeMode } from '../context/ThemeModeContext';
import {
  PLAN_CHECKING_TEXT,
  PLAN_CHECK_FAILED_TEXT,
  PLAN_CHECK_TIMEOUT_MS,
  PLAN_UNCONFIRMED_NOTE,
  buyCheckResult,
  paywallBuyState,
  type PaywallPlanRead,
} from '../lib/paywallPlan';
import { packagePeriodLabel, packagePriceSuffix } from '../lib/paywallPackages';
import { freeTrialForUser, thenPriceLine, trialCtaLabel, trialStatusFor, type IntroEligibility } from '../lib/freeTrial';
import { LINK_HIT_SLOP, radii, spacing, type ThemeColors, FS } from '../theme';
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

export default function PaywallScreen({ navigation, route }: Props) {
  // The rows beyond the weekly three are listed in full while the list is short, else they fold behind one "Show more" row.
  const [moreOpen, setMoreOpen] = useState(false);
  // The server's plan read (GET /v1/me): a confirmed Pro account sees the subscriber state, never a second purchase.
  const [isPro, setIsPro] = useState(false);
  // Whether the plan read has answered: while it has not (or has failed) there is no buy button (lib/paywallPlan.ts).
  const [planRead, setPlanRead] = useState<PaywallPlanRead>('pending');
  const [failedReads, setFailedReads] = useState(0);
  const [waitingApproval, setWaitingApproval] = useState(false);
  const [billingSource, setBillingSource] = useState<string | undefined>(undefined);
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
    void queryClient.invalidateQueries(); // idempotent with the shared plan-changed step; the webhook has usually landed by Done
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
  // The plans appear as soon as the store has answered; the server's plan read can still be running (Buy checks it).
  const [plansLoading, setPlansLoading] = useState(true);
  const [checkingPlan, setCheckingPlan] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [introEligibility, setIntroEligibility] = useState<Record<string, IntroEligibility>>({});
  const [eligibilityReady, setEligibilityReady] = useState(false);
  const [purchasing, setPurchasing] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const [purchased, setPurchased] = useState(false);
  // The store charged but Pro is not on the account yet: 'unlocking' (retry) or 'still_locked' (plain message + Restore).
  const [followUp, setFollowUp] = useState<'unlocking' | 'still_locked' | null>(null);
  const [rechecking, setRechecking] = useState(false);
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
          if (!mountedRef.current) return;
          setIntroEligibility(result);
          setEligibilityReady(true);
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
      // A refresh keeps the plan the person picked while it still exists; only a missing or first pick falls back to the default.
      setSelectedId((picked) => keepSelectedPackage(picked, current?.availablePackages ?? [], preferred?.identifier ?? null));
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
  // One plan read at a time: Buy taps while the first read is still running wait for it instead of starting another.
  // `failedReadsRef` mirrors `failedReads` so the decision at Buy uses the read that just finished, not a stale render.
  const failedReadsRef = useRef(0);
  const inflightPlanRead = useRef<Promise<{ read: 'known' | 'failed'; isPro: boolean }> | null>(null);
  const readPlan = useCallback((): Promise<{ read: 'known' | 'failed'; isPro: boolean }> => {
    if (inflightPlanRead.current) return inflightPlanRead.current;
    const run = async (): Promise<{ read: 'known' | 'failed'; isPro: boolean }> => {
      try {
        // A read that hangs counts as a failed read, so Buy never waits forever.
        const me = await Promise.race([
          api.getMe(),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('plan read timed out')), PLAN_CHECK_TIMEOUT_MS)),
        ]);
        if (mountedRef.current) setComparison(normalizePremiumComparison(me.premium_comparison));
        const plan = planOf(me.user);
        // The server answered but could not read the plan: that is a failed read, not a Free person.
        if (plan === 'unknown') throw new Error('plan unreadable');
        failedReadsRef.current = 0;
        if (mountedRef.current) {
          setIsPro(plan === 'pro');
          setBillingSource(me.user.billing_source);
          setPlanRead('known');
          setFailedReads(0);
        }
        return { read: 'known', isPro: plan === 'pro' };
      } catch {
        // Keep the static fallback rows. The plan stays unread: Buy checks it again (lib/paywallPlan.ts buyCheckResult).
        failedReadsRef.current += 1;
        if (mountedRef.current) {
          setPlanRead('failed');
          setFailedReads(failedReadsRef.current);
        }
        return { read: 'failed', isPro: false };
      }
    };
    const promise = run().finally(() => {
      inflightPlanRead.current = null;
    });
    inflightPlanRead.current = promise;
    return promise;
  }, []);
  const loadFeatures = useCallback(async () => {
    await readPlan();
  }, [readPlan]);

  useEffect(() => {
    mountedRef.current = true;
    (async () => {
      await Promise.allSettled([
        loadOffering().finally(() => {
          if (mountedRef.current) setPlansLoading(false);
        }),
        loadFeatures(),
      ]);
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

  // On iPhone a web subscriber sees plain text, never a link to the web (lib/billingSource.ts).
  const manage = manageBilling(billingSource, Platform.OS === 'ios' ? 'ios' : 'app');
  const buyState = paywallBuyState({ isGuest, read: planRead, failedReads });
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
  const trialStatus = trialStatusFor(
    selected?.product,
    selected ? introEligibility[selected.product.identifier] : undefined,
    Platform.OS,
  );

  useEffect(() => {
    trackUse('paywall', 'viewed', { tier: 'free' });
  }, []);

  // Same premium_viewed as web's Pro page: the viewer's current plan, re-sent when the plan read resolves.
  useEffect(() => {
    if (loading) return;
    trackPremiumViewed(isPro ? 'pro' : 'free');
  }, [isPro, loading]);

  const onPurchase = async (pack: PurchasesPackage) => {
    if (isGuest) {
      setCreateAccountOpen(true);
      return;
    }
    setPurchaseError(null);
    setWaitingApproval(false);
    // The plan must be known before any store purchase: a web subscriber who is already Pro must never be charged twice.
    if (planRead !== 'known' || isPro) {
      setCheckingPlan(true);
      const check = await readPlan();
      if (mountedRef.current) setCheckingPlan(false);
      if (!mountedRef.current) return;
      const decision = buyCheckResult({ isGuest: false, read: check.read, isPro: check.isPro, failedReads: failedReadsRef.current });
      // Already Pro: the plan read has turned this screen into the subscriber view, so there is nothing to buy.
      if (decision === 'already_pro') return;
      if (decision === 'ask_again') {
        setPurchaseError(PLAN_CHECK_FAILED_TEXT);
        return;
      }
    }
    setPurchasing(true);
    trackUse('paywall', 'purchase_started', { tier: 'free' });
    const interval = checkoutIntervalOf(pack.packageType, pack.identifier);
    trackPremiumCtaClicked(interval);
    trackCheckoutStarted(interval);
    const outcome = await purchasePackage(pack);
    setPurchasing(false);
    if (outcome.purchased) trackCheckoutCompleted(interval);
    else if (outcome.cancelled) trackCheckoutCancelled(interval);
    trackUse('paywall', 'purchase_finished', {
      props: { result: outcome.purchased ? 'purchased' : outcome.cancelled ? 'cancelled' : outcome.pending ? 'pending' : 'error' },
    });
    if (outcome.purchased) {
      refreshAfterPlanChange();
      setPurchased(true);
      return;
    }
    if (outcome.cancelled) return;
    // The store took the money but Pro is not active yet: that is not a failed purchase, so never say "Purchase failed".
    if (outcome.followUp === 'unlocking' || outcome.followUp === 'still_locked') {
      setFollowUp(outcome.followUp);
      return;
    }
    // Ask to Buy: not a failure. The late-plan watcher (lib/latePlanChange.ts) unlocks Pro when the approval arrives.
    if (outcome.pending) {
      setWaitingApproval(true);
      return;
    }
    setPurchaseError(outcome.errorMessage ?? 'The purchase did not go through. Try again in a moment.');
  };

  const onRecheck = async () => {
    setRechecking(true);
    const result = await syncPurchasesNow();
    setRechecking(false);
    if (result.isPro) {
      setFollowUp(null);
      refreshAfterPlanChange();
      setPurchased(true);
    } else {
      setFollowUp(result.reached ? 'still_locked' : 'unlocking');
    }
  };

  const onRestore = async () => {
    setPurchaseError(null);
    setRestoring(true);
    let active = false;
    let restoredFollowUp: 'unlocked' | 'unlocking' | 'still_locked' | null = null;
    try {
      const restored = await restorePurchases();
      active = restored.active;
      restoredFollowUp = restored.followUp;
    } catch {
      // Offline / store error: say so instead of leaving the button spinning.
      setRestoring(false);
      setPurchaseError('Could not reach the store. Check your connection and try again.');
      return;
    }
    setRestoring(false);
    trackUse('paywall', 'restore', { props: { result: active ? 'restored' : 'none' } });
    if (active && restoredFollowUp && restoredFollowUp !== 'unlocked') {
      setFollowUp(restoredFollowUp);
    } else if (active) {
      refreshAfterPlanChange();
      setPurchased(true);
    } else {
      setPurchaseError('No active purchase found for this account.');
    }
  };

  if (purchased || (isPro && !loading)) {
    return (
      <View style={styles.root}>
        <AppBackground />
        <ScrollView
          style={styles.container}
          contentContainerStyle={[styles.content, { paddingTop: headerHeight, paddingBottom: orbClearance + spacing.xl }]}
          showsVerticalScrollIndicator={false}
          testID="pro-subscriber"
        >
          <View style={styles.statusCard}>
            <CardFrost radius={radii.lg} />
            <View style={styles.statusRow}>
              <View style={styles.statusIcon}>
                <Icon name="star" size="lg" color={colors.accent} />
              </View>
              <View style={styles.statusText}>
                <AppText style={styles.statusTitle} accessibilityRole="header">{PRO_PAGE_COPY.subscriberTitle}</AppText>
                <AppText style={styles.statusSub}>
                  {purchased ? 'It may take a moment to reflect everywhere in the app.' : manage.action === 'text_only' ? manage.note : PRO_PAGE_COPY.subscriberSubApp}
                </AppText>
              </View>
            </View>
            {manage.action === 'text_only' ? null : (
              <Button
                variant="primary"
                label={manage.action === 'web_account' ? manage.label : PRO_PAGE_COPY.manageApp}
                onPress={() => (manage.action === 'web_account' ? void Linking.openURL(`${PUBLIC_SITE_URL}${WEB_ACCOUNT_PATH}`) : openStoreSubscriptionSettings())}
              />
            )}
          </View>

          <View style={styles.haveBlock}>
            <SectionTitle>{PRO_PAGE_COPY.haveTitle}</SectionTitle>
            <View testID="pro-have" style={styles.plainList}>
              <CardFrost radius={radii.lg} />
              {haveRows(comparison).map((row, i, rows) => (
                <View key={row.key} style={[styles.compareRow, i === rows.length - 1 ? null : styles.compareRowRule]}>
                  <Ionicons name="checkmark-circle-outline" size={20} color={colors.success} />
                  <AppText style={[styles.compareTitle, styles.compareMain]}>{row.title}</AppText>
                  <AppText style={styles.compareFree}>{row.proText}</AppText>
                </View>
              ))}
            </View>
          </View>

          <Button label="Done" onPress={exit} style={styles.doneButton} />
          <HelpLink context={{ topic: 'paywall' }} />
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.root}>
    <AppBackground />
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
        <Icon name="close" size="lg" color={colors.textTertiary} />
      </PressableScale>

      {/* One plain section, same as web: the hero line and the weekly rows (Free against Pro) from the server's
          enforced rows; the rest of what Pro gates folds behind "Show more". No trial wording here: a trial is
          mentioned only on the purchase bar, from the real store offer. */}
      <View style={styles.unlocks} testID="pro-preview">
        <CardFrost radius={radii.lg} />
        <AppText style={styles.title} accessibilityRole="header">
          {trial ? `Try Pro free for ${trial.lengthLabel.replace('-day', ' days')}` : PRO_PAGE_COPY.heroTitle}
        </AppText>
        <AppText style={styles.subtitle}>{PRO_PAGE_COPY.heroSub}</AppText>
        {proGroups(comparison).map((group) => {
          return group.key === 'weekly' ? (
            <View key={group.key}>
              <View style={styles.previewHeader}>
                <AppText style={styles.previewTitle} accessibilityRole="header">{group.title}</AppText>
                <AppText style={styles.previewHint}>{PRO_PAGE_COPY.unlocksHint}</AppText>
              </View>
              {group.rows.map((row, i) => (
                <CompareRow
                  key={row.key}
                  title={row.title}
                  freeLine={row.freeLine}
                  proText={row.proText}
                  styles={styles}
                  last={i === group.rows.length - 1}
                />
              ))}
            </View>
          ) : moreRowsStartOpen(group) ? (
            // A short list is just more of the same list: no toggle to tap.
            <View key={group.key} testID="pro-comparison">
              {group.rows.map((row, i) => (
                <CompareRow key={row.key} title={row.title} freeLine={row.freeLine} proText={row.proText} styles={styles} last={i === group.rows.length - 1} />
              ))}
            </View>
          ) : (
            <View key={group.key} testID="pro-comparison">
              <PressableScale
                accessibilityRole="button"
                accessibilityState={{ expanded: moreOpen }}
                onPress={() => setMoreOpen((open) => !open)}
                style={styles.compareToggle}
              >
                <AppText style={styles.compareToggleText}>
                  {moreOpen ? PRO_PAGE_COPY.moreHide : `${PRO_PAGE_COPY.moreShow}: ${group.title}`}
                </AppText>
                <Ionicons name={moreOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textTertiary} />
              </PressableScale>
              <Collapse open={moreOpen}>
                {group.rows.map((row, i) => (
                  <CompareRow
                    key={row.key}
                    title={row.title}
                    freeLine={row.freeLine}
                    proText={row.proText}
                    styles={styles}
                    last={i === group.rows.length - 1}
                  />
                ))}
              </Collapse>
            </View>
          );
        })}
      </View>

      {plansLoading ? (
        <SkeletonList label="plans" count={3} tier="card" />
      ) : loadError ? (
        <View style={styles.loadErrorBlock}>
          <AppText style={styles.error}>{loadError}</AppText>
          <Button variant="secondary" label="Try again" loading={retrying} onPress={onRetry} style={styles.retryButton} />
        </View>
      ) : packages.length === 0 ? (
        <View style={styles.loadErrorBlock}>
          <AppText style={styles.error}>No subscription plans are available right now.</AppText>
          <Button variant="secondary" label="Try again" loading={retrying} onPress={onRetry} style={styles.retryButton} />
        </View>
      ) : (
        <>
          {buyState === 'plans_unconfirmed' ? <AppText style={styles.trialTerms} accessibilityLiveRegion="polite">{PLAN_UNCONFIRMED_NOTE}</AppText> : null}
          <SectionTitle>{PRO_PAGE_COPY.planTitle}</SectionTitle>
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
                <PressableScale
                  key={pack.identifier}
                  style={[styles.packageCard, isSelected ? styles.packageCardSelected : null]}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: isSelected }}
                  onPress={() => setSelectedId(pack.identifier)}
                >
                  <View style={styles.packageRow}>
                    <Ionicons
                      name={isSelected ? 'radio-button-on' : 'radio-button-off'}
                      size={20}
                      color={isSelected ? colors.accent : colors.textTertiary}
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
                        {savingBadge(savingsPercent) ? (
                          <AppText style={styles.bestValueBadgeText}>{savingBadge(savingsPercent)}</AppText>
                        ) : null}
                      </View>
                      {/* Real SDK-provided per-month equivalent for yearly (never a client-side approximation),
                          else the cancel note; shared wording with web (lib/proPageView.ts). */}
                      <AppText style={styles.packageSubtitle}>
                        {planNote(isAnnual, isAnnual ? pack.product.pricePerMonthString ?? null : null)}
                      </AppText>
                      {/* Store-configured subscription title (Apple 3.1.2's other requirement, distinct from the
                          length above) — shown only when it adds information beyond the period label. */}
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
                    </View>
                  </View>
                </PressableScale>
              );
            })}
          </View>
        </>
      )}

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
        testID="paywall-restore"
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
        the current period. Manage or cancel anytime in your device&apos;s account settings. By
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
      {followUp ? (
        <View style={styles.errorRow} accessibilityRole="alert" testID="paywall-unlocking-note">
          <Icon name="info" size="md" color={colors.accent} />
          <View style={styles.followUpText}>
            <AppText style={styles.followUpMessage}>{followUp === 'unlocking' ? UNLOCKING_MESSAGE : STILL_LOCKED_MESSAGE}</AppText>
            {followUp === 'unlocking' ? (
              <Button label={rechecking ? 'Checking' : UNLOCKING_RETRY_LABEL} variant="secondary" size="sm" onPress={() => void onRecheck()} loading={rechecking} disabled={rechecking} />
            ) : null}
          </View>
        </View>
      ) : null}
      {waitingApproval ? (
        <View style={styles.errorRow} accessibilityRole="alert" testID="paywall-waiting-approval">
          <Icon name="info" size="md" color={colors.accent} />
          <AppText style={styles.followUpMessage}>{PURCHASE_MESSAGES.pending}</AppText>
        </View>
      ) : null}
      {purchaseError ? (
        <View style={styles.errorRow} accessibilityRole="alert">
          <Ionicons name="alert-circle-outline" size={18} color={colors.warning} />
          <AppText style={styles.errorText}>{purchaseError}</AppText>
        </View>
      ) : null}

      {isGuest ? (
        <View>
          <Button label={GUEST_PURCHASE_CTA} variant="primary" onPress={() => setCreateAccountOpen(true)} />
          <AppText style={styles.trialTerms}>{GUEST_PURCHASE_HINT}</AppText>
        </View>
      ) : followUp ? null : (
        // Already paid and waiting on the unlock: never offer the trial or a second purchase.
        <>
      {selected ? (
        <TrialNote status={trialStatus} ready={eligibilityReady} priceString={selected.product.priceString} priceSuffix={packagePriceSuffix(selected.packageType)} />
      ) : null}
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
        variant="primary"
        label={trial ? trialCtaLabel(trial) : 'Continue'}
        onPress={() => selected && onPurchase(selected)}
        disabled={!selected}
        loading={purchasing || checkingPlan}
        style={styles.ctaGap}
      />
      {checkingPlan ? (
        <AppText style={styles.trialTerms} accessibilityLiveRegion="polite">{PLAN_CHECKING_TEXT}</AppText>
      ) : trial && selected ? (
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
      hint="Create your account to subscribe. Your league carries over automatically."
    />
    </View>
  );
}

/** One plain comparison row: the feature and its Free line on the left, what Pro gives on the right. Wraps, never clips. */
function CompareRow({ title, freeLine, proText, styles, last }: { title: string; freeLine: string; proText: string; styles: ReturnType<typeof createStyles>; last?: boolean }) {
  return (
    <View style={[styles.compareRow, last ? null : styles.compareRowRule]}>
      <View style={styles.compareMain}>
        <AppText style={styles.compareTitle}>{title}</AppText>
        <AppText style={styles.compareFree}>{freeLine}</AppText>
      </View>
      <AppText style={styles.compareProText}>{proText}</AppText>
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
  },
  title: { fontSize: FS.title, fontWeight: '700', color: colors.textPrimary, marginBottom: spacing.xs },
  subtitle: { fontSize: FS.bodySm, color: colors.textSecondary, marginBottom: spacing.sm, lineHeight: 20 },
  unlocks: { marginBottom: spacing.lg, padding: spacing.md, backgroundColor: colors.glass, borderRadius: radii.lg, borderWidth: StyleSheet.hairlineWidth * 1.5, borderColor: colors.glassBorder },
  statusCard: { gap: spacing.md, marginBottom: spacing.xl, padding: spacing.lg, backgroundColor: colors.glass, borderRadius: radii.lg, borderWidth: StyleSheet.hairlineWidth * 1.5, borderColor: colors.glassBorder },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  statusIcon: { alignItems: 'center', justifyContent: 'center' },
  statusText: { flex: 1, gap: 2 },
  statusTitle: { fontSize: FS.title, fontWeight: '700', color: colors.textPrimary },
  statusSub: { fontSize: FS.bodySm, color: colors.textSecondary, lineHeight: 20 },
  haveBlock: { gap: spacing.sm, marginBottom: spacing.xl },
  doneButton: { marginBottom: spacing.sm },
  previewHeader: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: spacing.sm },
  previewTitle: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary },
  previewHint: { fontSize: FS.bodySm, color: colors.textSecondary },
  plainList: { paddingHorizontal: spacing.md, backgroundColor: colors.glass, borderRadius: radii.lg, borderWidth: StyleSheet.hairlineWidth * 1.5, borderColor: colors.glassBorder },
  compareRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: spacing.md, rowGap: 2, paddingVertical: spacing.md },
  compareRowRule: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  compareMain: { flexGrow: 1, flexShrink: 1, flexBasis: 120, gap: 2 },
  compareTitle: { fontSize: FS.body, fontWeight: '600', color: colors.textPrimary },
  compareFree: { fontSize: FS.bodySm, color: colors.textSecondary },
  compareProText: { fontSize: FS.bodySm, fontWeight: '600', color: colors.accent, flexShrink: 1 },
  packageCard: { borderRadius: radii.md, borderWidth: 1, borderColor: colors.glassBorder, backgroundColor: colors.glass, paddingHorizontal: spacing.md, paddingVertical: spacing.md, minHeight: 48 },
  packageCardSelected: { borderWidth: 2, borderColor: colors.accent, paddingHorizontal: spacing.md - 1, paddingVertical: spacing.md - 1 },
  compareToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    gap: spacing.sm,
  },
  compareToggleText: { flex: 1, fontSize: FS.bodySm, fontWeight: '600', color: colors.accent },
  stickyBar: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    backgroundColor: colors.glass,
    borderTopWidth: StyleSheet.hairlineWidth * 1.5,
    borderTopColor: colors.glassDivider,
  },
  stickyPriceRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: spacing.sm },
  stickyPlan: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
  stickyPrice: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary },
  loadingIndicator: { marginVertical: spacing.xl },
  packages: { gap: spacing.sm, marginBottom: spacing.lg },
  packageRow: { flexDirection: 'row', alignItems: 'center' },
  packageRadio: { marginRight: spacing.sm },
  packageLabelGroup: { flex: 1, marginRight: spacing.sm },
  packageTitleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.sm },
  packageTitle: { fontSize: FS.titleSm, fontWeight: '600', color: colors.textPrimary },
  // Store-configured product title, shown under the period label — only
  // rendered when it says something the period label doesn't already.
  packageSubtitle: { fontSize: FS.label, color: colors.textSecondary, marginTop: 2 },
  packagePriceGroup: { alignItems: 'flex-end' },
  packagePrice: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary },
  packagePriceSuffix: { fontSize: FS.label, fontWeight: '600', color: colors.textSecondary },
  bestValueBadgeText: { color: colors.success, fontSize: FS.bodySm, fontWeight: '600' },
  ctaGap: { marginTop: spacing.sm },
  trialTerms: { fontSize: FS.label, color: colors.textSecondary, textAlign: 'center', marginTop: spacing.sm, lineHeight: 19 },
  skipFree: { alignSelf: 'center', marginTop: spacing.sm, minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: spacing.md },
  skipFreeText: { fontSize: FS.bodySm, color: colors.textSecondary, textDecorationLine: 'underline' },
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
  followUpText: { flex: 1, gap: spacing.sm },
  // In a column, flex:1 collapses the text to zero height (the unlocking message vanished above its button).
  followUpMessage: { color: colors.warning, fontSize: FS.bodySm, lineHeight: 20 },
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
