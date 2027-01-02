"use client";

import { FriendPausedBanner } from "@/components/SimFriendLeagueParts";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button, ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { SectionHeading } from "@/components/SectionHeading";
import { SkeletonCard } from "@/components/Skeleton";
import { SimBidField } from "@/components/SimBidField";
import { LeaguePlayerRow, muted } from "@/components/SimLeagueParts";
import { SimLeagueWaiverLog } from "@/components/SimLeagueWaiverLog";
import { useLeagueCommand, useLeagueLoad, useLeagueToast, useNow } from "@/components/SimLeagueHooks";
import { ListEmpty, ListToolbar } from "@/components/ui/ListControls";
import { showMoreLabel } from "@/lib/listControls";
import { Sheet } from "@/components/ui/Sheet";
import { Surface } from "@/components/ui/Surface";
import { Tag } from "@/components/ui/Tag";
import { SimLeagueScreens } from "@/components/SimLeagueGame";
import { api } from "@/lib/api";
import { simErrorText } from "@/lib/simErrorText";
import { useLatestGate } from "@/lib/useLatestGate";
import { bidFrom, bidMax, wireLine } from "@/lib/simFriendWaivers";
import {
  FA_POSITIONS,
  LEAGUES_NOT_OPEN,
  LEAGUE_FA_PAGE_SIZE,
  LEAGUE_LOAD_ERROR,
  claimedMessage,
  commandsClosed,
  isLeaguesOff,
  leagueReasonMessage,
  leaguesUnavailable,
  mergeFreeAgents,
  nextFreeAgentPage,
  rosterFullNote,
  type LeagueDayResponse,
  type LeagueFreeAgent,
  type LeagueFreeAgentsResponse,
} from "@/lib/simLeagues";
import { LargeTitle } from "@/components/ui/TitleKit";

const CLOSED = "Moves are closed until game time passes.";

