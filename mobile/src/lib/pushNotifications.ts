import { AppState, Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { StackActions } from '@react-navigation/routers';

import { api, type RankedPlayer } from './api';
import { navigateInOpenTab, navigationRef } from '../navigation/navigationRef';
import { resolvePushTapTarget } from './pushRouting';
import { createPushTapQueue } from './pushTapQueue';
import { announcePushTapCategory } from './pushKeepPromptStore';
import { PUSH_TOKEN_HANDOFF_ENABLED } from './pushHandoffCore';
import { openToday } from './openToday';
import type { PushPermissionState } from './pushPermissionPrompt';

/**
 * Expo's managed push service (not raw APNs/FCM handling) — idiomatic for an
 * Expo-managed app. Every step here fails soft: push is an enrichment, never
 * something that should block sign-in, sign-out, or app startup.
 */

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

let lastRegisteredToken: string | null = null;

function projectId(): string | null {
  const id =
    Constants.expoConfig?.extra?.eas?.projectId ??
    (Constants as unknown as { easConfig?: { projectId?: string } }).easConfig?.projectId;
  return typeof id === 'string' && id ? id : null;
}

async function getExpoPushToken(): Promise<string | null> {
  if (!Device.isDevice) {
    // Simulators/emulators can't receive real push notifications.
    return null;
  }
  const id = projectId();
  if (!id) {
    console.warn(
      '[push] No EAS project ID configured (app.json extra.eas.projectId). Skipping push token registration.',
    );
    return null;
  }
  try {
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId: id });
    return data;
  } catch (err) {
    console.warn('[push] Failed to fetch Expo push token', err);
    return null;
  }
}

async function ensurePermission(): Promise<boolean> {
  const existing = await Notifications.getPermissionsAsync();
  if (existing.granted) return true;
  const requested = await Notifications.requestPermissionsAsync();
  return requested.granted;
}

async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('default', {
    name: 'default',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
}

/** Device IANA timezone (e.g. America/Chicago) for server-side push quiet
 * hours; '' when the runtime can't tell (backend then assumes New York). */
function deviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    return '';
  }
}

/** Current OS notification permission without ever prompting. */
export async function getPushPermissionState(): Promise<PushPermissionState> {
  try {
    if (!Device.isDevice) return 'unsupported';
    const p = await Notifications.getPermissionsAsync();
    if (p.granted) return 'granted';
    return p.status === 'undetermined' ? 'undetermined' : 'denied';
  } catch {
    return 'unsupported';
  }
}

/**
 * Mint an Expo push token and register it with our backend. By default this
 * also requests OS permission when not yet granted (Settings "test push"
 * path and the pre-prompt's "Turn on"). Pass `{ requestPermission: false }`
 * at session start: it then only syncs if permission was already granted and
 * never prompts - the first-run ask lives in the post-league pre-prompt.
 */
export async function syncPushToken(opts: { requestPermission?: boolean } = {}): Promise<void> {
  try {
    await ensureAndroidChannel();
    const granted =
      opts.requestPermission === false
        ? (await Notifications.getPermissionsAsync()).granted
        : await ensurePermission();
    if (!granted) return;
    const token = await getExpoPushToken();
    if (!token) return;
    await api.registerPushToken(token, Platform.OS, '', deviceTimezone());
    lastRegisteredToken = token;
  } catch (err) {
    console.warn('[push] syncPushToken failed', err);
  }
}

/** The in-memory token belonged to the previous user; the next session re-registers it. */
export function forgetPushTokenForUserChange(): void {
  lastRegisteredToken = null;
}

/** Unregister this device's token - called on sign-out BEFORE the session is dropped (the call needs it), so a
 * shared/reused device never keeps delivering pushes meant for the previous account. Best effort: the caller
 * bounds it with a timeout. When this process has not registered yet (cold start, sync still pending) the
 * token is read from the OS instead, never prompting. */
export async function unregisterCurrentPushToken(): Promise<void> {
  let token = lastRegisteredToken;
  lastRegisteredToken = null;
  try {
    if (!token && PUSH_TOKEN_HANDOFF_ENABLED && (await Notifications.getPermissionsAsync()).granted) {
      token = await getExpoPushToken();
    }
    if (!token) return;
    await api.unregisterPushToken(token);
  } catch (err) {
    console.warn('[push] unregisterCurrentPushToken failed', err);
  }
}

