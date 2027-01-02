import React, { useEffect, useMemo, useState } from 'react';
import { EXPORT_DATA_LABEL } from '../lib/pageCopy';
import { withSimLeaguesSetting } from '../lib/simAlerts';
import Constants from 'expo-constants';
import { getLastLeague } from '../lib/lastLeague';
import { firstLeagueFor } from '../lib/leaguePlatform';
import { useValuationLens } from '../context/ValuationLensContext';
import { ARCHIVE_COPY, isArchivedRow, readSavedLeagues, restoreButtonLabel, savedLeagueColumns } from '../lib/archivedLeagues';
import { useNotice } from '../components/NoticeToast';
import { useOpenExternal } from '../components/useOpenExternal';
import { useDialog } from '../components/DialogHost';
import { GUEST_SIGN_IN_EXISTING } from '../lib/guestSignOutCopy';
import {
  ActivityIndicator,
  AppState,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  View,
} from 'react-native';
import PressableScale from '../components/PressableScale';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import AppText from '../components/AppText';
import SectionHeading from '../components/SectionHeading';
import GridBackground from '../components/GridBackground';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useHeaderHeight } from '@react-navigation/elements';

import { ListRow, Surface } from '../components/kit';
import ErrorState from '../components/ErrorState';
import IconCircle from '../components/IconCircle';
import LeagueCrest from '../components/LeagueCrest';
import Crest from '../components/Crest';
import { basketballData } from '../lib/basketball';
import { BB_COPY } from '../lib/basketballView';
import { invalidateSavedLeagues } from '../lib/useSavedLeagues';
import { useNoLeaguePrompt } from '../lib/noLeaguePrompt';
import { SAMPLE_NOTIFICATION_FAILED, SAMPLE_NOTIFICATION_LABEL, SAMPLE_NOTIFICATION_SENT } from '../lib/sampleNotificationCopy';
import { api, ApiError, type GuillotineResponse, type MeResponse, type PushCategories, type PushCategory } from '../lib/api';
import LeagueTypeControl from '../components/LeagueTypeControl';
import LeagueSettingsList, { settingsCheckAbsent, useLeagueSettingsCheck } from '../components/LeagueSettingsList';
import { planOf } from '../lib/plan';
import { THEME_OPTIONS } from '../lib/themeCopy';
import { manageBilling, WEB_ACCOUNT_PATH } from '../lib/billingSource';
import { PUBLIC_SITE_URL } from '../lib/publicSite';
import { supabase } from '../lib/supabase';
import { maskShowcaseFields } from '../lib/showcaseMode';
import { describeSleeperConnectError } from '../lib/sleeperConnectErrors';
import { openStoreSubscriptionSettings } from '../lib/storeSubscriptions';
import { activeTrialEnd } from '../lib/revenuecat';
import { trialEndLabel } from '../lib/freeTrial';
import { getPushPermissionState, syncPushToken } from '../lib/pushNotifications';
import { pushSummary, type PushPermissionState } from '../lib/pushPermissionPrompt';
import { useOrbClearance } from '../lib/orbLayout';
import { isShowcaseModeAvailable } from '../lib/showcaseMode';
import { trackOnboarding } from '../lib/onboardingAnalytics';
import { fontWeights, radii, spacing, type ThemeColors, scrim, FS } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { currentLeagueContext } from '../navigation/navigationRef';
import { forgetLeague } from '../navigation/forgetLeague';
import { useAuth } from '../context/AuthContext';
import { useCollegeInterest } from '../context/CollegeInterestContext';
import { useDensity, type UiDensity } from '../context/DensityContext';
import { useExperienceLevel } from '../context/ExperienceLevelContext';
import { EXPERIENCE_LEVEL_OPTIONS, type ExperienceLevel } from '../lib/experienceCopy';
import TeamPicker from '../components/TeamPicker';
import { readFavoriteTeam, writeFavoriteTeam } from '../lib/favoriteTeam';
import { findTeam } from '../lib/onboardingFlow';
import { requestOrbMenu, requestOrbSearch } from '../lib/orbEvents';
import { useThemeMode, type ThemeMode } from '../context/ThemeModeContext';
import { useShowcaseMode } from '../context/ShowcaseModeContext';
import ReferralCard from '../components/ReferralCard';
import ConfirmInPlace from '../components/ConfirmInPlace';
import Button from '../components/Button';
import Toggle from '../components/Toggle';
import { effectsPrefs, useEffectsPrefs } from '../lib/effectsPrefs';
import NotificationControls from '../components/NotificationControls';
import GuestCreateAccountModal from '../components/GuestCreateAccountModal';
import Input from '../components/Input';
import { supportMailto } from '../lib/support';
import { PUBLIC_PAGES, supportPageUrl } from '../lib/publicSite';
import ModalFormCard, { ModalFormActions, ModalFormHint, ModalFormTitle } from '../components/ModalFormCard';
import {
  DELETE_ACCOUNT_FAILED,
  DELETE_ACCOUNT_STRIPE_NOTE,
  DELETE_ACCOUNT_SUMMARY,
  storeSubscriptionCopy,
} from '../lib/accountDeletionCopy';
import Icon from '../components/Icon';
import { topicColor } from '../lib/destinationAccent';
import { TILE_GLYPH } from '../lib/topicColors';
import { IconTileFrame } from '../components/ExpandHeader';
import type { Topic } from '../lib/topicColors';
import ReportProblemSheet from '../components/ReportProblemSheet';
import { REPORT_COPY } from '../lib/reportProblem';
import { FOOTER_SCROLL } from '../lib/footerScroll';
import { UsernameProfileRow } from '../components/UsernameProfileRow';
import SettleGate from '../components/SettleGate';
import { SkeletonModule, SkeletonRegion } from '../components/Skeleton';
import { FriendsProfileRow } from '../components/friends/FriendsEntry';

type Props = NativeStackScreenProps<RootStackParamList, 'More'>;
type IconName = React.ComponentProps<typeof IconCircle>['name'];

const LEGAL_ITEMS: Array<{ pageKey: string; label: string; icon: IconName }> = [
  { pageKey: 'about_disclaimer', label: 'About / Disclaimer', icon: 'information-circle-outline' },
  { pageKey: 'terms', label: 'Terms of Use', icon: 'document-text-outline' },
  { pageKey: 'privacy', label: 'Privacy Policy', icon: 'shield-checkmark-outline' },
  { pageKey: 'subscription_terms', label: 'Subscription Terms', icon: 'card-outline' },
  { pageKey: 'refund', label: 'Refunds and Cancellation', icon: 'receipt-outline' },
  { pageKey: 'no_affiliation', label: 'No-Affiliation Disclaimer', icon: 'alert-circle-outline' },
];

const DENSITY_OPTIONS: Array<{ value: UiDensity; label: string; description: string }> = [
  { value: 'guided', label: 'Guided', description: 'Show the reasoning behind every recommendation' },
  { value: 'compact', label: 'Compact', description: 'Just the calls: hide the explanation text' },
];

// Onboarding's "How much dynasty experience do you have?" answer, changeable
// here later. Copy only (lib/experienceCopy.ts); an unanswered account shows
// as Advanced because that's exactly how it behaves. Same
// wording as the onboarding picker (EXPERIENCE_LEVEL_OPTIONS) - this used to
// spell its own "Beginner"/"Advanced" labels, which didn't match onboarding's
// older onboarding wording for the same two values. Fixed 2026-10-27.
const EXPERIENCE_OPTIONS: Array<{ value: ExperienceLevel; label: string; description: string }> = (
  Object.keys(EXPERIENCE_LEVEL_OPTIONS) as ExperienceLevel[]
).map((value) => ({
  value,
  label: EXPERIENCE_LEVEL_OPTIONS[value].title,
  description: EXPERIENCE_LEVEL_OPTIONS[value].body,
}));

