import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  BackHandler,
  Linking,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import PressableScale from '../components/PressableScale';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import AppText from '../components/AppText';
import Button from '../components/Button';
import FloatingFooter from '../components/FloatingFooter';
import RoundButton from '../components/RoundButton';
import StepProgress from '../components/StepProgress';
import OnboardingFeatureCard from '../components/OnboardingFeatureCard';
import TeamPicker from '../components/TeamPicker';
import { HowSample, StartSample, WelcomeSample } from '../components/OnboardingSamples';
import PlatformPicker from '../components/PlatformPicker';
import Input from '../components/Input';
import { PLAIN_COPY } from '../lib/experienceCopy';
import { CONNECT_FIELD_LABEL, connectPlatformLabel, type ConnectPlatformKey } from '../lib/connectFlow';
import { PAGE_MAX_WIDTH } from '../lib/pageColumn';
import { Ionicons } from '@expo/vector-icons';
import { useAndroidKeyboardHeight } from '../lib/useKeyboardHeight';
import { useExperienceLevel } from '../context/ExperienceLevelContext';
import { readFavoriteTeam, writeFavoriteTeam } from '../lib/favoriteTeam';
import { trackOnboarding, trackOnboardingStepViewed } from '../lib/onboardingAnalytics';
import { trackEvent } from '../lib/analytics';
import { noteSimStartSource } from '../lib/simAnalytics';
import {
  BACK_LABEL,
  CONNECT_CTA,
  FINISH_LABEL,
  LEVEL_CHOICES,
  NEXT_LABEL,
  ONBOARDING_CARDS,
  PRE_LEVEL_STEPS,
  PRACTICE_APP_URL,
  SKIP_LABEL,
  START_PRACTICE_LABEL,
  WELCOME_CTA,
  bucketForPath,
  continueWithTeamLabel,
  featureAnchor,
  levelForPath,
  progressFor,
  resumeStepAlias,
  stepAnchor,
  stepIndexFor,
  stepsForPath,
  type FeatureKey,
  type OnboardingPath,
  type OnboardingStepKey,
} from '../lib/onboardingFlow';
import { SAMPLE_TRY_LABEL } from '../lib/sampleLeague';
import { GUIDE_APP_ROUTE, GUIDE_CARD_CTA } from '../lib/firstLeagueGuide';
import OnboardingPlans from '../components/OnboardingPlans';
import { onboardingBackTarget } from '../lib/onboardingBack';
import { parseResume, resumeIndex, serializeResume } from '../lib/onboardingResume';
import { userStorage } from '../lib/userStorage';
import { leaveOnboarding } from '../lib/onboardingExit';
import { useOnboarding } from '../context/OnboardingContext';
import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing, typography, type ThemeColors, FS } from '../theme';
import { MOTION_MS } from '../lib/motion';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { ModeChoice } from '../components/friends/ModeChoice';
import { GlyphWell } from '../components/friends/FriendGlyph';
import { useFriendLeaguesOn } from '../components/friends/useFriendLeaguesOn';
import { FRIEND_CREATE_APP_URL, MODE_BODY, MODE_TITLE } from '../lib/friendLeagues';

type Props = NativeStackScreenProps<RootStackParamList, 'Onboarding'>;

