"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";

import { api } from "@/lib/api";
import { createLatestGate } from "@/lib/latestRequest";
import {
  CHAT_OFFLINE_SEND,
  chatAbsent,
  chatGone,
  chatReduce,
  initialChat,
  needsTerms,
  newPending,
  pollDelay,
  readPoint,
  sendOutcome,
  shouldPoll,
  type ChatPending,
  type ChatReadResponse,
  type ChatState,
  type SendOutcome,
} from "@/lib/simChat";
import { createCommandIds, isLeaguesOff } from "@/lib/simLeagues";
import { simErrorText } from "@/lib/simErrorText";

export type ChatPhase = "loading" | "ready" | "error" | "terms" | "absent" | "gone";

export interface ChatTermsInfo {
  version: string;
  points: string[];
  changed: boolean;
}

/** Whether the page is in front: visible and focused. Polling runs only then. */
export function useChatActive(): boolean {
  const read = () => typeof document !== "undefined" && document.visibilityState === "visible" && (typeof document.hasFocus !== "function" || document.hasFocus());
  const [active, setActive] = useState(read);
  useEffect(() => {
    const update = () => setActive(read());
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    update();
    return () => {
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
    };
  }, []);
  return active;
}

/**
 * THE place the username gate is called. Another branch (feat/usernames) is building `requireUsername(action, label)`; when it is on main this
 * function becomes `return requireUsername("chat", "Save and chat")` (resolves true when the person has a username and may go on, false when
 * they backed out). Until then everybody passes. Nothing else in the chat calls a username check.
 */
export async function chatUsernameGate(): Promise<boolean> {
  return true;
}

/**
 * The whole chat of one league: the first page, older pages, polling `since` (only while the page is in front, slower when nothing happens,
 * never two reads at once), sending with a stable `command_id`, and marking read what was on screen. The pure steps are lib/simChat.ts.
 * Message text is never logged and never goes to analytics or error reports: it only lives in this state.
 */
