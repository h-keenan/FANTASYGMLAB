"use client";

import { exposureTotalValue } from "@/lib/computedSurface";
import { useEffect, useMemo, useState } from "react";

import { ErrorState } from "@/components/ErrorState";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { Button } from "@/components/Button";
import { loadData } from "@/lib/loadState";
import { toUserErrorMessage } from "@/lib/errorMessages";
import { useRefreshableLoad } from "@/lib/useRefreshableLoad";
import {
  EXPOSURE_PAGE_SIZE,
  SAVED_LEAGUES_UNAVAILABLE_COPY,
  SavedLeaguesUnreadableError,
  exposureLeagueKey,
  exposureSkippedNote,
  exposureVisibleCount,
  requireReadableSavedLeagues,
} from "@/lib/portfolioUnreadable";

import {
  api,
  type PortfolioExposureResponse,
  type PortfolioExposurePlayer,
} from "@/lib/api";
import { trackUse } from "@/lib/analytics";
import { PillRow } from "@/components/PillRow";
import { PlayerRow } from "@/components/PlayerRow";
import { PremiumUpsellCard } from "@/components/PremiumUpsellCard";
import { StatStrip } from "@/components/StatStrip";
import { ValueStat } from "@/components/ValueStat";
import { SkeletonBlock } from "@/components/Skeleton";
import { Collapse } from "@/components/ui/Presence";
import { Icon } from "@/components/ui/Icon";

type SortKey = "leagues" | "value";

const SORT_OPTIONS = [
  { label: "Most owned", value: "leagues" },
  { label: "Value", value: "value" },
];

export function sortExposurePlayers(
  players: PortfolioExposurePlayer[],
  sort: SortKey,
): PortfolioExposurePlayer[] {
  return [...players].sort((a, b) =>
    sort === "value"
      ? b.value - a.value || b.leagues_owned - a.leagues_owned
      : b.leagues_owned - a.leagues_owned || b.value - a.value,
  );
}

const percent = (share: number) => `${Math.round(share * 100)}%`;

function ExposureRow({
  player,
  leagueCount,
}: {
  player: PortfolioExposurePlayer;
  leagueCount: number;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <PlayerRow
        bordered={!open}
        identity={{
          player_id: player.player_id,
          name: player.name,
          position: player.position,
          team: player.team,
        }}
        playerId={player.player_id}
        name={player.name}
        position={player.position}
        trailing={
          <>
            <ValueStat value={Math.round(player.value).toLocaleString()} />
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              aria-label={`${player.name} is in ${player.leagues_owned} of ${leagueCount} leagues`}
              className="px-2 py-1 text-xs font-bold whitespace-nowrap"
              style={{
                border: "var(--border-width-default) solid var(--color-border)",
                color: "var(--color-text-secondary)",
              }}
            >
              {player.leagues_owned}/{leagueCount} <Icon name={open ? "chevron-up" : "chevron-down"} size="sm" />
            </button>
          </>
        }
      >
        {[player.team, percent(player.share_of_leagues) + " of leagues"]
          .filter(Boolean)
          .join(" · ")}
      </PlayerRow>
      <Collapse open={open}>
        <ul
          className="flex flex-col gap-1 pb-2 pl-14 text-sm"
          style={{
            color: "var(--color-text-secondary)",
            borderBottom:
              "var(--border-width-default) solid var(--color-border)",
          }}
        >
          {player.league_names.map((name, index) => (
            <li key={exposureLeagueKey(player.leagues[index] ?? {}, index)}>{name}</li>
          ))}
        </ul>
      </Collapse>
    </div>
  );
}

/**
 * Portfolio's "Exposure" view: which players the user owns across their
 * leagues (GET /v1/portfolio/exposure, Pro). Rendered inside the existing
 * Portfolio page, no new route. The backend sums each player's value across
 * the leagues that own him; this view only sorts and presents it.
 */
