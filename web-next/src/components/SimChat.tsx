"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { Button, ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { SkeletonCard } from "@/components/Skeleton";
import { PersonCardSheet } from "@/components/friends/PersonCardSheet";
import { ChatActionSheet, ChatBlockSheet, ChatBlockedSheet, ChatComposer, ChatGlyph, ChatMessageRow, ChatPendingRow, ChatReportSheet, ChatRulesSheet, ChatTermsSheet } from "@/components/SimChatParts";
import { useChatStore, useVisibleTop } from "@/components/SimChatHooks";
import { useLeagueToast, useNow } from "@/components/SimLeagueHooks";
import { SimTeamLogo } from "@/components/SimTeamIdentity";
import { Icon } from "@/components/ui/Icon";
import { ListRow } from "@/components/ui/ListRow";
import { Menu, type MenuItem } from "@/components/ui/Menu";
import { Surface } from "@/components/ui/Surface";
import { Tag } from "@/components/ui/Tag";
import { useFormDraft } from "@/lib/formDraft";
import { api } from "@/lib/api";
import { motionSafeScrollBehavior } from "@/lib/scrollBehavior";
import {
  CHAT_ACTION_FAILED,
  CHAT_ACTION_MUTE,
  CHAT_ACTION_UNMUTE,
  CHAT_AGREE,
  CHAT_UNDER_13_TITLE,
  UNDER_13_MARK,
  CHAT_BLOCK_DONE,
  CHAT_DELETE_DONE,
  CHAT_EMPTY,
  CHAT_FINISHED_NOTE,
  CHAT_GONE_NOTE,
  CHAT_GONE_TITLE,
  CHAT_LIVE_REGION,
  CHAT_LOAD_ERROR,
  CHAT_MENU_BLOCKED,
  CHAT_MENU_LABEL,
  CHAT_MENU_OFF_ALL,
  CHAT_MENU_OFF_HERE,
  CHAT_MENU_RULES,
  CHAT_MUTED_NOTE,
  CHAT_MUTE_DONE,
  CHAT_NEW_MESSAGES,
  CHAT_OFF_NOTE,
  CHAT_OFF_TITLE,
  CHAT_OLDER,
  CHAT_OLDER_FAILED,
  CHAT_OLDER_LOADING,
  CHAT_REPORT_DONE,
  CHAT_TITLE,
  CHAT_TURN_ON,
  CHAT_UNAVAILABLE_NOTE,
  CHAT_UNAVAILABLE_TITLE,
  CHAT_UNBLOCK_DONE,
  CHAT_UNMUTE_DONE,
  announceText,
  arrivedFromOthers,
  chatPath,
  chatRows,
  entryBadgeLabel,
  entryLine,
  placeholderFor,
  personPlace,
  pollNotice,
  reasonText,
  unreadBadge,
  type ChatActionKey,
  type ChatAvailability,
  type ChatMessage,
  type ChatReadResponse,
} from "@/lib/simChat";
import { birthBody, type BirthPick } from "@/lib/simBirth";
import { isLeaguesOff, type LeagueHomeResponse } from "@/lib/simLeagues";
import { simErrorText } from "@/lib/simErrorText";

const NEAR_BOTTOM = 80;
const NEAR_TOP = 48;

// ------------------------------------------------------------------------------------------------- the league card

/**
 * The chat card on the league page: nothing renders and nothing is asked unless the league answer has `chat.available` (the flag is off
 * otherwise). One light read gives the newest message and the unread count.
 */
export function SimChatEntry({ leagueId, chat }: { leagueId: string; chat: ChatAvailability | null | undefined }) {
  if (!chat?.available) return null;
  return <ChatEntryCard leagueId={leagueId} />;
}

function ChatEntryCard({ leagueId }: { leagueId: string }) {
  const [read, setRead] = useState<ChatReadResponse | null>(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let live = true;
    api
      .getLeagueChat(leagueId, { limit: 1 })
      .then((res) => {
        if (!live) return;
        if (res.ok === false && (res.reason === "chat_not_available" || res.reason === "chat_unavailable")) setHidden(true);
        else setRead(res);
      })
      .catch((e) => {
        if (live && isLeaguesOff(e)) setHidden(true);
      });
    return () => {
      live = false;
    };
  }, [leagueId]);
  if (hidden) return null;
  const badge = read?.ok ? unreadBadge(read.unread, read.unread_more) : null;
  return (
    <Surface padding="none">
      <ListRow
        avatar={<ChatGlyph />}
        title="League chat"
        subtitle={entryLine(read)}
        trailing={badge ? <Tag label={badge} tone="accent" /> : undefined}
        href={chatPath(leagueId)}
        ariaLabel={`League chat${badge ? `, ${entryBadgeLabel(badge)}` : ""}`}
        testId="chat-entry"
      />
    </Surface>
  );
}