function routeNotificationTap(data: unknown): void {
  const target = resolvePushTapTarget(data);
  if (!target) {
    // A notification with no target of its own (no league, nothing to open) lands on Today, never a silent no-op.
    void openToday(navigationRef as unknown as { navigate: (name: string, params?: object) => void });
    return;
  }
  announcePushTapCategory(data);

  if (target.screen === 'TradeHistory') {
    navigateInOpenTab('TradeHistory');
    return;
  }

  if (target.screen === 'SimLeagueAlert') {
    navigateInOpenTab(target.target, target.params);
    return;
  }

  if (target.screen === 'GmGame') {
    navigateInOpenTab('GmGame');
    return;
  }

  if (target.screen === 'Basketball') {
    navigateInOpenTab('Basketball');
    return;
  }

  if (target.screen === 'Matchup' || target.screen === 'Waivers' || target.screen === 'Trades') {
    navigateInOpenTab(target.screen, { leagueId: target.leagueId, leagueName: target.leagueName });
    return;
  }

  if (target.screen === 'NewsFeed') {
    navigateInOpenTab('News', {
      initialTab: 'nfl',
      ...(target.leagueId ? { leagueId: target.leagueId, leagueName: target.leagueName } : {}),
    });
    return;
  }

  if (target.screen === 'News') {
    navigateInOpenTab('News', {
      initialTab: target.initialTab,
      leagueId: target.leagueId,
      leagueName: target.leagueName,
      recapsTab: target.recapsTab,
      ...(target.week ? { week: target.week } : {}),
    });
    return;
  }

  if (target.screen === 'PlayerDetail') {
    // Same lean hand-built player pattern AlertsSection/DashboardScreen use
    // for their own player taps - Player Detail fetches everything else
    // itself from player_id, so a full player fetch isn't needed here.
    const player: RankedPlayer = {
      player_id: target.playerId,
      name: target.playerName || null,
      position: null,
      team: null,
      age: null,
      status: null,
      injury_status: null,
      tier: null,
      score: null,
      overall_rank: null,
      position_rank: null,
      rank_unavailable_reason: null,
      opportunity_label: null,
    };
    navigateInOpenTab('PlayerDetail', {
      player,
      leagueId: target.leagueId,
      leagueName: target.leagueName,
    });
    return;
  }

  navigationRef.dispatch(
    StackActions.popTo('Dashboard', { leagueId: target.leagueId, leagueName: target.leagueName }),
  );
}

/** Open metric: fire-and-forget, never blocks or breaks routing. */
function reportOpened(data: unknown): void {
  const id = data && typeof data === 'object' ? (data as { notification_id?: unknown }).notification_id : undefined;
  if (typeof id === 'string' && id) {
    api.reportNotificationOpened(id).catch(() => {});
  }
}

/** Taps are remembered here until the navigator is ready AND the auth/onboarding gate is open (see pushTapQueue.ts). */
export const pushTapQueue = createPushTapQueue({
  isNavigatorReady: () => navigationRef.isReady(),
  route: routeNotificationTap,
});

function notificationId(response: Notifications.NotificationResponse): string {
  return `${response.notification.request.identifier}:${response.actionIdentifier}`;
}

/**
 * Registers the tap handlers once at app startup (App.tsx) - best-effort, a routing failure should never crash
 * the app. Both entry points only ENQUEUE; RootNavigator opens the gate and flushes when it can navigate.
 */
export function registerNotificationTapHandler(): () => void {
  const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
    reportOpened(response.notification.request.content.data);
    pushTapQueue.enqueue(response.notification.request.content.data, notificationId(response));
  });
  // Cold start: the app was launched BY tapping a notification, so no
  // "response received" event may fire for it - this covers that case. Deduped by notification id.
  Notifications.getLastNotificationResponseAsync()
    .then((response) => {
      if (!response) return;
      const id = notificationId(response);
      pushTapQueue.enqueue(response.notification.request.content.data, id);
    })
    .catch(() => {});
  const appState = AppState.addEventListener('change', (state) => {
    if (state === 'background') pushTapQueue.releaseScreen();
  });
  return () => {
    subscription.remove();
    appState.remove();
  };
}