// The replay tour (More > "Replay the tour") is one swipeable slide per feature: a one-line benefit over a live
// example card (shared HeroCard and PhotoRow filled from FEATURE_SAMPLES in lib/onboardingFlow.ts, labeled as sample
// data). Keep this list and its copy in lockstep with web-next's onboardingFeatures.ts ONBOARDING_FEATURES.
//
// The first-run flow is NOT this list: it is the swipeable cards defined in lib/onboardingFlow.ts, byte-identical on
// web (scripts/check_lib_twins.mjs fails when they differ).
const FEATURES = [
  { key: 'gameplan', title: 'Today', benefit: 'The first thing to do, every time you open the app.' },
  { key: 'tradehub', title: 'Trade Hub', benefit: 'Trade ideas the other manager is likely to accept.' },
  { key: 'matchup', title: 'Matchup', benefit: 'Win odds for your week, before kickoff.' },
  { key: 'planner', title: 'Lineup Planner', benefit: 'See what a swap does to your win odds.' },
  { key: 'pqv', title: 'Player Quick View', benefit: 'Value, usage, and fit for any player in one tap.' },
  { key: 'playoff', title: 'Playoff Odds', benefit: 'Simulated playoff odds for every team in your league.' },
  { key: 'tendencies', title: 'Manager Tendencies', benefit: 'Know how each manager trades before you pitch.' },
  { key: 'waivers', title: 'Waivers', benefit: 'Priority Adds ranked for your roster. Pro adds FAAB bid ranges.' },
] as const;

type StepKey = OnboardingStepKey | FeatureKey;
// fantasygmlab://try/start-sit opens the no-account Sample league (lib/tryDeepLink.ts).
const SAMPLE_APP_URL = 'fantasygmlab://try/start-sit';

// Web parity (globals.css onboarding-slide-next/back): --motion-base (240ms) ease-out,
// opacity 0 -> 1 and a 24px horizontal nudge toward the final position.
// Opacity/transform only, on the UI thread; skipped under reduced motion.
const SLIDE_NUDGE_PX = 24;
const SLIDE_MS = MOTION_MS.base;

function SlideIn({ active, direction, children }: { active: boolean; direction: 'next' | 'back'; children: React.ReactNode }) {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(1);
  const sign = direction === 'next' ? 1 : -1;
  useLayoutEffect(() => {
    // Inactive slides stay fully visible so a swipe in progress never shows
    // a blank incoming page; only the slide that becomes active nudges in.
    if (reduceMotion || !active) {
      progress.value = 1;
      return;
    }
    progress.value = 0;
    progress.value = withTiming(1, { duration: SLIDE_MS, easing: Easing.out(Easing.ease) });
  }, [active, reduceMotion, progress]);
  const style = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateX: (1 - progress.value) * SLIDE_NUDGE_PX * sign }],
  }));
  return <Animated.View style={[styles_slideFill, style]}>{children}</Animated.View>;
}
// flexGrow 1 so the welcome slide's scoreboard hero can fill the page (a ScrollView's content does not stretch its children otherwise).
const styles_slideFill = { alignItems: 'stretch' as const, alignSelf: 'stretch' as const, flexGrow: 1 };
const styles_riseFill = { alignItems: 'stretch' as const, alignSelf: 'stretch' as const };
const styles_riseGrow = { ...styles_riseFill, flexGrow: 1 };

// "Signal" stagger (web parity: .onboarding-slide > * rise, 70ms apart):
// each child of the active step fades up 14px, one after another. Opacity and
// transform only; skipped under reduced motion.
const RISE_PX = 14;
const RISE_MS = 480;
const RISE_STAGGER_MS = 70;

function Rise({ active, index, grow = false, children }: { active: boolean; index: number; grow?: boolean; children: React.ReactNode }) {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(1);
  useLayoutEffect(() => {
    if (reduceMotion || !active) {
      progress.value = 1;
      return;
    }
    progress.value = 0;
    progress.value = withDelay(
      Math.min(index, 4) * RISE_STAGGER_MS,
      withTiming(1, { duration: RISE_MS, easing: Easing.out(Easing.cubic) }),
    );
  }, [active, index, reduceMotion, progress]);
  const style = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * RISE_PX }],
  }));
  return <Animated.View style={[grow ? styles_riseGrow : styles_riseFill, style]}>{children}</Animated.View>;
}