export function PortfolioExposureView({ lens = "Dynasty" }: { lens?: string }) {
  // A new league type is a new read (the old error and rows are dropped); a failed re-read keeps the rows and says so.
  const { state, retry } = useRefreshableLoad(
    async (signal) => {
      // The server answered, but could not read the saved leagues: a failed read, not an empty account.
      return requireReadableSavedLeagues(await api.getPortfolioExposure(lens, signal));
    },
    lens,
    0,
    (err) => (err instanceof SavedLeaguesUnreadableError ? SAVED_LEAGUES_UNAVAILABLE_COPY.message : toUserErrorMessage(err, "Could not load exposure.")),
  );
  const data: PortfolioExposureResponse | null = loadData(state);
  const [sort, setSort] = useState<SortKey>("leagues");
  const [pages, setPages] = useState(0);

  const players = useMemo(
    () => sortExposurePlayers(data?.exposure?.players ?? [], sort),
    [data, sort],
  );

  const exposureTier = data ? (data.is_premium ? "pro" : "free") : null;
  useEffect(() => {
    if (exposureTier) trackUse("player_exposure", "viewed", { tier: exposureTier });
  }, [exposureTier]);

  if (state.status === "error") {
    return <ErrorState compact message={state.message} onRetry={retry} />;
  }
  if (!data) {
    return (
      <div className="flex flex-col gap-3" aria-busy="true">
        <span className="sr-only">Loading exposure…</span>
        <SkeletonBlock width="100%" height={56} />
        <SkeletonBlock width="85%" height={40} />
        <SkeletonBlock width="70%" height={40} />
      </div>
    );
  }
  if (!data.is_premium || !data.exposure) {
    if (!data.is_premium) {
      return (
        <PremiumUpsellCard
          bare
          kicker="Exposure"
          upsell={data.upsell}
          fallbackTitle="See your player exposure"
          fallbackBody="Exposure is a Pro feature: which players you own across every league and how concentrated your portfolio is."
        />
      );
    }
    return (
      <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>
        Save a league to see your exposure.
      </p>
    );
  }

  const { exposure } = data;
  const shownCount = exposureVisibleCount(players.length, pages);
  const totalValue = exposureTotalValue(exposure.total_value);
  const positions = exposure.by_position
    .filter((p) => p.share_of_value >= 0.01)
    .map((p) => `${p.position} ${percent(p.share_of_value)}`)
    .join(" · ");

  return (
    <section className="flex flex-col gap-4">
      {state.status === "ready" && state.refreshFailed ? <RefreshFailedStrip onRetry={retry} /> : null}
      <StatStrip topic="portfolio"
        columns={totalValue ? 4 : 3}
        items={[
          ...(totalValue ? [{ glyph: "power" as const, label: "Total value", value: totalValue }] : []),
          {
            glyph: "franchise",
            label: "Leagues",
            value: String(exposure.league_count),
          },
          {
            glyph: "starter",
            label: "Players",
            value: String(exposure.player_count),
          },
          {
            glyph: "power",
            label: `Top ${exposure.concentration.top_n} share`,
            value: percent(exposure.concentration.top_share_of_value),
          },
        ]}
      />
      {positions ? (
        <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          By value: {positions}
        </p>
      ) : null}
      {data.skipped_leagues.length > 0 ? (
        <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          {exposureSkippedNote(data.skipped_leagues)}
        </p>
      ) : null}
      <PillRow
        options={SORT_OPTIONS}
        active={sort}
        onSelect={(value) => {
          setSort(value as SortKey);
          setPages(0);
        }}
      />
      <div className="flex flex-col">
        {players.slice(0, shownCount).map((player) => (
          <ExposureRow
            key={player.player_id}
            player={player}
            leagueCount={exposure.league_count}
          />
        ))}
      </div>
      {shownCount < players.length ? (
        <Button variant="secondary" size="sm" onClick={() => setPages((n) => n + 1)}>
          {`Show more (${Math.min(EXPOSURE_PAGE_SIZE, players.length - shownCount)} of ${players.length - shownCount} left)`}
        </Button>
      ) : null}
    </section>
  );
}
