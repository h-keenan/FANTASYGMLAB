/**
 * Home screen widget deep links (pure; no React Native imports so node:test can run it).
 *
 * A widget tap opens fantasygmlab://widget/<target>?league=<ref>[&to=<page>]. The link never carries a league id:
 * `ref` is a short fingerprint of the id (leagueRef), so the snapshot a widget stores holds no ids at all. The app
 * resolves a link only against the signed-in user's OWN saved leagues (the ref must match one of them); anything
 * else (signed out, unknown league, removed league, older link) lands on a safe page instead of an error.
 */

export const WIDGET_LINK_PREFIX = 'fantasygmlab://widget/';

export type WidgetLinkTarget = 'open' | 'matchup' | 'move' | 'alerts' | 'add-league' | 'refresh';
export type WidgetMovePage = 'matchup' | 'waivers' | 'trade_hub';

const TARGETS: readonly WidgetLinkTarget[] = ['open', 'matchup', 'move', 'alerts', 'add-league', 'refresh'];
const MOVE_PAGES: readonly WidgetMovePage[] = ['matchup', 'waivers', 'trade_hub'];

/** FNV-1a (32 bit) of the league id, 8 hex chars. A pointer, not a secret: it only has to match a league the user owns. */
export function leagueRef(leagueId: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < leagueId.length; i += 1) {
    h ^= leagueId.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function buildWidgetLink(target: WidgetLinkTarget, opts: { leagueId?: string | null; page?: WidgetMovePage } = {}): string {
  const q: string[] = [];
  if (opts.leagueId) q.push(`league=${leagueRef(opts.leagueId)}`);
  if (opts.page) q.push(`to=${opts.page}`);
  return `${WIDGET_LINK_PREFIX}${target}${q.length ? `?${q.join('&')}` : ''}`;
}

export interface ParsedWidgetLink {
  target: WidgetLinkTarget;
  ref: string | null;
  page: WidgetMovePage | null;
}

/** Null when the URL is not a widget link. An unknown target or malformed value is treated as plain "open". */
export function parseWidgetLink(url: string | null | undefined): ParsedWidgetLink | null {
  if (!url) return null;
  const m = /^fantasygmlab:\/\/\/?widget(?:\/([^/?#]*))?\/?(?:\?([^#]*))?(?:#.*)?$/i.exec(url.trim());
  if (!m) return null;
  const rawTarget = (m[1] ?? '').toLowerCase();
  const target = (TARGETS as readonly string[]).includes(rawTarget) ? (rawTarget as WidgetLinkTarget) : 'open';
  let ref: string | null = null;
  let page: WidgetMovePage | null = null;
  for (const pair of (m[2] ?? '').split('&')) {
    const [k, v = ''] = pair.split('=');
    if (k === 'league' && /^[0-9a-f]{8}$/.test(v)) ref = v;
    if (k === 'to' && (MOVE_PAGES as readonly string[]).includes(v)) page = v as WidgetMovePage;
  }
  return { target, ref, page };
}

export interface OwnLeague {
  league_id: string;
  league_name: string;
}

export type WidgetLinkAction =
  | { type: 'navigate'; name: 'Matchup' | 'Waivers' | 'Trades' | 'Alerts'; params: { leagueId: string; leagueName: string } }
  | { type: 'home' }
  | { type: 'addLeague' }
  | { type: 'refreshOnly' }
  | { type: 'none' };

/**
 * What the app should do for a widget link. `leagues` is the signed-in user's own saved leagues, or null when they
 * could not be loaded (then nothing can be verified, so league links fall back to Home).
 */
export function resolveWidgetLink(
  link: ParsedWidgetLink,
  ctx: { signedIn: boolean; leagues: OwnLeague[] | null },
): WidgetLinkAction {
  if (!ctx.signedIn) return { type: 'none' }; // the app is already showing sign-in
  if (link.target === 'add-league') return { type: 'addLeague' };
  if (link.target === 'refresh') return { type: 'refreshOnly' };
  if (link.target === 'open') return { type: 'home' };
  const owned = (ctx.leagues ?? []).find((l) => !!link.ref && leagueRef(l.league_id) === link.ref);
  if (!owned) return { type: 'home' };
  const params = { leagueId: owned.league_id, leagueName: owned.league_name };
  if (link.target === 'alerts') return { type: 'navigate', name: 'Alerts', params };
  if (link.target === 'matchup') return { type: 'navigate', name: 'Matchup', params };
  if (link.page === 'waivers') return { type: 'navigate', name: 'Waivers', params };
  if (link.page === 'trade_hub') return { type: 'navigate', name: 'Trades', params };
  return { type: 'navigate', name: 'Matchup', params };
}
