import React, { useEffect, useState } from 'react';
import { Linking, Platform } from 'react-native';
import Constants from 'expo-constants';

import { currentBuildNumber, fetchGate, type GateDecision } from '../lib/appVersionGate';
import { env } from '../lib/env';
import StandaloneNoticeScreen from './StandaloneNoticeScreen';

/**
 * Checks the server-provided minimum build number once on launch. Renders the
 * app immediately (fail open) and swaps to a blocking "Update required"
 * screen only if the server says this build is below the floor (the build number, not the 1.0.0 version).
 */
export default function UpdateRequiredGate({ children }: { children: React.ReactNode }) {
  const [gate, setGate] = useState<GateDecision>({ updateRequired: false, storeUrl: '' });

  useEffect(() => {
    let cancelled = false;
    void fetchGate({
      apiBaseUrl: env.apiBaseUrl,
      platform: Platform.OS,
      currentBuild: currentBuildNumber({
        platform: Platform.OS,
        nativeBuild: Constants.nativeBuildVersion,
        iosBuildNumber: Constants.expoConfig?.ios?.buildNumber,
        androidVersionCode: Constants.expoConfig?.android?.versionCode,
      }),
    }).then((decision) => {
      if (!cancelled) setGate(decision);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (gate.updateRequired) {
    return (
      <StandaloneNoticeScreen
        title="Update required"
        body={
          gate.storeUrl
            ? 'This version of FantasyDesk is no longer supported. Update to the latest version to keep using the app.'
            : 'This version of FantasyDesk is no longer supported. Open the App Store, search for FantasyDesk and update it to keep using the app.'
        }
        // Never a button that cannot act: with no store link there is only the instruction above.
        actionLabel={gate.storeUrl ? 'Update now' : undefined}
        onAction={gate.storeUrl ? () => void Linking.openURL(gate.storeUrl).catch(() => undefined) : undefined}
      />
    );
  }
  return <>{children}</>;
}
