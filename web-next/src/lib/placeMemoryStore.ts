import { pageToRestore, rememberPlacePage, type Place, type PlaceMemory } from "@/lib/headerPlace";
import { registerAccountCacheReset } from "@/lib/accountCaches";
import { userGet, userRemove, userSet } from "@/lib/userStorage";
import { landingPath, rememberedPageApplies } from "@/lib/placeRoutes";

/**
 * Web: the page you were last on in each place, kept in the signed-in person's own storage (lib/userStorage.ts, so sign-out clears it) so
 * switching places returns you to it. The rules
 * are in lib/headerPlace.ts (rememberPlacePage / pageToRestore); this file only holds the value.
 */
const KEY = "fgl:place-memory";
let memory: PlaceMemory | null = null;
// The next account reads its own remembered pages from its own storage.
registerAccountCacheReset(() => {
  memory = null;
});

function load(): PlaceMemory {
  if (memory) return memory;
  try {
    const raw = typeof window !== "undefined" ? userGet(KEY) : null;
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    memory = parsed && typeof parsed === "object" ? (parsed as PlaceMemory) : {};
  } catch {
    memory = {};
  }
  return memory;
}

/** Called on every page change with the place you are in and the page (path and query). */
export function rememberPage(place: Place, page: string): void {
  const next = rememberPlacePage(load(), place, page);
  if (next === memory) return;
  memory = next;
  try {
    userSet(KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable: the memory lasts for this page load only */
  }
}

/** Where switching to `place` goes: its remembered page when that still applies, else its home. */
export function pathForSwitch(place: Place): string {
  return landingPath(place, pageToRestore(load(), place, (page) => rememberedPageApplies(place, page)));
}

export function resetPlaceMemory(): void {
  memory = {};
  try {
    userRemove(KEY);
  } catch {
    /* ignore */
  }
}
