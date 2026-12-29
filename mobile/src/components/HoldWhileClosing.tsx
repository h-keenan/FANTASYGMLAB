import React, { createContext, useCallback, useEffect, useMemo, useReducer, useRef, type ReactNode } from 'react';
import { Platform } from 'react-native';

import { DISMISS_FALLBACK_MS, DISMISS_MAX_MS } from '../lib/nativeDismissals';

/**
 * Keeps a pop-up's LAST content mounted, with its Modal hidden (`visible={false}`), after its owner drops it, and only unmounts
 * it once the Modal reports the native dismissal (`onDismiss`). React Native can only report a dismissal from a Modal that is
 * still mounted, so without this the owners that simply stop rendering their sheet (the player quick view, the Sim team,
 * player and pick sheets) give no real signal and the app has to guess with a timer (lib/nativeDismissals.ts).
 *
 * Wrap the owner's conditional render: `<HoldWhileClosing>{open ? <Sheet .../> : null}</HoldWhileClosing>`. While closing the
 * held element is the very same one (same position, same key), so its state is frozen: nothing refetches, nothing flashes empty.
 * If the owner renders content again before the close finishes (a quick reopen), the new content is shown at once.
 * `SheetModal` reads the context: closing forces its Modal hidden, and its `onDismiss` ends the hold. Android has no `onDismiss`
 * and a Modal that never presented never reports: a timer ends the hold there.
 */
export const SheetClosingContext = createContext<{ closing: boolean; dismissed: () => void } | null>(null);

export default function HoldWhileClosing({ children }: { children: ReactNode }) {
  const held = useRef<ReactNode>(null);
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const hasContent = children !== null && children !== undefined && children !== false;
  if (hasContent) held.current = children;
  const closing = !hasContent && held.current != null;
  const dismissed = useCallback(() => {
    if (held.current == null) return;
    held.current = null;
    bump();
  }, []);
  useEffect(() => {
    if (!closing) return;
    const timer = setTimeout(dismissed, Platform.OS === 'ios' ? DISMISS_MAX_MS : DISMISS_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [closing, dismissed]);
  const value = useMemo(() => ({ closing, dismissed }), [closing, dismissed]);
  return <SheetClosingContext.Provider value={value}>{hasContent ? children : closing ? held.current : null}</SheetClosingContext.Provider>;
}
