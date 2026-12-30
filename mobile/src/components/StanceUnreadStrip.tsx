import React from 'react';

import RefreshFailedStrip from './RefreshFailedStrip';
import { useGmStance } from '../context/GmStanceContext';

/**
 * Shown by a screen that grades by the person's team direction (Trade Analyzer, Trade Finder) when that direction could not
 * be read: the default is being used, which is not their choice, so say so and offer the one Retry. Renders nothing otherwise.
 */
export default function StanceUnreadStrip({ leagueId }: { leagueId: string }) {
  const { loadFailed, retry } = useGmStance(leagueId);
  if (!loadFailed) return null;
  return (
    <RefreshFailedStrip
      onRetry={retry}
      text="Couldn't read your team direction, so this uses a default."
      testID="stance-unread-strip"
    />
  );
}
