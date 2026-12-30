import React, { useCallback, useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts } from '@expo-google-fonts/inter/useFonts';
// Per-weight entry points: the package's barrel (`@expo-google-fonts/inter`) require()s all 18 weights and italics, and Metro
// bundles every one of them (about 6 MB of .ttf) even though only these five are used.
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
import { Inter_800ExtraBold } from '@expo-google-fonts/inter/800ExtraBold';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';

import { AuthProvider } from './src/context/AuthContext';
import OfflineBanner from './src/components/OfflineBanner';
import ServerUnreachableScreen from './src/components/ServerUnreachableScreen';
import { BannerSlotContext } from './src/components/bannerSlot';
import { SimBannerLayer } from './src/components/SimMoments';
import { NoticeProvider } from './src/components/NoticeToast';
import { DialogProvider } from './src/components/DialogHost';
import { useLiveActivitySync } from './src/lib/useLiveActivitySync';
import { CollegeInterestProvider } from './src/context/CollegeInterestContext';
import { DensityProvider } from './src/context/DensityContext';
import { ExperienceLevelProvider } from './src/context/ExperienceLevelContext';
import { GmStanceProvider, GmStanceSaveNotice } from './src/context/GmStanceContext';
import { OnboardingProvider } from './src/context/OnboardingContext';
import { ValuationLensProvider } from './src/context/ValuationLensContext';
import { ShowcaseModeProvider } from './src/context/ShowcaseModeContext';
import { ThemeModeProvider, useThemeMode } from './src/context/ThemeModeContext';
import RootNavigator from './src/navigation/RootNavigator';
import AppErrorBoundary from './src/components/AppErrorBoundary';
import UpdateRequiredGate from './src/components/UpdateRequiredGate';
import { initErrorReporter } from './src/lib/errorReporter';
import { scheduleRevenueCatConfigure } from './src/lib/revenuecat';
import { initAds } from './src/lib/ads';
import { startAnalytics } from './src/lib/analytics';
import { startReferralCapture } from './src/lib/referralCapture';
import { registerNotificationTapHandler } from './src/lib/pushNotifications';
import {
  asyncStoragePersister,
  PERSIST_MAX_AGE_MS,
  PERSISTED_QUERY_CACHE_VERSION,
  persistDehydrateOptions,
  queryClient,
} from './src/lib/queryClient';

// Holds the native splash up past its default auto-hide — AppText (every
// screen's Text) needs these weight files registered with the native font
// manager before first paint, or the very first frame renders in the OS
// fallback font and visibly reflows into Inter a moment later.
void SplashScreen.preventAutoHideAsync();

// Crash/error reporting (Sentry only when EXPO_PUBLIC_SENTRY_DSN is set).
// Module scope so errors thrown during first render are already captured.
initErrorReporter();

/** Root: error boundary outermost (so a crashing provider still shows the
 * recovery screen), version gate inside it (blocks before any app UI). */
export default function App() {
  return (
    <AppErrorBoundary>
      <UpdateRequiredGate>
        <AppContent />
      </UpdateRequiredGate>
    </AppErrorBoundary>
  );
}

function AppContent() {
  // A font that fails to load must not keep the splash up forever: the app goes on with the system font (an unregistered family falls back to it).
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_800ExtraBold,
  });

  const fontsSettled = fontsLoaded || fontError != null;
  const onLayoutRootView = useCallback(async () => {
    if (fontsSettled) {
      await SplashScreen.hideAsync();
    }
  }, [fontsSettled]);

  useEffect(() => {
    scheduleRevenueCatConfigure(); // after the first frame; readers in lib/revenuecat wait for it
    void initAds();
    // Production builds default ON; EXPO_PUBLIC_ANALYTICS_ENABLED=0 is the kill switch (lib/analyticsCore.ts).
    const stopAnalytics = startAnalytics();
    const stopNotificationTap = registerNotificationTapHandler();
    const stopReferralCapture = startReferralCapture();
    return () => {
      stopReferralCapture();
      stopAnalytics();
      stopNotificationTap();
    };
  }, []);

  if (!fontsSettled) {
    return null;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }} onLayout={onLayoutRootView}>
      {/* Wraps everything else so any screen can adopt `useQuery` for the
          shared "show cached data instantly, refresh in background"
          behavior — see src/lib/queryClient.ts. The persister restores
          last session's cache from AsyncStorage before screens mount,
          which is what lets a cold app start paint from cache too, not
          just in-memory nav between screens. */}
      <PersistQueryClientProvider
        client={queryClient}
        persistOptions={{
          persister: asyncStoragePersister,
          maxAge: PERSIST_MAX_AGE_MS,
          // Cache/schema version — see queryClient.ts's doc comment for
          // exactly when this must be bumped. Changing it discards any
          // previously-persisted cache that doesn't carry the same value
          // instead of trying to read data shaped for an older app version.
          buster: PERSISTED_QUERY_CACHE_VERSION,
          // Only the Today-critical queries are written to the blob that
          // every Dashboard query waits on at launch (lib/persistFilter.ts).
          dehydrateOptions: persistDehydrateOptions,
        }}
      >
        <SafeAreaProvider>
          <ThemeModeProvider>
            <DensityProvider>
            <ExperienceLevelProvider>
              <GmStanceProvider>
                <ValuationLensProvider>
                  {/* Outside AuthProvider so the masking flag is armed from
                      storage before the first authorized request goes out. */}
                  <ShowcaseModeProvider>
                    <AuthProvider>
                      <OnboardingProvider>
                        <CollegeInterestProvider>
                          <LiveActivitySync />
                          <BannerSlotContext.Provider value={SimBannerLayer}>
                          <DialogProvider>
                          <NoticeProvider>
                            <OfflineBanner>
                              <RootNavigator />
                            </OfflineBanner>
                            <ServerUnreachableScreen />
                            <GmStanceSaveNotice />
                            <SimBannerLayer who="root" />
                          </NoticeProvider>
                          </DialogProvider>
                          </BannerSlotContext.Provider>
                        </CollegeInterestProvider>
                      </OnboardingProvider>
                    </AuthProvider>
                  </ShowcaseModeProvider>
                </ValuationLensProvider>
              </GmStanceProvider>
            </ExperienceLevelProvider>
            </DensityProvider>
            <ThemedStatusBar />
          </ThemeModeProvider>
        </SafeAreaProvider>
      </PersistQueryClientProvider>
    </GestureHandlerRootView>
  );
}

/** Light-mode needs dark status bar icons on its icy-white background —
 * the old hardcoded `style="light"` only ever made sense for the
 * dark-only theme this app had before today. */
function ThemedStatusBar() {
  const { isDark } = useThemeMode();
  return <StatusBar style={isDark ? 'light' : 'dark'} />;
}

/** Renders nothing; drives the (flag-gated, iOS-only) Live Activity + widget refresh. */
function LiveActivitySync() {
  useLiveActivitySync();
  return null;
}
