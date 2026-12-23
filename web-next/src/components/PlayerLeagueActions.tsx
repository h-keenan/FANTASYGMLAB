"use client";

import { useEffect, useState } from "react";

import { Button, ButtonLink } from "@/components/ui/kit";
import { api } from "@/lib/api";
import { leagueActionLayout, type LeagueActionKey } from "@/lib/playerHeroView";
import { trackFeatureUse } from "@/lib/analytics";
import { gamePlanTileHref } from "@/lib/gamePlanPresentation";
import { canBuildOffer, offerBuilderHref } from "@/lib/tradeOffer";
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
export function PlayerLeagueActions({
  leagueId,
  leagueName,
  playerId,
  sourceSurface,
  hideAddToTrade = false,
}: {
  leagueId: string;
  leagueName: string;
  playerId: string;
  /** Watchlist provenance, e.g. "player_quick_view" (mobile sends
   * "player_detail"). */
  sourceSurface: string;
  hideAddToTrade?: boolean;
}) {
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [ownership, setOwnership] = useState<RosterOwnership | null>(null);
  const [teamNames, setTeamNames] = useState<Record<string, string>>({});
  const [onMyRoster, setOnMyRoster] = useState<boolean | null>(null);
  const [watching, setWatching] = useState<boolean | null>(null);
  const [watchBusy, setWatchBusy] = useState(false);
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
            if (!cancelled) setWatching(targets.targets.some((target) => target.player_id === playerId));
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

  async function toggleWatch() {
    if (watching === null || watchBusy) return;
    setWatchBusy(true);
    setWatchMessage(null);
    try {
      if (watching) {
        await api.removeGmTarget(leagueId, playerId);
        setWatching(false);
      } else {
        const result = await api.addGmTarget(leagueId, playerId, sourceSurface);
        if (result.ok) {
          setWatching(true);
        } else if (result.reason === "at_cap") {
          setWatchMessage(
            `Watchlist is full (${result.cap ?? "limit reached"}). Remove a target before adding another.`,
          );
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

  const showBuildOffer = ready && !hideAddToTrade && canBuildOffer(playerId, ownership);

  const leagueStatus = ready ? playerLeagueStatus(playerId, ownership, teamNames) : null;

  const showWatch = ready && onMyRoster === false && watching !== null;
  const available: LeagueActionKey[] = [
    ...(showBuildOffer ? (["build_offer"] as const) : []),
    ...(shortcuts.canAddToTrade && !hideAddToTrade ? (["add_to_trade"] as const) : []),
    ...(ready && shortcuts.canFindTrades ? (["find_trades"] as const) : []),
    ...(showWatch ? (["watch"] as const) : []),
  ];
  const { primary, secondary } = leagueActionLayout(available);
  const variantFor = (key: LeagueActionKey) => (key === primary ? "primary" : "secondary");
  // One primary spans the row; the rest sit two to a row in the grid.
  const slotFor = (key: LeagueActionKey) => (key === primary ? "pqv-action-primary" : "");
  const order = primary ? [primary, ...secondary] : secondary;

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
          <Button key={key} variant="secondary" accent={Boolean(watching)} fullWidth className={className} onClick={() => void toggleWatch()} disabled={watchBusy} aria-pressed={Boolean(watching)}>
            {watching ? "★ Watching" : "☆ Add to Watchlist"}
          </Button>
        );
      })}
      {watchMessage ? (
        <p className="pqv-action-message" role="status">
          {watchMessage}
        </p>
      ) : null}
    </>
  );
}
