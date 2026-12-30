import React, { createContext, useContext } from 'react';
import { SafeAreaInsetsContext, type EdgeInsets } from 'react-native-safe-area-context';

/**
 * The device's real safe-area insets, published by OfflineBanner (which hands everything below it a top inset of 0 while its bar
 * owns the status bar). A Modal is drawn over the whole window, status bar included, so its content needs the real insets back.
 */
export const RealInsetsContext = createContext<EdgeInsets | null>(null);

/** Wrap a Modal's content (SheetModal, DialogHost, any full-screen Modal) so its screen-level code reads the real insets. */
export function ModalSafeArea({ children }: { children: React.ReactNode }) {
  const real = useContext(RealInsetsContext);
  if (!real) return <>{children}</>;
  return <SafeAreaInsetsContext.Provider value={real}>{children}</SafeAreaInsetsContext.Provider>;
}