/** Find free agents (search, position, more as you scroll down) and claim one with an optional drop. Mobile twin: SimLeagueViews.tsx. */
function SimLeaguePlayersClassic({ id }: { id: string }) {
  const now = useNow();
  const toast = useLeagueToast();
  const cmd = useLeagueCommand(id);
  const home = useLeagueLoad(useCallback(() => api.getLeagueHome(id), [id]), (d) => (d.league as { next_due_at?: string | null } | undefined)?.next_due_at ?? null, LEAGUE_LOAD_ERROR, id);
  const gate = useLatestGate();
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [pos, setPos] = useState("");
  const [items, setItems] = useState<LeagueFreeAgent[]>([]);
  const [meta, setMeta] = useState<LeagueFreeAgentsResponse | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error" | "off">("loading");
  const [error, setError] = useState("");
  const [moreFailed, setMoreFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [target, setTarget] = useState<LeagueFreeAgent | null>(null);
  const [drop, setDrop] = useState<string | null>(null);
  const [bidText, setBidText] = useState("0");
  const [logVersion, setLogVersion] = useState(0);
  const week = home.data?.ok ? ((home.data.league as { week?: number } | undefined)?.week ?? null) : null;

  useEffect(() => {
    const t = setTimeout(() => setQuery(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);

  const fetchPage = useCallback(
    async (page: number, reset: boolean) => {
      const current = gate.begin();
      try {
        const res = await api.getLeagueFreeAgents(id, { q: query, pos, page, pageSize: LEAGUE_FA_PAGE_SIZE });
        if (!current()) return;
        if (leaguesUnavailable(res)) return setPhase("off");
        if (!res.ok) {
          setError(leagueReasonMessage(res.reason, res.message));
          return reset ? setPhase("error") : setMoreFailed(true);
        }
        setItems((have) => (reset ? res.items : mergeFreeAgents(have, res.items)));
        setMeta(res);
        setMoreFailed(false);
        setPhase("ready");
      } catch (e) {
        if (!current()) return;
        if (isLeaguesOff(e)) return setPhase("off");
        setError(simErrorText(e, "Could not load players. Try again."));
        if (reset) setPhase("error");
        else setMoreFailed(true);
      } finally {
        if (current()) setLoadingMore(false);
      }
    },
    [id, query, pos, gate],
  );

  // A new search or position starts over from page one (an older reply that lands late is ignored by the gate).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a new search starts the list again
    setPhase("loading");
    void fetchPage(1, true);
  }, [fetchPage]);

  // The week moved on while the list was open: read the first page again, keeping what is on screen until it lands.
  const listWeek = meta?.week ?? null;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the read is async; its answer is the only thing that sets state
    if (week !== null && listWeek !== null && week !== listWeek) void fetchPage(1, true);
  }, [week, listWeek, fetchPage]);

  const nextPage = meta ? nextFreeAgentPage(items.length, meta.total, meta.page_size) : null;
  const closed = commandsClosed((home.data?.ok ? (home.data.league as { commands_close_at?: string | null }).commands_close_at : null), now);
  const full = meta ? rosterFullNote(meta.roster) : null;
  const claimWeek = meta?.week ?? week ?? 1;
  const wire = meta?.wire ?? null;
  const standing = wireLine(wire);
  const max = bidMax(wire);
  const bid = max === null ? null : bidFrom(bidText, max).value;
  const needBid = max !== null && bid === null;

  const claim = async () => {
    if (!target || needBid) return;
    const out = await cmd.run({ kind: "claim", add: target.id, drop, ...(bid === null ? {} : { bid }) }, claimWeek);
    if (!out) return;
    if (out.kind === "done") {
      toast.say(claimedMessage(target.name, drop ? (meta?.roster.drop_candidates.find((p) => p.id === drop)?.name ?? null) : null), "success");
      setTarget(null);
      setDrop(null);
      setLogVersion((n) => n + 1);
      void fetchPage(1, true);
    } else {
      toast.say(out.message, "error");
      if (out.kind === "week_moved" || out.kind === "closed") {
        setTarget(null);
        home.reload();
      }
    }
  };

  if (phase === "off" || home.state === "off") return <main className="page-shell page-shell-desk"><EmptyState title={LEAGUES_NOT_OPEN.title} subtitle={LEAGUES_NOT_OPEN.subtitle} centered /></main>;
  const ai = home.data?.ok && !home.data.lobby ? (home.data as LeagueDayResponse).you.mode === "autopilot" : false;

  return (
    <main className="page-shell page-shell-desk flex flex-col gap-4">
      <LargeTitle>Players</LargeTitle>
      {home.data?.ok ? <FriendPausedBanner league={home.data.league as { paused?: boolean }} friend={home.data.friend} /> : null}
      {standing ? <p className="text-sm font-semibold" data-testid="league-wire">{standing}</p> : null}
      <ListToolbar
        search={{ value: text, onChange: setText, label: "Search players or NFL teams" }}
        position={{ ariaLabel: "Position", options: FA_POSITIONS.map((p) => ({ value: p.key, label: p.label })), active: pos, onChange: setPos }}
        testId="league-fa-toolbar"
      />
      {closed ? <p className="text-sm" role="status" style={muted}>{CLOSED}</p> : null}
      {ai ? <p className="text-sm" role="status" style={muted}>An AI GM is running your team. A claim puts you back in control.</p> : null}
      {phase === "loading" ? (
        <SkeletonCard lines={6} />
      ) : phase === "error" ? (
        <ErrorState compact message={error || "Could not load players. Try again."} onRetry={() => { setPhase("loading"); void fetchPage(1, true); }} />
      ) : items.length === 0 ? (
        text.trim() || pos ? (
          <ListEmpty query={text} position={pos} filtersOn={pos ? 1 : 0} onClearSearch={() => setText("")} onClearFilters={() => setPos("")} />
        ) : (
          <EmptyState title="No free agents right now" subtitle="Check back after the next game." />
        )
      ) : (
        <>
          <SectionHeading note={`${meta?.total ?? items.length} free agents, best grade first`}>Free agents</SectionHeading>
          <Surface padding="none">
            {items.map((p) => (
              <LeaguePlayerRow
                key={p.id}
                player={p}
                trailing={p.claim_queued ? <Tag label="Claim in" tone="accent" /> : <Button size="sm" variant="secondary" disabled={closed || cmd.busy} aria-label={`Claim ${p.name}`} onClick={() => { setTarget(p); setDrop(null); setBidText("0"); }}>Claim</Button>}
              />
            ))}
          </Surface>
          {nextPage === null ? null : moreFailed && !loadingMore ? (
            <ErrorState compact message={error || "Could not load more."} onRetry={() => { setLoadingMore(true); void fetchPage(nextPage, false); }} />
          ) : (
            <Button variant="secondary" fullWidth loading={loadingMore} onClick={() => { setLoadingMore(true); void fetchPage(nextPage, false); }}>{showMoreLabel(LEAGUE_FA_PAGE_SIZE, (meta?.total ?? items.length) - items.length) ?? "Show more"}</Button>
          )}
        </>
      )}
      {wire ? <SimLeagueWaiverLog id={id} version={logVersion} /> : null}
      <ButtonLink href={`/sim-leagues/${id}/lineup`} variant="secondary" fullWidth>Back to lineup</ButtonLink>
      <Sheet
        open={target !== null}
        onClose={() => setTarget(null)}
        title={target ? `Claim ${target.name}` : "Claim"}
        description="Claims settle at game time. You can drop a player with the claim."
        size="sm"
        footer={<Button fullWidth loading={cmd.busy} disabled={closed || needBid} disabledReason={closed ? CLOSED : needBid ? "Put in a bid first." : undefined} onClick={claim}>{drop ? "Claim and drop" : "Claim"}</Button>}
      >
        <div className="flex flex-col gap-3">
          {target ? <LeaguePlayerRow player={target} /> : null}
          {full ? <p className="text-sm" role="status" style={{ color: "var(--color-warning)" }}>{full}</p> : null}
          {max !== null ? <SimBidField value={bidText} max={max} onChange={setBidText} /> : standing ? <p className="text-sm" style={muted}>{standing}</p> : null}
          <SectionHeading note="Optional">Drop a player</SectionHeading>
          <Surface padding="none">
            <button type="button" className="w-full p-3 text-left text-sm font-semibold" onClick={() => setDrop(null)}>{drop === null ? "Keep everyone (selected)" : "Keep everyone"}</button>
            {(meta?.roster.drop_candidates ?? []).filter((p) => !p.being_dropped).map((p) => (
              <LeaguePlayerRow key={p.id} player={p} subtitle={p.starting ? `${p.team} · Starting` : p.team} trailing={drop === p.id ? <Tag label="Drop" tone="accent" /> : undefined} onPress={() => setDrop(p.id)} />
            ))}
          </Surface>
        </div>
      </Sheet>
      {toast.node}
    </main>
  );
}

/** The solo game's players screen for a shared league; today's page stays for a league the solo screens cannot show (real NFL players, not started). */
export function SimLeaguePlayers({ id }: { id: string }) {
  return <SimLeagueScreens id={id} screen="players" fallback={<SimLeaguePlayersClassic id={id} />} shell />;
}
