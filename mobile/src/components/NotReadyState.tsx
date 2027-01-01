import React from 'react';
import { useNavigation, useRoute } from '@react-navigation/native';

import EmptyState from './EmptyState';
import { notReadyAction } from '../lib/notReadyPages';
import { importedPlatformLabel } from '../lib/leaguePlatform';

/**
 * The one "not ready yet" note for a league page: the page's own sentence (lib/notReadyMessages.ts) plus one working button.
 * A missing Sleeper link opens the Account page, where the username is set; a missing team in an imported league opens Home, where the league is added again; any other reason is "Check again", which re-reads.
 * Web twin: the not-ready EmptyState on each web league page.
 */
export default function NotReadyState({ reason, message, onRetry }: { reason: string; message: string; onRetry: () => void }) {
  const navigation = useNavigation<{ navigate: (name: string) => void }>();
  const params = (useRoute().params ?? {}) as { leagueId?: string };
  const action = notReadyAction(reason, importedPlatformLabel(params.leagueId));
  return (
    <EmptyState
      icon="time-outline"
      title="Not ready yet"
      subtitle={message}
      actionLabel={action.label}
      onPressAction={action.kind === 'account' ? () => navigation.navigate('More') : action.kind === 'home' ? () => navigation.navigate('Home') : onRetry}
    />
  );
}
