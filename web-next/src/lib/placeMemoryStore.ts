import { pageToRestore, rememberPlacePage, type Place, type PlaceMemory } from "@/lib/headerPlace";
import { landingPath, rememberedPageApplies } from "@/lib/placeRoutes";

/**
 * Web: the page you were last on in each place, kept for this browser tab (sessionStorage) so switching places returns you to it. The rules
 * are in lib/headerPlace.ts (rememberPlacePage / pageToRestore); this file only holds the value.
 */
const KEY = "fgl:place-memory";
let memory: PlaceMemory | null = null;

function load(): PlaceMemory {
  if (memory) return memory;
  try {
    const raw = typeof window !== "undefined" ? window.sessionStorage.getItem(KEY) : null;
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
    window.sessionStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private mode: the memory lasts for this page load only */
  }
}

/** Where switching to `place` goes: its remembered page when that still applies, else its home. */
export function pathForSwitch(place: Place): string {
  return landingPath(place, pageToRestore(load(), place, (page) => rememberedPageApplies(place, page)));
}

export function resetPlaceMemory(): void {
  memory = {};
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
