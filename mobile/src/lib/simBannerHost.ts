/**
 * Where the Sim's pinned banners (the draft-pick banner and the notice banner) are drawn. A native Modal covers everything
 * under it, so a banner drawn only at the app root is invisible while a sheet or story is open. The rule: the banner layer
 * is drawn in exactly ONE place, the topmost shown pop-up (the last one registered), or at the app root when none is shown.
 * Pure: the pop-ups and the root ask the registry, nothing here knows React.
 */
export interface BannerHostRegistry {
  /** A top-level pop-up is on screen (idempotent per id; registering again moves it to the top). */
  register(id: string): void;
  unregister(id: string): void;
  /** The pop-up that draws the banner, or null when the app root does. */
  top(): string | null;
  subscribe(listener: () => void): () => void;
  version(): number;
}

export function createBannerHostRegistry(): BannerHostRegistry {
  let ids: string[] = [];
  let version = 0;
  const listeners = new Set<() => void>();
  const emit = () => {
    version += 1;
    listeners.forEach((l) => l());
  };
  return {
    register(id) {
      if (ids[ids.length - 1] === id) return;
      ids = [...ids.filter((x) => x !== id), id];
      emit();
    },
    unregister(id) {
      if (!ids.includes(id)) return;
      ids = ids.filter((x) => x !== id);
      emit();
    },
    top: () => (ids.length ? ids[ids.length - 1] : null),
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    version: () => version,
  };
}

export const bannerHosts = createBannerHostRegistry();

/** Which surface draws the banner layer: the root when nothing is shown, else only the pop-up that is the top. */
export function bannerDrawnBy(top: string | null, who: 'root' | string): boolean {
  return who === 'root' ? top === null : top === who;
}

/**
 * Distance from the top of the surface that draws the banner: below the status bar / notch (the safe-area inset, less however far
 * the surface itself already starts below the screen's top), and below the pick banner's measured height when one is up.
 */
export function bannerTopOffset(input: { insetTop: number; surfaceTop: number; gap: number; pickHeight: number | null }): number {
  const safe = Math.max(0, input.insetTop - Math.max(0, input.surfaceTop));
  return safe + input.gap + (input.pickHeight != null && input.pickHeight > 0 ? input.pickHeight + input.gap : 0);
}
