/**
 * Pure Google sign-in configuration (no React / native imports, unit tested).
 *
 * Google's native (iOS / Android) OAuth clients do NOT accept a custom app
 * scheme like `fantasygmlab://` and do NOT support the implicit id_token
 * response. They require the authorization-code flow with PKCE and a redirect
 * built from the client: the reversed client id on iOS
 * (`com.googleusercontent.apps.<id>:/oauthredirect`), the package name on
 * Android (`<package>:/oauthredirect`). Only a "Web application" client takes
 * the generic redirect.
 */
export type GooglePlatform = 'ios' | 'android' | 'web';

const SUFFIX = '.apps.googleusercontent.com';

export function pickGoogleClientId(
  platform: GooglePlatform,
  ids: { ios?: string; android?: string; web?: string },
): string {
  const own = platform === 'ios' ? ids.ios : platform === 'android' ? ids.android : ids.web;
  return (own || ids.web || '').trim();
}

/** iOS reversed-client-id redirect, or null when the id is not a Google client id. */
export function googleIosRedirect(clientId: string): string | null {
  if (!clientId.endsWith(SUFFIX)) return null;
  const prefix = clientId.slice(0, -SUFFIX.length);
  return prefix ? `com.googleusercontent.apps.${prefix}:/oauthredirect` : null;
}

/** The URL scheme the app must register for `googleIosRedirect` (Info.plist CFBundleURLSchemes). */
export function googleIosUrlScheme(clientId: string): string | null {
  const redirect = googleIosRedirect(clientId);
  return redirect ? redirect.split(':')[0] : null;
}

export function googleAndroidRedirect(packageName: string): string {
  return `${packageName}:/oauthredirect`;
}

/** True when a Google sign-in attempt can be made on this platform without a dead tap. */
export function googleConfigured(platform: GooglePlatform, ids: { ios?: string; android?: string; web?: string }): boolean {
  const id = pickGoogleClientId(platform, ids);
  if (!id) return false;
  if (platform === 'ios') return googleIosRedirect(id) !== null;
  return true;
}
