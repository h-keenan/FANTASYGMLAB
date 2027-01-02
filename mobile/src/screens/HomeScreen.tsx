import ConfirmInPlace from '../components/ConfirmInPlace';
import { useNotice } from '../components/NoticeToast';
import { useOpenExternal } from '../components/useOpenExternal';
import { funnelStepIndex } from '../lib/firstRunFlow';
import { createSingleFlight } from '../lib/latestRequest';
import { isProOrNull, planOf } from '../lib/plan';
import { trackOnboarding, trackOnboardingStepViewed } from '../lib/onboardingAnalytics';
import { noteSimStartSource } from '../lib/simAnalytics';
import FreeLimitNote from '../components/FreeLimitNote';
import { closeOverlaysThen } from '../lib/afterOverlays';
import LeagueReplacePanel from '../components/LeagueReplacePanel';
import { leagueSlots, needsReplace, pickHint, pickLimit, replaceFailedMessage, slotLeagueLabel, slotsFullBody, togglePick, type SlotLeague } from '../lib/leagueSlots';
import { redeemWaitingReferral } from '../lib/referralRedeemApp';
import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Alert,
  FlatList,
  InteractionManager,
  RefreshControl,
  SectionList,
  StyleSheet,
  View,
} from 'react-native';
import PressableScale from '../components/PressableScale';
import AppText from '../components/AppText';
import SectionHeading from '../components/SectionHeading';
import ToneBadge from '../components/ToneBadge';
import { useFocusEffect } from '@react-navigation/native';
import { useIsRestoring } from '@tanstack/react-query';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useHeaderHeight } from '@react-navigation/elements';

import { Ionicons } from '@expo/vector-icons';
import Icon from '../components/Icon';

import { SkeletonPage } from '../components/Skeleton';
import LeagueWarmupProgress from '../components/LeagueWarmupProgress';
import EmptyState from '../components/EmptyState';
import GridBackground from '../components/GridBackground';
import IconCircle from '../components/IconCircle';
import GlassCard from '../components/GlassCard';
import ListRow from '../components/ListRow';
import AddLeagueRow from '../components/AddLeagueRow';
import LeaguesGlanceSection from '../components/LeaguesGlanceSection';
import PremiumLock from '../components/PremiumLock';
import EspnLeagueImport, { platformHelpText } from '../components/EspnLeagueImport';
import InfoToggle from '../components/InfoToggle';
import PlatformBadge from '../components/PlatformBadge';
import { ConnectModePanel, ConnectModeTabs } from '../components/ConnectModeTabs';
import PlatformPicker from '../components/PlatformPicker';
import { ApiError, api, type MeResponse, type SleeperLeagueOption } from '../lib/api';
import { OFFLINE_ERROR_MESSAGE } from '../lib/badDayCopy';
import { trackImport, trackUse } from '../lib/analytics';
import { useAuth } from '../context/AuthContext';
import { useOnboarding } from '../context/OnboardingContext';
import { noteRealLeagueConnected } from '../lib/bridgeOfferDevice';
import { useShowcaseMode } from '../context/ShowcaseModeContext';
import { getLastLeague, setLastLeague } from '../lib/lastLeague';
import { prefetchLastLeagueDashboard } from '../lib/dashboardLoad';
import { resolveLeagueLens } from '../lib/lensStore';
import { queryClient } from '../lib/queryClient';
import { invalidateSavedLeagues } from '../lib/useSavedLeagues';
import { queryKeys } from '../lib/queryKeys';
import { groupLeagueOptionsBySeason } from '../lib/leagueSeasonGroups';
import { teamAvatarUri } from '../components/TeamAvatar';
import {
  CONNECT_BACK_LABEL,
  CONNECT_CONTINUE_LABEL,
  CONNECT_TRUST_LINE,
  CONNECT_FIND_USERNAME,
  CONNECT_USERNAME_HELP,
  connectCtaLabel,
  connectPlatformLabel,
  type ConnectPlatformKey,
  type ConnectMode,
  defaultLeagueSelection,
  leagueMeta,
  planSaves,
  toggleLeague,
} from '../lib/connectFlow';
import { CONNECT_CHECKING_LABEL, CONNECT_CHECKING_SLOW_MS, connectCheckingLines } from '../lib/connectChecking';
import { glanceRecordParts, glanceSectionState, type LeagueGlance } from '../lib/leaguesGlance';
import { isCacheableGlance } from '../lib/glanceCache';
import { continueInStats, LEAGUE_ROW_COPY, leagueStatusLabel, leagueStatusTone } from '../lib/leagueRowView';
import { shortPlayerName } from '../lib/playerNameDisplay';
import { joinSubParts } from '../lib/uiPrimitives';
import HeroCard from '../components/HeroCard';
import { RowEnter } from '../components/Enter';
import LeagueCrest from '../components/LeagueCrest';
import { ArchivedLeaguesSection, LeagueArchiveMenu, type ArchiveResult } from '../components/LeagueArchive';
import { useUndoableRemoval } from '../components/UndoToast';
import { ARCHIVE_COPY, restoreWithNotice, activeLeagues, archivedLeagues as pickArchivedLeagues, readSavedLeagues, savedLeagueColumns } from '../lib/archivedLeagues';
import PhotoRow from '../components/PhotoRow';
import { LargeTitle, SectionTitle } from '../components/TitleKit';
import { glanceCache } from '../lib/glanceStore';
import { useOrbClearance } from '../lib/orbLayout';
import type { PortfolioStandingHandle } from '../components/PortfolioStanding';
// Lazy: the standing section (31 KB) sits below the fold, so its module is evaluated after the first interactions.
const PortfolioStanding = lazy(() => Promise.resolve(require('../components/PortfolioStanding')));
import { lapsedTrialExpiration } from '../lib/revenuecat';
import { getShownTrialLapseExpiration, setShownTrialLapseExpiration } from '../lib/trialLapsedSeen';
import { maskShowcaseFields, maskShowcaseText } from '../lib/showcaseMode';
import { supabase } from '../lib/supabase';
import { HOME_SNAPSHOT_KEY, parseHomeSnapshot, serializeHomeSnapshot } from '../lib/homeSnapshot';
import { userStorage } from '../lib/userStorage';
import { isShowcaseModeEnabled } from '../lib/showcaseMode';
import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing, typography, type ThemeColors, scrim, FS } from '../theme';
import { SAMPLE_TRY_LABEL } from '../lib/sampleLeague';
import {
  describeSleeperConnectError,
  isConnectivityFailure,
  type SleeperConnectError,
} from '../lib/sleeperConnectErrors';
import Button from '../components/Button';
import { useDialog } from '../components/DialogHost';
import { GUEST_SIGN_OUT } from '../lib/guestSignOutCopy';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { navigationRef } from '../navigation/navigationRef';
import { forgetLeague } from '../navigation/forgetLeague';
import { connectSummary, type ConnectOutcome, type ConnectResult } from '../lib/connectResults';
import { leagueCapMessage } from '../lib/leagueCap';
import Input from '../components/Input';
import HelpLink from '../components/HelpLink';
import ModalFormCard, { ModalFormActions, ModalFormHint, ModalFormTitle } from '../components/ModalFormCard';
import { SheetHeader } from '../components/SheetChrome';
import ErrorState from '../components/ErrorState';
import { ESPN_SAVE_FAILURE_COPY } from '../lib/leaguePlatform';
import { FOOTER_SCROLL } from '../lib/footerScroll';

type Props = NativeStackScreenProps<RootStackParamList, 'Home'>;

interface SavedLeague {
  id: string;
  league_id: string;
  league_name: string;
  is_default: boolean;
}

/**
 * After CONNECT_CHECKING_SLOW_MS of a running lookup, a line that it is taking longer than usual (live region). "Checking Sleeper…"
 * itself shows inside the button (Button `loadingLabel`); here it is only spoken. Words: lib/connectChecking.ts, the twin of the web's.
 */
function CheckingNote({ busy }: { busy: boolean }) {
  const { colors } = useThemeMode();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) return;
    AccessibilityInfo.announceForAccessibility(CONNECT_CHECKING_LABEL);
    const timer = setTimeout(() => setSlow(true), CONNECT_CHECKING_SLOW_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [busy]);
  const lines = connectCheckingLines(busy, slow ? CONNECT_CHECKING_SLOW_MS : 0).filter((line) => line !== CONNECT_CHECKING_LABEL);
  if (lines.length === 0) return null;
  return (
    <AppText accessibilityLiveRegion="polite" style={{ fontSize: FS.label, lineHeight: 19, color: colors.textSecondary }}>
      {lines.join('\n')}
    </AppText>
  );
}

