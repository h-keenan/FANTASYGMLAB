import { NativeModules, Platform } from 'react-native';

import { registerAccountCacheReset } from './accountCaches';
import { parseHomeWidgetsFlag } from './homeWidgetSnapshot';

/**
 * Bridge to the home screen widgets (iOS App Group / Android app-private storage). The native module exists ONLY in
 * builds prebuilt with FANTASYDESK_HOME_WIDGETS=1 (plugins/withLiveActivities.js, plugins/withHomeWidgetsAndroid.js),
 * and the app only writes when EXPO_PUBLIC_HOME_WIDGETS_ENABLED=1 as well. Separate from the Live Activities switch.
 */
interface NativeHomeWidgets {
  write(json: string): Promise<boolean>;
  clear(): Promise<boolean>;
}

export const homeWidgetsNative: NativeHomeWidgets | undefined =
  Platform.OS === 'ios' || Platform.OS === 'android'
    ? (NativeModules.FantasyDeskHomeWidgets as NativeHomeWidgets | undefined)
    : undefined;

export const homeWidgetsEnabled = parseHomeWidgetsFlag(process.env.EXPO_PUBLIC_HOME_WIDGETS_ENABLED);

/** Bumped on every erase so a refresh that started for the previous account can never write after it. */
let generation = 0;
export const widgetGeneration = (): number => generation;

/** Erases everything the widgets hold. Safe to call anywhere: does nothing when there is no native module. */
export function clearHomeWidgetData(): void {
  generation += 1;
  if (!homeWidgetsNative) return;
  homeWidgetsNative.clear().catch(() => {});
}

// Sign-out, account switch and account deletion all run purgeAccountStorage -> resetAccountCaches.
registerAccountCacheReset(clearHomeWidgetData);
