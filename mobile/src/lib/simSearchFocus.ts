/**
 * "Search players" in a Sim game opens the Players tab and puts the cursor in its search box. The tab may not be mounted yet
 * (the request comes first), so the request is remembered until the box takes it; a box that is already on screen hears it live.
 */
type Listener = () => void;

let pending = false;
const listeners = new Set<Listener>();

export function requestSimPlayerSearchFocus(): void {
  if (listeners.size === 0) {
    pending = true;
    return;
  }
  listeners.forEach((l) => l());
}

/** The search box asks on mount: true once, then false until the next request. */
export function takeSimPlayerSearchFocus(): boolean {
  const was = pending;
  pending = false;
  return was;
}

export function subscribeSimPlayerSearchFocus(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