const PUSH_CATEGORY_LABELS: Array<{ value: PushCategory; label: string; description: string }> = [
  { value: 'top_priority', label: 'Top Priority moves', description: 'The single most urgent recommendation for your roster' },
  { value: 'watch', label: 'Watch items', description: 'Less important updates' },
  { value: 'recap', label: 'Weekly recaps', description: 'When a new League Recap is ready' },
  { value: 'injury', label: 'Injury updates', description: 'A status change on your own roster (Questionable, Out, etc.)' },
  { value: 'team_situation', label: 'Team Situation reminder', description: 'A one-time nudge to set rebuilding, competing, or balanced' },
  { value: 'trade_followup', label: 'Trade follow-ups', description: 'Asking whether a trade you shared actually happened' },
  { value: 'lineup_lock', label: 'Lineup lock reminders', description: 'An empty slot or an injured starter shortly before kickoff' },
  { value: 'trade_deadline', label: 'Trade deadline', description: 'Two weeks out, one week out, and the deadline week itself' },
  { value: 'waiver_reminder', label: 'Waiver reminders', description: 'The day before waivers process, and when a free agent you can add right now would help your lineup. Only when you have a clear need' },
  { value: 'weekly_roundup', label: 'Weekly roundup', description: 'Tuesday after games: what you left on the bench and whether you could have known' },
  { value: 'sim_week_ready', label: 'Fantasy Sim and basketball alerts', description: 'A Fantasy Sim week waiting for you, and basketball picks. Off by default.' },
];

