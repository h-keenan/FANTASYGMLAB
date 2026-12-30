"use client";

import { useCallback, useState } from "react";

import { Button } from "@/components/Button";
import { SectionHeading } from "@/components/SectionHeading";
import { LeaguePlayerRow, muted } from "@/components/SimLeagueParts";
import { useLeagueLoad } from "@/components/SimLeagueHooks";
import { Surface } from "@/components/ui/Surface";
import { Tag } from "@/components/ui/Tag";
import { api } from "@/lib/api";
import { LEAGUE_LOAD_ERROR } from "@/lib/simLeagues";
import {
  WAIVER_LOG_EMPTY,
  WAIVER_LOG_TITLE,
  WAIVER_NIGHT_TITLE,
  logBid,
  logDetail,
  logShown,
  nightDetail,
  nightTag,
} from "@/lib/simFriendWaivers";

/**
 * The league's waiver adds, newest first, with the winning bid on each in a bidding league, and above them what happened to YOUR claims in
 * the last game. A claim that lost is never shown to anyone else. Only drawn in a league that plays a waiver rule other than the default.
 * Mobile twin: components/SimLeagueWaiverLog.tsx.
 */
export function SimLeagueWaiverLog({ id, version }: { id: string; version?: number }) {
  const [all, setAll] = useState(false);
  const load = useCallback(() => api.getLeagueTransactions(id).then((res) => ({ ...res, version })), [id, version]);
  const log = useLeagueLoad(load, () => null, LEAGUE_LOAD_ERROR, `${id}:${version ?? 0}`);
  const data = log.data?.ok ? log.data : null;
  if (!data) return null;
  const { shown, hidden } = logShown(data.items, all);
  return (
    <section className="flex flex-col gap-2" aria-label={WAIVER_LOG_TITLE} data-testid="league-waiver-log">
      {data.last_night.claims.length > 0 ? (
        <>
          <SectionHeading>{WAIVER_NIGHT_TITLE}</SectionHeading>
          <Surface padding="none">
            {data.last_night.claims.map((c, i) => (
              <LeaguePlayerRow key={`${c.add.id}:${i}`} player={c.add} subtitle={nightDetail(c) || c.add.team} trailing={<Tag label={nightTag(c)} tone={c.ok ? "positive" : "neutral"} />} />
            ))}
          </Surface>
        </>
      ) : null}
      <SectionHeading>{WAIVER_LOG_TITLE}</SectionHeading>
      {data.items.length === 0 ? (
        <p className="text-sm" style={muted}>{WAIVER_LOG_EMPTY}</p>
      ) : (
        <Surface padding="none">
          {shown.map((item, i) => (
            <LeaguePlayerRow key={`${item.team_id}:${item.add.id}:${i}`} player={item.add} subtitle={logDetail(item)} trailing={logBid(item) ? <Tag label={logBid(item)} tone="neutral" /> : undefined} />
          ))}
        </Surface>
      )}
      {hidden > 0 || all ? <Button variant="ghost" onClick={() => setAll((v) => !v)}>{all ? "Show fewer" : `Show all ${data.items.length}`}</Button> : null}
    </section>
  );
}
