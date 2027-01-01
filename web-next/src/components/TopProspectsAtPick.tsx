"use client";

import { useEffect, useMemo, useState } from "react";

import { PlayerName } from "@/components/PlayerName";
import { PositionBadge } from "@/components/PositionBadge";
import { ProspectAvatar } from "@/components/ProspectAvatar";
import { ToneBadge } from "@/components/ToneBadge";
import { Icon } from "@/components/ui/Icon";
import { api, type CollegeProspect, type DraftPickAsset } from "@/lib/api";
import { nextPickOf, pickChipLabel, prospectListDetail, prospectStatSummary, topProspectsAtPick } from "@/lib/prospectProfile";

/**
 * Draft Center Overview module: the 3-4 best projected prospects for the class of the user's next pick, best score first,
 * with a tag where a prospect fits a thin spot, linking to the full list on the Prospects tab. Mobile twin: components/TopProspectsAtPick.tsx.
 */
export function TopProspectsAtPick({
  myPicks,
  needPositions,
  onSeeAll,
}: {
  myPicks: readonly DraftPickAsset[];
  needPositions: ReadonlySet<string> | null;
  onSeeAll: () => void;
}) {
  const pick = useMemo(() => nextPickOf(myPicks), [myPicks]);
  const season = pick?.season ?? undefined;
  const [rows, setRows] = useState<CollegeProspect[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .getCollegeProspects({ sort: "projected", limit: 20, draft_year: season })
      .then((result) => {
        if (!cancelled) setRows(result.prospects);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [season]);

  const top = useMemo(() => (rows ? topProspectsAtPick(rows, pick, needPositions) : null), [rows, pick, needPositions]);
  const chip = pickChipLabel(pick);

  if (top && top.rows.length === 0 && !failed) {
    // Only the "no scores yet" message: one compact line that still opens the full list.
    const message = `No projected scores yet${pick?.season ? ` for the ${pick.season} class` : ""}`;
    return (
      <section className="glass-surface" data-testid="top-prospects-at-pick" aria-label="Top prospects at your pick">
        <button
          type="button"
          onClick={onSeeAll}
          aria-label={`Top prospects at your pick. ${message}. They appear once a prospect has a season of stats. See all prospects`}
          className="flex w-full items-center justify-between gap-3 px-3 text-left"
          style={{ minHeight: "var(--touch-target-min)", color: "inherit" }}
        >
          <span className="flex min-w-0 flex-col py-2">
            <span className="text-base font-extrabold" style={{ color: "var(--color-text-primary)" }}>Top prospects at your pick</span>
            <span className="text-sm" style={{ color: "var(--color-text-secondary)" }}>{[chip, message].filter(Boolean).join(" · ")}</span>
          </span>
          <span className="shrink-0" style={{ color: "var(--color-accent)" }}>
            <Icon name="arrow-right" size="md" />
          </span>
        </button>
      </section>
    );
  }

  return (
    <section className="glass-surface flex flex-col gap-3 p-3" data-testid="top-prospects-at-pick" aria-label="Top prospects at your pick">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-base font-extrabold" style={{ color: "var(--color-text-primary)" }}>Top prospects at your pick</h2>
        {chip ? <ToneBadge label={chip} color="var(--color-warning)" /> : null}
      </div>
      {failed ? (
        <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>Could not load prospects right now. Open the Prospects tab to try again.</p>
      ) : !top ? (
        <p className="m-0 text-sm" style={{ color: "var(--color-text-muted)" }}>Loading prospects and last season&apos;s stats</p>
      ) : top.rows.length === 0 ? (
        <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>
          No projected scores yet{pick?.season ? ` for the ${pick.season} class` : ""}. They appear once a prospect has a season of stats.
        </p>
      ) : (
        <>
          <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>{top.copy}</p>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {top.rows.map((row) => {
              const fits = needPositions?.has(row.position.toUpperCase());
              return (
                <li key={row.id} className="glass-nested flex items-center gap-3 p-2" data-testid="top-prospect-row">
                  <ProspectAvatar logo={row.school_logo_url} position={row.position} name={row.name} size={40} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <PlayerName name={row.name} short className="text-sm font-extrabold" style={{ color: "var(--color-text-primary)" }} />
                      <PositionBadge position={row.position} />
                      {fits ? <ToneBadge label="Fits a need" color="var(--color-success)" size="xs" /> : null}
                    </span>
                    <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                      {[prospectListDetail(row.school, row.class_year, null), prospectStatSummary(row.position, row.last_season)].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="flex flex-col items-end">
                    <span className="text-xl font-extrabold leading-none tabular-nums" style={{ color: "var(--color-accent)" }}>{row.projected_rating?.value}</span>
                    <span className="text-xs font-bold" style={{ color: "var(--color-text-muted)" }}>Proj.</span>
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }}>Projected scores are estimates, not scouting grades.</p>
        </>
      )}
      <button
        type="button"
        onClick={onSeeAll}
        className="glass-nested flex items-center justify-between gap-2 px-4 text-left text-base font-bold"
        style={{ minHeight: "var(--touch-target-min)", color: "var(--color-accent)" }}
      >
        See all prospects
        <Icon name="arrow-right" size="md" />
      </button>
    </section>
  );
}
