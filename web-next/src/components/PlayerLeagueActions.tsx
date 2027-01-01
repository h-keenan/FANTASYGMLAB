"use client";

import { watchlistFullText } from "@/lib/watchlistFull";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";

import { Button, ButtonLink } from "@/components/ui/kit";
import { Icon } from "@/components/ui/Icon";
import { Menu, type MenuItem } from "@/components/ui/Menu";
import { api } from "@/lib/api";
import { leagueActionLayout, type LeagueActionKey } from "@/lib/playerHeroView";
import { trackFeatureUse } from "@/lib/analytics";
import { gamePlanTileHref } from "@/lib/gamePlanPresentation";
import { canBuildOffer, offerBuilderHref } from "@/lib/tradeOffer";
import { leaguePageAvailable } from "@/lib/leaguePlatform";
import {
  playerLeagueStatus,
  playerLeagueStatusLabel,
  rosterOwnershipFrom,
  tradeShortcutsFor,
  type RosterOwnership,
} from "@/lib/tradeShortcuts";

/**
 * The contextual trade actions on Player Quick View and the Player Profile
 * page (tap-depth audit 2026-10, proposals 1, 2 and 7):
 *
 * - "Add to Trade" (every player): Trade Analyzer with this player
 *   pre-filled on the right side, the owning team selected, and the empty
 *   side focused. Same ?playerId= deep link the Players list already uses.
 * - "Build an offer" (players on ANOTHER team's roster, never mine, never a
 *   free agent): the engine builds 2-3 packages to get him (Trade Offer page,
 *   Pro like Trade Finder). One primary button, shown first.
 * - "Find trades" (players on my roster): Trade Finder with this player
 *   selected and the search already run. Trade Finder's own Premium gate
 *   applies, exactly as for a manual search.
 * - "Add to Watchlist" (players not on my roster): the same watch toggle
 *   as mobile's Player Detail (☆ Add / ★ Watching), on the existing GM
 *   Targets endpoints, with the same "Watchlist is full" message.
 *
 * Ownership comes from GET .../my-roster plus .../rosters (the same pair
 * mobile's useRosterOwnership reads). Until it answers, or if my-roster fails,
 * nothing shows: never a button on a guess. A failed /rosters degrades to
 * "my players only". `hideAddToTrade` is for a quick view opened inside the
 * Trade Analyzer itself.
 * Rendered inside the caller's existing `.pqv-actions` row.
 */
/** The player page's "More actions" menu: the league actions that are not the visible primary. */
function MoreActionsMenu({
  keys,
  links,
  watching,
  watchBusy,
  untouchable,
  untouchableBusy,
  showUntouchable,
  onToggleWatch,
  onToggleUntouchable,
  onTrack,
}: {
  keys: readonly LeagueActionKey[];
  links: Partial<Record<LeagueActionKey, { label: string; href: string; feature: string }>>;
  watching: boolean;
  watchBusy: boolean;
  untouchable: boolean;
  untouchableBusy: boolean;
  showUntouchable: boolean;
  onToggleWatch: () => void;
  onToggleUntouchable: () => void;
  onTrack: (feature: string) => void;
}) {
  const items: MenuItem[] = keys.flatMap((key): MenuItem[] => {
    const link = links[key];
    if (link) return [{ key, label: link.label, href: link.href, onSelect: () => onTrack(link.feature) }];
    return [
      { key: "watch", label: watching ? "Remove from Watchlist" : "Add to Watchlist", onSelect: onToggleWatch, disabled: watchBusy },
      ...(showUntouchable && watching ? [{ key: "untouchable", label: untouchable ? "Unmark untouchable" : "Mark untouchable", onSelect: onToggleUntouchable, disabled: untouchableBusy }] : []),
    ];
  });
  if (items.length === 0) return null;
  return (
    <Menu
      label="More actions"
      testId="player-more-actions"
      items={items}
      trigger={
        <span className="pp-action-more" aria-hidden="true">
          <Icon name="more" size="md" />
        </span>
      }
    />
  );
}

