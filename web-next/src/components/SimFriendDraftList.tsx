"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";

import { Button } from "@/components/Button";
import { ErrorState } from "@/components/ErrorState";
import { Input } from "@/components/Input";
import { LeaguePlayerPhoto } from "@/components/SimLeagueParts";
import { PositionBadge } from "@/components/PositionBadge";
import { SkeletonCard } from "@/components/Skeleton";
import { ListRow } from "@/components/ui/ListRow";
import { SegmentedControl } from "@/components/ui/kit";
import { Surface } from "@/components/ui/Surface";
import { api } from "@/lib/api";
import { createQueueSaver, type QueueSaveStatus, type QueueSaver } from "@/lib/draftQueueSaver";
import {
  FRIEND_DRAFT_FAILED,
  FRIEND_DRAFT_LIST_EMPTY,
  FRIEND_DRAFT_LIST_FULL,
  FRIEND_DRAFT_LIST_NOTE,
  FRIEND_DRAFT_LIST_NOTE_LIVE,
  FRIEND_DRAFT_LIST_OPEN,
  FRIEND_DRAFT_LIST_TITLE,
  FRIEND_DRAFT_LOCKED,
  FRIEND_DRAFT_SAVED,
  FRIEND_DRAFT_SAVING,
  FRIEND_POOL_ERROR,
  friendPlayerLine,
  friendQueueNote,
  type FriendPoolPlayer,
} from "@/lib/simFriendLeague";
import { SIM_QUEUE_MAX, simQueueReducer } from "@/lib/simGame";
import { FA_POSITIONS, type LeaguePlayer } from "@/lib/simLeagues";
import { simErrorText } from "@/lib/simErrorText";

/**
 * Friend lobby draft list: your saved queue for the shared draft, before the start. Same queue rules and saver as the solo draft room
 * (simQueueReducer, createQueueSaver); players come from the public pool (GET /v1/sim/preview/players), because a lobby has no game
 * yet. Mobile twin: mobile/src/components/SimFriendDraftList.tsx.
 */
const muted = { color: "var(--color-text-secondary)" } as const;

function Photo({ p }: { p: FriendPoolPlayer }) {
  // The pool row carries what the shared league photo reads (id, photo id, name, position, team); the grade fields it does not need.
  return <LeaguePlayerPhoto player={p as unknown as LeaguePlayer} />;
}