/** Wraps each top-level child of a step (unwrapping one fragment) in <Rise>. */
function staggered(node: React.ReactNode, active: boolean, grow = false): React.ReactNode {
  const parts =
    React.isValidElement<{ children?: React.ReactNode }>(node) && node.type === React.Fragment
      ? React.Children.toArray(node.props.children)
      : React.Children.toArray(node);
  return parts.map((part, i) => (
    <Rise key={i} active={active} index={i} grow={grow}>
      {part}
    </Rise>
  ));
}

/**
 * First-run swipeable cards, shown once after sign-in (gated by OnboardingContext) and replayable from More > "Replay
 * the tour" (the feature tour). Steps and copy live in lib/onboardingFlow.ts (shared byte-for-byte with web).
 *
 * Skip is pinned in the top bar of every card. The app only shows this after sign-in (Apple / Google / email on
 * LoginScreen), so there is no Sign in button here. Leaving always names a destination (lib/onboardingExit): the
 * intro flag flips and the stack resets to Home, which holds the connect-a-league form. The trial offer is a
 * dismissible card on the first league's Today view, never a screen here.
 */
function isReplayRoute(route: Props['route'] | undefined): boolean {
  return route?.params?.replay === true;
}

/** Per-account place in the welcome cards (see lib/onboardingResume.ts); dropped when they end. */
const ONBOARDING_RESUME_KEY = 'fgl:onboarding-resume';

/** The line under the tiles for a platform that has no field on this step: what the next screen asks for. */
function connectNextLine(platform: ConnectPlatformKey): string {
  if (platform === 'yahoo') return 'Next you sign in with Yahoo.';
  return `Next you enter your ${connectPlatformLabel(platform)} league ID.`;
}