export function PlayerLeagueActions({
  leagueId,
  leagueName,
  playerId,
  sourceSurface,
  hideAddToTrade = false,
  showUntouchable = false,
  rowTrailing,
}: {
  leagueId: string;
  leagueName: string;
  playerId: string;
  /** Watchlist provenance, e.g. "player_quick_view" (mobile sends
   * "player_detail"). */
  sourceSurface: string;
  hideAddToTrade?: boolean;
  /** The player page only: a lock beside "Watching" that marks the player untouchable (same flag as the app and GM Plan). */
  showUntouchable?: boolean;
  /**
   * The player page's tidy action row (one row under the hero): the first action (or View on Waivers for a free agent) is
   * the visible primary, `rowTrailing` (Compare, Share) follows it, and every other league action moves into one "More
   * actions" menu. Without it the component renders the full stacked list (Quick View, unchanged).
   */
  rowTrailing?: ReactNode;
}) {
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [ownership, setOwnership] = useState<RosterOwnership | null>(null);
  const [teamNames, setTeamNames] = useState<Record<string, string>>({});
  const [onMyRoster, setOnMyRoster] = useState<boolean | null>(null);
  const [watching, setWatching] = useState<boolean | null>(null);
  const [watchBusy, setWatchBusy] = useState(false);
  const [untouchable, setUntouchable] = useState(false);
  const [untouchableBusy, setUntouchableBusy] = useState(false);
  const untouchableLock = useRef(false);
  const [watchMessage, setWatchMessage] = useState<string | null>(null);
  const key = `${leagueId}:${playerId}`;

  useEffect(() => {
    let cancelled = false;
    // Promise.resolve().then(...) so a synchronous throw from the API layer
    // is a rejection here, never a crash of the whole sheet.
    Promise.resolve()
      .then(() =>
        Promise.all([
          api.getMyRoster(leagueId),
          Promise.resolve()
            .then(() => api.getLeagueRosters(leagueId))
            .catch(() => null),
          Promise.resolve()
            .then(() => api.getLeagueTeamProfiles(leagueId))
            .catch(() => null),
        ]),
      )
      .then(async ([result, rostersResult, profilesResult]) => {
        if (cancelled) return;
        const players = Array.isArray(result?.roster?.players) ? (result.roster!.players as unknown[]) : [];
        const mine = players.map(String).includes(playerId);
        if (!result?.ok && players.length === 0) {
          setLoadedFor(key);
          return;
        }
        setOnMyRoster(mine);
        setOwnership(rosterOwnershipFrom(result.roster ?? null, rostersResult?.rosters ?? []));
        const names: Record<string, string> = {};
        for (const profile of Object.values(profilesResult?.profiles ?? {})) {
          if (profile?.team_name) names[String(profile.roster_id)] = profile.team_name;
        }
        setTeamNames(names);
        if (!mine) {
          try {
            const targets = await api.getGmTargets(leagueId);
            if (!cancelled) {
              const target = targets.targets.find((t) => t.player_id === playerId);
              setWatching(Boolean(target));
              setUntouchable(Boolean(target?.untouchable));
            }
          } catch {
            if (!cancelled) setWatching(null);
          }
        }
        if (!cancelled) setLoadedFor(key);
      })
      .catch(() => {
        if (!cancelled) setLoadedFor(key);
      });
    return () => {
      cancelled = true;
    };
  }, [leagueId, playerId, key]);

  // The flag can change in GM Plan while this page sits in another tab: read it again when the tab comes back to the front.
  useEffect(() => {
    if (!showUntouchable || watching !== true) return undefined;
    let cancelled = false;
    const refresh = () => {
      if (document.visibilityState !== "visible" || untouchableLock.current) return;
      Promise.resolve()
        .then(() => api.getGmTargets(leagueId))
        .then((targets) => {
          if (cancelled || untouchableLock.current) return;
          const target = targets.targets.find((t) => t.player_id === playerId);
          setWatching(Boolean(target));
          setUntouchable(Boolean(target?.untouchable));
        })
        .catch(() => undefined);
    };
    document.addEventListener("visibilitychange", refresh);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [showUntouchable, watching, leagueId, playerId]);

  async function toggleUntouchable() {
    if (untouchableLock.current) return;
    untouchableLock.current = true;
    const next = !untouchable;
    setUntouchableBusy(true);
    setWatchMessage(null);
    setUntouchable(next);
    try {
      const result = await api.setGmTargetUntouchable(leagueId, playerId, next);
      if (!result.ok) {
        setUntouchable(!next);
        setWatchMessage("Could not update untouchable. Please try again in a moment.");
      }
    } catch {
      setUntouchable(!next);
      setWatchMessage("Could not update untouchable. Please try again in a moment.");
    } finally {
      untouchableLock.current = false;
      setUntouchableBusy(false);
    }
  }

  async function toggleWatch() {
    if (watching === null || watchBusy) return;
    setWatchBusy(true);
    setWatchMessage(null);
    try {
      if (watching) {
        await api.removeGmTarget(leagueId, playerId);
        setWatching(false);
        setUntouchable(false);
      } else {
        const result = await api.addGmTarget(leagueId, playerId, sourceSurface);
        if (result.ok) {
          setWatching(true);
        } else if (result.reason === "at_cap") {
          setWatchMessage(watchlistFullText(result.cap, "adding"));
        } else {
          setWatchMessage("Could not update Watchlist. Please try again in a moment.");
        }
      }
    } catch {
      setWatchMessage("Could not update Watchlist. Please try again in a moment.");
    } finally {
      setWatchBusy(false);
    }
  }

  const ready = loadedFor === key;
  const shortcuts = ready ? tradeShortcutsFor(playerId, ownership) : { canAddToTrade: false, canFindTrades: false };

  // Offers and trade ideas need routes an imported league's platform cannot answer: not offered, so no button lands on a "Not available" page.
  const showBuildOffer = ready && !hideAddToTrade && canBuildOffer(playerId, ownership) && leaguePageAvailable("trade-offer", leagueId);

  const leagueStatus = ready ? playerLeagueStatus(playerId, ownership, teamNames) : null;

  const showWatch = ready && onMyRoster === false && watching !== null;
  const available: LeagueActionKey[] = [
    ...(showBuildOffer ? (["build_offer"] as const) : []),
    ...(shortcuts.canAddToTrade && !hideAddToTrade ? (["add_to_trade"] as const) : []),
    ...(ready && shortcuts.canFindTrades && leaguePageAvailable("trade-finder", leagueId) ? (["find_trades"] as const) : []),
    ...(showWatch ? (["watch"] as const) : []),
  ];
  const { primary, secondary } = leagueActionLayout(available);
  const variantFor = (key: LeagueActionKey) => (key === primary ? "primary" : "secondary");
  // One primary spans the row; the rest sit two to a row in the grid.
  const slotFor = (key: LeagueActionKey) => (key === primary ? "pqv-action-primary" : "");
  const order = primary ? [primary, ...secondary] : secondary;

  if (rowTrailing !== undefined) {
    const statusLine =
      leagueStatus && leagueStatus.kind !== "mine" ? (
        <span
          className="pqv-action-status"
          data-testid="player-league-status"
          style={{ color: leagueStatus.kind === "free_agent" ? "var(--color-success)" : "var(--color-accent)" }}
        >
          {playerLeagueStatusLabel(leagueStatus)}
        </span>
      ) : null;
    const isFree = leagueStatus?.kind === "free_agent";
    const visibleKey = isFree ? null : order[0] ?? null;
    const menuKeys = isFree ? order : order.slice(1);
    const track = (feature: string) => () => trackFeatureUse(feature, { leagueId, dedupe: false });
    const links: Partial<Record<LeagueActionKey, { label: string; href: string; feature: string }>> = {
      build_offer: { label: "Build an offer", href: offerBuilderHref(leagueId, leagueName, playerId), feature: "pqv_build_offer" },
      add_to_trade: { label: "Add to Trade", href: gamePlanTileHref("trade-analyzer", leagueId, leagueName, playerId), feature: "pqv_add_to_trade" },
      find_trades: { label: "Find trades", href: gamePlanTileHref("trade-finder", leagueId, leagueName, playerId), feature: "pqv_find_trades" },
    };
    const primaryLink = visibleKey ? links[visibleKey] : undefined;
    return (
      <>
        {statusLine}
        <div className="pp-action-row" data-testid="player-actions">
          {isFree ? (
            <ButtonLink variant="primary" href={gamePlanTileHref("waivers", leagueId, leagueName, "")} onClick={track("pqv_view_waivers")}>
              View on Waivers
            </ButtonLink>
          ) : primaryLink ? (
            <ButtonLink variant="primary" href={primaryLink.href} onClick={track(primaryLink.feature)}>
              {primaryLink.label}
            </ButtonLink>
          ) : visibleKey === "watch" ? (
            <Button variant="primary" onClick={() => void toggleWatch()} disabled={watchBusy}>
              {watching ? "Remove from Watchlist" : "Add to Watchlist"}
            </Button>
          ) : null}
          {rowTrailing}
          <MoreActionsMenu
            keys={menuKeys}
            links={links}
            watching={watching === true}
            watchBusy={watchBusy}
            untouchable={untouchable}
            untouchableBusy={untouchableBusy}
            showUntouchable={showUntouchable}
            onToggleWatch={() => void toggleWatch()}
            onToggleUntouchable={() => void toggleUntouchable()}
            onTrack={(feature) => trackFeatureUse(feature, { leagueId, dedupe: false })}
          />
        </div>
        {watchMessage ? (
          <p className="pqv-action-message" role="status">
            {watchMessage}
          </p>
        ) : null}
      </>
    );
  }

  return (
    <>
      {leagueStatus && leagueStatus.kind !== "mine" ? (
        <span
          className="pqv-action-status"
          data-testid="player-league-status"
          style={{ color: leagueStatus.kind === "free_agent" ? "var(--color-success)" : "var(--color-accent)" }}
        >
          {playerLeagueStatusLabel(leagueStatus)}
        </span>
      ) : null}
      {order.map((key) => {
        const className = slotFor(key);
        const variant = variantFor(key);
        if (key === "build_offer") {
          return (
            <ButtonLink key={key} variant={variant} fullWidth className={className} href={offerBuilderHref(leagueId, leagueName, playerId)} onClick={() => trackFeatureUse("pqv_build_offer", { leagueId, dedupe: false })}>
              Build an offer
            </ButtonLink>
          );
        }
        if (key === "add_to_trade") {
          return (
            <ButtonLink key={key} variant={variant} fullWidth className={className} href={gamePlanTileHref("trade-analyzer", leagueId, leagueName, playerId)} onClick={() => trackFeatureUse("pqv_add_to_trade", { leagueId, dedupe: false })}>
              Add to Trade
            </ButtonLink>
          );
        }
        if (key === "find_trades") {
          return (
            <ButtonLink key={key} variant={variant} fullWidth className={className} href={gamePlanTileHref("trade-finder", leagueId, leagueName, playerId)} onClick={() => trackFeatureUse("pqv_find_trades", { leagueId, dedupe: false })}>
              Find trades
            </ButtonLink>
          );
        }
        return (
          <Fragment key={key}>
            <Button variant="secondary" fullWidth className={className} onClick={() => void toggleWatch()} disabled={watchBusy}>
              {watching ? "★ Watching" : "☆ Add to Watchlist"}
            </Button>
            {showUntouchable && watching ? (
              <Button
                variant="secondary"
                fullWidth
                onClick={() => void toggleUntouchable()}
                disabled={untouchableBusy}
                data-testid="player-untouchable-button"
              >
                {untouchable ? "Unmark untouchable" : "Mark untouchable"}
              </Button>
            ) : null}
          </Fragment>
        );
      })}
      {leagueStatus?.kind === "free_agent" ? (
        <ButtonLink variant="secondary" fullWidth className="pqv-action-primary" href={gamePlanTileHref("waivers", leagueId, leagueName, "")} onClick={() => trackFeatureUse("pqv_view_waivers", { leagueId, dedupe: false })}>
          View on Waivers
        </ButtonLink>
      ) : null}
      {watchMessage ? (
        <p className="pqv-action-message" role="status">
          {watchMessage}
        </p>
      ) : null}
    </>
  );
}
