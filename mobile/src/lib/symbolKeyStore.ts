/**
 * Which symbol the symbol key is open on (null = closed). Module-level store like footerScrollStore: any chip or letter
 * badge, in any screen or inside the player quick view's Modal, calls `open(id)`; ONE SymbolKeyHost mounted at the app
 * root shows the sheet. The key is therefore never a child of another Modal (a pop-up inside a Modal is what froze iOS).
 */
import type { BadgeKeyId } from './playerBadges.ts';

let current: BadgeKeyId | null = null;
const listeners = new Set<() => void>();

export const symbolKeyStore = {
  get: (): BadgeKeyId | null => current,
  subscribe(l: () => void): () => void {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  open(id: BadgeKeyId): void {
    current = id;
    listeners.forEach((l) => l());
  },
  close(): void {
    if (current === null) return;
    current = null;
    listeners.forEach((l) => l());
  },
};
