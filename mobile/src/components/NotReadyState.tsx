import React from 'react';
import { View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';

import ConfirmInPlace from './ConfirmInPlace';
import EmptyState from './EmptyState';
import { api } from '../lib/api';
import { notReadyAction } from '../lib/notReadyPages';
import { LEAGUE_DELETED_REASON } from '../lib/notReadyMessages';
import { importedPlatformLabel } from '../lib/leaguePlatform';
import { invalidateSavedLeagues } from '../lib/useSavedLeagues';
import { forgetLeague } from '../navigation/forgetLeague';
import { spacing } from '../theme';

/**
 * The one "not ready yet" note for a league page: the page's own sentence (lib/notReadyMessages.ts) plus one working button.
 * A missing Sleeper link opens the Account page, where the username is set; a missing team in an imported league opens Home, where the league is added again; any other reason is "Check again", which re-reads.
 * A league Sleeper says no longer exists offers Remove instead (the same removal as Account, confirmed in place; nothing goes until confirmed).
 * Web twin: the not-ready EmptyState on each web league page (RemoveLeagueAction.tsx).
 */
export default function NotReadyState({ reason, message, onRetry }: { reason: string; message: string; onRetry: () => void }) {
  const navigation = useNavigation<{ navigate: (name: string) => void }>();
  const params = (useRoute().params ?? {}) as { leagueId?: string };
  const action = notReadyAction(reason, importedPlatformLabel(params.leagueId));
  if (reason === LEAGUE_DELETED_REASON && params.leagueId) {
    const leagueId = params.leagueId;
    return (
      <View style={{ gap: spacing.md }}>
        <EmptyState icon="time-outline" title="Not ready yet" subtitle={message} />
        <ConfirmInPlace
          variant="button"
          mode="sheet"
          keepLabel="Keep it"
          label="Remove this league"
          prompt="Remove this league?"
          confirmLabel="Remove"
          buttonVariant="secondary"
          errorText="Could not remove it. Try again."
          testID="remove-deleted-league"
          onConfirm={async () => {
            const result = await api.removeSavedLeague(leagueId);
            if (!result.ok) return false;
            invalidateSavedLeagues();
            void forgetLeague(leagueId);
            navigation.navigate('Home');
            return true;
          }}
        />
      </View>
    );
  }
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
