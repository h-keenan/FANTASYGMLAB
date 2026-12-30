import { useEffect, useRef, type KeyboardEvent, type RefObject } from "react";

/**
 * Keyboard and focus behavior for a full-screen overlay that is not a Sheet (the onboarding cards): focus moves into it when it
 * opens, Escape runs `onEscape`, and focus goes back to whatever opened it when it closes. The page behind is already inert.
 */
export function useFullScreenOverlay<T extends HTMLElement>(
  onEscape: () => void,
  active: boolean = true,
): { ref: RefObject<T | null>; onKeyDown: (event: KeyboardEvent<HTMLElement>) => void } {
  const ref = useRef<T | null>(null);
  const escapeRef = useRef(onEscape);
  useEffect(() => {
    escapeRef.current = onEscape;
  });
  useEffect(() => {
    if (!active) return undefined;
    const opener = document.activeElement as HTMLElement | null;
    ref.current?.focus({ preventScroll: true });
    return () => opener?.focus?.({ preventScroll: true });
  }, [active]);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.stopPropagation();
    escapeRef.current();
  };
  return { ref, onKeyDown };
}
