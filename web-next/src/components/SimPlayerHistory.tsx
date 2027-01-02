"use client";

import { SimBadgeChips } from "@/components/SimAchievements";
import { InjuryHistorySection } from "@/components/PlayerDepthInjury";
import { SimPlayerStory } from "@/components/SimPlayerStory";
import { pqvRealWorld } from "@/lib/pqvContext";
import { simPlayerBadges } from "@/lib/simAchievements";

import { useEffect, useState } from "react";

import { Button } from "@/components/Button";
import { SimTeamIdentity, SimTeamLogo } from "@/components/SimTeamIdentity";
import { SkeletonRows } from "@/components/Skeleton";
import { ToneBadge } from "@/components/ToneBadge";
import { api } from "@/lib/api";
import { simHistoryKindLabel, simSeasonText, type SimPlayerHistoryResponse } from "@/lib/simGame";
import { simFetchOnce } from "@/lib/simFetchOnce";
import { simDraftSlotText, simHistoryText, simWhenLabel } from "@/lib/simHistory";
import { SIM_LOAD_ERROR } from "@/lib/simErrorCopy";

/**
 * A player's History tab in the Fantasy Sim quick view: where he came from (the round and pick he was drafted at, or
 * the team he started on), every trade, claim and cut since, and a line per season with the team(s) he played for.
 * Derived from the game's event log (GET /players/{id}/history), fetched when the tab opens.
 */
export function SimPlayerHistory({ gameId, playerId }: { gameId: string; playerId: string }) {
  // Keyed: a different game or player starts clean, never the previous one's history under the new name.
  return <PlayerHistory key={`${gameId}:${playerId}`} gameId={gameId} playerId={playerId} />;
}

function PlayerHistory({ gameId, playerId }: { gameId: string; playerId: string }) {
  const [data, setData] = useState<SimPlayerHistoryResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    simFetchOnce(`phist:${gameId}:${playerId}`, () => api.getSimPlayerHistory(gameId, playerId), Date.now(), attempt > 0).then(
      (body) => {
        if (cancelled) return;
        if (body.reason) setFailed(true);
        else setData(body);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [gameId, playerId, attempt]);

  if (failed) {
    return (
      <div className="flex flex-col items-start gap-2">
        <p className="pqv-status-text">{SIM_LOAD_ERROR.playerHistory}</p>
        <Button size="sm" variant="secondary" onClick={() => { setFailed(false); setAttempt((n) => n + 1); }}>Try again</Button>
      </div>
    );
  }
  if (!data) return <SkeletonRows count={3} />;
  const origin = data.origin;
  const entries = (data.entries ?? []).filter((e) => e !== origin && e.kind !== "drafted" && e.kind !== "started");
  const seasons = data.seasons ?? [];
  return (
    <div className="flex flex-col gap-3" data-testid="sim-player-history">
      {simPlayerBadges(data.achievements, playerId).length > 0 ? <SimBadgeChips items={simPlayerBadges(data.achievements, playerId)} /> : null}
      <SimPlayerStory story={data.story} />
      {pqvRealWorld(true).showInjuryHistory && data.injuries ? <InjuryHistorySection record={data.injuries} idPrefix="simpqv" /> : null}
      <section className="pqv-stat-season" aria-label="Origin">
        <h3>Origin</h3>
        {origin ? (
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              {origin.team_name ? <SimTeamLogo name={origin.team_name} seat={origin.team_id} size="row" /> : null}
              <div className="flex min-w-0 flex-col">
                <span className="text-sm font-extrabold">{origin.kind === "drafted" ? simDraftSlotText(origin.round, origin.pick, origin.auto) : `Started on ${origin.team_name ?? "a team"}`}</span>
                <span className="text-xs" style={{ color: "var(--color-text-secondary)" }}>{simHistoryText(origin)}</span>
              </div>
            </div>
            <ToneBadge label={simWhenLabel(origin)} color="var(--color-text-secondary)" size="xs" />
          </div>
        ) : (
          <p className="pqv-status-text">Not on a team when the game began.</p>
        )}
        {data.current_team?.team_name ? <p className="pqv-status-text">Now with {data.current_team.team_name}.</p> : <p className="pqv-status-text">Free agent.</p>}
      </section>

      <section className="pqv-stat-season" aria-label="Moves">
        <h3>Moves</h3>
        {entries.length === 0 ? (
          <p className="pqv-status-text">No moves yet: still where the draft put him.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {entries.map((e, i) => (
              <li key={i} className="border-b pb-2 last:border-b-0 last:pb-0" style={{ borderColor: "var(--color-border-subtle, var(--color-border))" }}>
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <ToneBadge label={simWhenLabel(e)} color="var(--color-text-secondary)" size="xs" />
                    <ToneBadge label={simHistoryKindLabel(e.kind)} color="var(--color-premium)" size="xs" />
                  </div>
                  <p className="text-sm">{simHistoryText(e)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {seasons.length > 0 ? (
        <section className="pqv-stat-season" aria-label="Seasons">
          <h3>Seasons with each team</h3>
          <ul className="flex flex-col gap-2">
            {seasons.map((s) => (
              <li key={s.season} className="border-b pb-2 last:border-b-0 last:pb-0" style={{ borderColor: "var(--color-border-subtle, var(--color-border))" }}>
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-extrabold">{simSeasonText(s) || `Season ${s.season}`}</span>
                    <span className="text-xs tabular-nums" style={{ color: "var(--color-text-secondary)" }}>
                      {s.games} games · {s.points.toFixed(1)} pts{s.ppg != null ? ` · ${s.ppg.toFixed(1)} ppg` : ""}
                    </span>
                  </div>
                  {s.teams.map((t) => (
                    <div key={t.team_id} className="flex items-center justify-between gap-2 text-xs">
                      {t.team_name ? <SimTeamIdentity name={t.team_name} seat={t.team_id} size="inline" bold={false} nameClassName="text-xs" className="min-w-0" /> : <span />}
                      <span className="tabular-nums" style={{ color: "var(--color-text-secondary)" }}>{t.games} g · {t.ppg.toFixed(1)} ppg</span>
                    </div>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
