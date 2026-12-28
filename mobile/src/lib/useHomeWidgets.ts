import { useEffect, useRef, useState } from 'react';
import { AppState, Linking } from 'react-native';

import { useAuth } from '../context/AuthContext';
import { useOnboarding } from '../context/OnboardingContext';
import { navigationRef } from '../navigation/navigationRef';
import { api } from './api';
import { parseWidgetLink, resolveWidgetLink, type ParsedWidgetLink } from './homeWidgetLinks';
import { refreshHomeWidgets } from './homeWidgets';
import { homeWidgetsEnabled, homeWidgetsNative } from './homeWidgetsNative';

const ACTIVE = homeWidgetsEnabled && !!homeWidgetsNative;

/**
 * Mount once under AuthProvider and OnboardingProvider (RootNavigator). With the switch off (or no native module) this
 * registers no listeners and no timers. Otherwise: writes the widget snapshot when the app opens, comes forward and
 * goes to the background, and opens the right page for a widget tap.
 */
export function useHomeWidgets(): void {
  const { session, isGuest, loading } = useAuth();
  const { onboardingComplete } = useOnboarding();
  const signedIn = !!session;

  useEffect(() => {
    if (!ACTIVE) return;
    void refreshHomeWidgets({ signedIn, isGuest, force: true });
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshHomeWidgets({ signedIn, isGuest });
      // Going to the background is when the widgets next get looked at, so write the freshest snapshot then.
      else void refreshHomeWidgets({ signedIn, isGuest, force: true });
    });
    return () => sub.remove();
  }, [signedIn, isGuest]);

  const [pending, setPending] = useState<ParsedWidgetLink | null>(null);
  useEffect(() => {
    if (!ACTIVE) return;
    const take = (url: string | null) => {
      const link = parseWidgetLink(url);
      if (link) setPending(link);
    };
    Linking.getInitialURL().then(take).catch(() => {});
    const sub = Linking.addEventListener('url', (event) => take(event.url));
    return () => sub.remove();
  }, []);

  const handling = useRef(false);
  useEffect(() => {
    if (!ACTIVE || !pending || loading) return;
    if (session && onboardingComplete !== true) return; // wait for the app to be ready
    const link = pending;
    if (!session) {
      setPending(null); // signed out: the app is already showing sign-in; nothing to open
      return;
    }
    if (handling.current) return;
    handling.current = true;
    let cancelled = false;
    const run = async () => {
      let leagues: { league_id: string; league_name: string }[] | null = null;
      if (link.ref) {
        try {
          leagues = (await api.getPortfolioIndex()).saved_leagues ?? [];
        } catch {
          leagues = null; // cannot verify: league links fall back to the start page
        }
      }
      const action = resolveWidgetLink(link, { signedIn: true, leagues });
      for (let i = 0; i < 50 && !navigationRef.isReady() && !cancelled; i += 1) {
        await new Promise((r) => setTimeout(r, 100));
      }
      if (cancelled || !navigationRef.isReady()) return;
      if (action.type === 'navigate') navigationRef.navigate(action.name, action.params);
      else if (action.type === 'addLeague') navigationRef.navigate('Home', { openAddLeague: true });
      else if (action.type === 'home') navigationRef.navigate('Desk');
      else if (action.type === 'refreshOnly') void refreshHomeWidgets({ signedIn: true, isGuest, force: true });
    };
    void run().finally(() => {
      handling.current = false;
      if (!cancelled) setPending(null);
    });
    return () => {
      cancelled = true;
      handling.current = false;
    };
  }, [pending, loading, session, onboardingComplete, isGuest]);
}
