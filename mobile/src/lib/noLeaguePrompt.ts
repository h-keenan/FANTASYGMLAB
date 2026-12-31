import { useCallback } from 'react';
import { useNavigation } from '@react-navigation/native';

import { useDialog } from '../components/DialogHost';

/**
 * The one answer when a page that needs a league is opened by someone with none: say why, and lead to Add league (never a dead end
 * and never "open a league from Home" to a person who has no league to open). Callers first try the league being viewed, the one
 * last used, then the first saved one; only when none exists do they come here.
 */
export const NO_LEAGUE_COPY = {
  title: 'Connect a league first',
  message: (what: string) => `${what} is built from your own league, and you haven't connected one yet. Add one now; it takes about a minute.`,
  add: 'Add a league',
  later: 'Not now',
  /** Every league on the account is from another site and this page cannot be built from one: say so, never "you have no league". */
  titleOtherSitesOnly: 'Needs a Sleeper league',
  messageOtherSitesOnly: (what: string) => `${what} is not available for the leagues you have connected from other sites yet. Add a Sleeper league to use it.`,
} as const;

export function useNoLeaguePrompt(): (what: string, otherSitesOnly?: boolean) => void {
  const dialog = useDialog();
  const navigation = useNavigation<{ navigate: (name: 'Home', params: { openAddLeague: true }) => void }>();
  return useCallback(
    (what: string, otherSitesOnly = false) =>
      dialog.confirm({
        title: otherSitesOnly ? NO_LEAGUE_COPY.titleOtherSitesOnly : NO_LEAGUE_COPY.title,
        message: otherSitesOnly ? NO_LEAGUE_COPY.messageOtherSitesOnly(what) : NO_LEAGUE_COPY.message(what),
        actions: [
          { text: NO_LEAGUE_COPY.add, onPress: () => navigation.navigate('Home', { openAddLeague: true }) },
          { text: NO_LEAGUE_COPY.later, style: 'cancel' },
        ],
      }),
    [dialog, navigation],
  );
}
