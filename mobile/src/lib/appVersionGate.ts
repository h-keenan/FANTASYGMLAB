/**
 * Minimum-supported-build gate. The server (`GET /v1/app-config`,
 * modules/app_version_policy.py) says the lowest build number (iOS build / Android version code) allowed per
 * platform; below it the app shows a blocking "Update required" screen.
 * FAIL OPEN: any network/parse problem, or no floor configured, lets the app run.
 */

export interface AppConfigResponse {
  /** Lowest allowed build number per platform (server env MIN_BUILD_IOS / MIN_BUILD_ANDROID). Empty or missing = no floor. */
  min_build?: { ios?: string | number; android?: string | number };
  store_urls?: { ios?: string; android?: string };
}

/**
 * Where "Update now" goes when the server sends no store link: the app's own listings (public ids, read from the store records).
 * A server-sent link always wins.
 */
export const FALLBACK_STORE_URLS: Record<'ios' | 'android', string> = {
  ios: 'https://apps.apple.com/app/id6812231762',
  android: 'https://play.google.com/store/apps/details?id=com.fantasygmlab.app',
};

export interface GateDecision {
  updateRequired: boolean;
  storeUrl: string;
}

/**
 * A build number (iOS build / Android version code) as a whole number, or null for anything else (empty, text, zero, negative,
 * decimals, absurdly long). Null on either side means "cannot compare", which never blocks.
 */
export function parseBuildNumber(raw: unknown): number | null {
  const text = String(raw ?? '').trim();
  if (!/^\d{1,9}$/.test(text)) return null;
  const n = Number(text);
  return n > 0 ? n : null;
}

/** This install's build number: the native one when the platform reports it, else the number the build was configured with. */
export function currentBuildNumber(input: { platform: string; nativeBuild?: unknown; iosBuildNumber?: unknown; androidVersionCode?: unknown }): number | null {
  const configured = input.platform === 'ios' ? input.iosBuildNumber : input.platform === 'android' ? input.androidVersionCode : null;
  return parseBuildNumber(input.nativeBuild) ?? parseBuildNumber(configured);
}

/**
 * Blocks only when the server sent a usable minimum build for this platform AND this build is lower. The marketing version
 * (1.0.0) is not compared: it stays the same across many builds, so a floor on it would block every one of them. The old
 * `min_app_version` field is still sent for installed old builds and is ignored here.
 */
export function decideGate(
  config: AppConfigResponse | null | undefined,
  platform: 'ios' | 'android' | string,
  currentBuild: number | string | null | undefined,
): GateDecision {
  const key = platform === 'ios' ? 'ios' : platform === 'android' ? 'android' : null;
  if (!key || !config) return { updateRequired: false, storeUrl: '' };
  const min = parseBuildNumber(config.min_build?.[key]);
  const current = parseBuildNumber(currentBuild);
  const storeUrl = config.store_urls?.[key] || FALLBACK_STORE_URLS[key];
  return { updateRequired: min !== null && current !== null && current < min, storeUrl };
}

export async function fetchGate(opts: {
  apiBaseUrl: string;
  platform: string;
  /** This install's build number (currentBuildNumber). */
  currentBuild: number | null;
  fetchFn?: (url: string, init: { signal: AbortSignal }) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;
  timeoutMs?: number;
}): Promise<GateDecision> {
  const open: GateDecision = { updateRequired: false, storeUrl: '' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 5000);
  try {
    const doFetch = opts.fetchFn ?? ((url, init) => fetch(url, init));
    const res = await doFetch(`${opts.apiBaseUrl.replace(/\/+$/, '')}/v1/app-config`, { signal: controller.signal });
    if (!res.ok) return open;
    return decideGate((await res.json()) as AppConfigResponse, opts.platform, opts.currentBuild);
  } catch {
    return open;
  } finally {
    clearTimeout(timer);
  }
}
