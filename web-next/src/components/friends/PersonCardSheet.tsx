"use client";

import { SkeletonList } from "@/components/Skeleton";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { Button } from "@/components/Button";
import { ErrorState } from "@/components/ErrorState";
import { FriendCrest } from "@/components/friends/FriendCrest";
import { Icon } from "@/components/ui/Icon";
import { ConfirmInPlace } from "@/components/ui/ConfirmInPlace";
import { ListRow, Surface } from "@/components/ui/kit";
import { Sheet } from "@/components/ui/Sheet";
import { api } from "@/lib/api";
import { simErrorText } from "@/lib/simErrorText";
import { FRIENDS_BLOCK, FRIENDS_KEEP, FRIENDS_REMOVE, friendHandle, friendReasonText } from "@/lib/simFriends";
import { createCommandIds } from "@/lib/simLeagues";
import type { SimLobby } from "@/lib/simLobby";
import {
  PERSON_BLOCK_PROMPT,
  PERSON_INVITED,
  PERSON_INVITE_TITLE,
  PERSON_LOAD_ERROR,
  PERSON_MORE,
  PERSON_MORE_TITLE,
  PERSON_LEAGUES_ERROR,
  PERSON_NO_LEAGUES,
  PERSON_REMOVE_PROMPT,
  PERSON_REPORT,
  PERSON_REPORTED,
  PERSON_REPORT_REASONS,
  PERSON_REPORT_TITLE,
  PERSON_UNBLOCK,
  personActions,
  personFacts,
  personMoreKeys,
  personProfilePath,
  personRelationLine,
  personTradePath,
  type PersonAction,
  type PersonCardData,
} from "@/lib/simSocial";
import { useRouter } from "@/lib/useAppRouter";

const muted = { color: "var(--color-text-secondary)" } as const;
type View = "card" | "more" | "report" | "invite" | "trade";

/**
 * THE person card: one sheet for every place a person's name can be tapped (the friends list, a chat message, a lobby seat, a suggestion).
 * Crest, @username, how you know them (and their public rank), up to three facts the server really knows, then what you can do: invite them
 * to one of your open leagues, offer a trade in a friends league you share, see their profile, add them. A quiet "More" holds remove, block or
 * unblock and report. `extra` is room beside those for a place's own tools (the chat's Mute for a commissioner). Mobile twin:
 * mobile/src/components/friends/PersonCardSheet.tsx.
 */
