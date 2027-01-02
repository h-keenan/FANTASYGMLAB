// When this page was last in the background. A phone pauses a page the moment you leave it, and its requests die with it.

let hiddenAt = Number.NEGATIVE_INFINITY;

if (typeof document !== "undefined") {
  const note = () => {
    hiddenAt = Date.now(); // leaving and coming back both count: the page was away up to this moment
  };
  document.addEventListener("visibilitychange", note);
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) note();
  });
}

/** Was the page in the background at any point since `since` (a Date.now() time)? */
export function wasHiddenSince(since: number): boolean {
  return hiddenAt >= since;
}
