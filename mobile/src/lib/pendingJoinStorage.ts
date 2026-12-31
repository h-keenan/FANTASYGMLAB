import AsyncStorage from '@react-native-async-storage/async-storage';

import { registerAccountCacheReset } from './accountCaches';
import { attachJoinStore, forgetPendingJoin, JOIN_INTENT_KEY } from './pendingJoin';

/**
 * AsyncStorage binding of the "I asked to join this league" ask (lib/pendingJoin.ts). The key is unscoped on purpose (it is written
 * before the account exists) and listed in accountScope.ts PURGE_UNSCOPED_KEYS, so sign-out and a change of account remove it; the
 * registered reset empties the in-memory copy at the same moments.
 */
attachJoinStore({
  get: () => AsyncStorage.getItem(JOIN_INTENT_KEY),
  set: (value) => AsyncStorage.setItem(JOIN_INTENT_KEY, value),
  remove: () => AsyncStorage.removeItem(JOIN_INTENT_KEY),
});
registerAccountCacheReset(forgetPendingJoin);
