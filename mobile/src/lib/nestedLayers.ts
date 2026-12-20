// Layers for a pop-up opened from INSIDE another pop-up's Modal (pure: no React, no timers; the tests share it).
//
// React Native cannot present a Modal inside a Modal reliably. The overlay stack used to hide the parent Modal when
// the nested one opened, a hidden Modal unmounts its children (including the nested pop-up, whose entry then left the
// stack and un-hid the parent, which remounted it...): a loop that ended in a dead touch layer. The fix, once, in the
// shared SheetModal: a pop-up that finds itself inside a SheetModal does not create a second native Modal. It hands
// its content to its host, which draws it as a layer inside the SAME Modal, above the parent's content. The parent
// stays mounted and visible, so nothing unmounts and there is nothing to loop.

export type NestedLayer = {
  id: string;
  /** What to draw (a React node on the app side; opaque here). */
  node: unknown;
  /** Close this layer (the owner flips its own `open` state). */
  close: () => void;
};

export type NestedLayerHost = {
  /** Add a layer, or refresh its node/close when the id is already there (keeps its place). */
  set(layer: NestedLayer): void;
  remove(id: string): void;
  layers(): readonly NestedLayer[];
  /**
   * The back gesture / Android back for the host's Modal: closes the newest layer first; only when there is none
   * does it close the host itself. Returns which one it was.
   */
  back(closeHost: () => void): "layer" | "host";
  /** The host closed: every layer goes with it (their owners are unmounting too). */
  clear(): void;
  subscribe(listener: () => void): () => void;
  version(): number;
};

export function createNestedLayerHost(): NestedLayerHost {
  let list: NestedLayer[] = [];
  let version = 0;
  const listeners = new Set<() => void>();
  const emit = () => {
    version += 1;
    listeners.forEach((l) => l());
  };
  return {
    set(layer) {
      const at = list.findIndex((l) => l.id === layer.id);
      if (at >= 0) {
        const prev = list[at];
        if (prev.node === layer.node && prev.close === layer.close) return;
        list = list.map((l, i) => (i === at ? layer : l));
      } else {
        list = [...list, layer];
      }
      emit();
    },
    remove(id) {
      if (!list.some((l) => l.id === id)) return;
      list = list.filter((l) => l.id !== id);
      emit();
    },
    layers: () => list,
    back(closeHost) {
      const top = list.length ? list[list.length - 1] : null;
      if (top) {
        top.close();
        return "layer";
      }
      closeHost();
      return "host";
    },
    clear() {
      if (!list.length) return;
      list = [];
      emit();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    version: () => version,
  };
}