// ------------------------------------------------------------------------------------------------- the page

export function SimLeagueChat({ id }: { id: string }) {
  const store = useChatStore(id);
  const toast = useLeagueToast();
  const now = useNow(60000);
  const { state, phase } = store;

  // The chat read says the name, the status and whether you are the commissioner. The league page is asked only when it does not (an older
  // server) or when a person's card needs the standings.
  const [home, setHome] = useState<LeagueHomeResponse | null>(null);
  const asked = useRef(false);
  const info = state.league;
  const infoKnown = Boolean(info) && typeof info?.commissioner === "boolean";
  const [person, setPerson] = useState<ChatMessage | null>(null);
  const needHome = (state.loaded && !infoKnown) || person !== null;
  useEffect(() => {
    if (!needHome || home || asked.current) return;
    asked.current = true;
    let live = true;
    api
      .getLeagueHome(id)
      .then((res) => {
        if (live) setHome(res);
      })
      .catch(() => {
        asked.current = false;
      });
    return () => {
      live = false;
      asked.current = false;
    };
  }, [needHome, home, id]);
  const league = (infoKnown ? info : (home?.league as { name?: string; status?: string } | undefined)) ?? undefined;
  const commissioner = infoKnown ? Boolean(info?.commissioner) : Boolean(home?.friend?.is_host);
  // The server tells the commissioner (only them) which teams are muted, so the menu shows exactly one of Mute and Let them chat again.
  const mutedKnown = state.mutedTeams !== null;
  const mutedTeams = useMemo<ReadonlySet<string>>(() => new Set(state.mutedTeams ?? []), [state.mutedTeams]);
  const finished = league?.status === "complete";

  const [draft, setDraft] = useFormDraft(`chat:${id}`, "");
  const [reason, setReason] = useState("");
  const [calm, setCalm] = useState(false);
  const [holding, setHolding] = useState<ChatMessage | null>(null);
  const [reporting, setReporting] = useState<ChatMessage | null>(null);
  const [blocking, setBlocking] = useState<ChatMessage | null>(null);
  const [blockedOpen, setBlockedOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [termsOpen, setTermsOpen] = useState(true);
  const [unseen, setUnseen] = useState(0);
  const [announce, setAnnounce] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);

  const page = useRef<HTMLElement>(null);
  useVisibleTop(page);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const anchor = useRef<{ height: number; top: number; firstId: number } | null>(null);
  const prevMessages = useRef<ChatMessage[]>([]);

  const toBottom = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    stick.current = true;
    setUnseen(0);
    el.scrollTo?.({ top: el.scrollHeight, behavior: motionSafeScrollBehavior() });
    if (!el.scrollTo) el.scrollTop = el.scrollHeight;
  }, []);

  // What is really on screen is what gets marked read.
  const markVisible = store.markVisible;
  const reportVisible = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const seen: number[] = [];
    el.querySelectorAll<HTMLElement>("[data-mid]").forEach((n) => {
      const r = n.getBoundingClientRect();
      if (r.top >= box.top - 1 && r.bottom <= box.bottom + 1) seen.push(Number(n.dataset.mid));
    });
    markVisible(seen);
  }, [markVisible]);

  const loadOlder = store.loadOlder;
  const firstMessage = store.state.messages[0]?.id;
  const requestOlder = useCallback(() => {
    const el = scroller.current;
    if (el && firstMessage !== undefined) anchor.current = { height: el.scrollHeight, top: el.scrollTop, firstId: firstMessage };
    loadOlder();
  }, [loadOlder, firstMessage]);

  const frame = useRef(0);
  const onScroll = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM;
    stick.current = near;
    if (near) setUnseen(0);
    if (el.scrollTop < NEAR_TOP && store.state.hasMore && store.olderState === "idle") requestOlder();
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(reportVisible);
  }, [reportVisible, requestOlder, store.state.hasMore, store.olderState]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const rows = useMemo(() => chatRows(state.messages, state.pending, now), [state.messages, state.pending, now]);
  const firstId = state.messages[0]?.id;

  // Keep the view still when older messages land above, stay at the bottom when already there.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const a = anchor.current;
    if (a && firstId !== undefined && firstId < a.firstId) {
      el.scrollTop = a.top + (el.scrollHeight - a.height);
      anchor.current = null;
      return;
    }
    if (stick.current) el.scrollTop = el.scrollHeight;
  }, [state.messages, state.pending, phase, firstId]);
  useEffect(() => {
    if (store.olderState === "failed") anchor.current = null;
  }, [store.olderState]);

  // New messages from others: a polite announcement once per batch, and the button when you are reading higher up.
  useEffect(() => {
    const before = prevMessages.current;
    prevMessages.current = state.messages;
    if (before.length === 0) return;
    const top = before.reduce((n, m) => Math.max(n, m.id), 0);
    const arrived = arrivedFromOthers(before, state.messages).filter((m) => m.id > top);
    if (arrived.length === 0) return;
    setAnnounce(announceText(arrived));
    if (!stick.current) setUnseen((n) => n + arrived.length);
  }, [state.messages]);
  useEffect(() => {
    if (!announce) return undefined;
    const t = window.setTimeout(() => setAnnounce(""), 6000);
    return () => window.clearTimeout(t);
  }, [announce]);

  useEffect(() => {
    const raf = requestAnimationFrame(reportVisible);
    return () => cancelAnimationFrame(raf);
  }, [state.messages, store.active, reportVisible]);

  // ---- sending
  const sendDraft = async () => {
    const text = draft;
    if (!text.trim()) return;
    stick.current = true;
    setDraft("");
    setReason("");
    const out = await store.send(text);
    if (!out) return;
    if (out.kind === "refused" && out.code === "offline") {
      setReason(out.reason);
      setCalm(true);
      return;
    }
    if (out.kind === "sent") {
      store.wake();
      return;
    }
    setDraft((now) => (now.trim() ? `${text} ${now}` : text));
    setReason(out.reason);
    setCalm(out.kind === "refused" ? out.calm : true);
    input.current?.focus();
  };

  // ---- message actions
  const act = async (key: ChatActionKey, m: ChatMessage) => {
    if (key === "report") setReporting(m);
    else if (key === "block") setBlocking(m);
    else if (key === "delete") {
      try {
        const res = await api.chatMessageAction(id, m.id, "delete");
        if (res.ok) {
          store.dispatch({ type: "removeId", id: m.id });
          toast.say(CHAT_DELETE_DONE, "success");
        } else toast.say(reasonText(res), "error");
      } catch (e) {
        toast.say(simErrorText(e, CHAT_ACTION_FAILED), "error");
      }
    } else if (key === "mute" || key === "unmute") {
      const team = m.from?.team_id;
      if (!team) return;
      try {
        const res = await api.muteLeagueChat(id, team, key === "mute");
        if (res.ok) {
          store.dispatch({ type: "teamMuted", teamId: team, muted: key === "mute" });
          toast.say(key === "mute" ? CHAT_MUTE_DONE : CHAT_UNMUTE_DONE, "success");
        } else toast.say(reasonText(res), "error");
      } catch (e) {
        toast.say(simErrorText(e, CHAT_ACTION_FAILED), "error");
      }
    }
  };

  const submitReport = async (why: string): Promise<string> => {
    const m = reporting;
    if (!m) return "";
    try {
      const res = await api.chatMessageAction(id, m.id, "report", why);
      if (!res.ok) return reasonText(res);
      store.dispatch({ type: "removeId", id: m.id });
      setReporting(null);
      toast.say(CHAT_REPORT_DONE, "success");
      return "";
    } catch (e) {
      return simErrorText(e, CHAT_ACTION_FAILED);
    }
  };

  const submitBlock = async (): Promise<string> => {
    const m = blocking;
    if (!m) return "";
    try {
      const res = await api.chatMessageAction(id, m.id, "block");
      if (!res.ok) return reasonText(res);
      if (m.from?.team_id) store.dispatch({ type: "removeTeam", teamId: m.from.team_id });
      else store.dispatch({ type: "removeId", id: m.id });
      setBlocking(null);
      toast.say(CHAT_BLOCK_DONE, "success");
      return "";
    } catch (e) {
      return simErrorText(e, CHAT_ACTION_FAILED);
    }
  };

  // ---- page menu
  const turnOff = async (everywhere: boolean) => {
    try {
      const res = everywhere ? await api.setAllChatsOff(true) : await api.setLeagueChatOff(id, true);
      if (res.ok) store.dispatch({ type: "setOff", off: true });
      else toast.say(reasonText(res), "error");
    } catch (e) {
      toast.say(simErrorText(e, CHAT_ACTION_FAILED), "error");
    }
  };
  const turnOn = async () => {
    try {
      let res = await api.setLeagueChatOff(id, false);
      if (res.ok) {
        // Off everywhere is a separate switch: when this league's own switch is on and chat is still off, turn that one on too.
        const check = await api.getLeagueChat(id, { limit: 1 });
        if (check.ok && check.off) res = await api.setAllChatsOff(false);
      }
      if (res.ok) store.reload();
      else toast.say(reasonText(res), "error");
    } catch (e) {
      toast.say(simErrorText(e, CHAT_ACTION_FAILED), "error");
    }
  };
  const menuItems: MenuItem[] = [
    { key: "off-here", icon: "bell", label: CHAT_MENU_OFF_HERE, onSelect: () => void turnOff(false) },
    { key: "off-all", icon: "bell", label: CHAT_MENU_OFF_ALL, onSelect: () => void turnOff(true) },
    { key: "blocked", icon: "people", label: CHAT_MENU_BLOCKED, onSelect: () => setBlockedOpen(true) },
    { key: "rules", icon: "info", label: CHAT_MENU_RULES, onSelect: () => setRulesOpen(true) },
  ];

  const agree = async (birth: BirthPick | null): Promise<string> => {
    try {
      const version = store.terms?.version || (await api.getChatTerms()).version || "";
      const res = await api.acceptChatTerms(version, birth ? birthBody(birth) : null);
      if (res.reason === "under_13") return UNDER_13_MARK;
      if (!res.ok) return reasonText(res);
      store.reload();
      return "";
    } catch (e) {
      return simErrorText(e, CHAT_ACTION_FAILED);
    }
  };

  const header = (
    <header className="sim-chat-top">
      <Link href={`/sim-leagues/${encodeURIComponent(id)}`} className="sim-chat-back" aria-label="Back to the league" data-testid="chat-back">
        <Icon name="chevron-left" size="md" />
      </Link>
      <h1 className="sim-chat-title">
        {league?.name ? <SimTeamLogo name={info?.team_name || league.name} seat={infoKnown ? info?.team_id : null} size="row" /> : null}
        <span className="min-w-0 break-words">{league?.name || CHAT_TITLE}</span>
        {league?.name ? <span className="sim-chat-sr">{CHAT_TITLE}</span> : null}
      </h1>
      {phase === "ready" ? <Menu label={CHAT_MENU_LABEL} trigger={<Icon name="more" size="md" />} items={menuItems} testId="chat-page-menu" /> : null}
    </header>
  );
  const inPage = (children: ReactNode, busy = false) => (
    <main ref={page} className="sim-chat-page" aria-busy={busy || undefined}>
      {header}
      <div className="sim-chat-body">{children}</div>
    </main>
  );

  if (phase === "absent") return inPage(<EmptyState title={CHAT_UNAVAILABLE_TITLE} subtitle={CHAT_UNAVAILABLE_NOTE} centered />);
  if (phase === "gone") {
    return inPage(
      <EmptyState title={CHAT_GONE_TITLE} subtitle={CHAT_GONE_NOTE} centered>
        <ButtonLink href="/sim-leagues" variant="secondary">Leagues</ButtonLink>
      </EmptyState>,
    );
  }
  if (phase === "under_13") return inPage(<EmptyState title={CHAT_UNDER_13_TITLE} subtitle={store.error || reasonText({ reason: "under_13" })} centered />);
  if (phase === "loading") return inPage(<SkeletonCard lines={5} />, true);
  if (phase === "error") return inPage(<ErrorState compact message={store.error || CHAT_LOAD_ERROR} onRetry={store.reload} />);
  if (phase === "terms") {
    return inPage(
      <>
        <EmptyState title="Chat with your league" subtitle="Read the chat rules once, then you are in." centered>
          <Button onClick={() => setTermsOpen(true)}>{CHAT_AGREE}</Button>
        </EmptyState>
        <ChatTermsSheet open={termsOpen} onClose={() => setTermsOpen(false)} points={store.terms?.points ?? []} changed={store.terms?.changed ?? false} onAgree={agree} />
      </>,
    );
  }

  const notice = pollNotice(state.failures);
  return (
    <main ref={page} className="sim-chat-page" data-testid="chat-page">
      {header}
      {notice ? <div className="sim-chat-notice"><RefreshFailedStrip text={notice} onRetry={store.pollNow} /></div> : null}
      {state.off ? (
        <div className="sim-chat-body">
          <EmptyState title={CHAT_OFF_TITLE} subtitle={CHAT_OFF_NOTE} centered>
            <Button onClick={() => void turnOn()} data-testid="chat-turn-on">{CHAT_TURN_ON}</Button>
          </EmptyState>
        </div>
      ) : (
        <section className="sim-chat" aria-label={CHAT_TITLE} data-testid="chat-panel">
          <div ref={scroller} className="sim-chat-scroll" onScroll={onScroll} tabIndex={0} role="region" aria-label="Messages" data-testid="chat-scroll">
            {state.hasMore ? (
              <Button type="button" className="sim-chat-older" variant="ghost" size="sm" loading={store.olderState === "loading"} onClick={requestOlder} data-testid="chat-older">
                {store.olderState === "loading" ? CHAT_OLDER_LOADING : store.olderState === "failed" ? CHAT_OLDER_FAILED : CHAT_OLDER}
              </Button>
            ) : null}
            {rows.length === 0 ? <p className="sim-chat-empty" data-testid="chat-empty">{CHAT_EMPTY}</p> : null}
            {rows.map((r) =>
              r.kind === "day" ? (
                <div key={r.key} className="sim-chat-day" role="separator" aria-label={r.label}>{r.label}</div>
              ) : r.kind === "message" ? (
                <ChatMessageRow key={r.key} row={r} commissioner={commissioner} mutedTeams={mutedTeams} mutedKnown={mutedKnown} onAction={(k, m) => void act(k, m)} onHold={setHolding} onPerson={setPerson} />
              ) : (
                <ChatPendingRow key={r.key} pending={r.pending} onRetry={() => void store.retry(r.pending.key)} onRemove={() => store.discard(r.pending.key)} />
              ),
            )}
          </div>
          {unseen > 0 ? (
            <Button type="button" size="sm" className="sim-chat-new" onClick={toBottom} data-testid="chat-new-messages">{CHAT_NEW_MESSAGES}</Button>
          ) : null}
          {finished ? <p className="sim-chat-note" data-testid="chat-finished">{CHAT_FINISHED_NOTE}</p> : null}
          {state.muted || !state.canSend ? (
            <p className="sim-chat-note" role="status" data-testid="chat-muted">{CHAT_MUTED_NOTE}</p>
          ) : (
            <ChatComposer value={draft} onChange={setDraft} onSend={() => void sendDraft()} placeholder={placeholderFor(league?.name)} max={state.maxChars} reason={reason} calm={calm} inputRef={input} />
          )}
        </section>
      )}
      <div className="sim-chat-sr" role="status" aria-live="polite" aria-atomic="true" aria-label={CHAT_LIVE_REGION} data-testid="chat-live">{announce}</div>
      <ChatActionSheet message={holding} commissioner={commissioner} mutedTeams={mutedTeams} mutedKnown={mutedKnown} onClose={() => setHolding(null)} onAction={(k, m) => void act(k, m)} />
      {/* A name or crest tap opens THE person card (lib/simSocial.ts); the commissioner's mute stays on it. A message with no username keeps the old sheet. */}
      {person?.from?.username ? (
        <PersonCardSheet
          username={person.from.username}
          open
          onClose={() => setPerson(null)}
          extra={
            commissioner && !person.you && person.from.team_id ? (
              <Button variant="secondary" fullWidth onClick={() => { const m = person; setPerson(null); void act(mutedTeams.has(person.from?.team_id ?? "") ? "unmute" : "mute", m); }} data-testid="chat-person-mute">
                {mutedTeams.has(person.from.team_id) ? CHAT_ACTION_UNMUTE : CHAT_ACTION_MUTE}
              </Button>
            ) : null
          }
        />
      ) : (
        <ChatActionSheet person place={person ? personPlace(person, home?.standings) : ""} message={person} commissioner={commissioner} mutedTeams={mutedTeams} mutedKnown={mutedKnown} onClose={() => setPerson(null)} onAction={(k, m) => void act(k, m)} />
      )}
      <ChatReportSheet open={reporting !== null} onClose={() => setReporting(null)} onReport={submitReport} />
      <ChatBlockSheet open={blocking !== null} onClose={() => setBlocking(null)} name={blocking?.from?.team_name ?? ""} onBlock={submitBlock} />
      <ChatBlockedSheet open={blockedOpen} onClose={() => setBlockedOpen(false)} onChange={() => toast.say(CHAT_UNBLOCK_DONE, "success")} />
      <ChatRulesSheet open={rulesOpen} onClose={() => setRulesOpen(false)} />
      {toast.node}
    </main>
  );
}
