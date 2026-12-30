// Where a toast is drawn (pure: no React; the tests share it). A native Modal covers everything under it, so a toast drawn in the
// app root (NoticeProvider, UndoToast) is invisible while a pop-up is open. Same rule as the Sim banners (lib/simBannerHost.ts): while
// a pop-up is shown, the ToastSlot hands its content to this portal and the topmost pop-up draws it inside its own Modal; with none
// shown the slot draws in place, exactly as before.

export type ToastEntry = {
  id: string;
  /** What to draw (a React node on the app side; opaque here). */
  node: unknown;
};

export interface ToastPortal {
  /** Add an entry, or refresh its node when the id is already there (keeps its place). */
  set(entry: ToastEntry): void;
  remove(id: string): void;
  entries(): readonly ToastEntry[];
  subscribe(listener: () => void): () => void;
  version(): number;
}

export function createToastPortal(): ToastPortal {
  let list: ToastEntry[] = [];
  let version = 0;
  const listeners = new Set<() => void>();
  const emit = () => {
    version += 1;
    listeners.forEach((l) => l());
  };
  return {
    set(entry) {
      const at = list.findIndex((e) => e.id === entry.id);
      if (at >= 0) {
        if (list[at].node === entry.node) return;
        list = list.map((e, i) => (i === at ? entry : e));
      } else {
        list = [...list, entry];
      }
      emit();
    },
    remove(id) {
      if (!list.some((e) => e.id === id)) return;
      list = list.filter((e) => e.id !== id);
      emit();
    },
    entries: () => list,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    version: () => version,
  };
}

export const toastPortal = createToastPortal();

/** A toast slot draws in place only when no pop-up is shown; otherwise the topmost pop-up draws it (see above). */
export function toastDrawnInPlace(topPopup: string | null): boolean {
  return topPopup === null;
}