export default function HomeScreen({ navigation, route }: Props) {
  const notify = useNotice();
  const openExternal = useOpenExternal();
  const orbClearance = useOrbClearance();
  const headerHeight = useHeaderHeight();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { session, signOut, isGuest } = useAuth();
  const dialog = useDialog();
  const { showcaseMode } = useShowcaseMode();
  const { consumeFirstLeagueTeamStanceRouting, consumeAddLeagueAfterOnboarding, consumeAddLeagueHandoff } = useOnboarding();
  // "Connect my league" on the last first-run step lands here with the Add League sheet to open (read once, on mount).
  const [addLeagueFromOnboarding, setAddLeagueFromOnboarding] = useState(() => consumeAddLeagueAfterOnboarding());
  // The platform tile (and Sleeper username) picked on the connect step: the sheet opens on it and looks the leagues up once.
  const onboardingHandoff = useRef(addLeagueFromOnboarding ? consumeAddLeagueHandoff() : null);
  const autoFindPending = useRef(false);
  const [me, setMe] = useState<MeResponse['user'] | null>(null);
  const [leagues, setLeagues] = useState<SavedLeague[] | null>(null);
  // Archived leagues (saved_leagues.archived_at set): hidden from every list but still counted toward the plan cap.
  const [archivedLeagues, setArchivedLeagues] = useState<SavedLeague[]>([]);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [meError, setMeError] = useState<string | null>(null);
  const [leaguesError, setLeaguesError] = useState<string | null>(null);
  const [renamingLeague, setRenamingLeague] = useState<SavedLeague | null>(null);
  const [renameText, setRenameText] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addQuery, setAddQuery] = useState('');
  const [addBusy, setAddBusy] = useState(false);
  const [addOptions, setAddOptions] = useState<SleeperLeagueOption[] | null>(null);
  const [addMessage, setAddMessage] = useState<string | null>(null);
  // The last lookup answered for only one of the two seasons (the list may be missing leagues).
  const [addPartial, setAddPartial] = useState(false);
  // A note about the list (one season's lookup failed): information, not an error, so it is not red.
  const [addNote, setAddNote] = useState<string | null>(null);
  // Structured Sleeper-lookup error (lib/sleeperConnectErrors, the single copy
  // source): username not found / no leagues / network each get guidance.
  const [addConnectError, setAddConnectError] = useState<SleeperConnectError | null>(null);
  // Which platform the Add League sheet is importing from. Sleeper is the
  // default; ESPN is EspnLeagueImport (public leagues, a subset of
  // features — see lib/leaguePlatform.ts).
  const [connectMode, setConnectMode] = useState<ConnectMode>('connect');
  const [addPlatform, setAddPlatform] = useState<ConnectPlatformKey | null>(null);
  // Fix (welcome audit, tester feedback "I don't even know where to start"):
  // a brand-new user with no existing Sleeper account/league has no path
  // forward on this screen otherwise — this toggles the honest "we don't
  // host leagues, here's where to make one" explainer. Also auto-opened
  // below the moment a real search comes back empty, so the explanation
  // appears exactly when it's needed, not only for someone who happens to
  // notice the persistent link first.
  const [showNoLeagueHelp, setShowNoLeagueHelp] = useState(false);
  // One-field connect (lib/connectFlow.ts): checked leagues in the picker, and the "More ways to connect" disclosure.
  const [addSelected, setAddSelected] = useState<string[]>([]);
  // Set only when the server refuses a save with reason "at_cap" — the copy
  // is derived from the cap the server sent, never a hardcoded number.
  const [addCapMessage, setAddCapMessage] = useState<string | null>(null);
  // Set when a save reports the server is warming the new league; the sheet
  // then shows real progress and finishSave runs once it is ready.
  const [warmingLeague, setWarmingLeague] = useState<{
    leagueId: string;
    leagueName?: string;
    routeToTeamStance: boolean;
  } | null>(null);
  const autoNavigated = useRef(false);
  // Bumped on every load() (focus + pull-to-refresh) so the "All leagues at
  // a glance" section re-reads its server-cached cards alongside the rest.
  const [glanceReloadToken, setGlanceReloadToken] = useState(0);

  // The cap is the server's (GET /v1/me -> league_cap, from
  // modules/saved_leagues.py), so mobile never carries its own copy of the
  // free/premium split. Missing/zero means "not known yet" — never treat an
  // unknown cap as a wall, or a slow /v1/me would look like a paywall.
  const leagueCap = me?.league_cap ?? 0;
  // profile_status "error" means `entitlement` is a fail-closed default, not
  // a known plan — never show a paying user an upgrade wall because a
  // profile read blipped. The server still enforces the cap on save.
  const atLeagueCap =
    leagueCap > 0 &&
    planOf(me) === 'free' &&
    (leagues?.length ?? 0) + archivedLeagues.length >= leagueCap;

  // What uses the plan's league spots, archived leagues included (they still count). Named in the note, the lock and the picker.
  const slotRows: SlotLeague[] | null = leagues
    ? [
        ...leagues.map((l) => ({ league_id: l.league_id, league_name: l.league_name, archived: false })),
        ...archivedLeagues.map((l) => ({ league_id: l.league_id, league_name: l.league_name, archived: true })),
      ]
    : null;
  const slots = leagueSlots({ cap: leagueCap > 0 ? leagueCap : null, isPro: isProOrNull(me), rows: slotRows });
  const [swapError, setSwapError] = useState<string | null>(null);

  // Cross-league glance cards: Premium with 2+ saved leagues gets the real
  // section above the league list; Free gets a locked teaser below it
  // (Free keeps one league, so there's nothing to compare yet).
  const glanceState = glanceSectionState({
    entitlement: me?.entitlement,
    profileStatus: me?.profile_status,
    savedLeagueCount: leagues?.length ?? 0,
  });

  // The Continue in hero's record, rank and top add come from the same cached glance data (PR #2374); no extra request.
  const [heroGlance, setHeroGlance] = useState<LeagueGlance[] | null>(() => glanceCache.peek()?.data.leagues ?? null);
  /** "7-3 \u00B7 2nd of 12" for a league, from the leagues glance; '' until it has loaded. */
  const rowLine = (leagueId: string): string => {
    const parts = glanceRecordParts(heroGlance?.find((entry) => entry.league_id === leagueId)?.record ?? null);
    return [parts.record, parts.rank].filter(Boolean).join(' \u00B7 ');
  };

  const closeAddLeague = () => {
    setAddOpen(false);
    setAddPlatform(null);
    setAddQuery('');
    setAddOptions(null);
    setAddMessage(null);
    setAddNote(null);
    setAddConnectError(null);
    setAddCapMessage(null);
    setShowNoLeagueHelp(false);
    setAddSelected([]);
  };

  // Back goes ONE step back (the X closes everything; Android's Back button does the same as Back until the first step).
  // A platform form (ESPN and siblings) registers what its Back does; Sleeper's list of found leagues goes back to the username.
  const stepBackRef = useRef<(() => void) | null>(null);
  const registerStepBack = useCallback((back: (() => void) | null) => {
    stepBackRef.current = back;
  }, []);
  const goBackOneStep = () => {
    if (stepBackRef.current) stepBackRef.current();
    else if (addPlatform === 'sleeper' && addOptions) {
      setAddOptions(null);
      setAddSelected([]);
      setAddPartial(false);
      setAddNote(null);
      setAddMessage(null);
    } else choosePlatform(null);
  };

  // Tiles <-> one platform's step. Each switch clears the previous step's messages and closes its help.
  const choosePlatform = (key: ConnectPlatformKey | null) => {
    setAddPlatform(key);
    setAddMessage(null);
    setAddCapMessage(null);
    setShowNoLeagueHelp(false);
  };

  // Renames only this account's saved_leagues row (RLS-scoped to
  // auth.uid() = user_id) — never touches the Sleeper league itself, so
  // nothing about the real league name changes for anyone else.
  const saveLeagueRename = async () => {
    if (!renamingLeague) return;
    const trimmed = renameText.trim();
    if (!trimmed) {
      notify.alert('Name required', 'League name cannot be empty.');
      return;
    }
    setRenameBusy(true);
    try {
      const { error } = await supabase
        .from('saved_leagues')
        .update({ league_name: trimmed })
        .eq('id', renamingLeague.id);
      if (error) {
        notify.alert('Could not rename league', 'Please try again in a moment.');
        return;
      }
      setLeagues((prev) =>
        (prev ?? []).map((league) =>
          league.id === renamingLeague.id ? { ...league, league_name: trimmed } : league,
        ),
      );
      invalidateSavedLeagues();
      setRenamingLeague(null);
    } catch {
      notify.alert('Could not rename league', 'Please try again in a moment.');
    } finally {
      setRenameBusy(false);
    }
  };

  // Independent requests: the backend API and Supabase are separate
  // services, so one failing (e.g. the API isn't reachable) shouldn't also
  // blank out the other or get misread as "you have no saved leagues".
  const load = useCallback(async () => {
    setMeError(null);
    setLeaguesError(null);
    liveLanded.current = true;
    setGlanceReloadToken((token) => token + 1);
    invalidateSavedLeagues();

    const [meResult, leaguesResult] = await Promise.allSettled([
      // Same cache entry the GM orb and PRO tags read (queryKeys.mePlan), so /me
      // is fetched once. staleTime 0: Home's load is an explicit refresh.
      queryClient.fetchQuery({ queryKey: queryKeys.mePlan(), queryFn: () => api.getMe(), staleTime: 0 }),
      readSavedLeagues((withArchivedAt) =>
        supabase.from('saved_leagues').select(savedLeagueColumns('id, league_id, league_name, is_default', withArchivedAt)).order('is_default', { ascending: false }),
        'all',
      ),
    ]);

    let liveMe: MeResponse['user'] | null = null;
    let liveLeagues: SavedLeague[] | null = null;
    if (meResult.status === 'fulfilled') {
      liveMe = meResult.value.user;
      setMe(meResult.value.user);
    } else {
      setMeError(
        meResult.reason instanceof Error
          ? meResult.reason.message
          : OFFLINE_ERROR_MESSAGE,
      );
    }

    if (leaguesResult.status === 'fulfilled') {
      if (leaguesResult.value.error) {
        setLeaguesError((leaguesResult.value.error as { message?: string }).message ?? "Your saved leagues didn't load.");
      } else {
        // Saved leagues come straight from Supabase, not the API client, so
        // they miss authorizedRequest's showcase masking — apply it here.
        const everyLeague = (leaguesResult.value.data as SavedLeague[]) ?? [];
        const rawLeagues = activeLeagues(everyLeague);
        setArchivedLeagues(maskShowcaseFields(pickArchivedLeagues(everyLeague)));
        liveLeagues = rawLeagues;
        setLeagues(maskShowcaseFields(rawLeagues));
      }
    } else {
      setLeaguesError("Your saved leagues didn't load.");
    }

    setLoading(false);
    // Last-known copy for the next cold start (never in showcase mode: its names are stand-ins).
    if (liveLeagues && !isShowcaseModeEnabled()) {
      void userStorage.set(HOME_SNAPSHOT_KEY, serializeHomeSnapshot(liveLeagues, liveMe));
    }
  }, []);

  // The spinner belongs to a real pull only: `loading` also covers the first load, when iOS would hold an empty gap above the page.
  const [pulling, setPulling] = useState(false);
  const onPull = useCallback(() => {
    setPulling(true);
    void load().finally(() => setPulling(false));
  }, [load]);

  // Stale-while-revalidate: paint (and auto-route) from this device's last-known leagues + account at once; the live
  // reads in load() replace it. Only while no live answer has landed, so an old copy never overwrites fresh data.
  const liveLanded = useRef(false);
  const userId = session?.user?.id;
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void userStorage.get(HOME_SNAPSHOT_KEY).then((raw) => {
      if (cancelled || liveLanded.current) return;
      const snapshot = parseHomeSnapshot<SavedLeague, MeResponse['user']>(raw);
      if (!snapshot) return;
      setLeagues(maskShowcaseFields(snapshot.leagues));
      if (snapshot.me) setMe(snapshot.me);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Sleeper league ids are long numeric strings, usernames never are — so a
  // purely numeric entry skips the username lookup and saves directly.
  const looksLikeLeagueId = (value: string) => /^\d{6,}$/.test(value);

  // Honest, plan-accurate copy (lib/leagueCap.ts).
  const capMessageFor = (_cap: number) => leagueCapMessage();

  // Every league opens on its Dashboard; imported leagues show what their
  // platform data supports (lib/leaguePlatform.ts).
  const openLeague = (leagueId: string, leagueName: string) => {
    navigation.navigate('Dashboard', { leagueId, leagueName });
  };

  // Archive hides a saved league from Today, lists and the switcher; it keeps its history, still counts toward the plan cap,
  // and never touches the provider account. The list updates at once; Undo (the toast) restores it.
  // A restore (Undo or the Restore button) that did not work: said in the Archived section, where Restore stays to try again.
  const [restoreNotice, setRestoreNotice] = useState<string | null>(null);
  const restoreLeague = async (leagueId: string): Promise<boolean> => {
    try {
      const result = await api.restoreSavedLeague(leagueId);
      if (!result.ok) return false;
    } catch {
      return false;
    }
    setGlanceReloadToken((token) => token + 1);
    await load();
    return true;
  };

  const { schedule: showArchivedToast, toast: archivedToast } = useUndoableRemoval<string>({
    message: () => ARCHIVE_COPY.toast,
    // The archive is already saved when the toast appears; Undo restores it.
    commit: () => {},
    restore: (leagueId) => void restoreWithNotice(restoreLeague, leagueId, setRestoreNotice),
  });

  const archiveLeague = async (leagueId: string): Promise<ArchiveResult> => {
    try {
      const result = await api.archiveSavedLeague(leagueId);
      if (!result.ok) return { ok: false, message: ARCHIVE_COPY.failed };
    } catch (err) {
      return { ok: false, message: err instanceof Error && /archive not ready/i.test(err.message) ? ARCHIVE_COPY.notReady : ARCHIVE_COPY.failed };
    }
    const moved = (leagues ?? []).find((league) => league.league_id === leagueId);
    setLeagues((prev) => (prev ?? []).filter((league) => league.league_id !== leagueId));
    if (moved) setArchivedLeagues((prev) => [...prev, moved]);
    setGlanceReloadToken((token) => token + 1);
    invalidateSavedLeagues();
    void forgetLeague(leagueId);
    setRestoreNotice(null);
    showArchivedToast(leagueId);
    return { ok: true };
  };

  const handleRestore = async (leagueId: string) => {
    setRestoringId(leagueId);
    try {
      await restoreWithNotice(restoreLeague, leagueId, setRestoreNotice);
    } finally {
      setRestoringId(null);
    }
  };

  const finishSave = async (leagueId: string, leagueName: string | undefined, routeToTeamStance: boolean) => {
    setWarmingLeague(null);
    closeAddLeague();
    await load();
    if (routeToTeamStance) {
      // First league: land on its Today view (Dashboard), no paywall in
      // between. The trial offer is a dismissible card on that view
      // (components/FirstValueOfferCard.tsx), armed by OnboardingContext.
      navigation.navigate('Dashboard', { leagueId, leagueName: leagueName || 'League' });
    }
  };

  const saveLeague = async (input: { leagueId: string; leagueName?: string; username?: string; replace?: { id: string; name: string } }): Promise<ConnectOutcome> => {
    setAddBusy(true);
    setAddMessage(null);
    setSwapError(null);
    setAddCapMessage(null);
    try {
      const result = await api.saveLeague({
        leagueId: input.leagueId,
        leagueName: input.leagueName ?? '',
        sleeperUsername: input.username ?? '',
        replaceLeagueId: input.replace?.id,
      });
      trackUse('league_connect', result.ok ? 'completed' : 'failed', {
        props: { source_surface: 'sleeper', ...(result.ok ? {} : { reason: String(result.reason ?? 'unknown') }) },
      });
      trackImport(result.ok ? 'completed' : 'failed', 'sleeper', { reason: String(result.reason ?? 'unavailable'), leagueId: input.leagueId });
      if (result.ok) {
        void redeemWaitingReferral(isGuest); // a league is now saved: a waiting invite code can count (the server decides)
        void noteRealLeagueConnected();
        // Fix 1 (welcome/signup audit): a genuine-first-run onboarding
        // "Get Started" arms this signal (OnboardingContext), and this is
        // the user's very first league ever (none existed before this
        // save) — route into Team Situation instead of the usual "stay on
        // Home" / auto-jump-to-Dashboard behavior, honoring onboarding's
        // "tell us your team's situation" promise. Pre-arm autoNavigated so
        // the effect below never races this with its own Dashboard jump.
        const wasFirstLeagueEver = (leagues?.length ?? 0) === 0;
        if (wasFirstLeagueEver) {
          trackOnboarding('completed', { step: 'connect', step_index: funnelStepIndex('connect') });
        }
        const routeToTeamStance = wasFirstLeagueEver && consumeFirstLeagueTeamStanceRouting();
        if (routeToTeamStance) autoNavigated.current = true;
        if (result.warming) {
          setWarmingLeague({
            leagueId: input.leagueId,
            leagueName: input.leagueName,
            routeToTeamStance,
          });
          return 'saved';
        }
        await finishSave(input.leagueId, input.leagueName, routeToTeamStance);
        return 'saved';
      }
      if (result.reason === 'at_cap') {
        // Not an error state: the plan's league limit. Swap the picker for
        // the same upgrade card every other withheld-content surface uses.
        setAddOptions(null);
        setAddCapMessage(capMessageFor(result.cap));
        return 'at_cap';
      }
      if (input.replace) {
        // The swap did not go through; the old league is still there (the server undoes a half swap).
        setSwapError(result.reason === 'replace_failed' ? replaceFailedMessage(input.replace.name) : (ESPN_SAVE_FAILURE_COPY[result.reason] ?? 'Could not swap the leagues just now. Try again.'));
        void load();
        return 'failed';
      }
      setAddMessage(
        result.reason === 'league_not_found'
          ? "That league isn't on Sleeper. Check the league ID and try again."
          : (ESPN_SAVE_FAILURE_COPY[result.reason] ?? 'Could not save that league right now. Please try again in a moment.'),
      );
      return 'failed';
    } catch (error) {
      trackImport('failed', 'sleeper', { reason: 'exception' });
      if (input.replace) {
        // No answer: the swap may or may not have happened. Re-read what is saved and say so plainly.
        setSwapError('We could not confirm that. Your leagues may have changed, so check them before trying again.');
        void load();
        return 'failed';
      }
      setAddMessage(
        error instanceof ApiError ? error.message : OFFLINE_ERROR_MESSAGE,
      );
      return 'failed';
    } finally {
      setAddBusy(false);
    }
  };

  // Saves every checked league, newest season first: the first goes through the full save flow (routing, warm-up,
  // cap card); the rest are saved quietly after it, and the plan's cap never blocks the one that opened.
  // `addBusy` clears between the first save and the quiet extras, so a second tap in that gap would save the same leagues again.
  const [connectFlight] = useState(() => createSingleFlight());
  const connectSelected = async () => {
    await connectFlight.run(connectSelectedOnce);
  };
  const connectSelectedOnce = async () => {
    const plan = planSaves(addSelected, addOptions ?? []);
    if (plan.length === 0) return;
    const [first, ...rest] = plan;
    const firstOutcome = await saveLeague({ leagueId: first.league.league_id, leagueName: first.league.name, username: addQuery.trim() });
    // The rest are only tried once the first was saved: a refused first (plan limit, failure) is already shown in the picker.
    if (firstOutcome !== 'saved' || rest.length === 0) return;
    const results: ConnectResult[] = [{ name: first.league.name, outcome: 'saved' }];
    for (const { league } of rest) {
      let outcome: ConnectOutcome = 'failed';
      try {
        const result = await api.saveLeague({ leagueId: league.league_id, leagueName: league.name, sleeperUsername: addQuery.trim() });
        trackUse('league_connect', result.ok ? 'completed' : 'failed', {
          props: { source_surface: 'sleeper', ...(result.ok ? {} : { reason: String(result.reason ?? 'unknown') }) },
        });
        outcome = result.ok ? 'saved' : result.reason === 'at_cap' ? 'at_cap' : 'failed';
      } catch {
        outcome = 'failed';
      }
      results.push({ name: league.name, outcome });
    }
    await load();
    // Say which were added and which were not, and why (a neutral note that stays until dismissed, not an error).
    const summary = connectSummary(results);
    if (summary) notify(summary, 'info', { sticky: true });
  };

  const findLeagues = async () => {
    const trimmed = addQuery.trim();
    if (!trimmed) {
      setAddMessage('Enter your Sleeper username, or a league ID.');
      return;
    }
    if (looksLikeLeagueId(trimmed)) {
      await saveLeague({ leagueId: trimmed });
      return;
    }
    setAddBusy(true);
    setAddMessage(null);
    setAddNote(null);
    setAddConnectError(null);
    setAddCapMessage(null);
    trackImport('started', 'sleeper');
    try {
      const result = await api.lookupSleeperLeagues(trimmed);
      setAddOptions(result.leagues);
      setAddSelected(defaultLeagueSelection(result.leagues));
      // One season's lookup failed: the list may be missing leagues. Say so above the picker; searching again retries.
      setAddPartial(Boolean(result.ok && result.partial && result.leagues.length > 1));
      if (result.ok && result.partial && result.leagues.length > 1 && result.partial_message) setAddNote(result.partial_message);
      if (result.ok && result.leagues.length === 1 && !needsReplace(slots, [result.leagues[0].league_id])) {
        // One league: no list to pick from, connect it straight away.
        await saveLeague({ leagueId: result.leagues[0].league_id, leagueName: result.leagues[0].name, username: trimmed });
        return;
      }
      if (!result.ok || result.leagues.length === 0) {
        trackImport('failed', 'sleeper', { reason: result.ok ? 'no_leagues' : result.status });
        setAddConnectError(
          describeSleeperConnectError({
            status: result.ok ? 'no_leagues' : result.status,
            username: trimmed,
            serverMessage: result.message,
          }),
        );
        // A real zero-result search is exactly the moment someone with no
        // Sleeper account/league actually needs this explanation — surface
        // it automatically rather than relying on them to notice the
        // persistent link themselves.
        setShowNoLeagueHelp(true);
      }
    } catch (error) {
      setAddOptions(null);
      trackImport('failed', 'sleeper', { reason: 'exception' });
      if (isConnectivityFailure(error)) {
        setAddConnectError(describeSleeperConnectError({ status: 'network', username: trimmed }));
      } else {
        setAddMessage(
          error instanceof ApiError ? error.message : OFFLINE_ERROR_MESSAGE,
        );
      }
    } finally {
      setAddBusy(false);
    }
  };

  const openSampleLeague = () => {
    closeAddLeague();
    navigation.navigate('SampleLeague');
  };

  // useFocusEffect (not a plain mount effect) so returning here after a
  // Premium purchase (Paywall -> goBack) or an entitlement change made
  // elsewhere re-fetches /v1/me instead of showing stale Free/Premium state.
  // Funnel: the connect step was shown to someone with no league yet.
  useEffect(() => {
    if (leagues && leagues.length === 0) trackOnboardingStepViewed('connect', funnelStepIndex('connect'));
  }, [leagues]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // Cold launch into a returning user's league: Today's own request used to wait for this screen's /v1/me + saved-leagues
  // round trips and the navigation below. The last-opened league is known from device storage, so start Today's read now
  // (once the persisted cache has been restored, so it cannot race it); Today then joins the in-flight request.
  const isRestoring = useIsRestoring();
  useEffect(() => {
    if (isRestoring) return;
    // The league's remembered lens (lib/lensStore.ts) rides along; with none yet, the league is read once for it (shared with Today's lens provider), never guessed.
    void getLastLeague().then(async (last) =>
      prefetchLastLeagueDashboard(queryClient, api.getLeagueDashboard, last?.leagueId, last ? await resolveLeagueLens(last.leagueId).catch(() => null) : null),
    );
  }, [isRestoring]);

  // Premium launch warm-up for "All leagues at a glance": restore the saved copy and start the (slow) server read, but only
  // after first paint and animations have settled so it never competes with Today's own requests. The section joins it.
  useEffect(() => {
    if (isRestoring || glanceState !== 'active') return;
    const task = InteractionManager.runAfterInteractions(() => {
      void glanceCache.restore().then((cached) => {
        if (cached) setHeroGlance((current) => current ?? cached.data.leagues);
      });
      glanceCache
        .refresh()
        .then((result) => {
          if (isCacheableGlance(result)) setHeroGlance(result.leagues);
        })
        .catch(() => undefined);
    });
    return () => task.cancel();
  }, [isRestoring, glanceState]);

  // Skip the "pick a league" step on repeat visits, once on first load. Home
  // stays reachable afterward via the GM Orb, so this never traps anyone.
  // Exactly one saved league: jump straight into that league's Dashboard
  // (unchanged). Two or more: land on the cross-league Portfolio view
  // instead of guessing which single league to jump into (coridian_-
  // approved) — Portfolio's own row-tap (PortfolioScreen's openLeague)
  // still reaches any one league's Dashboard directly, just one tap
  // further than the old single-league auto-jump below.
  // Header league switcher's "Add a league" row (tap-depth audit #4): open
  // the Add League sheet once leagues have loaded. At the free cap the sheet
  // stays closed and Home's existing "Add another league" upgrade lock (in
  // place of the Add league button, -> Paywall) is what they land on, not a
  // form the server would refuse. Also stops the auto-jump below from
  // bouncing the user straight back into a league.
  const openAddLeague = route.params?.openAddLeague === true || addLeagueFromOnboarding;
  // `focus: 'standing'` (the retired Portfolio route, header links): stay on Home and scroll to the standing section.
  const focusStanding = route.params?.focus === 'standing';
  useEffect(() => {
    if (!openAddLeague || !leagues) return;
    autoNavigated.current = true;
    navigation.setParams({ openAddLeague: undefined, connectPlatform: undefined });
    setAddLeagueFromOnboarding(false);
    // Reconnecting a saved league is not adding one, so the Free league cap does not apply (the server re-checks on save).
    const handoff = onboardingHandoff.current;
    onboardingHandoff.current = null;
    const connectPlatform = route.params?.connectPlatform ?? handoff?.platform;
    const typed = handoff?.platform === 'sleeper' ? handoff.username?.trim() : '';
    setAddQuery(typed || (me?.sleeper_username ?? ''));
    autoFindPending.current = Boolean(typed);
    setAddOpen(true);
    if (connectPlatform) choosePlatform(connectPlatform);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-shot per param
  }, [openAddLeague, leagues]);

  // Onboarding typed a Sleeper username: look the leagues up once the sheet is open with it, so it is not asked for twice.
  useEffect(() => {
    if (!autoFindPending.current || !addOpen || addPlatform !== 'sleeper' || !addQuery.trim()) return;
    autoFindPending.current = false;
    void findLeagues();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fires once per handoff
  }, [addOpen, addPlatform, addQuery]);

  useEffect(() => {
    if (openAddLeague || focusStanding) autoNavigated.current = true;
    if (autoNavigated.current || !leagues || leagues.length === 0) return;
    autoNavigated.current = true;
    (async () => {
      // Checked first, ahead of the normal league-routing below: a lapsed
      // trial takes priority over jumping straight into a league (Zach,
      // 2026-10-16 — "if they lapsed the trial we need a page to show them
      // the new deal"). Folded into this same effect (rather than a second,
      // independent one) so there's exactly one place deciding where Home
      // auto-navigates on load, with no race between two effects over which
      // fires first.
      const lapseExpiration = await lapsedTrialExpiration();
      const showLapse = Boolean(lapseExpiration && (await getShownTrialLapseExpiration()) !== lapseExpiration);
      if (lapseExpiration && showLapse) await setShownTrialLapseExpiration(lapseExpiration);
      // Opened on purpose from the menu: the interstitial opens over this list and closes back to it.
      if (showLapse && navigation.canGoBack()) {
        navigation.navigate('TrialLapsed');
        return;
      }

      // Opened on purpose from the menu ("Your leagues", there is a screen under it): stay here, it is the all-leagues view.
      if (navigation.canGoBack()) return;
      // Opened first (launch with no stored league, or after first-run): the last league, else the default league, else the first.
      // Replaces Home so Back from Today leaves the app instead of landing on a list.
      const last = await getLastLeague();
      const target =
        (last ? leagues.find((league) => league.league_id === last.leagueId) : null) ??
        leagues.find((league) => league.is_default) ??
        leagues[0] ??
        null;
      if (target) {
        void setLastLeague({ leagueId: target.league_id, leagueName: target.league_name || 'League' });
        navigation.replace('Dashboard', { leagueId: target.league_id, leagueName: target.league_name || 'League' });
        // The league first, the interstitial over it: "Not now" (and the paywall's close) then land on the league, not on this list.
        if (showLapse) setTimeout(() => navigationRef.isReady() && navigationRef.navigate('TrialLapsed' as never), 0);
        return;
      }
      if (showLapse) navigation.navigate('TrialLapsed');
    })();
  }, [leagues, navigation]);

  // Scroll to the standing section once the list has laid it out (the footer reports its offset).
  const listRef = useRef<FlatList<SavedLeague>>(null);
  const standingRef = useRef<PortfolioStandingHandle>(null);
  const [standingReady, setStandingReady] = useState(false);
  useEffect(() => {
    const handle = InteractionManager.runAfterInteractions(() => setStandingReady(true));
    return () => handle.cancel();
  }, []);
  const standingY = useRef<number | null>(null);
  const scrollToStanding = useCallback(() => {
    if (focusStanding && standingY.current != null) listRef.current?.scrollToOffset({ offset: standingY.current, animated: true });
  }, [focusStanding]);
  useEffect(() => {
    scrollToStanding();
  }, [scrollToStanding, leagues]);

  if (loading) {
    return <SkeletonPage label="your leagues" layout="dashboard" topInset={headerHeight} />;
  }

  const defaultLeague = leagues?.find((league) => league.is_default) ?? leagues?.[0] ?? null;

  return (
    <View style={styles.container}>
      <GridBackground />

      <FlatList {...FOOTER_SCROLL}
        ref={listRef}
        onEndReached={() => standingRef.current?.unlock()}
        onEndReachedThreshold={1.5}
        data={leagues ?? []}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[styles.listContent, { paddingBottom: orbClearance, paddingTop: headerHeight }]}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={onPull} progressViewOffset={headerHeight} tintColor={colors.accent} />}
        ListHeaderComponent={
          <>
            {/* One slim row: who is signed in, the plan, Sign out. The logo is already in the header, so it is not repeated here. */}
            <GlassCard style={styles.header} testID="leagues-account-row">
              <View style={styles.accountText}>
                <AppText style={styles.email} numberOfLines={1} ellipsizeMode="middle">
                  {session?.user.is_anonymous ? 'Guest' : maskShowcaseText('email', session?.user.email)}
                </AppText>
                {me ? (
                  <PressableScale
                    accessibilityRole="button"
                    disabled={planOf(me) === 'pro'}
                    hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
                    onPress={() => (me.profile_status === 'error' ? void load() : navigation.navigate('Paywall'))}
                    style={styles.planTag}
                  >
                    {me.profile_status === 'error' ? (
                      <AppText style={styles.planText}>{"Couldn't check your plan. Tap to retry"}</AppText>
                    ) : (
                      <ToneBadge label={planOf(me) === 'pro' ? 'Pro' : 'Free: Upgrade'} color={colors.premium} />
                    )}
                  </PressableScale>
                ) : null}
              </View>
              {session?.user.is_anonymous ? (
                // A guest cannot get this account back after signing out: say so before it happens.
                <Button
                  label="Sign out"
                  variant="ghost"
                  size="sm"
                  onPress={() =>
                    dialog.confirm({
                      title: GUEST_SIGN_OUT.title,
                      message: GUEST_SIGN_OUT.message,
                      actions: [
                        { text: GUEST_SIGN_OUT.confirm, style: 'destructive', onPress: () => void signOut() },
                        { text: GUEST_SIGN_OUT.cancel, style: 'cancel' },
                      ],
                    })
                  }
                />
              ) : (
                <ConfirmInPlace label="Sign out" buttonVariant="ghost" size="sm" onConfirm={() => signOut()} />
              )}
            </GlassCard>

            {meError ? (
              <ErrorState compact title="Your account didn't load" message={meError} onRetry={() => void load()} />
            ) : null}
            {leaguesError ? (
              <ErrorState compact title="Your leagues didn't load" message={leaguesError} onRetry={() => void load()} />
            ) : null}

            <View style={styles.titleWrap}>
              <LargeTitle>{LEAGUE_ROW_COPY.myLeagues}</LargeTitle>
            </View>

            <View style={styles.quickActions}>
              {defaultLeague ? (
                <ContinueInHero
                  league={defaultLeague}
                  glance={heroGlance?.find((entry) => entry.league_id === defaultLeague.league_id) ?? null}
                  onOpen={() => openLeague(defaultLeague.league_id, defaultLeague.league_name || 'League')}
                  onOpenWaivers={() => navigation.navigate('Waivers', { leagueId: defaultLeague.league_id, leagueName: defaultLeague.league_name || 'League' })}
                />
              ) : null}
              <GlassCard padding="none">
                <ListRow
                  divider={false}
                  avatar={<IconCircle name="globe-outline" color={colors.violet} size={36} iconSize={18} />}
                  title="News"
                  onPress={() => navigation.navigate('News')}
                />
              </GlassCard>
            </View>

            {glanceState === 'active' ? (
              <LeaguesGlanceSection state="active" reloadToken={glanceReloadToken} savedLeagueCount={leagues?.length ?? 0} />
            ) : null}

            {!atLeagueCap && me ? (
              <FreeLimitNote
                kind="cap"
                noun={leagueCap === 1 ? 'league' : 'leagues'}
                limit={leagueCap}
                used={slots.kind === 'unknown' ? (leagues?.length ?? 0) : slots.used}
                isPremium={isProOrNull(me)}
              />
            ) : null}
            {atLeagueCap ? (
              <View style={styles.capLock}>
                <PremiumLock
                  title="Add another league"
                  description={
                    slots.kind === 'full'
                      ? `${leagueCap === 1 ? 'Free includes 1 league.' : `Your plan keeps ${leagueCap} leagues.`} ${slotsFullBody(slots)} Add a league to swap it, or upgrade.`
                      : leagueCap === 1
                        ? 'Free accounts keep 1 saved league. Upgrade to manage all of your leagues here.'
                        : `Your plan keeps ${leagueCap} saved leagues. Upgrade to manage all of your leagues here.`
                  }
                />
              </View>
            ) : null}
          </>
        }
        ListFooterComponent={
          <>
            {(
              <AddLeagueRow
                onPress={() => {
                  setAddQuery(me?.sleeper_username ?? '');
                  setAddOpen(true);
                }}
              />
            )}
            <ArchivedLeaguesSection leagues={archivedLeagues} busyLeagueId={restoringId} onRestore={handleRestore} notice={restoreNotice} />
            {/* Portfolio, folded into Home (2026-11-16 nav consolidation): standing, exposure and free standing,
                Pro-gated exactly as the page was. Only for people with leagues to compare. */}
            {leagues && leagues.length > 0 ? (
              <View
                style={styles.standingSection}
                onLayout={(event) => {
                  standingY.current = event.nativeEvent.layout.y;
                  scrollToStanding();
                }}
              >
                {standingReady ? (
                  <Suspense fallback={null}>
                    <PortfolioStanding ref={standingRef} />
                  </Suspense>
                ) : null}
              </View>
            ) : null}
            {glanceState === 'locked' ? (
              <View style={styles.glanceTeaser}>
                <LeaguesGlanceSection state="locked" reloadToken={glanceReloadToken} />
              </View>
            ) : null}
          </>
        }
        ListEmptyComponent={
          // A failed read already shows its error with Retry above the list: no second "couldn't load" here.
          leaguesError ? null : <View>
          {!leaguesError ? <ConnectModeTabs mode={connectMode} onChange={setConnectMode} /> : null}
          {!leaguesError && connectMode !== 'connect' ? (
            <ConnectModePanel
              mode={connectMode}
              onSample={() => navigation.navigate('SampleLeague')}
              onSim={() => {
                trackOnboarding('sim_selected', { step: 'connect', step_index: funnelStepIndex('connect') });
                noteSimStartSource('onboarding_tab');
                navigation.navigate('GmGame', { quickStart: true });
              }}
            />
          ) : (
          <>
          <EmptyState
            title={leaguesError ? "Your leagues didn't load" : 'No leagues yet'}
            subtitle={
              leaguesError
                ? 'Pull down to retry.'
                : 'Connect a league from Sleeper, ESPN, Yahoo, Fleaflicker or MyFantasyLeague to start getting GM recommendations.'
            }
            actionLabel={!leaguesError ? 'Add league' : undefined}
            onPressAction={
              !leaguesError
                ? () => {
                    setAddQuery(me?.sleeper_username ?? '');
                    setAddOpen(true);
                  }
                : undefined
            }
            // Same gap this fixes everywhere else on this screen: a user
            // with zero saved leagues lands on exactly this empty state —
            // give them the explainer from here too, not only from inside
            // the modal they'd have to already know to open.
            secondaryLabel={!leaguesError ? "Don't have a Sleeper league yet?" : undefined}
            onPressSecondary={
              !leaguesError
                ? () => {
                    setAddQuery(me?.sleeper_username ?? '');
                    setAddOpen(true);
                    setAddPlatform('sleeper');
                    setShowNoLeagueHelp(true);
                  }
                : undefined
            }
          />
          </>
          )}
          </View>
        }
        renderItem={({ item, index }) => {
          const isFirst = index === 0;
          const isLast = index === (leagues?.length ?? 0) - 1;
          return (
            <RowEnter index={index} scope="leagues">
            {/* The row is a View, and the league's main area is the button with Rename and the archive menu beside it: an accessible
                parent would hide both from VoiceOver on iOS. The chevron keeps its tap through an element screen readers skip. */}
            <View
              style={[
                styles.leagueRow,
                isFirst && styles.leagueRowFirst,
                isLast && styles.leagueRowLast,
                !isLast && styles.leagueRowDivider,
              ]}
            >
              <PressableScale
                accessibilityRole="button"
                style={styles.leagueMain}
                onPress={() => openLeague(item.league_id, item.league_name || 'League')}
              >
                <LeagueCrest leagueId={item.league_id} name={item.league_name} size={36} />
                <View style={styles.leagueTextGroup}>
                  <View style={styles.leagueNameRow}>
                    <AppText style={styles.leagueName}>
                      {item.league_name || item.league_id}
                    </AppText>
                    {item.is_default ? (
                      <ToneBadge label="Default" color={colors.accent} textColor={colors.onAccent} solid />
                    ) : null}
                  </View>
                  {/* Record and standing from the leagues glance (the same read the hero uses); left out until it has loaded. */}
                  {rowLine(item.league_id) ? <AppText style={styles.leagueLine}>{rowLine(item.league_id)}</AppText> : null}
                </View>
              </PressableScale>
              {/* Hidden while showcase mode is on: the name shown here is a
                  stand-in, and rename prefills from it — saving would write
                  the fake name back into saved_leagues for real. */}
              {showcaseMode ? null : (
                <PressableScale accessibilityRole="button"
                  accessibilityLabel={`Rename ${item.league_name || 'league'}`}
                  hitSlop={12}
                  style={styles.renameButton}
                  onPress={() => {
                    setRenamingLeague(item);
                    setRenameText(item.league_name || '');
                  }}
                >
                  <Ionicons name="pencil-outline" size={16} color={colors.textSecondary} />
                </PressableScale>
              )}
              <LeagueArchiveMenu leagueId={item.league_id} leagueName={item.league_name || 'League'} onArchive={archiveLeague} />
              <PressableScale accessible={false} onPress={() => openLeague(item.league_id, item.league_name || 'League')} style={styles.leagueChevron}>
                <Icon name="chevron-right" size="md" color={colors.textTertiary} />
              </PressableScale>
            </View>
            </RowEnter>
          );
        }}
      />

      <ModalFormCard visible={addOpen} onClose={closeAddLeague} onBack={addPlatform === null || warmingLeague ? closeAddLeague : goBackOneStep} handleOnly dirty={addPlatform !== null}>
            {warmingLeague ? (
              <LeagueWarmupProgress
                leagueId={warmingLeague.leagueId}
                onDone={() =>
                  void finishSave(warmingLeague.leagueId, warmingLeague.leagueName, warmingLeague.routeToTeamStance)
                }
              />
            ) : (
            <>
            <View style={styles.addTitle}>
              <SheetHeader title="Add a league" onClose={closeAddLeague} closeLabel="Close" />
            </View>
            {addPlatform === null ? (
              <>
                <PlatformPicker onChange={choosePlatform} />
                <ModalFormHint>{CONNECT_TRUST_LINE}</ModalFormHint>
                <Button label={SAMPLE_TRY_LABEL} variant="secondary" onPress={openSampleLeague} style={styles.sampleLeagueButton} />
              </>
            ) : (
            <>
            <View style={styles.stepHeader}>
              <PressableScale accessibilityRole="button" accessibilityLabel={CONNECT_BACK_LABEL} onPress={goBackOneStep} hitSlop={8} style={styles.stepBack}>
                <Icon name="chevron-left" size="md" color={colors.accent} />
                <AppText style={styles.stepBackText}>Back</AppText>
              </PressableScale>
              <View style={styles.stepTitle}>
                <PlatformBadge platform={addPlatform} size={28} />
                <AppText style={styles.stepTitleText}>{connectPlatformLabel(addPlatform)}</AppText>
              </View>
              <InfoToggle open={showNoLeagueHelp} onPress={() => setShowNoLeagueHelp((value) => !value)} label={`About ${connectPlatformLabel(addPlatform)}`} />
            </View>
            {showNoLeagueHelp ? (
              <View style={styles.noLeagueCard}>
                {addPlatform === 'sleeper' ? (
                  <>
                    <AppText style={styles.noLeagueText}>{CONNECT_FIND_USERNAME}</AppText>
                    <AppText style={styles.noLeagueText}>
                      This connects a league you already have on Sleeper. To start one, create a free league in
                      the Sleeper app (or at sleeper.com), then come back here and search your Sleeper username.
                    </AppText>
                    <PressableScale accessibilityRole="button" style={styles.noLeagueButton} onPress={() => openExternal('https://sleeper.com')}>
                      <AppText style={styles.noLeagueButtonText}>Open Sleeper</AppText>
                      <Icon name="arrow-up-right" size="sm" color={colors.accent} />
                    </PressableScale>
                  </>
                ) : (
                  <AppText style={styles.noLeagueText}>{platformHelpText(addPlatform)}</AppText>
                )}
              </View>
            ) : null}
            {addPlatform !== 'sleeper' ? (
              addCapMessage ? (
                <View style={styles.capLockInModal}>
                  <PremiumLock title="League limit reached" description={addCapMessage} />
                </View>
              ) : (
                <>
                <EspnLeagueImport
                  key={addPlatform}
                  platform={addPlatform}
                  onStepBackChange={registerStepBack}
                  onTrySample={openSampleLeague}
                  onUseSleeper={() => choosePlatform('sleeper')}
                  onCapReached={(cap) => setAddCapMessage(capMessageFor(cap))}
                  slots={slots}
                  onOpenLeague={(leagueId, leagueName) => {
                    closeAddLeague();
                    navigation.navigate('Dashboard', { leagueId, leagueName });
                  }}
                  onUpgrade={() => closeOverlaysThen(() => navigation.navigate('Paywall'))}
                  onManageArchived={() => {
                    closeAddLeague();
                    navigation.navigate('More');
                  }}
                  onSaved={(leagueId, leagueName) => {
                    autoNavigated.current = true;
                    closeAddLeague();
                    void load();
                    navigation.navigate('Dashboard', { leagueId, leagueName });
                  }}
                />
                </>
              )
            ) : (
            <>
            <ModalFormHint>{CONNECT_TRUST_LINE}</ModalFormHint>
            <Input
              value={addQuery}
              onChangeText={(text) => {
                setAddQuery(text);
                // The list belongs to the username it was found for: editing the name clears it, so no stale league can be connected.
                if (addOptions) {
                  setAddOptions(null);
                  setAddSelected([]);
                  setAddPartial(false);
                  setAddNote(null);
                }
              }}
              placeholder="Sleeper username or league ID"
              autoCapitalize="none"
              autoCorrect={false}
              editable={!addBusy}
              onSubmitEditing={() => void findLeagues()}
              returnKeyType="search"
              maxLength={64}
              accessibilityHint={CONNECT_USERNAME_HELP}
            />
            {/* Where to find the username, right by the field (the web front page says the same: lib/connectFlow.ts). */}
            <ModalFormHint>{CONNECT_USERNAME_HELP}</ModalFormHint>
            <CheckingNote busy={addBusy} />

            {addCapMessage ? (
              <View style={styles.capLockInModal}>
                <PremiumLock title="League limit reached" description={addCapMessage} />
              </View>
            ) : null}
            {addConnectError ? (
              <View>
                <AppText style={[styles.addError, styles.addErrorTitle]}>{addConnectError.message}</AppText>
                {addConnectError.hint ? <AppText style={styles.addErrorHint}>{addConnectError.hint}</AppText> : null}
                {addConnectError.offerSample ? (
                  <Button
                    label={SAMPLE_TRY_LABEL}
                    variant="secondary"
                    onPress={openSampleLeague}
                    style={styles.sampleLeagueButton}
                  />
                ) : null}
                <HelpLink context={{ topic: 'connect_error', platform: 'sleeper', detail: addConnectError.message }} />
              </View>
            ) : null}
            {addMessage ? <AppText style={styles.addError}>{addMessage}</AppText> : null}
            {addNote ? <AppText style={styles.addErrorHint}>{addNote}</AppText> : null}
            {addOptions && addOptions.length > 1 && addPartial ? (
              <Button label="Check again" variant="secondary" onPress={() => void findLeagues()} style={styles.sampleLeagueButton} />
            ) : null}

            {addOptions && addOptions.length > 0 ? (
              <View style={styles.addOptions}>
                <SectionHeading title={`Found ${addOptions.length} leagues`} />
                {slots.kind === 'full' ? (
                  <LeagueReplacePanel
                    slots={slots}
                    newLeagueName={needsReplace(slots, addSelected) ? (addOptions.find((o) => o.league_id === addSelected[0])?.name ?? null) : null}
                    busy={addBusy}
                    error={swapError}
                    onReplace={(id, name) => {
                      const picked = addOptions.find((o) => o.league_id === addSelected[0]);
                      if (picked) void saveLeague({ leagueId: picked.league_id, leagueName: picked.name, username: addQuery.trim(), replace: { id, name } });
                    }}
                    onOpen={(leagueId, leagueName) => {
                      closeAddLeague();
                      navigation.navigate('Dashboard', { leagueId, leagueName });
                    }}
                    onUpgrade={() => closeOverlaysThen(() => navigation.navigate('Paywall'))}
                    onManageArchived={() => {
                      closeAddLeague();
                      navigation.navigate('More');
                    }}
                  />
                ) : null}
                {pickHint(slots) ? <AppText style={styles.addErrorHint}>{pickHint(slots)}</AppText> : null}
                {/* Bug report, 2026-10-21: "it keeps auto defaulting to
                    2025" / "we need to be able to separate by year" -- a
                    continuing dynasty league gets a new league_id every
                    season it rolls over on Sleeper, so the SAME league can
                    legitimately appear here twice (once per season). A flat
                    list made it easy to tap the wrong year's row. Grouped
                    by season, current season first, under a visible header. */}
                <SectionList {...FOOTER_SCROLL}
                  sections={groupLeagueOptionsBySeason(addOptions)}
                  keyExtractor={(item) => item.league_id}
                  style={styles.addOptionsList}
                  keyboardShouldPersistTaps="handled"
                  stickySectionHeadersEnabled={false}
                  renderSectionHeader={({ section }) => (
                    <SectionHeading title={`${section.title} season`} topGap={spacing.sm} />
                  )}
                  renderItem={({ item }) => (
                    <PressableScale
                      accessibilityRole={pickLimit(slots) === 1 ? 'radio' : 'checkbox'}
                      accessibilityState={{ checked: addSelected.includes(item.league_id) }}
                      accessibilityLabel={`${item.name || item.league_id}, ${leagueMeta(item)}`}
                      style={[styles.addOptionRow, addSelected.includes(item.league_id) && styles.addOptionRowOn]}
                      disabled={addBusy}
                      onPress={() => setAddSelected((current) => togglePick(current, item.league_id, pickLimit(slots)))}
                    >
                      <LeagueCrest leagueId={item.league_id} name={item.name} avatarUrl={item.avatar_url ? teamAvatarUri(item.avatar_url) : null} size={36} />
                      <View style={styles.addOptionText}>
                        <AppText style={styles.addOptionName} numberOfLines={1}>
                          {item.name || item.league_id}
                        </AppText>
                        <AppText style={styles.addOptionMeta}>{leagueMeta(item)}</AppText>
                      </View>
                      <Ionicons
                        name={pickLimit(slots) === 1 ? (addSelected.includes(item.league_id) ? 'radio-button-on' : 'radio-button-off') : addSelected.includes(item.league_id) ? 'checkbox' : 'square-outline'}
                        size={22}
                        color={addSelected.includes(item.league_id) ? colors.accent : colors.textTertiary}
                      />
                    </PressableScale>
                  )}
                />
              </View>
            ) : null}

            <ModalFormActions
              confirmLabel={addOptions && addOptions.length > 1 ? connectCtaLabel(addSelected.length) : CONNECT_CONTINUE_LABEL}
              confirmDisabled={addOptions != null && addOptions.length > 1 && (addSelected.length === 0 || needsReplace(slots, addSelected))}
              onConfirm={() => void (addOptions && addOptions.length > 1 ? connectSelected() : findLeagues())}
              confirmLoading={addBusy}
              confirmLoadingLabel={addOptions && addOptions.length > 1 ? undefined : CONNECT_CHECKING_LABEL}
            />

            </>
            )}
            </>
            )}
            </>
            )}
      </ModalFormCard>

      <ModalFormCard visible={renamingLeague !== null} onClose={() => setRenamingLeague(null)} dirty={renameText !== (renamingLeague?.league_name || '')}>
        <ModalFormTitle>Rename League</ModalFormTitle>
        <ModalFormHint>Only changes what you see here. The real league name in Sleeper stays the same.</ModalFormHint>
        <Input
          value={renameText}
          onChangeText={setRenameText}
          placeholder="League name"
          autoFocus
          maxLength={80}
        />
        <ModalFormActions
          onCancel={() => setRenamingLeague(null)}
          cancelDisabled={renameBusy}
          confirmLabel="Save"
          onConfirm={saveLeagueRename}
          confirmDisabled={false}
          confirmLoading={renameBusy}
        />
      </ModalFormCard>
      {archivedToast}
    </View>
  );
}

