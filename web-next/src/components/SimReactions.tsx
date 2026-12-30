"use client";

import { useCallback, useRef, useState } from "react";

import { Button } from "@/components/Button";
import { Chip } from "@/components/ui/Chip";
import { Sheet } from "@/components/ui/Sheet";
import { Tag } from "@/components/ui/Tag";
import { api } from "@/lib/api";
import { createSingleFlight } from "@/lib/latestRequest";
import { simErrorText } from "@/lib/simErrorText";
import {
  REACT_DONE,
  REACT_ERROR,
  REACT_HIDDEN_NOTE,
  REACT_HIDE,
  REACT_LABEL,
  REACT_MUTE_ERROR,
  REACT_SHOW,
  REACT_TAKE_BACK,
  REACT_TITLE,
  choicesFor,
  currentBlock,
  myMatchup,
  reactionOutcome,
  reactionTags,
  showsControl,
  type ReactionsBlock,
  type ReactionsResponse,
} from "@/lib/simReactions";

const muted = { color: "var(--color-text-secondary)" } as const;

export type ReactionsState = {
  block: ReactionsBlock | undefined;
  busy: boolean;
  error: string;
  clearError: () => void;
  /** Send (or, with null, take back) a reaction. Resolves true when the server took it. A second call while one is out is ignored. */
  send: (week: number, reactionId: string | null) => Promise<boolean>;
  /** Hide or show reactions for this person, then read the league again. */
  setMuted: (value: boolean) => Promise<boolean>;
};

/**
 * Quick reactions on a league page (twin of mobile/src/components/SimReactions.tsx). The page's own read brings the block; a send answers
 * with the new block, which is drawn until the page reads again. One request at a time, so a double tap sends once. Mobile twin: same API.
 */
export function useReactions(leagueId: string, fromPage: ReactionsBlock | undefined, reload: () => void): ReactionsState {
  const [sent, setSent] = useState<{ base: ReactionsBlock | undefined; block: ReactionsBlock } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const flight = useRef(createSingleFlight());

  const run = useCallback(
    async (call: () => Promise<ReactionsResponse>, failure: string, onDone: (res: ReactionsResponse) => void): Promise<boolean> => {
      const started = flight.current.run(async () => {
        setBusy(true);
        setError("");
        try {
          const res = await call();
          if (res.ok) {
            onDone(res);
            return true;
          }
          const out = reactionOutcome(res);
          setError(out.kind === "error" ? out.message : failure);
        } catch (e) {
          setError(simErrorText(e, failure));
        } finally {
          setBusy(false);
        }
        return false;
      });
      return started ? await started : false;
    },
    [],
  );

  const send = useCallback(
    (week: number, reactionId: string | null) =>
      run(() => api.sendLeagueReaction(leagueId, week, reactionId), REACT_ERROR, (res) => {
        const out = reactionOutcome(res);
        if (out.kind === "done") setSent({ base: fromPage, block: out.block });
      }),
    [run, leagueId, fromPage],
  );
  const setMuted = useCallback(
    (value: boolean) => run(() => api.setLeagueReactionsMuted(value), REACT_MUTE_ERROR, () => reload()),
    [run, reload],
  );
  return { block: currentBlock(fromPage, sent), busy, error, clearError: () => setError(""), send, setMuted };
}

/**
 * What a game carries: the reactions that were sent (short tags) and one small React control. `when` is "before" for this week's game
 * and "after" for last week's result. A muted person sees one quiet line with a way back. Nothing at all when there is nothing to show.
 */
export function ReactionRow({ rx, week, when, opponent, opponentIsPerson }: { rx: ReactionsState; week: number | null | undefined; when: "before" | "after"; opponent: string; opponentIsPerson: boolean }) {
  const [open, setOpen] = useState(false);
  const block = rx.block;
  if (!block) return null;
  if (block.muted) {
    if (when !== "before" || !opponentIsPerson) return null;
    return (
      <div className="flex flex-wrap items-center gap-2" data-testid="reactions-hidden">
        <span className="text-sm" style={muted}>{REACT_HIDDEN_NOTE}</span>
        <Button variant="ghost" size="sm" loading={rx.busy} onClick={() => void rx.setMuted(false)}>{REACT_SHOW}</Button>
        {rx.error ? <p role="alert" className="w-full text-sm" style={muted}>{rx.error}</p> : null}
      </div>
    );
  }
  const m = myMatchup(block, week, when);
  const tags = m ? reactionTags(m) : [];
  const can = showsControl(block, m);
  if (!m || (tags.length === 0 && !can)) return null;
  const mine = m.mine?.id ?? null;
  const close = () => {
    setOpen(false);
    rx.clearError();
  };
  const pick = async (id: string) => {
    if (await rx.send(m.week, id)) setOpen(false);
  };
  const takeBack = async () => {
    if (await rx.send(m.week, null)) setOpen(false);
  };
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid={`reactions-${when}`}>
      {tags.map((t) => <Tag key={t} label={t} tone={t.startsWith("You:") ? "accent" : "neutral"} style={{ maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis" }} />)}
      {can ? <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>{REACT_LABEL}</Button> : null}
      {can ? (
        <Sheet
          open={open}
          onClose={close}
          title={REACT_TITLE}
          description={`To ${opponent}`}
          size="sm"
          footer={mine ? <Button variant="secondary" fullWidth loading={rx.busy} onClick={() => void takeBack()}>{REACT_TAKE_BACK}</Button> : <Button fullWidth variant="secondary" onClick={close}>{REACT_DONE}</Button>}
        >
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Pick a reaction">
              {choicesFor(block, m).map((o) => (
                <Chip key={o.id} selected={mine === o.id} disabled={rx.busy} onPress={() => void pick(o.id)}>{o.text}</Chip>
              ))}
            </div>
            {rx.busy ? <p className="text-sm" role="status" style={muted}>Sending</p> : null}
            {rx.error ? <p role="alert" className="text-sm" style={muted}>{rx.error}</p> : null}
            <Button variant="ghost" size="sm" disabled={rx.busy} onClick={() => void rx.setMuted(true).then((ok) => ok && setOpen(false))}>{REACT_HIDE}</Button>
          </div>
        </Sheet>
      ) : null}
    </div>
  );
}