export function FriendDraftList({ code, scoring, locked, live = false }: { code: string; scoring: "ppr" | "half" | "std"; locked: boolean; live?: boolean }) {
  const [open, setOpen] = useState(false);
  const [queue, dispatch] = useReducer(simQueueReducer, { ids: [] });
  const [players, setPlayers] = useState<Record<string, FriendPoolPlayer>>({});
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<QueueSaveStatus>("saved");
  const [q, setQ] = useState("");
  const [pos, setPos] = useState("");
  const [found, setFound] = useState<FriendPoolPlayer[] | null>(null);
  const [searchError, setSearchError] = useState("");
  const [searchTry, setSearchTry] = useState(0);
  const [full, setFull] = useState(false);
  const loaded = useRef(false);
  const saver = useRef<QueueSaver | null>(null);

  const remember = useCallback((list: FriendPoolPlayer[]) => setPlayers((cur) => ({ ...cur, ...Object.fromEntries(list.map((p) => [p.id, p])) })), []);

  useEffect(() => {
    const created = createQueueSaver({
      send: async (ids) => {
        try {
          return Boolean((await api.putSimLobbyDraftQueue(code, ids)).ok);
        } catch {
          return false;
        }
      },
      onStatus: setStatus,
    });
    saver.current = created;
    return () => {
      created.dispose();
      saver.current = null;
    };
  }, [code]);

  // Read the saved list once, then the names of the players on it.
  useEffect(() => {
    if (!open || loaded.current) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const res = await api.getSimLobbyDraftQueue(code);
        if (cancelled) return;
        if (!res.ok) throw new Error(res.reason);
        const ids = res.pids ?? [];
        const named = ids.length ? await api.getSimPoolPlayers({ ids, scoring, pageSize: 60 }) : null;
        if (cancelled) return;
        if (named) remember(named.players);
        saver.current?.markSaved(ids);
        dispatch({ type: "set", ids });
        loaded.current = true;
        setState("ready");
      } catch {
        if (!cancelled) setState("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, code, scoring, attempt, remember]);

  useEffect(() => {
    if (loaded.current) saver.current?.request(queue.ids);
  }, [queue.ids]);

  // Search the pool (the best players by draft rank until something is typed).
  useEffect(() => {
    if (!open || state !== "ready") return undefined;
    let cancelled = false;
    const id = window.setTimeout(() => {
      api
        .getSimPoolPlayers({ q: q.trim(), pos, scoring, pageSize: 20 })
        .then((res) => {
          if (cancelled) return;
          if (!res.ok) setSearchError(FRIEND_POOL_ERROR);
          else {
            setSearchError("");
            remember(res.players);
            setFound(res.players);
          }
        })
        .catch((e) => !cancelled && setSearchError(simErrorText(e, FRIEND_POOL_ERROR)));
    }, q ? 300 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [open, state, q, pos, scoring, remember, searchTry]);

  const queued = queue.ids.map((id) => players[id]).filter(Boolean);
  const add = (p: FriendPoolPlayer) => {
    if (queue.ids.length >= SIM_QUEUE_MAX) {
      setFull(true);
      return;
    }
    setFull(false);
    dispatch({ type: "add", id: p.id });
  };

  const header = (
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-base font-bold">{FRIEND_DRAFT_LIST_TITLE}</h2>
      {open && state === "ready" ? <span className="text-caption" style={muted} aria-live="polite">{status === "saving" ? FRIEND_DRAFT_SAVING : status === "failed" ? "Not saved" : FRIEND_DRAFT_SAVED}</span> : null}
    </div>
  );

  if (locked) {
    return <Surface><div className="flex flex-col gap-2">{header}<p className="text-sm" style={muted}>{FRIEND_DRAFT_LOCKED}</p></div></Surface>;
  }
  return (
    <Surface>
      <div className="flex flex-col gap-3" data-testid="friend-draft-list">
        {header}
        <p className="text-sm" style={muted}>{live ? FRIEND_DRAFT_LIST_NOTE_LIVE : FRIEND_DRAFT_LIST_NOTE}</p>
        {!open ? (
          <Button variant="secondary" onClick={() => setOpen(true)}>{FRIEND_DRAFT_LIST_OPEN}</Button>
        ) : state === "loading" ? (
          <SkeletonCard lines={3} />
        ) : state === "error" ? (
          <ErrorState compact message={FRIEND_POOL_ERROR} onRetry={() => { setState("loading"); setAttempt((n) => n + 1); }} />
        ) : (
          <>
            {status === "failed" ? (
              <div className="flex items-center justify-between gap-3" role="alert">
                <span className="text-sm" style={{ color: "var(--color-warning)" }}>{FRIEND_DRAFT_FAILED}</span>
                <Button size="sm" variant="secondary" onClick={() => saver.current?.retry()}>Try again</Button>
              </div>
            ) : null}
            {queued.length === 0 ? null : <p className="text-label font-semibold" style={muted}>{friendQueueNote(queue.ids.length, SIM_QUEUE_MAX)}</p>}
            {queued.length === 0 ? (
              <p className="text-sm" style={muted} data-testid="friend-draft-empty">{FRIEND_DRAFT_LIST_EMPTY}</p>
            ) : (
              <Surface padding="none">
                {queued.map((p, i) => (
                  <ListRow
                    key={p.id}
                    avatar={<Photo p={p} />}
                    title={`${i + 1}. ${p.name}`}
                    titleExtra={<PositionBadge position={p.pos} />}
                    subtitle={friendPlayerLine(p)}
                    trailing={
                      <span className="flex items-center gap-1">
                        <Button size="sm" variant="ghost" aria-label={`Move ${p.name} up`} disabled={i === 0} onClick={() => dispatch({ type: "move", id: p.id, delta: -1 })}>Up</Button>
                        <Button size="sm" variant="ghost" aria-label={`Move ${p.name} down`} disabled={i === queued.length - 1} onClick={() => dispatch({ type: "move", id: p.id, delta: 1 })}>Down</Button>
                        <Button size="sm" variant="ghost" aria-label={`Remove ${p.name}`} onClick={() => dispatch({ type: "remove", id: p.id })}>Remove</Button>
                      </span>
                    }
                    chevron={false}
                  />
                ))}
              </Surface>
            )}
            <Input value={q} placeholder="Search players" aria-label="Search players" onChange={(e) => setQ(e.target.value)} />
            <SegmentedControl ariaLabel="Position" options={FA_POSITIONS.map((o) => ({ key: o.key || "all", label: o.label }))} active={pos || "all"} onChange={(k) => setPos(k === "all" ? "" : k)} />
            {full ? <p role="alert" className="text-sm" style={{ color: "var(--color-warning)" }}>{FRIEND_DRAFT_LIST_FULL}</p> : null}
            {searchError ? <ErrorState compact message={searchError} onRetry={() => { setSearchError(""); setSearchTry((n) => n + 1); }} /> : found === null ? <SkeletonCard lines={3} /> : (
              <Surface padding="none">
                {found.map((p) => {
                  const on = queue.ids.includes(p.id);
                  return (
                    <ListRow
                      key={p.id}
                      avatar={<Photo p={p} />}
                      title={p.name}
                      titleExtra={<PositionBadge position={p.pos} />}
                      subtitle={friendPlayerLine(p)}
                      trailing={on ? <Button size="sm" variant="ghost" aria-label={`Remove ${p.name}`} onClick={() => dispatch({ type: "remove", id: p.id })}>On your list</Button> : <Button size="sm" variant="secondary" aria-label={`Add ${p.name}`} onClick={() => add(p)}>Add</Button>}
                      chevron={false}
                    />
                  );
                })}
              </Surface>
            )}
            <Button variant="ghost" onClick={() => setOpen(false)}>Done</Button>
          </>
        )}
      </div>
    </Surface>
  );
}