export function useChatStore(leagueId: string) {
  const [state, dispatch] = useReducer(chatReduce, undefined, initialChat);
  const [phase, setPhase] = useState<ChatPhase>("loading");
  const [error, setError] = useState("");
  const [terms, setTerms] = useState<ChatTermsInfo | null>(null);
  const [olderState, setOlderState] = useState<"idle" | "loading" | "failed">("idle");
  const [tick, setTick] = useState(0);
  const active = useChatActive();

  const stateRef = useRef<ChatState>(state);
  const phaseRef = useRef<ChatPhase>(phase);
  const reading = useRef(false);
  const lastRead = useRef(0);
  const marking = useRef(false);
  const sending = useRef(new Set<string>());
  const ids = useRef(createCommandIds());
  const seq = useRef(0);
  const gate = useRef(createLatestGate());
  useEffect(() => {
    stateRef.current = state;
    phaseRef.current = phase;
  });
  useEffect(() => {
    const g = gate.current;
    return () => g.cancel();
  }, []);

  const apply = useCallback((res: ChatReadResponse | null): "ok" | "stop" => {
    if (!res) return "ok";
    if (chatAbsent(res)) {
      setPhase("absent");
      return "stop";
    }
    if (chatGone(res)) {
      setPhase("gone");
      return "stop";
    }
    if (needsTerms(res.reason)) {
      setTerms({ version: res.terms?.version ?? "", points: res.terms?.points ?? [], changed: res.reason === "terms_changed" });
      setPhase("terms");
      return "stop";
    }
    return "ok";
  }, []);

  const first = useCallback(() => {
    const current = gate.current.begin();
    reading.current = true;
    api
      .getLeagueChat(leagueId)
      .then((res) => {
        if (!current()) return;
        if (apply(res) === "stop") return;
        if (!res.ok) {
          setError(simErrorText({ status: 200, message: res.message }, "Could not load the chat. Try again."));
          setPhase("error");
          return;
        }
        dispatch({ type: "first", res });
        setPhase("ready");
      })
      .catch((e) => {
        if (!current()) return;
        if (isLeaguesOff(e)) {
          setPhase("absent");
          return;
        }
        setError(simErrorText(e, "Could not load the chat. Try again."));
        setPhase("error");
      })
      .finally(() => {
        if (current()) reading.current = false;
      });
  }, [apply, leagueId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a new league starts from loading
    setPhase("loading");
    dispatch({ type: "setOff", off: false });
    lastRead.current = 0;
    first();
  }, [first]);

  const reload = useCallback(() => {
    setPhase("loading");
    first();
  }, [first]);

  const loadOlder = useCallback(() => {
    const s = stateRef.current;
    if (!s.hasMore || s.nextBefore === null) return;
    if (reading.current) return; // never two reads at once: the next scroll or tap asks again
    const current = gate.current.begin();
    reading.current = true;
    setOlderState("loading");
    api
      .getLeagueChat(leagueId, { before: s.nextBefore })
      .then((res) => {
        if (!current()) return;
        if (!res.ok) {
          setOlderState("failed");
          return;
        }
        dispatch({ type: "older", res });
        setOlderState("idle");
      })
      .catch(() => {
        if (current()) setOlderState("failed");
      })
      .finally(() => {
        if (current()) reading.current = false;
      });
  }, [leagueId]);

  const poll = useCallback(() => {
    if (reading.current || phaseRef.current !== "ready") return;
    const current = gate.current.begin();
    reading.current = true;
    api
      .getLeagueChat(leagueId, { since: stateRef.current.latest })
      .then((res) => {
        if (!current()) return;
        if (apply(res) === "stop") return;
        if (!res.ok) {
          dispatch({ type: "pollFailed" });
          return;
        }
        dispatch({ type: "poll", res });
      })
      .catch((e) => {
        if (!current()) return;
        if (isLeaguesOff(e)) setPhase("absent");
        else dispatch({ type: "pollFailed" });
      })
      .finally(() => {
        if (current()) reading.current = false;
      });
  }, [apply, leagueId]);

  // The next read: about every 5 seconds, slower when nothing happens, none while the page is in the background.
  useEffect(() => {
    if (phase !== "ready" || !shouldPoll(active, active, state.off)) return undefined;
    const id = window.setTimeout(poll, pollDelay(state.quiet));
    return () => window.clearTimeout(id);
  }, [phase, active, state.off, state.quiet, state.failures, tick, poll]);

  // Coming back to the page: one read at once.
  const wasActive = useRef(active);
  useEffect(() => {
    if (active && !wasActive.current && phaseRef.current === "ready") poll();
    wasActive.current = active;
  }, [active, poll]);

  /** Tell the server what was really on screen: the highest id in view past the read point. Only while the page is in front. */
  const markVisible = useCallback(
    (visibleIds: readonly number[]) => {
      if (!shouldPoll(active, active) || phaseRef.current !== "ready" || marking.current) return;
      const point = readPoint(visibleIds, lastRead.current);
      if (point === null) return;
      marking.current = true;
      api
        .markLeagueChatRead(leagueId, point)
        .then((res) => {
          if (res.ok) lastRead.current = Math.max(lastRead.current, point);
        })
        .catch(() => undefined)
        .finally(() => {
          marking.current = false;
        });
    },
    [active, leagueId],
  );

  const post = useCallback(
    async (p: ChatPending): Promise<SendOutcome | null> => {
      if (sending.current.has(p.key)) return null;
      sending.current.add(p.key);
      dispatch({ type: "pendingState", key: p.key, state: "sending" });
      try {
        const out = sendOutcome(await api.sendLeagueChat(leagueId, p.text, p.command_id));
        ids.current.settle(p.key);
        if (out.kind === "sent") dispatch({ type: "sent", key: p.key, message: out.message });
        else dispatch({ type: "removePending", key: p.key });
        if (out.kind === "terms" || out.kind === "closed") reload();
        return out;
      } catch (e) {
        if (isLeaguesOff(e)) {
          ids.current.settle(p.key);
          dispatch({ type: "removePending", key: p.key });
          setPhase("absent");
          return null;
        }
        // A network failure: it stays with "Not sent", and Try again uses the same command_id, so it is stored once.
        dispatch({ type: "pendingState", key: p.key, state: "failed" });
        return { kind: "refused", reason: CHAT_OFFLINE_SEND, calm: true, code: "offline" };
      } finally {
        sending.current.delete(p.key);
      }
    },
    [leagueId, reload],
  );

  /** Show the message at once as sending, then send it. Resolves with how it went (null when it was shown and is still out, or ignored). */
  const send = useCallback(
    async (text: string): Promise<SendOutcome | null> => {
      const body = text.trim();
      if (!body) return null;
      if (!(await chatUsernameGate())) return null; // the ONE username gate call (see chatUsernameGate)
      const key = `send:${++seq.current}`;
      const command = ids.current.idFor(key);
      const p = newPending(body, command, new Date().toISOString(), key);
      dispatch({ type: "addPending", pending: p });
      return post(p);
    },
    [post],
  );

  const retry = useCallback(
    (key: string) => {
      const p = stateRef.current.pending.find((x) => x.key === key);
      return p ? post(p) : Promise.resolve(null);
    },
    [post],
  );

  const discard = useCallback((key: string) => {
    ids.current.settle(key);
    dispatch({ type: "removePending", key });
  }, []);

  const wake = useCallback(() => setTick((n) => n + 1), []);

  return { state, phase, error, terms, olderState, active, dispatch, reload, loadOlder, markVisible, send, retry, discard, wake, setPhase };
}