/** League settings (moved here from My Team): the league-type override for the league My Team linked from. */
function LeagueSettingsSection({ leagueId, leagueName }: { leagueId: string; leagueName?: string }) {
  const [data, setData] = useState<GuillotineResponse | null>(null);
  const [nonce, setNonce] = useState(0);
  const { lens, lensReady } = useValuationLens(leagueId);
  useEffect(() => {
    if (!lensReady) return undefined;
    let cancelled = false;
    api
      .getLeagueGuillotine(leagueId, { lens })
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [leagueId, lens, lensReady, nonce]);
  const showGuillotine = Boolean(data?.ok && data.league_type_override !== undefined);
  const read = useLeagueSettingsCheck(leagueId);
  // An older server has no settings check: the place appears only when the league-type override is there, as before.
  if (settingsCheckAbsent(read) && !showGuillotine) return null;
  return (
    <View style={{ gap: 8, marginBottom: spacing.lg }} testID="league-settings">
      <SectionHeading title={leagueName ? `League settings \u00b7 ${leagueName}` : 'League settings'} topGap={16} />
      <Surface style={{ gap: spacing.md }}>
        <LeagueSettingsList leagueId={leagueId} read={read} />
        {showGuillotine ? <LeagueTypeControl leagueId={leagueId} data={data} onChanged={() => setNonce((n) => n + 1)} /> : null}
      </Surface>
    </View>
  );
}

export default function MoreScreen({ navigation, route }: Props) {
  const notify = useNotice();
  const openExternal = useOpenExternal();
  const dialog = useDialog();
  const orbClearance = useOrbClearance();
  const headerHeight = useHeaderHeight();
  const [sendingTestPush, setSendingTestPush] = useState(false);
  const [reporting, setReporting] = useState(false);
  const { density, setDensity } = useDensity();
  const {
    level: experienceLevel,
    setLevel: setExperienceLevel,
  } = useExperienceLevel();
  const { mode: themeMode, setMode: setThemeMode, colors } = useThemeMode();
  const effects = useEffectsPrefs();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [pushCategories, setPushCategories] = useState<PushCategories | null>(null);
  // A failed preferences read is its own state with a Retry row, not a section that quietly is not there.
  const [pushReadFailed, setPushReadFailed] = useState(false);
  const [pushReadAttempt, setPushReadAttempt] = useState(0);
  const [updatingCategory, setUpdatingCategory] = useState<PushCategory | null>(null);
  const { deleteAccount, session, isGuest, signOut } = useAuth();
  const [trialEnd, setTrialEnd] = useState<string | null>(null);
  // The basketball entry shows only when the server's flag is on (the week answers ok); off means no entry at all.
  const [basketballOn, setBasketballOn] = useState(false);
  useEffect(() => {
    let live = true;
    Promise.resolve(api.basketball?.getWeek())
      .then((body) => {
        if (live) setBasketballOn(basketballData(body ?? null) !== null);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    let cancelled = false;
    void activeTrialEnd().then((end) => {
      if (!cancelled) setTrialEnd(end);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  // Web Account "Identity" card parity (email / Sleeper username / plan),
  // from the same /v1/me the web card reads. Failure just hides the values.
  const [me, setMe] = useState<MeResponse['user'] | null>(null);
  const [meAttempt, setMeAttempt] = useState(0);
  // Each read below says when it has answered (data or failure), so the screen can show once instead of one row at a time (components/SettleGate.tsx).
  const [meAnswered, setMeAnswered] = useState(false);
  const [savedAnswered, setSavedAnswered] = useState(false);
  useEffect(() => {
    if (isGuest) return;
    let cancelled = false;
    api
      .getMe()
      .then((res) => {
        if (!cancelled) setMe(res.user);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setMeAnswered(true);
      });
    return () => {
      cancelled = true;
    };
  }, [isGuest, meAttempt]);
  const [deleting, setDeleting] = useState(false);
  const [openRow, setOpenRow] = useState<string | null>(null);
  // The favorite team from the welcome steps, changeable any time (local to this install, lib/favoriteTeam.ts).
  const [favoriteTeam, setFavoriteTeam] = useState<string | null>(null);
  useEffect(() => {
    void readFavoriteTeam().then(setFavoriteTeam);
  }, []);

  // Web Account parity: "Community Trade Feed" opt-out, same
  // /v1/community/preferences endpoint and wording. Fails soft (row hidden)
  // like the push categories above: a failed read shows a row with Try again, never a missing control.
  const [communityOptedOut, setCommunityOptedOut] = useState<boolean | null>(null);
  const [communityReadFailed, setCommunityReadFailed] = useState(false);
  const [communityReadAttempt, setCommunityReadAttempt] = useState(0);
  const [togglingCommunity, setTogglingCommunity] = useState(false);
  useEffect(() => {
    if (isGuest) return;
    let cancelled = false;
    api
      .getCommunityPreferences()
      .then((result) => {
        if (cancelled) return;
        if (result.ok) {
          setCommunityOptedOut(result.opted_out);
          setCommunityReadFailed(false);
        } else {
          setCommunityReadFailed(true);
        }
      })
      .catch(() => {
        if (!cancelled) setCommunityReadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [isGuest, communityReadAttempt]);
  const onToggleCommunityOptOut = async (next: boolean) => {
    setCommunityOptedOut(next);
    setTogglingCommunity(true);
    try {
      await api.updateCommunityPreferences(next);
    } catch {
      // Revert so the switch never lies about the saved state, and say so.
      setCommunityOptedOut(!next);
      notify.alert('Could not save that setting', 'It was put back. Please try again.');
    } finally {
      setTogglingCommunity(false);
    }
  };

  // Saved leagues + removal. Same saved_leagues read the Home/league-switcher
  // use and the same DELETE /v1/leagues/{id}/save web uses, so a wrong
  // league can be removed on any plan (Portfolio itself is Pro-only).
  const [savedLeagues, setSavedLeagues] = useState<Array<{ id: string; league_id: string; league_name: string | null; archived_at?: string | null }>>([]);
  const [removingLeagueId, setRemovingLeagueId] = useState<string | null>(null);
  // A failed read must not look like "no saved leagues" (the section would vanish and a wrong league could not be removed).
  const [savedLeaguesFailed, setSavedLeaguesFailed] = useState(false);
  const [savedLeaguesAttempt, setSavedLeaguesAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    Promise.resolve(
      readSavedLeagues((withArchivedAt) =>
        supabase.from('saved_leagues').select(savedLeagueColumns('id, league_id, league_name', withArchivedAt)).order('is_default', { ascending: false }),
        'all',
      ),
    )
      .then(({ data, error }) => {
        if (cancelled) return;
        setSavedAnswered(true);
        if (error || !data) {
          setSavedLeaguesFailed(true);
          return;
        }
        setSavedLeaguesFailed(false);
        setSavedLeagues(maskShowcaseFields(data as typeof savedLeagues));
      })
      .catch(() => {
        if (cancelled) return;
        setSavedAnswered(true);
        setSavedLeaguesFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [savedLeaguesAttempt]);
  // Archived leagues are hidden everywhere else but still use a plan spot: they are listed here, on every plan, with Restore and Remove.
  const [restoringLeagueId, setRestoringLeagueId] = useState<string | null>(null);
  const onRestoreLeague = async (leagueId: string) => {
    setRestoringLeagueId(leagueId);
    try {
      const result = await api.restoreSavedLeague(leagueId);
      if (result.ok) {
        setSavedLeagues((prev) => prev.map((row) => (row.league_id === leagueId ? { ...row, archived_at: null } : row)));
        invalidateSavedLeagues();
      } else {
        notify.alert('Could not restore league', ARCHIVE_COPY.failed);
      }
    } catch {
      notify.alert('Could not restore league', ARCHIVE_COPY.failed);
    } finally {
      setRestoringLeagueId(null);
    }
  };
  const onRemoveLeague = (league: { league_id: string; league_name: string | null }) => {
    const name = league.league_name || league.league_id;
    dialog.confirm({
      title: 'Remove this league?',
      message: `${name} will be removed from your saved leagues. You can add it again later.`,
      actions: [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            setRemovingLeagueId(league.league_id);
            try {
              const result = await api.removeSavedLeague(league.league_id);
              if (result.ok) {
                setSavedLeagues((prev) => prev.filter((row) => row.league_id !== league.league_id));
                invalidateSavedLeagues();
                // A removed league must not stay the one the app reopens on (Home does the same when it archives one).
                void forgetLeague(league.league_id);
              } else {
                notify.alert('Could not remove league', 'Please try again in a moment.');
              }
            } catch {
              notify.alert('Could not remove league', 'Please try again in a moment.');
            } finally {
              setRemovingLeagueId(null);
            }
          },
        },
      ],
    });
  };

  // Relink Sleeper username: same two calls as web's SleeperImportForm
  // (lookupSleeperLeagues to verify the user and their leagues, then
  // linkSleeperUsername), same error copy.
  const [relinkOpen, setRelinkOpen] = useState(false);
  const [relinkText, setRelinkText] = useState('');
  const [relinkBusy, setRelinkBusy] = useState(false);
  const [relinkError, setRelinkError] = useState<string | null>(null);
  const onRelinkSleeper = async () => {
    const clean = relinkText.trim();
    if (!clean) return;
    setRelinkBusy(true);
    setRelinkError(null);
    try {
      const lookup = await api.lookupSleeperLeagues(clean);
      if (!lookup.ok || lookup.leagues.length === 0) {
        const described = describeSleeperConnectError({
          status: lookup.ok ? 'no_leagues' : lookup.status,
          username: clean,
          serverMessage: lookup.message,
        });
        setRelinkError(`${described.message} ${described.hint}`.trim());
        return;
      }
      const linked = await api.linkSleeperUsername(clean);
      if (!linked.ok) {
        setRelinkError('Could not update your Sleeper username right now. Please try again in a moment.');
        return;
      }
      setMe((prev) => (prev ? { ...prev, sleeper_username: linked.sleeper_username ?? clean } : prev));
      setRelinkOpen(false);
    } catch (error) {
      setRelinkError(
        error instanceof ApiError ? error.message : describeSleeperConnectError({ status: 'network', username: clean }).message,
      );
    } finally {
      setRelinkBusy(false);
    }
  };
  const [guestUpgradeOpen, setGuestUpgradeOpen] = useState(false);
  const { showcaseMode, setShowcaseMode } = useShowcaseMode();
  const { status: collegeInterestStatus, respond: respondToCollegeInterest } = useCollegeInterest();
  // Dev/founder accounts only (lib/showcaseMode.ts allowlist) - the row
  // doesn't exist for anyone else, so there's nothing for a normal user to
  // stumble into.
  const showcaseAvailable = isShowcaseModeAvailable(session?.user?.email, session?.user?.app_metadata);

  useEffect(() => {
    // Signed out there are no saved push settings to read, so nothing can have failed.
    if (isGuest) return undefined;
    let cancelled = false;
    api
      .getPushPreferences()
      .then((result) => {
        if (cancelled) return;
        if (result.ok) {
          setPushCategories(result.categories);
          setPushReadFailed(false);
        } else {
          setPushReadFailed(true);
        }
      })
      .catch(() => {
        if (!cancelled) setPushReadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [pushReadAttempt, isGuest]);

  // The phone's own notification permission. When it is denied no toggle here can deliver anything, so say so and open Settings.
  const [pushPermission, setPushPermission] = useState<PushPermissionState | null>(null);
  useEffect(() => {
    let cancelled = false;
    const read = () => void getPushPermissionState().then((state) => { if (!cancelled) setPushPermission(state); });
    read();
    // Coming back from the phone's Settings re-reads it, so the row disappears once notifications are allowed.
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') read(); });
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, []);

  // Never asked, or "Not now": the phone's own question can still be shown, so offer it right here.
  const onAllowPush = async () => {
    await syncPushToken();
    setPushPermission(await getPushPermissionState());
  };

  const onTogglePushCategory = async (category: PushCategory, nextEnabled: boolean) => {
    if (!pushCategories) return;
    const previous = pushCategories;
    setPushCategories({ ...pushCategories, [category]: nextEnabled });
    setUpdatingCategory(category);
    try {
      const result = await api.updatePushPreference(category, nextEnabled);
      if (result.ok) {
        setPushCategories(result.categories);
      } else {
        setPushCategories(previous);
        notify.alert('Could not save that setting', 'It was put back. Please try again.');
      }
    } catch {
      setPushCategories(previous);
      notify.alert('Could not save that setting', 'It was put back. Please try again.');
    } finally {
      setUpdatingCategory(null);
    }
  };

  const onSendTestPush = async () => {
    setSendingTestPush(true);
    try {
      await syncPushToken();
      const result = await api.sendTestPush();
      if (result.ok) {
        notify.alert(SAMPLE_NOTIFICATION_SENT.title, SAMPLE_NOTIFICATION_SENT.body);
      } else if (result.reason === 'no_registered_tokens') {
        notify.alert('No device registered yet', "We couldn't find a push token for this device. Make sure notifications are allowed for this app in Settings, then try again.");
      } else {
        notify.alert(SAMPLE_NOTIFICATION_FAILED.title, SAMPLE_NOTIFICATION_FAILED.body);
      }
    } catch {
      notify.alert(SAMPLE_NOTIFICATION_FAILED.title, SAMPLE_NOTIFICATION_FAILED.body);
    } finally {
      setSendingTestPush(false);
    }
  };

  const [exporting, setExporting] = useState(false);
  const onExportData = async () => {
    setExporting(true);
    try {
      const result = await api.exportMyData();
      const json = JSON.stringify(result, null, 2);
      // Share the export as an actual .json file, not a raw-text message.
      // A real account's export (13 tables, potentially years of Decision
      // Memory/scouting rows) can run well past what Share.share's text
      // `message` reliably delivers - Android's Binder IPC caps an Intent's
      // extras around 1MB, so a large export silently failed to hand off
      // to Messages/Mail/etc. with no distinguishable error. Writing to a
      // file and sharing *that* (same expo-sharing pattern the Player/Trade/
      // Recap share cards already use for their screenshot PNGs) has no
      // such size ceiling and gives the user a real file they can save,
      // which is also just a better shape for "my data" than a text blob.
      const canShareFile = await Sharing.isAvailableAsync();
      if (canShareFile) {
        const file = new File(Paths.cache, `fantasydesk-my-data-${Date.now()}.json`);
        file.create();
        file.write(json);
        await Sharing.shareAsync(file.uri, {
          mimeType: 'application/json',
          UTI: 'public.json',
          dialogTitle: 'My FantasyDesk data',
        });
      } else {
        // Rare fallback (file sharing unavailable on this device) - same
        // text-message share this screen used before.
        await Share.share({ title: 'My FantasyDesk data', message: json });
      }
    } catch {
      notify.alert('Could not export your data', 'Please try again in a moment.');
    } finally {
      setExporting(false);
    }
  };

  // Compliant cancellation path for IAP is the platform's own subscription
  // settings, not a custom in-app flow (Apple/Google require this) - this
  // just saves the "your device's account settings" instruction on the
  // Paywall from being a manual hunt.
  // Free accounts get the upgrade path (web: "You're on the Free plan" + Upgrade to Pro); Pro goes to the store's settings.
  // Pro routes by where the plan is billed (lib/billingSource.ts): store subscribers go to the store, web (Stripe)
  // subscribers go to the web account page, whose Manage Billing opens the Stripe portal.
  // On iPhone a web subscriber sees plain text, never a link to the web (lib/billingSource.ts).
  const manage = manageBilling(me?.billing_source, Platform.OS === 'ios' ? 'ios' : 'app');
  const onManageSubscription = () => {
    // The plan could not be read: asking again is the only honest action (never open store settings for a plan we cannot see).
    if (planOf(me) === 'unknown') return setMeAttempt((n) => n + 1);
    if (planOf(me) === 'free') return navigation.navigate('Paywall');
    if (manage.action === 'text_only') return;
    if (manage.action === 'web_account') return openExternal(`${PUBLIC_SITE_URL}${WEB_ACCOUNT_PATH}`);
    return openStoreSubscriptionSettings();
  };

  // The league a league-scoped row opens for: the one being viewed, else the last one used, else the first saved one; none at all leads to Add league.
  const promptNoLeague = useNoLeaguePrompt();
  // Imported leagues are skipped for a screen their platform cannot open (lib/leaguePlatform.ts firstLeagueFor).
  const leagueForRow = async (what: string, screen: string) => {
    const open = currentLeagueContext() ?? (await getLastLeague().catch(() => null));
    const saved = savedLeagues.map((league) => ({ leagueId: league.league_id, leagueName: league.league_name || 'League' }));
    const league = firstLeagueFor(screen, [open, ...saved]);
    if (!league) promptNoLeague(what, saved.length > 0 || Boolean(open));
    return league;
  };
  const onOpenTeamStance = async () => {
    const league = await leagueForRow('GM Plan', 'GmPlan');
    if (league) navigation.navigate('GmPlan', { ...league, initialTab: 'overview' });
  };

  // League-scoped entry point (Guess the Player leaderboard)
  // resolve the league the user last opened, same as the GM Plan row above.
  const onOpenLeagueScreen = async (screen: 'GuessThePlayerLeaderboard', what: string) => {
    const league = await leagueForRow(what, screen);
    if (league) navigation.navigate(screen, league);
  };

  // A guest who already has an account elsewhere signs in to it: that ends this guest session, which cannot be recovered.
  const onGuestSignInExisting = () => {
    dialog.confirm({
      title: GUEST_SIGN_IN_EXISTING.title,
      message: GUEST_SIGN_IN_EXISTING.message,
      actions: [
        { text: GUEST_SIGN_IN_EXISTING.confirm, style: 'destructive', onPress: () => void signOut() },
        { text: GUEST_SIGN_IN_EXISTING.cancel, style: 'cancel' },
      ],
    });
  };

  // Deleting the account asks in a bottom pop-up (ConfirmInPlace mode="sheet"); the notes and the store's subscription page sit inside it.
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const storeCopy = storeSubscriptionCopy(Platform.OS);
  const onConfirmDeleteAccount = async () => {
    if (deleting) return false;
    setDeleting(true);
    setDeleteError(null);
    // A thrown failure must still end in a message and a usable screen, never a stuck "deleting" state.
    const { error } = await deleteAccount()
      .catch(() => ({ error: DELETE_ACCOUNT_FAILED }))
      .finally(() => setDeleting(false));
    if (error) {
      setDeleteError(error || DELETE_ACCOUNT_FAILED);
      return false;
    }
    // On success there's nothing else to do here - clearing the
    // session flips RootNavigator back to the Auth stack on its own.
    return true;
  };

  const plan = planOf(me);
  const planName = me ? (plan === 'pro' ? 'Pro' : plan === 'free' ? 'Free' : 'Unavailable') : '—';
  const profileName = me?.sleeper_username || me?.email || session?.user?.email || 'Your account';
  const pushRows = withSimLeaguesSetting(PUSH_CATEGORY_LABELS, pushCategories);
  const pushOnCount = pushCategories ? pushRows.filter((item) => pushCategories[item.value as PushCategory]).length : 0;
  const toggleRow = (key: string) => setOpenRow((prev) => (prev === key ? null : key));
  const experienceTitle = experienceLevel === null ? 'Not set' : EXPERIENCE_LEVEL_OPTIONS[experienceLevel].title;
  const favoriteTeamTitle = findTeam(favoriteTeam)?.name ?? 'Not set';
  const densityTitle = DENSITY_OPTIONS.find((o) => o.value === density)?.label ?? '';
  const themeTitle = THEME_OPTIONS.find((o) => o.value === themeMode)?.label ?? '';
  const collegeRow =
    collegeInterestStatus === 'yes' ? (
      <SettingsRow
        icon="eye-off-outline"
        topic="draft"
        iconColor={colors.textSecondary}
        label="Hide college scouting"
        description="You can turn it back on here."
        onPress={() => respondToCollegeInterest(false)}
        showDivider={false}
      />
    ) : collegeInterestStatus === 'no' ? (
      <SettingsRow
        icon="school-outline"
        topic="draft"
        iconColor={colors.textSecondary}
        label="Follow college football?"
        description="Tap to turn on prospect scouting"
        onPress={() => respondToCollegeInterest(true)}
        showDivider={false}
      />
    ) : null;

  return (
    <View style={styles.root}>
      <GridBackground />
      <ScrollView {...FOOTER_SCROLL}
        keyboardShouldPersistTaps="handled"
        style={styles.container}
        contentContainerStyle={[styles.content, { paddingTop: headerHeight, paddingBottom: orbClearance }]}
      >
        <SettleGate
          ownAnswered={(isGuest || meAnswered) && (isGuest || communityOptedOut !== null || communityReadFailed) && (isGuest || pushCategories !== null || pushReadFailed) && savedAnswered}
          skeleton={
            <SkeletonRegion label="Account" style={{ gap: spacing.md }}>
              <SkeletonModule />
              <SkeletonModule />
              <SkeletonModule />
              <SkeletonModule />
            </SkeletonRegion>
          }
        >
        {isGuest ? null : (
          <>
          <View style={styles.profileCard}>
            <Crest kind="person" name={profileName} size={56} />
            <View style={styles.profileText}>
              <AppText style={styles.profileName}>{profileName}</AppText>
              {me?.sleeper_username && (me.email || session?.user?.email) ? (
                <AppText style={styles.rowDescription} numberOfLines={1}>{me.email || session?.user?.email}</AppText>
              ) : null}
            </View>
            <AppText style={[styles.planBadgeText, plan === 'pro' && { color: colors.premium }]}>{planName}</AppText>
          </View>
          <UsernameProfileRow />
          <FriendsProfileRow />
          </>
        )}

        {/* The assistant, the page menu and News used to sit on the bar / Home header; the Desk's bar has four tabs, so they are here. */}
        <Surface padding="none" style={[styles.groupCard, { marginTop: isGuest ? 0 : spacing.lg }]}>
          <SettingsRow icon="search-outline" iconColor={colors.accent} label="Search FantasyDesk" description="Find any page, player or tool" onPress={requestOrbSearch} showDivider />
          <SettingsRow icon="grid-outline" iconColor={colors.accent} label="Menu and GM assistant" description="Every page, in one list" onPress={() => requestOrbMenu()} showDivider />
          <SettingsRow icon="newspaper-outline" iconColor={colors.accent} label="News" description="NFL news and your league's weekly recap" onPress={() => navigation.navigate('News')} showDivider={false} />
        </Surface>

        <SectionHeading title="Account" topGap={16} />
        <Surface padding="none" style={styles.groupCard}>
          {isGuest ? (
            <>
              <SettingsRow
                icon="person-add-outline"
                iconColor={colors.accent}
                label="Create account"
                description="Keep this league connected without re-entering Sleeper info"
                onPress={() => setGuestUpgradeOpen(true)}
                showDivider
              />
              <SettingsRow
                icon="log-in-outline"
                iconColor={colors.accent}
                label={GUEST_SIGN_IN_EXISTING.row}
                description={GUEST_SIGN_IN_EXISTING.rowDescription}
                onPress={onGuestSignInExisting}
                showDivider={false}
              />
            </>
          ) : (
            <>
              <SettingsRow
                icon="person-outline"
                iconColor={colors.accent}
                label="Sleeper username"
                value={me ? me.sleeper_username || 'Not linked' : '—'}
                onPress={() => {
                  setRelinkText(me?.sleeper_username ?? '');
                  setRelinkError(null);
                  setRelinkOpen(true);
                }}
                disabled={!me}
                showDivider
              />
              <SettingsRow
                icon="card-outline"
                iconColor={plan === 'pro' ? colors.premium : colors.textSecondary}
                label="Plan"
                description={plan === 'unknown' ? 'We could not confirm your plan. Nothing has changed.' : plan === 'pro' && manage.note ? manage.note : trialEndLabel(trialEnd) || undefined}
                value={`${planName} · ${plan === 'unknown' ? 'Try again' : plan === 'free' ? 'Upgrade' : plan === 'pro' && (manage.action === 'web_account' || manage.action === 'text_only') ? manage.label : 'Manage'}`}
                onPress={plan === 'pro' && manage.action === 'text_only' ? undefined : onManageSubscription}
                showDivider={false}
              />
            </>
          )}
        </Surface>

        {route.params?.leagueId ? <LeagueSettingsSection leagueId={route.params.leagueId} leagueName={route.params.leagueName} /> : null}

        {savedLeaguesFailed && savedLeagues.length === 0 ? (
          <ErrorState compact title="Your saved leagues didn't load" onRetry={() => setSavedLeaguesAttempt((n) => n + 1)} />
        ) : null}
        <SectionHeading title="Saved leagues" topGap={16} />
        <Surface padding="none" style={styles.groupCard}>
          {savedLeagues.map((league) => (
            <SettingsRow
              key={league.id}
              leading={<LeagueCrest leagueId={league.league_id} name={league.league_name} size={32} />}
              label={(league.league_name ?? '').trim() || 'Unnamed league'}
              description={isArchivedRow(league) ? 'Archived' : 'Open this league'}
              // Tapping the row opens the league (as on Home); removing is its own small action with a confirm. An archived league cannot open.
              onPress={isArchivedRow(league) ? undefined : () => navigation.navigate('Dashboard', { leagueId: league.league_id, leagueName: league.league_name || 'League' })}
              right={
                removingLeagueId === league.league_id || restoringLeagueId === league.league_id ? (
                  <ActivityIndicator size="small" color={colors.textSecondary} />
                ) : isArchivedRow(league) ? (
                  <View style={styles.archivedActions}>
                    <Pressable onPress={() => void onRestoreLeague(league.league_id)} accessibilityRole="button" accessibilityLabel={restoreButtonLabel(league.league_name)} hitSlop={12}>
                      <AppText style={{ color: colors.accent, fontWeight: '700' }}>{ARCHIVE_COPY.restore}</AppText>
                    </Pressable>
                    <Pressable
                      onPress={() => onRemoveLeague(league)}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${league.league_name || league.league_id} from saved leagues`}
                      style={styles.removeLeague}
                      testID="saved-league-remove"
                    >
                      <IconCircle name="trash-outline" color={colors.textSecondary} />
                    </Pressable>
                  </View>
                ) : (
                  <Pressable
                    onPress={() => onRemoveLeague(league)}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${league.league_name || league.league_id} from saved leagues`}
                    style={styles.removeLeague}
                    testID="saved-league-remove"
                  >
                    <IconCircle name="trash-outline" color={colors.textSecondary} />
                  </Pressable>
                )
              }
              showDivider
            />
          ))}
          <SettingsRow
            icon="compass-outline"
            iconColor={colors.accent}
            label="GM Plan"
            description="Team Situation, protected players and plan"
            onPress={() => void onOpenTeamStance()}
            showDivider
          />
          <SettingsRow
            icon="swap-horizontal-outline"
            iconColor={colors.accent}
            label="Trade History"
            description="Trades you've shared, and how they worked out"
            onPress={() => navigation.navigate('TradeHistory', route.params?.leagueId && route.params?.leagueName ? { leagueId: route.params.leagueId, leagueName: route.params.leagueName } : undefined)}
            showDivider
          />
          <SettingsRow
            icon="trophy-outline"
            iconColor={colors.accent}
            label="Guess the Player Leaderboard"
            description="Daily-game streaks among leaguemates"
            onPress={() => void onOpenLeagueScreen('GuessThePlayerLeaderboard', 'The leaderboard')}
            showDivider={Boolean(collegeRow)}
          />
          {collegeRow}
        </Surface>

        {isGuest ? null : (
          <View style={styles.referralWrap}>
            <ReferralCard />
          </View>
        )}

        <SectionHeading title="Preferences" topGap={16} />
        <Surface padding="none" style={styles.groupCard}>
          <SettingsRow
            icon="school-outline"
            topic="account"
            iconColor={colors.violet}
            label="Experience level"
            description="How much Today shows"
            value={experienceTitle}
            chevronOpen={openRow === 'experience'}
            onPress={() => toggleRow('experience')}
            showDivider={openRow !== 'experience'}
          />
          {openRow === 'experience' ? (
            <View style={styles.expanded}>
              {EXPERIENCE_OPTIONS.map((option) => (
                <OptionCard
                  key={option.value}
                  label={option.label}
                  description={option.description}
                  active={experienceLevel === option.value}
                  onPress={() => {
                    setExperienceLevel(option.value).catch(() => {}); // the provider restores the previous level on failure
                  }}
                />
              ))}
            </View>
          ) : null}
          <SettingsRow
            icon="flag-outline"
            iconColor={colors.accent}
            label="Favorite team"
            description="Where you start. Change it any time."
            value={favoriteTeamTitle}
            chevronOpen={openRow === 'team'}
            onPress={() => toggleRow('team')}
            showDivider={openRow !== 'team'}
          />
          {openRow === 'team' ? (
            <View style={styles.expanded}>
              <TeamPicker
                value={favoriteTeam}
                onPick={(code) => {
                  setFavoriteTeam(code);
                  void writeFavoriteTeam(code);
                }}
              />
            </View>
          ) : null}
          <SettingsRow
            icon="reader-outline"
            iconColor={colors.textSecondary}
            label="Density"
            value={densityTitle}
            chevronOpen={openRow === 'density'}
            onPress={() => toggleRow('density')}
            showDivider={openRow !== 'density'}
          />
          {openRow === 'density' ? (
            <View style={styles.expanded}>
              {DENSITY_OPTIONS.map((option) => (
                <OptionCard
                  key={option.value}
                  label={option.label}
                  description={option.description}
                  active={density === option.value}
                  onPress={() => setDensity(option.value)}
                />
              ))}
            </View>
          ) : null}
          <SettingsRow
            icon="contrast-outline"
            iconColor={colors.textSecondary}
            label="Theme"
            value={themeTitle}
            chevronOpen={openRow === 'theme'}
            onPress={() => toggleRow('theme')}
            showDivider={openRow !== 'theme'}
          />
          {openRow === 'theme' ? (
            <View style={styles.expanded}>
              {THEME_OPTIONS.map((option) => (
                <OptionCard
                  key={option.value}
                  label={option.label}
                  description={option.description}
                  active={themeMode === option.value}
                  onPress={() => setThemeMode(option.value)}
                />
              ))}
            </View>
          ) : null}
          <SettingsRow
            icon="phone-portrait-outline"
            iconColor={colors.accent}
            label="Haptics"
            description="Small vibrations when you tap. Off for live scores."
            showDivider
            right={<Toggle value={effects.haptics} onValueChange={(v) => { effectsPrefs.set({ haptics: v }) }} label="Haptics" />}
          />
          <SettingsRow
            icon="contract-outline"
            iconColor={colors.accent}
            label="Reduced effects"
            description="Turns off shimmer and ambient motion to save battery."
            showDivider={false}
            right={<Toggle value={effects.reducedEffects} onValueChange={(v) => { effectsPrefs.set({ reducedEffects: v }); }} label="Reduced effects" />}
          />
        </Surface>

        <SectionHeading title="Notifications" topGap={16} />
        <Surface padding="none" style={styles.groupCard}>
          {pushPermission === 'denied' ? (
            <SettingsRow
              icon="notifications-off-outline"
              iconColor={colors.accent}
              label="Open settings"
              description="Notifications are turned off for FantasyDesk on this phone. Turn them on there to get alerts."
              onPress={() => void Linking.openSettings()}
              showDivider
            />
          ) : null}
          {pushPermission === 'undetermined' ? (
            <SettingsRow
              icon="notifications-off-outline"
              iconColor={colors.accent}
              label="Turn on notifications"
              description="This phone is not getting alerts yet. Your choices below start working once you allow them."
              onPress={() => void onAllowPush()}
              showDivider
            />
          ) : null}
          {pushCategories ? (
            <>
              <SettingsRow
                icon="notifications-outline"
                iconColor={colors.accent}
                label="Push notifications"
                value={pushSummary(pushPermission, pushOnCount, pushRows.length)}
                chevronOpen={openRow === 'push'}
                onPress={() => toggleRow('push')}
                showDivider
              />
              {openRow === 'push'
                ? pushRows.map((item) => (
                    <SettingsRow
                      key={item.value}
                      label={item.label}
                      description={item.description}
                      showDivider
                      right={
                        <Toggle
                          value={Boolean(pushCategories[item.value])}
                          onValueChange={(next) => onTogglePushCategory(item.value, next)}
                          disabled={updatingCategory === item.value}
                          label={item.label}
                        />
                      }
                    />
                  ))
                : null}
            </>
          ) : pushReadFailed ? (
            <SettingsRow
              icon="notifications-outline"
              iconColor={colors.accent}
              label="Push notifications"
              description="Your notification settings didn't load."
              value="Try again"
              onPress={() => {
                setPushReadFailed(false);
                setPushReadAttempt((n) => n + 1);
              }}
              showDivider
            />
          ) : null}
          <SettingsRow
            icon="paper-plane-outline"
            iconColor={colors.accent}
            label={SAMPLE_NOTIFICATION_LABEL}
            onPress={onSendTestPush}
            disabled={sendingTestPush}
            right={sendingTestPush ? <ActivityIndicator size="small" color={colors.accent} /> : undefined}
            showDivider={false}
          />
        </Surface>
        {pushCategories ? <NotificationControls savedLeagues={savedLeagues} /> : null}

        <SectionHeading title="Privacy & data" topGap={16} />
        <Surface padding="none" style={styles.groupCard}>
          {communityOptedOut !== null ? (
            <SettingsRow
              icon="people-outline"
              iconColor={colors.textSecondary}
              label="Show my trades in the Social feed"
              showDivider
              right={
                <Toggle
                  value={!communityOptedOut}
                  onValueChange={(show) => onToggleCommunityOptOut(!show)}
                  disabled={togglingCommunity}
                  label="Show my trades in the Social feed"
                />
              }
            />
          ) : communityReadFailed ? (
            <SettingsRow
              icon="people-outline"
              iconColor={colors.textSecondary}
              label="Show my trades in the Social feed"
              description="This setting didn't load."
              value="Try again"
              onPress={() => {
                setCommunityReadFailed(false);
                setCommunityReadAttempt((n) => n + 1);
              }}
              showDivider
            />
          ) : null}
          {showcaseAvailable ? (
            <SettingsRow
              icon="videocam-outline"
              iconColor={colors.premium}
              label="Privacy mode"
              description="Hides names, avatars and email for screenshots."
              showDivider
              right={<Toggle value={showcaseMode} onValueChange={setShowcaseMode} tone="premium" label="Privacy mode" />}
            />
          ) : null}
          <SettingsRow
            icon="download-outline"
            iconColor={colors.textSecondary}
            label={EXPORT_DATA_LABEL}
            onPress={onExportData}
            disabled={exporting}
            right={exporting ? <ActivityIndicator size="small" color={colors.textSecondary} /> : undefined}
            showDivider
          />
          {/* Delete account works for a guest too: the deletion function acts on the signed-in user's own id, with or without an email. Same row, same place and copy as the website's Privacy & data group. */}
          <SettingsRow
            icon="trash-outline"
            iconColor={colors.danger}
            label="Delete account"
            description="Permanently removes your account and data."
            disabled={deleting}
            right={
              <ConfirmInPlace
                variant="button"
                mode="sheet"
                size="sm"
                buttonVariant="danger"
                label={deleting ? 'Deleting' : 'Delete'}
                ariaLabel="Delete account"
                prompt={`Delete your account? ${DELETE_ACCOUNT_SUMMARY}`}
                confirmLabel="Delete"
                keepLabel="Keep it"
                errorText={deleteError ?? DELETE_ACCOUNT_FAILED}
                disabled={deleting}
                details={
                  <View style={{ gap: spacing.sm }}>
                    <AppText style={{ fontSize: FS.bodySm, color: colors.textSecondary }}>{DELETE_ACCOUNT_STRIPE_NOTE}</AppText>
                    <AppText style={{ fontSize: FS.bodySm, color: colors.textSecondary }}>{storeCopy.note}</AppText>
                    {/* The store's own page for this phone (App Store on iOS, Google Play on Android); the pop-up stays open behind it. */}
                    <Button label={storeCopy.buttonLabel} variant="ghost" size="sm" onPress={() => void openStoreSubscriptionSettings()} />
                  </View>
                }
                onConfirm={onConfirmDeleteAccount}
                testID="more-delete-account"
              />
            }
            showDivider={false}
          />
        </Surface>

        {/* Dev builds only: long-press (1.5s) opens the design-system reference. Release builds have no such entry (no hidden screen for App Review to find, no dead "button"). */}
        {__DEV__ ? (
          <Pressable accessibilityRole="button" onLongPress={() => navigation.navigate('Design')} delayLongPress={1500}>
            <SectionHeading title="Help & legal" topGap={16} />
          </Pressable>
        ) : (
          <SectionHeading title="Help & legal" topGap={16} />
        )}
        <Surface padding="none" style={styles.groupCard}>
          <SettingsRow
            icon="school-outline"
            topic="help"
            iconColor={colors.violet}
            label="How We Evaluate"
            onPress={() => navigation.navigate('HowWeEvaluate')}
            showDivider
          />
          <SettingsRow
            icon="play-circle-outline"
            iconColor={colors.accent}
            label="Replay the tour"
            onPress={() => {
              trackOnboarding('replayed');
              navigation.navigate('Onboarding', { replay: true });
            }}
            showDivider
          />
          {basketballOn ? (
            <SettingsRow
              icon="basketball-outline"
              iconColor={colors.accent}
              label={BB_COPY.entry}
              description={BB_COPY.entryHint}
              onPress={() => navigation.navigate('Basketball')}
              showDivider
            />
          ) : null}
          <SettingsRow
            icon="apps-outline"
            iconColor={colors.accent}
            label="See everything FantasyDesk can do"
            onPress={() => navigation.navigate('Features')}
            showDivider
          />
          <SettingsRow
            icon="flag-outline"
            iconColor={colors.textSecondary}
            label={REPORT_COPY.entry}
            description={REPORT_COPY.entryHint}
            onPress={() => setReporting(true)}
            showDivider
          />
          <SettingsRow
            icon="help-circle-outline"
            iconColor={colors.textSecondary}
            label="Help & feedback"
            onPress={() => {
              openExternal(supportMailto({ topic: 'more' }, Constants.expoConfig?.version ?? 'unknown'));
            }}
            showDivider
          />
          {/* Not on iPhone: Apple rejects apps that point people to buying outside the App Store. Plans are on the Paywall. */}
          {Platform.OS === 'ios' ? null : (
            <SettingsRow
              icon="pricetag-outline"
              iconColor={colors.textSecondary}
              label="Pricing on the web"
              onPress={() => {
                openExternal(PUBLIC_PAGES.pricing);
              }}
              showDivider
            />
          )}
          <SettingsRow
            icon="help-buoy-outline"
            iconColor={colors.textSecondary}
            label="Support page"
            onPress={() => {
              openExternal(supportPageUrl(Platform.OS));
            }}
            showDivider
          />
          <SettingsRow
            icon="document-text-outline"
            iconColor={colors.textSecondary}
            label="Legal"
            chevronOpen={openRow === 'legal'}
            onPress={() => toggleRow('legal')}
            showDivider={openRow === 'legal'}
          />
          {openRow === 'legal'
            ? LEGAL_ITEMS.map((item, index) => (
                <SettingsRow
                  key={item.pageKey}
                  icon={item.icon}
                  topic="legal"
                  label={item.label}
                  onPress={() => navigation.navigate('LegalPage', { pageKey: item.pageKey })}
                  showDivider={index < LEGAL_ITEMS.length - 1}
                />
              ))
            : null}
        </Surface>

        {/* Sign out is reachable from here as well as Home; it is the last row, like the website's Session row. */}
        {isGuest ? null : (
          <Surface padding="none" style={styles.signOutCard} testID="more-signout">
            <ConfirmInPlace variant="row" mode="tap-again" buttonVariant="ghost" label="Sign out" onConfirm={() => signOut()} />
          </Surface>
        )}
        </SettleGate>
      </ScrollView>
      <ReportProblemSheet open={reporting} onClose={() => setReporting(false)} screen="more" />

      <ModalFormCard visible={relinkOpen} onClose={() => setRelinkOpen(false)} dirty={relinkText.trim().length > 0}>
        <ModalFormTitle>Sleeper username</ModalFormTitle>
        <ModalFormHint>Use your Sleeper username, not your display name or email.</ModalFormHint>
        <Input
          value={relinkText}
          onChangeText={setRelinkText}
          placeholder="Sleeper username"
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
        />
        {relinkError ? <AppText style={styles.relinkError}>{relinkError}</AppText> : null}
        <ModalFormActions
          onCancel={() => setRelinkOpen(false)}
          cancelDisabled={relinkBusy}
          confirmLabel="Save"
          onConfirm={onRelinkSleeper}
          confirmDisabled={!relinkText.trim()}
          confirmLoading={relinkBusy}
        />
      </ModalFormCard>

      <GuestCreateAccountModal visible={guestUpgradeOpen} onClose={() => setGuestUpgradeOpen(false)} />
    </View>
  );
}

/**
 * One selectable choice card (Density/Explanations/Theme) - a compact label + supporting
 * description, active state rendered as an accent-tinted fill + border
 * (same "illuminated" language SegmentedTabBar uses for its active segment)
 * rather than a plain border-color swap. Kept local: SegmentedTabBar itself
 * only supports a bare label per option, no room for the description text
 * these two choosers need, so this is a genuine variant rather than a
 * duplicate of an existing shared component (§47).
 */
function OptionCard({
  label,
  description,
  active,
  onPress,
}: {
  label: string;
  description?: string;
  active: boolean;
  onPress: () => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <PressableScale accessibilityRole="button"
      style={[styles.optionCard, active && styles.optionCardActive]}
      onPress={onPress}
    >
      <AppText style={[styles.optionLabel, active && styles.optionLabelActive]}>{label}</AppText>
      {description ? <AppText style={styles.optionDescription}>{description}</AppText> : null}
    </PressableScale>
  );
}

/**
 * One settings-list row - icon-in-circle (or none for indented toggle rows
 * that already share a parent icon), label, optional description, optional
 * right-side control (chevron/switch/spinner), optional bottom divider.
 * Mirrors the AlertRow/LineupRow local-row convention already established
 * on AlertsScreen/MyTeamScreen for rows living inside a `groupCard`.
 */
/** Each settings glyph's topic (lib/topicColors.ts): the colour its icon wears. A row passes `topic` to override (a school cap is college, experience or the method). */
const ROW_ICON_TOPIC: Record<string, Topic> = {
  'search-outline': 'today',
  'grid-outline': 'today',
  'newspaper-outline': 'news',
  'person-add-outline': 'account',
  'log-in-outline': 'account',
  'person-outline': 'account',
  'card-outline': 'account',
  'compass-outline': 'plan',
  'swap-horizontal-outline': 'trades',
  'trophy-outline': 'games',
  'basketball-outline': 'games',
  'eye-off-outline': 'display',
  'reader-outline': 'display',
  'contrast-outline': 'display',
  'phone-portrait-outline': 'display',
  'contract-outline': 'display',
  'notifications-outline': 'notifications',
  'notifications-off-outline': 'notifications',
  'paper-plane-outline': 'notifications',
  'people-outline': 'social',
  'videocam-outline': 'privacy',
  'download-outline': 'export',
  'trash-outline': 'account',
  'play-circle-outline': 'help',
  'apps-outline': 'help',
  'flag-outline': 'help',
  'help-circle-outline': 'help',
  'help-buoy-outline': 'help',
  'pricetag-outline': 'pro',
  'document-text-outline': 'legal',
};

/** A settings glyph in the shared icon tile (32pt inside the 40pt row slot, so the row does not grow). */
function MoreGlyph({ name, color }: { name: IconName; color: string }) {
  return (
    <IconTileFrame color={color}>
      <IconCircle name={name} size={TILE_GLYPH} iconSize={TILE_GLYPH} color={color} />
    </IconTileFrame>
  );
}

function SettingsRow({
  icon,
  iconColor,
  topic,
  leading,
  label,
  description,
  value,
  chevronOpen,
  onPress,
  disabled,
  right,
  showDivider,
}: {
  leading?: React.ReactNode;
  /** The topic colour for the glyph; left out it comes from the icon (ROW_ICON_TOPIC). */
  topic?: Topic;
  value?: string;
  chevronOpen?: boolean;
  icon?: IconName;
  iconColor?: string;
  label: string;
  description?: string;
  onPress?: () => void;
  disabled?: boolean;
  right?: React.ReactNode;
  showDivider: boolean;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  // Color-system audit (2026-09-25): `disabled` previously reached
  // TouchableOpacity only - it blocked the tap but changed nothing visible,
  // so a disabled row was indistinguishable from an enabled one (the
  // "disabled elements still look intentionally disabled" dark/light-mode
  // check both brief's checklist and Magna Carta §48 call for). Label/icon
  // now switch to the dedicated `textDisabled` token when disabled.
  const open = chevronOpen !== undefined;
  const trailing =
    right !== undefined ? (
      right ?? undefined
    ) : open ? (
      <View style={styles.valueGroup}>
        {value ? <AppText style={styles.identityValue}>{value}</AppText> : null}
        <Icon name={chevronOpen ? 'chevron-up' : 'chevron-right'} size="sm" color={colors.textSecondary} />
      </View>
    ) : undefined;
  // A bare glyph in its topic colour (no tile). A state colour passed as `iconColor` (Delete's red, the Pro plan's gold) wins;
  // a crest or a photo passed as `leading` replaces it.
  const stateColor = iconColor === colors.danger || iconColor === colors.premium || iconColor === colors.warning || iconColor === colors.success ? iconColor : undefined;
  const glyphTopic = topic ?? (icon ? ROW_ICON_TOPIC[icon] : undefined);
  const leadingNode = leading ?? (icon && (stateColor || glyphTopic) ? <MoreGlyph name={icon} color={stateColor ?? topicColor(colors, glyphTopic as Topic)} /> : undefined);
  return (
    <ListRow
      avatar={leadingNode}
      title={label}
      subtitle={description}
      value={open || right !== undefined ? undefined : value}
      trailing={trailing}
      chevron={onPress && !open && right === undefined ? true : false}
      onPress={disabled ? undefined : onPress}
      divider={showDivider}
      testID="more-row"
    />
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: 'transparent' },
    archivedActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  removeLeague: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    container: { flex: 1, backgroundColor: 'transparent' },
    content: { padding: spacing.lg },
    sectionLabel: {
      fontSize: FS.label,
      fontWeight: fontWeights.bold,
      color: colors.textTertiary,
      letterSpacing: 0.1,
      marginTop: spacing.lg,
      marginBottom: spacing.sm,
    },
    sectionLabelFirst: { marginTop: 0 },
    groupCaption: {
      fontSize: FS.label,
      fontWeight: fontWeights.semibold,
      color: colors.textSecondary,
      marginBottom: spacing.xs,
    },
    // One grouped surface per section with hairline dividers between rows,
    // instead of a separately bordered/backgrounded row per item - Magna
    // Carta §12, same `groupCard` pattern MyTeamScreen/AlertsScreen use.
    relinkError: { fontSize: FS.label, color: colors.danger, marginTop: spacing.sm, lineHeight: 18 },
    identityValue: { fontSize: FS.body, fontWeight: fontWeights.semibold, color: colors.textPrimary, flexShrink: 1, textAlign: 'right' },
    groupCard: { overflow: 'hidden' },
    signOutCard: { overflow: 'hidden', marginTop: spacing.lg, marginBottom: spacing.lg },
    // Web wraps Preferences in one glass card; the option tiles nest as glassInset.
    prefsCard: { padding: spacing.md, paddingBottom: 0 },
    referralWrap: { marginTop: spacing.lg },
    profileCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
    profileText: { flex: 1, minWidth: 0 },
    profileName: { fontSize: FS.titleSm, fontWeight: fontWeights.bold, color: colors.textPrimary },
    planBadgeText: { fontSize: FS.label, fontWeight: fontWeights.bold, color: colors.textSecondary },
    valueGroup: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 },
    expanded: { gap: spacing.sm, paddingBottom: spacing.md, paddingHorizontal: spacing.lg },
    dangerCard: {
      padding: spacing.md,
      paddingVertical: 0,
      marginTop: spacing.md,
      borderColor: colors.danger,
      backgroundColor: colors.dangerMuted,
    },
    rowDescription: { fontSize: FS.label, color: colors.textSecondary, marginTop: 2 },
    optionRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginBottom: spacing.md,
    },
    optionCard: {
      flex: 1,
      borderRadius: radii.md,
      borderWidth: StyleSheet.hairlineWidth * 1.5,
      borderColor: colors.glassBorder,
      backgroundColor: colors.glassInset,
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.sm,
    },
    optionCardActive: {
      borderColor: colors.accent,
      backgroundColor: colors.accentMuted,
    },
    optionLabel: {
      fontSize: FS.body,
      fontWeight: fontWeights.bold,
      color: colors.textPrimary,
      marginBottom: 2,
    },
    optionLabelActive: {
      color: colors.accent,
    },
    optionDescription: {
      fontSize: FS.label,
      color: colors.textSecondary,
    },
  });
}
