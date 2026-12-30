import { useCallback } from 'react';
import { Linking } from 'react-native';

import { useNotice } from './NoticeToast';
import { openExternalWith } from '../lib/externalLink';

/** `open(url)`: leaves the app for a link; if the phone cannot open it, shows a notice instead of doing nothing. */
export function useOpenExternal(): (url: string) => void {
  const notify = useNotice();
  return useCallback(
    (url: string) => {
      void openExternalWith((u) => Linking.openURL(u), url, (message) => notify(message, 'error'));
    },
    [notify],
  );
}