export function PersonCardSheet({ username, open, onClose, extra, onChanged, onRemove, onBlock }: { username: string | null; open: boolean; onClose: () => void; extra?: ReactNode; onChanged?: () => void; /** A page that keeps its own list removes the person through it (so the list updates at once). */ onRemove?: (username: string) => Promise<boolean>; onBlock?: (username: string) => Promise<boolean> }) {
  const router = useRouter();
  const [card, setCard] = useState<PersonCardData | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [view, setView] = useState<View>("card");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [lobbies, setLobbies] = useState<SimLobby[] | null>(null);
  const [lobbiesFailed, setLobbiesFailed] = useState(false);
  const [invited, setInvited] = useState<string[]>([]);
  const ids = useMemo(() => createCommandIds(), []);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!open || !username) return;
    let live = true;
    Promise.resolve()
      .then(() => {
        setState("loading");
        setView("card");
        setNote("");
        setInvited([]);
        return api.getFriendPerson(username);
      })
      .then((res) => {
        if (!live) return;
        if (res.ok && res.person) {
          setCard(res.person);
          setState("ready");
        } else {
          setNote(friendReasonText(res.reason, res.message));
          setState("error");
        }
      })
      .catch((e: unknown) => {
        if (!live) return;
        setNote(simErrorText(e, PERSON_LOAD_ERROR));
        setState("error");
      });
    return () => {
      live = false;
    };
  }, [open, username, attempt]);

  if (!username) return null;
  const handle = friendHandle(card?.username ?? username);

  const run = async (call: () => Promise<{ ok: boolean; reason: string; message?: string }>, after?: () => void) => {
    setBusy(true);
    setNote("");
    try {
      const res = await call();
      if (res.ok) {
        after?.();
        onChanged?.();
      } else setNote(friendReasonText(res.reason, res.message));
    } catch (e) {
      setNote(simErrorText(e));
    } finally {
      setBusy(false);
    }
  };
  const reload = () => setAttempt((n) => n + 1);

  const choose = (a: PersonAction) => {
    if (!card) return;
    if (a.key === "add") void run(() => api.sendFriendRequest(card.username, ids.idFor(`add:${card.username}`)), reload);
    else if (a.key === "accept") void run(() => api.acceptFriendRequest(card.username), reload);
    else if (a.key === "profile" && card.public_id) {
      onClose();
      router.push(personProfilePath(card.public_id));
    } else if (a.key === "trade") {
      if (card.trade_leagues.length === 1) {
        onClose();
        router.push(personTradePath(card.trade_leagues[0]!.id));
      } else setView("trade");
    } else if (a.key === "invite") {
      setView("invite");
      if (lobbies === null) loadLobbies();
    }
  };

  // Empty means the answer came back with no open league; a read that did not go through is its own state, with Try again.
  const loadLobbies = () => {
    setLobbiesFailed(false);
    void api
      .listMySimLobbies()
      .then((res) => {
        if (res.ok === false || !res.lobbies) setLobbiesFailed(true);
        else setLobbies(res.lobbies.filter((l) => l.is_member && !l.started));
      })
      .catch(() => setLobbiesFailed(true));
  };

  const unblock = () =>
    run(async () => {
      const list = await api.getFriendBlocks();
      const row = (list.blocks ?? []).find((b) => b.name.toLowerCase() === (card?.username ?? "").toLowerCase());
      return row ? api.unblockFriend(row.id) : { ok: true, reason: "" };
    }, reload);

  const body = (): ReactNode => {
    if (state === "loading") return <SkeletonList label="this person" count={3} />;
    if (state === "error" || !card) {
      return (
        <div className="flex flex-col gap-3">
          <p role="alert" className="m-0 text-sm" style={muted}>{note || PERSON_LOAD_ERROR}</p>
          <Button variant="secondary" onClick={reload}>Try again</Button>
        </div>
      );
    }
    if (view === "invite") {
      return (
        <div className="flex flex-col gap-3">
          {lobbiesFailed ? <ErrorState compact message={PERSON_LEAGUES_ERROR} onRetry={loadLobbies} /> : null}
          {lobbies === null && !lobbiesFailed ? <SkeletonList label="your leagues" count={3} /> : null}
          {lobbies && lobbies.length === 0 ? <p className="m-0 text-sm" style={muted}>{PERSON_NO_LEAGUES}</p> : null}
          {lobbies && lobbies.length ? (
            <Surface padding="none">
              {lobbies.map((l) => (
                <ListRow
                  key={l.code}
                  title={l.name}
                  subtitle={`${l.seats_filled} of ${l.teams} seats`}
                  trailing={invited.includes(l.code) ? <span className="text-sm font-bold" style={muted}>{PERSON_INVITED}</span> : undefined}
                  onPress={invited.includes(l.code) ? undefined : () => void run(() => api.sendFriendInvites(l.code, [card.username], ids.idFor(`invite:${l.code}:${card.username}`)), () => setInvited((v) => [...v, l.code]))}
                  ariaLabel={`${PERSON_INVITE_TITLE}: ${l.name}`}
                />
              ))}
            </Surface>
          ) : null}
        </div>
      );
    }
    if (view === "trade") {
      return (
        <Surface padding="none">
          {card.trade_leagues.map((l) => (
            <ListRow key={l.id} title={l.name} chevron onPress={() => { onClose(); router.push(personTradePath(l.id)); }} />
          ))}
        </Surface>
      );
    }
    if (view === "report") {
      return (
        <Surface padding="none">
          {PERSON_REPORT_REASONS.map((r) => (
            <ListRow key={r.key} title={r.label} chevron onPress={() => void run(() => api.reportFriendName(card.username, r.key), () => { setNote(PERSON_REPORTED); setView("card"); })} />
          ))}
        </Surface>
      );
    }
    if (view === "more") {
      const keys = personMoreKeys(card);
      return (
        <div className="flex flex-col gap-3">
          {keys.includes("remove") ? (
            <ConfirmInPlace variant="row" mode="ask" label={FRIENDS_REMOVE} prompt={PERSON_REMOVE_PROMPT} confirmLabel={FRIENDS_REMOVE} keepLabel={FRIENDS_KEEP} onConfirm={async () => {
              if (onRemove) {
                const ok = await onRemove(card.username);
                if (ok) onClose();
                return ok;
              }
              await run(() => api.removeFriend(card.username), onClose);
              return true;
            }} testId="person-remove" />
          ) : null}
          {keys.includes("block") ? (
            <ConfirmInPlace variant="row" mode="sheet" label={FRIENDS_BLOCK} prompt={PERSON_BLOCK_PROMPT} confirmLabel={FRIENDS_BLOCK} keepLabel={FRIENDS_KEEP} onConfirm={async () => {
              if (onBlock) {
                const ok = await onBlock(card.username);
                if (ok) onClose();
                return ok;
              }
              await run(() => api.blockFriend(card.username), onClose);
              return true;
            }} testId="person-block" />
          ) : null}
          {keys.includes("unblock") ? <Button variant="secondary" fullWidth loading={busy} onClick={() => void unblock()} data-testid="person-unblock">{PERSON_UNBLOCK}</Button> : null}
          {keys.includes("report") ? <Button variant="secondary" fullWidth onClick={() => setView("report")} data-testid="person-report">{PERSON_REPORT}</Button> : null}
        </div>
      );
    }
    const facts = personFacts(card);
    const actions = personActions(card);
    return (
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <FriendCrest person={card} size={56} />
          <span className="min-w-0">
            <b className="block text-lg" data-testid="person-handle">{handle}</b>
            <span className="block text-sm" style={muted} data-testid="person-relation">{personRelationLine(card)}</span>
          </span>
        </div>
        {facts.length ? (
          <div className="flex justify-around gap-2 text-center" data-testid="person-facts">
            {facts.map((f) => (
              <span key={f.key} className="flex flex-col">
                <b className="text-xl tabular-nums">{f.value}</b>
                <span className="text-xs" style={muted}>{f.label}</span>
              </span>
            ))}
          </div>
        ) : null}
        {actions.length ? (
          <Surface padding="none">
            {actions.map((a) => (
              <ListRow
                key={a.key}
                avatar={<Icon name={a.key === "trade" ? "swap" : a.key === "profile" ? "trophy" : a.key === "invite" ? "plus" : "people"} size="md" />}
                title={a.label}
                subtitle={a.sub}
                chevron
                onPress={() => choose(a)}
                testId={`person-action-${a.key}`}
              />
            ))}
          </Surface>
        ) : null}
        {extra}
        {card.state !== "you" ? (
          <button type="button" className="min-h-11 text-center text-sm font-semibold" style={muted} onClick={() => setView("more")} data-testid="person-more">{PERSON_MORE}</button>
        ) : null}
      </div>
    );
  };

  const title = view === "invite" ? PERSON_INVITE_TITLE : view === "report" ? PERSON_REPORT_TITLE : view === "more" ? PERSON_MORE_TITLE : view === "trade" ? "Pick a league" : handle;
  return (
    <Sheet open={open} onClose={onClose} title={title} hideTitle={view === "card"} size="sm" testId="person-card">
      <div className="flex flex-col gap-3">
        {view !== "card" ? (
          <button type="button" className="min-h-11 self-start text-sm font-semibold" style={{ color: "var(--color-accent)" }} onClick={() => setView("card")}>
            <Icon name="chevron-left" size="sm" /> {handle}
          </button>
        ) : null}
        {body()}
        {note && state === "ready" ? <p role="status" className="m-0 text-sm" style={muted} data-testid="person-note">{note}</p> : null}
      </div>
    </Sheet>
  );
}
