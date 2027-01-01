import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, Platform } from 'react-native';

import { createAnalytics, resolveAnalyticsEnabled, type AnalyticsEvent } from './analyticsCore';
import { env } from './env';
import { supabase } from './supabase';

/**
 * Mobile product analytics -> the existing `POST /v1/e` (neutral alias of /v1/analytics/event)
 * ingest (same pipeline and taxonomy as web-next/src/lib/analytics.ts).
 *
 * KILL SWITCH: production builds default ON (2026-11 funnel gap: iOS sent 0 events); development stays OFF. Set
 * EXPO_PUBLIC_ANALYTICS_ENABLED=0 at build time to turn it off (see docs/analytics-coverage-2026-10.md).
 * It is declared in the App Privacy answers and the privacy manifest as linked Product Interaction (Analytics) plus the
 * User ID and Device ID identifiers (docs/app-store-privacy-labels.md); change those together with this default.
 */

const REQUEST_TIMEOUT_MS = 8000;
const FLUSH_INTERVAL_MS = 30_000;

async function send(event: AnalyticsEvent): Promise<void> {
  let accessToken: string | undefined;
  try {
    const { data } = await supabase.auth.getSession();
    accessToken = data.session?.access_token;
  } catch {
    accessToken = undefined;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${env.apiBaseUrl}/v1/e`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify({ event: event.event, props: event.props, anon_id: event.anon_id }),
      signal: controller.signal,
    });
    // 5xx / 429 / transport errors keep the event queued; other 4xx would
    // never succeed. (429 used to be dropped as a "success".)
    if (response.status >= 500 || response.status === 429) throw new Error('server');
  } finally {
    clearTimeout(timer);
  }
}

const analytics = createAnalytics({
  enabled: () => resolveAnalyticsEnabled(process.env.EXPO_PUBLIC_ANALYTICS_ENABLED, __DEV__),
  send,
  storage: AsyncStorage,
  platform: Platform.OS,
});

export const trackEvent = analytics.track;
export const trackUse = analytics.trackUse;
export const trackScreen = analytics.trackScreen;

export type ImportProvider = 'sleeper' | 'espn' | 'yahoo' | 'mfl' | 'fleaflicker';

/** Same league_import_* funnel events and props as web (lib/importAnalytics.ts): fixed tokens only, never a username or id. */
export function trackImport(
  kind: 'started' | 'completed' | 'failed',
  provider: string,
  options?: { reason?: string; leagueId?: string },
): void {
  const clean = String(provider || '').toLowerCase();
  const reason = String(options?.reason ?? '').trim().toLowerCase();
  analytics.track(`league_import_${kind}`, {
    provider: ['sleeper', 'espn', 'yahoo', 'mfl', 'fleaflicker'].includes(clean) ? clean : 'sleeper',
    ...(kind === 'failed' ? { reason: /^[a-z0-9_]{1,40}$/.test(reason) ? reason : reason ? 'other' : 'unavailable' } : {}),
    ...(options?.leagueId ? { league_id: options.leagueId } : {}),
  });
}
export const flushAnalytics = analytics.flush;
/** Account deletion: forget the device id and drop queued events. */
export const resetAnalyticsIdentity = analytics.reset;
export const analyticsEnabled = analytics.isEnabled;

let started = false;

/** Call once at app start: app-open event, periodic flush, flush on background. */
export function startAnalytics(): () => void {
  if (started || !analytics.isEnabled()) return () => {};
  started = true;
  analytics.track('session_started', { source_surface: 'app_open' });
  const timer = setInterval(() => void analytics.flush(), FLUSH_INTERVAL_MS);
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'background' || state === 'inactive') void analytics.flush();
    if (state === 'active') analytics.track('session_started', { source_surface: 'app_foreground' });
  });
  void analytics.flush();
  return () => {
    clearInterval(timer);
    sub.remove();
    started = false;
  };
}