export default function OnboardingScreen({ navigation, route }: Props) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const keyboardInset = useAndroidKeyboardHeight();
  const { width } = useWindowDimensions();
  const { completeOnboarding, completeOnboardingViaGetStarted, completeOnboardingToAddLeague, markPlansSeen } = useOnboarding();
  const { setLevel: saveExperienceLevel } = useExperienceLevel();
  const scrollRef = useRef<ScrollView>(null);
  const isReplay = isReplayRoute(route);
  // The sign-in screen already showed the welcome (same hero, copy and Get started), so a first run begins at its next step.
  // A replay of the feature slides starts at its own first slide.
  const startIndex = isReplay ? 0 : 1;
  const [index, setIndex] = useState(startIndex);
  const prevIndex = useRef(startIndex);
  const direction: 'next' | 'back' = index >= prevIndex.current ? 'next' : 'back';
  useEffect(() => {
    prevIndex.current = index;
  }, [index]);
  const [path, setPath] = useState<OnboardingPath | null>(null);
  // Closed half-way and back: the card they left and the level they answered come back (never asked twice).
  // `resumeRead` is false until the saved place has been looked at, so the first card cannot overwrite it.
  const [resumeRead, setResumeRead] = useState(isReplay);
  const [restoredTo, setRestoredTo] = useState<number | null>(null);
  const [team, setTeam] = useState<string | null>(null);
  const [connectPlatform, setConnectPlatform] = useState<ConnectPlatformKey>('sleeper');
  const [sleeperName, setSleeperName] = useState('');

  useEffect(() => {
    if (isReplay) return;
    void readFavoriteTeam().then(setTeam);
  }, [isReplay]);

  useEffect(() => {
    if (isReplay) return;
    let cancelled = false;
    userStorage
      .get(ONBOARDING_RESUME_KEY)
      .then((raw) => {
        const resume = parseResume(raw, stepsForPath, resumeStepAlias);
        if (cancelled || !resume) return;
        // Only if the person has not moved yet while the place was being read.
        setPath((current) => current ?? resume.path);
        setIndex((current) => (current === startIndex ? resumeIndex(resume, stepsForPath) : current));
        setRestoredTo(resumeIndex(resume, stepsForPath));
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setResumeRead(true);
      });
    return () => {
      cancelled = true;
    };
  }, [isReplay, startIndex]);

  // The pager is a scroll view: put it on the restored card once that card's page exists, without animation.
  useEffect(() => {
    if (restoredTo === null) return;
    const handle = requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ x: restoredTo * width, animated: false });
      setRestoredTo(null);
    });
    return () => cancelAnimationFrame(handle);
  }, [restoredTo, width]);

  // Replay: feature slides only. No path, no preference written, no funnel events, onboarding-complete untouched.
  const stepKeys: readonly StepKey[] = isReplay ? FEATURES.map((f) => f.key) : stepsForPath(path);
  const isLast = index === stepKeys.length - 1;
  const currentKey = stepKeys[Math.min(index, stepKeys.length - 1)];
  // Friends leagues: only when the Fantasy Sim lobbies answer that they are on (the read the Sim home uses). Anything else (off, slow, failed) leaves
  // the start card exactly as it was. The start step keeps what it first showed: an answer that arrives later never swaps the card under the person.
  const friends = useFriendLeaguesOn(!isReplay && currentKey !== 'welcome');
  const friendsOn = friends.status === 'on';
  const [modeAtEntry, setModeAtEntry] = useState<{ key: StepKey; on: boolean }>({ key: currentKey, on: friendsOn });
  if (modeAtEntry.key !== currentKey) setModeAtEntry({ key: currentKey, on: friendsOn });
  const modeCard = !isReplay && currentKey === 'start' && (modeAtEntry.key === currentKey ? modeAtEntry.on : friendsOn);

  // Remember the card and the answer, so closing the app half-way does not start over.
  useEffect(() => {
    if (isReplay || !resumeRead) return;
    void userStorage.set(ONBOARDING_RESUME_KEY, serializeResume(path, currentKey));
  }, [currentKey, path, isReplay, resumeRead]);

  // One step_viewed per step per session (deduped in the helper).
  useEffect(() => {
    if (isReplay) return;
    const key = currentKey as OnboardingStepKey;
    trackOnboardingStepViewed(key, stepIndexFor(path, key));
  }, [currentKey, path, isReplay]);

  // The floating footer's height: the slides pad by it so the last row is never covered.
  const [footerHeight, setFooterHeight] = useState(0);
  // Set by the first tap that leaves the flow (Skip, Finish, Practice, Connect, Sample), so a double tap cannot leave twice,
  // send the funnel event twice or open the same deep link twice. The screen unmounts when the leave lands.
  const leaving = useRef(false);

  const goTo = (next: number) => {
    const clamped = Math.max(startIndex, Math.min(stepKeys.length - 1, next));
    if (clamped < index && !isReplay) {
      trackOnboarding('back', { step: currentKey, step_index: index });
    }
    setIndex(clamped);
    scrollRef.current?.scrollTo({ x: clamped * width, animated: true });
  };

  // A rotation or a window resize changes every page's width: put the pager back on the current card (not between two), without animation.
  useEffect(() => {
    scrollRef.current?.scrollTo({ x: index * width, animated: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a width change re-snaps; a step change scrolls through goTo
  }, [width]);

  // Android hardware back steps to the previous slide; on the first real card (never the welcome behind it) it is left alone, so it leaves the app (or the replay).
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const target = onboardingBackTarget(index, startIndex);
      if (target === null || leaving.current) return false;
      goTo(target);
      return true;
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- goTo closes over index/width/stepKeys, all re-read each render
  }, [index, width, stepKeys.length]);

  const onSkip = () => {
    if (leaving.current) return;
    leaving.current = true;
    if (isReplay) {
      leaveOnboarding(navigation, { isReplay: true });
      return;
    }
    void userStorage.remove(ONBOARDING_RESUME_KEY);
    trackOnboarding('skipped', { step: currentKey, step_index: index });
    // One tap out; the level stays unanswered (beginner-lite help), never "veteran". Always names a destination
    // (Home) so the tap never looks dead; see lib/onboardingExit (App Review 2.1(a), build 62).
    leaveOnboarding(navigation, { isReplay: false, complete: completeOnboarding });
  };

  const finish = (complete: () => void = completeOnboardingViaGetStarted) => {
    if (leaving.current) return;
    leaving.current = true;
    if (isReplay) {
      leaveOnboarding(navigation, { isReplay: true });
      return;
    }
    // The user reached the end of the flow (the early feature_use onboarding/completed on the level step is kept for
    // Founder reports). Same named event as web's finish().
    void userStorage.remove(ONBOARDING_RESUME_KEY);
    trackEvent('onboarding_completed', path ? { experience: bucketForPath(path) } : undefined);
    leaveOnboarding(navigation, { isReplay: false, complete });
  };

  // The stack remounts when the flag flips, so a screen pushed from here would be lost. The existing deep-link
  // handlers in RootNavigator wait for the new stack and open the destination, so route through them.
  const finishAndOpen = (url: string) => {
    if (leaving.current) return;
    finish(completeOnboarding);
    Linking.openURL(url).catch(() => {});
  };

  const pickPath = (value: OnboardingPath) => {
    setPath(value);
    trackOnboarding('experience_selected', { experience: bucketForPath(value) });
    trackOnboarding('path_selected', { step: 'level', step_index: PRE_LEVEL_STEPS.indexOf('level'), experience: bucketForPath(value) });
  };

  const startPractice = () => {
    if (leaving.current) return;
    trackOnboarding('practice_started', { step: 'start', step_index: stepIndexFor(path, 'start') });
    noteSimStartSource('onboarding_practice');
    finishAndOpen(PRACTICE_APP_URL);
  };

  const pickTeam = (code: string) => {
    setTeam(code);
    void writeFavoriteTeam(code);
    trackOnboarding('team_selected', { step: 'team', step_index: stepIndexFor(path, 'team') });
  };

  const onPrimary = () => {
    if (isReplay) {
      if (isLast) finish();
      else goTo(index + 1);
      return;
    }
    if (currentKey === 'level') {
      if (!path) return;
      trackOnboarding('completed', { step: 'level', step_index: PRE_LEVEL_STEPS.indexOf('level'), experience: bucketForPath(path) });
      // Applies the copy immediately and saves to /v1/preferences in the background. A failed save keeps the choice applied
      // and stored for this account until it is saved (setup option), same as web.
      saveExperienceLevel(levelForPath(path), { setup: true }).catch(() => {});
    }
    if (isLast) finish();
    else goTo(index + 1);
  };

  const onMomentumScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = width > 0 ? Math.round(e.nativeEvent.contentOffset.x / width) : 0;
    // A swipe back past the first real card would land on the welcome behind it: snap forward again.
    if (next < startIndex) scrollRef.current?.scrollTo({ x: startIndex * width, animated: true });
    setIndex(Math.max(startIndex, Math.min(stepKeys.length - 1, next)));
  };

  // Connect my league: the connect card (the existing connect flow, with the sample league and the no-league way in).
  // Connect <platform>: the Add League sheet opens on that platform (with the typed Sleeper username already looked up).
  const connectPicked = () =>
    finish(() => completeOnboardingToAddLeague({ platform: connectPlatform, username: connectPlatform === 'sleeper' ? sleeperName : undefined }));

  const haveLeague = () => goTo(stepKeys.indexOf('connect'));

  const renderStep = (key: StepKey) => {
    const feature = FEATURES.find((f) => f.key === key);
    if (feature) {
      return (
        <>
          <AppText style={styles.headline} accessibilityRole="header">
            {feature.benefit}
          </AppText>
          <OnboardingFeatureCard featureKey={feature.key} />
        </>
      );
    }
    const k = key as OnboardingStepKey;
    const card = ONBOARDING_CARDS[k];
    const header = (
      <>
        <AppText style={styles.headline} accessibilityRole="header">
          {card.title}
        </AppText>
        {card.body ? <AppText style={styles.body}>{card.body}</AppText> : null}
      </>
    );
    switch (k) {
      case 'welcome':
        return (
          <View style={styles.welcome}>
            <WelcomeSample />
            <AppText style={[styles.headline, styles.welcomeHeadline]} accessibilityRole="header">
              {card.title}
            </AppText>
            <AppText style={styles.body}>{card.body}</AppText>
          </View>
        );
      case 'plans':
        return (
          <OnboardingPlans
            active={stepKeys[index] === 'plans'}
            onShown={markPlansSeen}
            onContinue={() => goTo(index + 1)}
            onOpenLegal={(pageKey) => navigation.navigate('LegalPage', { pageKey })}
          />
        );
      case 'level':
        return (
          <>
            {header}
            <View style={styles.choices} accessibilityRole="radiogroup">
              {LEVEL_CHOICES.map((choice) => {
                const selected = path === choice.path;
                return (
                  <PressableScale
                    key={choice.path}
                    onPress={() => pickPath(choice.path)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected, checked: selected }}
                    accessibilityLabel={`${choice.title}. ${choice.body}`}
                    style={[styles.choice, selected ? styles.choiceSelected : null]}
                  >
                    <GlyphWell name={choice.icon} tone={selected ? 'accent' : undefined} />
                    <View style={styles.pointText}>
                      <AppText style={styles.rowTitle}>{choice.title}</AppText>
                      <AppText style={styles.rowBody}>{choice.body}</AppText>
                    </View>
                    <Ionicons name={selected ? 'checkmark-circle' : 'radio-button-off'} size={26} color={selected ? colors.accent : colors.textTertiary} />
                  </PressableScale>
                );
              })}
            </View>
          </>
        );
      case 'team':
        return (
          <>
            {header}
            <TeamPicker value={team} onPick={pickTeam} />
          </>
        );
      case 'how':
        return (
          <>
            {header}
            <HowSample team={team} />
          </>
        );
      case 'start':
        if (modeCard) {
          return (
            <>
              <AppText style={styles.headline} accessibilityRole="header">
                {MODE_TITLE}
              </AppText>
              <AppText style={styles.body}>{MODE_BODY}</AppText>
              <ModeChoice
                onStartLeague={() => finishAndOpen(FRIEND_CREATE_APP_URL)}
                onJoinCode={(code) => finishAndOpen(`fantasygmlab://join/${code}`)}
                onPractice={startPractice}
                onHaveLeague={haveLeague}
              />
            </>
          );
        }
        return (
          <>
            {header}
            <StartSample />
          </>
        );
      case 'connect':
        return (
          <>
            {header}
            <View style={styles.fullWidth}>
              <PlatformPicker selected={connectPlatform} onChange={setConnectPlatform} />
              {connectPlatform === 'sleeper' ? (
                <View style={styles.connectField}>
                  <AppText style={styles.connectFieldLabel}>{CONNECT_FIELD_LABEL}</AppText>
                  <Input
                    value={sleeperName}
                    onChangeText={setSleeperName}
                    placeholder={CONNECT_FIELD_LABEL}
                    autoCapitalize="none"
                    autoCorrect={false}
                    returnKeyType="go"
                    onSubmitEditing={connectPicked}
                    maxLength={64}
                  />
                </View>
              ) : (
                <AppText style={styles.connectNext}>{connectNextLine(connectPlatform)}</AppText>
              )}
            </View>
          </>
        );
    }
  };

  const primaryLabel = isReplay
    ? isLast
      ? 'Done'
      : NEXT_LABEL
    : currentKey === 'welcome'
      ? WELCOME_CTA
      : currentKey === 'team'
      ? continueWithTeamLabel(team)
      : currentKey === 'level'
        ? 'Continue'
        : isLast
          ? FINISH_LABEL
          : NEXT_LABEL;
  const onWelcome = !isReplay && currentKey === 'welcome';
  const progress = progressFor(path, stepKeys as readonly OnboardingStepKey[], index);
  const onStart = !isReplay && currentKey === 'start' && !modeCard;
  const primaryDisabled = !isReplay && currentKey === 'level' && !path;
  // The connect and plans cards carry their own actions (Connect / Sample / Practice, Subscribe / Continue with Free), so no footer primary there.
  const showPrimary = isReplay || (currentKey !== 'connect' && currentKey !== 'plans' && currentKey !== 'start');
  const onConnect = !isReplay && currentKey === 'connect';

  return (
    <View style={styles.root}>
      {onWelcome ? null : (
        <>
      <View style={[styles.topRow, { paddingTop: insets.top + spacing.sm }]}>
        {onboardingBackTarget(index, startIndex) !== null ? <RoundButton icon="chevron-left" label={BACK_LABEL} onPress={() => goTo(index - 1)} /> : null}
        <StepProgress
          label={isReplay ? featureAnchor(FEATURES[Math.min(index, FEATURES.length - 1)].title, index, stepKeys.length) : stepAnchor(progress.value - 1, progress.total)}
          value={isReplay ? index + 1 : progress.value}
          total={isReplay ? stepKeys.length : progress.total}
        />
        <PressableScale
          onPress={onSkip}
          hitSlop={12}
          style={styles.skipHit}
          accessibilityRole="button"
          accessibilityLabel={isReplay ? 'Skip tutorial' : SKIP_LABEL}
        >
          <AppText style={styles.skipText}>{SKIP_LABEL}</AppText>
        </PressableScale>
      </View>
        </>
      )}

      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        contentOffset={{ x: startIndex * width, y: 0 }}
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onMomentumScrollEnd}
        style={styles.scroll}
      >
        {stepKeys.map((key) => (
          <ScrollView
            key={key}
            // Slides off screen are hidden from screen readers: VoiceOver cannot move into the next slide by itself and leave the step
            // index (and Next) out of step with what is shown.
            accessibilityElementsHidden={stepKeys[index] !== key}
            importantForAccessibility={stepKeys[index] === key ? 'auto' : 'no-hide-descendants'}
            style={{ width }}
            contentContainerStyle={[!isReplay && key === 'welcome' ? styles.slideWelcome : styles.slide, showPrimary || onStart || onConnect ? { paddingBottom: footerHeight } : null, keyboardInset > 0 ? { paddingBottom: keyboardInset } : null]}
            showsVerticalScrollIndicator={false}
            // First tap on a button (Join, Find) must act, not just dismiss the keyboard; the focused code box scrolls above the keyboard
            // (iOS: automaticallyAdjustKeyboardInsets; Android, edge-to-edge: the keyboardInset padding above).
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets
          >
            <SlideIn active={stepKeys[index] === key} direction={direction}>
              {staggered(renderStep(key), stepKeys[index] === key, !isReplay && key === 'welcome')}
            </SlideIn>
          </ScrollView>
        ))}
      </ScrollView>

      {showPrimary ? (
        <FloatingFooter onHeight={setFooterHeight}>
          <Button
            label={primaryLabel}
            onPress={onPrimary}
            disabled={primaryDisabled}
            disabledReason={primaryDisabled ? PLAIN_COPY.onboardingPickOne : undefined}
          />
        </FloatingFooter>
      ) : null}
      {onStart ? (
        <FloatingFooter onHeight={setFooterHeight}>
          <Button label={CONNECT_CTA} onPress={haveLeague} />
          <Button label={START_PRACTICE_LABEL} variant="secondary" onPress={startPractice} />
          <Button label={GUIDE_CARD_CTA} variant="ghost" onPress={() => navigation.navigate(GUIDE_APP_ROUTE)} />
        </FloatingFooter>
      ) : null}
      {onConnect ? (
        <FloatingFooter onHeight={setFooterHeight}>
          <Button label={`Connect ${connectPlatformLabel(connectPlatform)}`} onPress={connectPicked} />
          <Button label={SAMPLE_TRY_LABEL} variant="ghost" onPress={() => finishAndOpen(SAMPLE_APP_URL)} />
        </FloatingFooter>
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: 'transparent' },
    topRow: {
      width: '100%',
      maxWidth: PAGE_MAX_WIDTH,
      alignSelf: 'center',
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.xs,
      zIndex: 1,
    },
    skipText: { fontSize: FS.bodyLg, fontWeight: '600', color: colors.accent },
    skipHit: {
      minHeight: 44,
      minWidth: 44,
      paddingHorizontal: spacing.lg,
      borderRadius: radii.sm,
      alignItems: 'center',
      justifyContent: 'center',
    },
    scroll: { flex: 1 },
    slide: {
      flexGrow: 1,
      // Wide screens: the card's content is the shared page column, centred; a phone is narrower, so nothing changes there.
      width: '100%',
      maxWidth: PAGE_MAX_WIDTH,
      alignSelf: 'center',
      alignItems: 'stretch',
      justifyContent: 'flex-start',
      paddingHorizontal: spacing.xl,
      paddingTop: spacing.xl,
      paddingBottom: spacing.lg,
    },
    slideWelcome: { flexGrow: 1, alignItems: 'stretch', paddingHorizontal: spacing.xl, paddingTop: spacing.xl },
    welcome: { alignSelf: 'stretch', justifyContent: 'flex-end', flexGrow: 1 },
    welcomeHeadline: { marginTop: spacing.lg },
    connectField: { marginTop: spacing.lg, gap: spacing.xs },
    connectFieldLabel: { fontSize: FS.bodySm, color: colors.textSecondary },
    connectNext: { marginTop: spacing.lg, fontSize: FS.body, lineHeight: 22, color: colors.textSecondary },
    choices: { alignSelf: 'stretch', marginTop: spacing.lg, gap: spacing.md },
    choice: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 72, padding: spacing.md, borderRadius: radii.lg, borderWidth: 1.5, borderColor: colors.glassBorder, backgroundColor: colors.glass },
    choiceSelected: { borderColor: colors.accent },
    mark: { marginBottom: spacing.xl },
    headline: {
      fontSize: FS.display,
      lineHeight: 40,
      fontWeight: '800',
      letterSpacing: -0.5,
      color: colors.textPrimary,
      marginBottom: spacing.md,
    },
    headlineAccent: { color: colors.accent, fontWeight: '800' },
    body: {
      ...typography.body,
      fontSize: FS.bodyLg,
      color: colors.textSecondary,
      lineHeight: 24,
    },
    cards: { alignSelf: 'stretch', gap: spacing.sm, marginTop: spacing.md },
    rowTitle: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary },
    rowBody: { fontSize: FS.bodySm, lineHeight: 21, color: colors.textSecondary, marginTop: spacing.xs },
    pickCard: { padding: spacing.md, borderWidth: 1.5, borderColor: 'transparent' },
    pickCardSelected: { borderColor: colors.accent, backgroundColor: colors.accentMuted },
    pickRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    pickIcon: { width: 44, height: 44, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accentMuted },
    pickHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    fullWidth: { alignSelf: 'stretch', marginTop: spacing.md },
    groupCard: { padding: spacing.md, gap: spacing.md },
    groupRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
    gameCard: { borderWidth: 1.5, borderColor: colors.accent },
    gameHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    gameLabel: { fontSize: FS.title, lineHeight: 26, fontWeight: '800', color: colors.textPrimary },
    pointRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, minHeight: 64 },
    pointText: { flex: 1 },
    tag: {
      width: 44,
      height: 44,
      borderRadius: radii.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.border,
    },
    tagText: { fontWeight: '700', color: colors.accent },
  });
}
