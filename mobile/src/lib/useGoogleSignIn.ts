import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import * as AuthSession from 'expo-auth-session';
import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';
import { discovery as googleDiscovery } from 'expo-auth-session/providers/google';

import { supabase } from './supabase';
import { env } from './env';
import { exchangeIdToken, type GuestLinkFailure } from './guestConversion';
import {
  googleAndroidRedirect,
  googleConfigured,
  googleIosRedirect,
  pickGoogleClientId,
  type GooglePlatform,
} from './googleAuthConfig';

WebBrowser.maybeCompleteAuthSession();

const ANDROID_PACKAGE = 'com.fantasygmlab.app';
const platform: GooglePlatform = Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web';
const clientIds = { ios: env.googleIosClientId, android: env.googleAndroidClientId, web: env.googleWebClientId };

function resolveRedirectUri(clientId: string): string {
  if (platform === 'ios') return googleIosRedirect(clientId) ?? AuthSession.makeRedirectUri({ scheme: 'fantasygmlab' });
  if (platform === 'android') return googleAndroidRedirect(ANDROID_PACKAGE);
  return AuthSession.makeRedirectUri({ scheme: 'fantasygmlab' });
}

/**
 * Google sign-in -> Supabase native token exchange (signInWithIdToken).
 * Authorization-code flow with PKCE against Google's own OAuth endpoint via
 * expo-auth-session (what Google requires for iOS/Android clients), then the
 * returned id_token goes to Supabase. `available` is false, and the button
 * stays hidden, until a real client id exists; see mobile/.env.example.
 * Cancel (closing the sheet) is not an error: no message, no stuck spinner,
 * and the button is immediately usable again.
 */
export function useGoogleSignIn(opts: { linkGuest?: boolean } = {}) {
  const clientId = pickGoogleClientId(platform, clientIds);
  const available = googleConfigured(platform, clientIds);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failure, setFailure] = useState<GuestLinkFailure | null>(null);
  const [nonce, setNonce] = useState<{ raw: string; hashed: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const rawNonce = Crypto.randomUUID();
    Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce)
      .then((hashedNonce) => {
        if (!cancelled) setNonce({ raw: rawNonce, hashed: hashedNonce });
      })
      .catch(() => {
        if (!cancelled) setError('Google sign-in is unavailable right now. Use email instead.');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const redirectUri = resolveRedirectUri(clientId);
  const [request, response, promptAsync] = AuthSession.useAuthRequest(
    {
      clientId: clientId || 'unset',
      scopes: ['openid', 'profile', 'email'],
      redirectUri,
      responseType: AuthSession.ResponseType.Code,
      usePKCE: true,
      extraParams: nonce ? { nonce: nonce.hashed } : {},
    },
    googleDiscovery,
  );

  useEffect(() => {
    if (!response) return;
    if (response.type === 'cancel' || response.type === 'dismiss') {
      // The person backed out: not an error, just let them try again.
      setSubmitting(false);
      return;
    }
    if (response.type === 'error') {
      setSubmitting(false);
      setError(response.error?.message ?? 'Google sign-in failed. Try again, or use email.');
      return;
    }
    if (response.type !== 'success') {
      setSubmitting(false);
      return;
    }
    const code = response.params.code;
    if (!code || !request?.codeVerifier) {
      setSubmitting(false);
      setError("Google didn't complete sign-in. Try again, or use email.");
      return;
    }
    setSubmitting(true);
    AuthSession.exchangeCodeAsync(
      { clientId, code, redirectUri, extraParams: { code_verifier: request.codeVerifier } },
      googleDiscovery,
    )
      .then((tokens) => {
        if (!tokens.idToken) throw new Error("Google didn't return an identity token.");
        return exchangeIdToken(supabase.auth, {
          provider: 'google',
          token: tokens.idToken,
          nonce: nonce?.raw,
          linkGuest: Boolean(opts.linkGuest),
        });
      })
      .then((result) => {
        setError(result.error);
        setFailure(result.failure ?? null);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Google sign-in failed. Try again, or use email.');
      })
      .finally(() => setSubmitting(false));
    // Only the response identity should re-trigger this exchange.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [response]);

  const signIn = async () => {
    if (submitting) return;
    setError(null);
    setFailure(null);
    try {
      await promptAsync();
    } catch (err) {
      setSubmitting(false);
      setError(err instanceof Error ? err.message : 'Could not open Google sign-in. Try again, or use email.');
    }
  };

  return { available, ready: Boolean(request) && Boolean(nonce), submitting, error, failure, signIn };
}
