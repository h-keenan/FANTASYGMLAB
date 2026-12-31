import { pageToRestore, rememberPlacePage, type Place, type PlaceMemory } from './headerPlace.ts';
import { landingRoute, rememberedRouteApplies, type RouteTarget } from './placeRoutes.ts';

/**
 * The app: the page you were last on in each place, kept while the app runs, so switching places returns you to it. The rules are in
 * lib/headerPlace.ts (rememberPlacePage / pageToRestore); a page is a route name and its params, stored as text.
 */
let memory: PlaceMemory = {};

/** Called on every page change with the place the route is in. */
export function rememberRoute(place: Place, name: string, params: object | undefined): void {
  let page: string;
  try {
    page = JSON.stringify({ name, params: params ?? {} }, (_key, value) => {
      if (typeof value === 'function') throw new Error('not storable');
      return value;
    });
  } catch {
    return; // params that cannot be written down (a function) cannot be restored
  }
  memory = rememberPlacePage(memory, place, page);
}

function parse(page: string): RouteTarget | null {
  try {
    const v = JSON.parse(page) as { name?: unknown; params?: unknown };
    return typeof v.name === 'string' ? { name: v.name, params: (v.params ?? {}) as Record<string, unknown> } : null;
  } catch {
    return null;
  }
}

/** Where switching to `place` goes: its remembered page when that still applies, else its home. */
export function routeForSwitch(place: Place): RouteTarget {
  const page = pageToRestore(memory, place, (p) => {
    const route = parse(p);
    return route !== null && rememberedRouteApplies(place, route);
  });
  return landingRoute(place, page ? parse(page) : null);
}

export function resetPlaceMemory(): void {
  memory = {};
}
