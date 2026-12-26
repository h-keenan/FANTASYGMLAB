/**
 * Hand-off from the push tap handler (pushNotifications.ts) to the "Keep getting these alerts?" prompt
 * (components/PushKeepPrompt.tsx, mounted once at the root). Pure pub/sub, no react-native imports.
 */

type Listener = (category: string) => void;

const listeners = new Set<Listener>();

/** A tapped push was routed; `category` is the payload's alert type. Ignored when it is not a string. */
export function announcePushTapCategory(data: unknown): void {
  const category = data && typeof data === 'object' ? (data as { category?: unknown }).category : undefined;
  if (typeof category !== 'string' || !category) return;
  listeners.forEach((listener) => listener(category));
}

export function subscribePushTapCategory(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
