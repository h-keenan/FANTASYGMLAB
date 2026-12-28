import { createDismissals, createLaunchCounter } from './autoPopup';
import { registerAccountCacheReset } from './accountCaches';
import { supabase } from './supabase';
import { userStorage } from './userStorage';

/** App bindings for lib/autoPopup.ts. */
export const autoPopupDismissals = createDismissals(userStorage);
export const autoPopupLaunches = createLaunchCounter(userStorage);

// A different account is counted (and asked) on its own.
registerAccountCacheReset(() => autoPopupLaunches.reset());

/** true when the account has at least one saved (connected) league; null when that could not be read. */
export async function readHasConnectedLeague(): Promise<boolean | null> {
  try {
    const { data, error } = await supabase.from('saved_leagues').select('id').limit(1);
    if (error) return null;
    return (data?.length ?? 0) > 0;
  } catch {
    return null;
  }
}