/**
 * "Continue in": the one focal card of My leagues. League crest, record, rank, top add (when the cached glance
 * has them) and a clear Open league button. Without glance data (Free plan, first load) it still shows the crest,
 * name and the button; nothing is invented.
 */
function ContinueInHero({
  league,
  glance,
  onOpen,
  onOpenWaivers,
}: {
  league: { league_id: string; league_name?: string | null };
  glance: LeagueGlance | null;
  onOpen: () => void;
  onOpenWaivers: () => void;
}) {
  const { record, rank } = glanceRecordParts(glance?.record ?? null);
  const stats = continueInStats({
    record,
    rank,
    teamCount: glance?.record?.team_count,
    newsCount: glance?.news?.news_count,
    injuryCount: glance?.news?.injury_count,
  });
  const status = glance?.record?.playoff_status;
  const waiver = glance?.waiver;
  return (
    <HeroCard
        enterScope="leagues"
      kicker={LEAGUE_ROW_COPY.continueIn}
      title={league.league_name || league.league_id}
      leading={<LeagueCrest leagueId={league.league_id} name={league.league_name} size={52} />}
      tag={status ? { label: leagueStatusLabel(status), tone: leagueStatusTone(status) } : undefined}
      stats={stats}
      primaryLabel={LEAGUE_ROW_COPY.openLeague}
      onPrimary={onOpen}
    >
      {waiver ? (
        <PhotoRow
          last
          title={shortPlayerName(waiver.name)}
          sub={joinSubParts([waiver.position, waiver.team, waiver.reason])}
          photo={{ playerId: waiver.player_id, name: waiver.name, position: waiver.position, team: waiver.team }}
          trailingTag={{ label: LEAGUE_ROW_COPY.addAction, tone: 'positive' }}
          onPress={onOpenWaivers}
        />
      ) : null}
    </HeroCard>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  container: { flex: 1, backgroundColor: 'transparent' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md, marginBottom: spacing.lg, paddingVertical: spacing.sm },
  accountText: { flex: 1, minWidth: 0, gap: 4 },
  email: { fontSize: FS.body, fontWeight: '600', color: colors.textPrimary },
  planTag: { alignSelf: 'flex-start' },
  planText: { fontSize: FS.label, color: colors.textSecondary },
  signOut: { color: colors.danger, fontSize: FS.body, fontWeight: '500' },
  titleWrap: { marginBottom: spacing.md },
  quickActions: {
    gap: spacing.md,
    marginBottom: spacing.xl,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingRight: spacing.sm,
  },
  sectionTitleWrap: { flexShrink: 1 },
  capLock: { marginBottom: spacing.sm },
  glanceTeaser: { marginTop: spacing.xl },
  standingSection: { marginTop: spacing.xl },
  capLockInModal: { marginTop: spacing.md },
  platformTabs: { marginBottom: spacing.md },
  addError: { fontSize: FS.label, color: colors.danger, marginTop: spacing.sm, lineHeight: 18 },
  noLeagueToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    marginTop: spacing.md,
  },
  sampleLeagueButton: { marginTop: spacing.md, alignSelf: 'stretch' },
  addErrorTitle: { fontWeight: '700' },
  addErrorHint: { fontSize: FS.label, color: colors.textSecondary, marginTop: spacing.xs, lineHeight: 19 },
  noLeagueToggleText: { fontSize: FS.label, fontWeight: '600', color: colors.textSecondary },
  noLeagueCard: {
    marginTop: spacing.sm,
    padding: spacing.md,
    borderRadius: radii.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.glass,
  },
  noLeagueText: { fontSize: FS.label, color: colors.textSecondary, lineHeight: 19 },
  noLeagueButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    marginTop: spacing.sm,
  },
  noLeagueButtonText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.accent },
  addOptions: { marginTop: spacing.md },
  // Bounded so a manager with a dozen leagues still sees the action row
  // below the list instead of a modal that runs off the screen.
  addOptionsList: { maxHeight: 220 },
  addOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  addOptionText: { flex: 1, marginHorizontal: spacing.sm },
  addOptionRowOn: { borderColor: colors.accent },
  addTitle: { marginBottom: spacing.sm },
  stepHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  stepBack: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  stepBackText: { fontSize: FS.body, fontWeight: '700', color: colors.accent },
  stepTitle: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  stepTitleText: { fontSize: FS.bodyLg, fontWeight: '700', color: colors.textPrimary },
  addOptionName: { fontSize: FS.bodyLg, fontWeight: '600', color: colors.textPrimary },
  addOptionMeta: { fontSize: FS.label, color: colors.textSecondary, marginTop: 2 },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xl * 3,
  },
  // Continuous grouped surface with internal dividers (Magna Carta §12)
  // instead of a separately-bordered, separately-animated card per league —
  // every saved league is a peer row in one list, not N independent
  // modules (matches TeamsScreen/PlayersScreen's row treatment).
  leagueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.glass,
    paddingRight: spacing.md,
    borderLeftWidth: StyleSheet.hairlineWidth * 1.5,
    borderRightWidth: StyleSheet.hairlineWidth * 1.5,
    borderColor: colors.glassBorder,
  },
  leagueRowFirst: {
    borderTopWidth: StyleSheet.hairlineWidth * 1.5,
    borderTopLeftRadius: radii.md,
    borderTopRightRadius: radii.md,
  },
  leagueRowLast: {
    borderBottomWidth: StyleSheet.hairlineWidth * 1.5,
    borderBottomLeftRadius: radii.md,
    borderBottomRightRadius: radii.md,
  },
  leagueRowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  // The tap area of the row's main part keeps the row's old padding (the padding moved in from the row).
  leagueMain: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingLeft: spacing.md, paddingVertical: spacing.md },
  leagueChevron: { alignSelf: 'stretch', justifyContent: 'center' },
  leagueTextGroup: { flex: 1, marginRight: spacing.sm },
  leagueNameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  leagueName: { flexShrink: 1, fontSize: FS.titleSm, fontWeight: '500', color: colors.textPrimary },
  leagueLine: { fontSize: FS.bodySm, color: colors.textSecondary },
  renameButton: { marginLeft: spacing.sm, marginRight: spacing.sm, padding: 2 },
  error: {
    color: colors.danger,
    paddingHorizontal: spacing.xl,
    marginBottom: spacing.sm,
  },
  });
}
