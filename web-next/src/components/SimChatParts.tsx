"use client";

import { SkeletonList } from "@/components/Skeleton";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { SimBirthFields } from "@/components/SimBirthFields";
import { useLongPress } from "@/components/SimChatHooks";
import { SimPersonLogo, SimTeamLogo } from "@/components/SimTeamIdentity";
import { Icon } from "@/components/ui/Icon";
import { ListRow } from "@/components/ui/ListRow";
import { Menu, type MenuItem } from "@/components/ui/Menu";
import { Sheet } from "@/components/ui/Sheet";
import { Surface } from "@/components/ui/Surface";
import { api } from "@/lib/api";
import {
  CHAT_REASON_TEXT,
  CHAT_UNDER_13_TITLE,
  UNDER_13_MARK,
  ageAsked,
  CHAT_AGREE,
  CHAT_BLOCKS_EMPTY,
  CHAT_BLOCKS_NOTE,
  CHAT_BLOCKS_TITLE,
  CHAT_BLOCK_CONFIRM,
  CHAT_BLOCK_KEEP,
  CHAT_BLOCK_NOTE,
  CHAT_MESSAGE_LABEL,
  CHAT_MESSAGE_MENU,
  CHAT_NOT_SENT,
  CHAT_REMOVE_UNSENT,
  CHAT_REPORT_LABELS,
  CHAT_REPORT_NOTE,
  CHAT_REPORT_REASONS,
  CHAT_REPORT_TITLE,
  CHAT_RULES_TITLE,
  CHAT_SEND,
  CHAT_SENDING,
  CHAT_TERMS_CHANGED_NOTE,
  CHAT_TERMS_CHANGED_TITLE,
  CHAT_TERMS_TITLE,
  CHAT_TRY_AGAIN,
  CHAT_UNBLOCK,
  CHAT_ACTION_FAILED,
  actionDestructive,
  actionIcon,
  actionLabel,
  authorLine,
  blockedLine,
  canSendText,
  countText,
  messageActions,
  overLimit,
  personActions,
  profilePath,
  reasonText,
  sendsOnKey,
  type ChatActionKey,
  type ChatAge,
  type ChatBlockRow,
  type ChatMessage,
  type ChatPending,
  type ChatRowMessage,
} from "@/lib/simChat";
import { EMPTY_BIRTH, birthBody, type BirthPick } from "@/lib/simBirth";
import { simErrorText } from "@/lib/simErrorText";
import { useRouter } from "@/lib/useAppRouter";

import "./SimChat.css";

const muted = { color: "var(--color-text-secondary)" } as const;

/** A speech bubble outline for the league card (the chat glyph; the shared icon set has no chat icon). */
export function ChatGlyph({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M4.5 5.5h15a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5H11l-4.5 3.5V17H4.5A1.5 1.5 0 0 1 3 15.5V7a1.5 1.5 0 0 1 1.5-1.5Z" />
    </svg>
  );
}

function SendGlyph() {
  return (
    <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M12 19V5" />
      <path d="M6 11l6-6 6 6" />
    </svg>
  );
}

/** Return sends on a computer (a fine pointer); on a phone keyboard Return is a new line and the button sends. */
function returnSends(): boolean {
  return typeof window === "undefined" || typeof window.matchMedia !== "function" || window.matchMedia("(pointer: fine)").matches;
}

// ------------------------------------------------------------------------------------------------- one message

export function ChatMessageRow({
  row,
  commissioner,
  mutedTeams,
  mutedKnown,
  onAction,
  onHold,
  onPerson,
}: {
  row: ChatRowMessage;
  commissioner: boolean;
  mutedTeams: ReadonlySet<string>;
  mutedKnown: boolean;
  onAction: (key: ChatActionKey, message: ChatMessage) => void;
  /** Hold the bubble on a touch screen: the page opens the actions sheet. */
  onHold: (message: ChatMessage) => void;
  /** Tap their name or crest: who they are, with their profile. */
  onPerson: (message: ChatMessage) => void;
}) {
  const m = row.message;
  const who = authorLine(m);
  const hold = useLongPress(() => onHold(m));
  const items: MenuItem[] = messageActions(m, { commissioner, muted: mutedTeams, mutedKnown }).map((key) => {
    const path = key === "profile" ? profilePath(m) : null;
    return {
      key,
      label: actionLabel(key, m),
      destructive: actionDestructive(key),
      icon: actionIcon(key),
      confirm: key === "delete",
      ...(path ? { href: path } : { onSelect: () => onAction(key, m) }),
    };
  });
  return (
    <div className="sim-chat-row" data-mine={row.mine} data-head={row.head} data-tail={row.tail} data-stamp={row.stamp} data-mid={m.id} data-testid="chat-message">
      {row.mine ? null : (
        <span className="sim-chat-side">
          {row.tail ? (
            <button type="button" className="sim-chat-face" onClick={() => onPerson(m)} aria-label={`About ${who.name}`} data-testid="chat-face">
              <SimTeamLogo name={who.name} seat={who.team_id} size="row" />
            </button>
          ) : null}
        </span>
      )}
      <div className="sim-chat-col">
        {row.head && !row.mine ? (
          <button type="button" className="sim-chat-who" onClick={() => onPerson(m)} data-testid="chat-who">
            <b>{who.name}</b>
            {who.handle ? <span>{who.handle}</span> : null}
          </button>
        ) : null}
        <div className="sim-chat-line">
          <div className="sim-chat-bubblebox">
            <p className="sim-chat-bubble" data-testid="chat-bubble" {...(items.length > 0 ? hold : {})}>{m.text}</p>
            {items.length > 0 ? (
              <span className="sim-chat-menu">
                <Menu label={`${CHAT_MESSAGE_MENU}${who.name && !row.mine ? ` for ${who.name}` : ""}`} trigger={<Icon name="more" size="md" />} items={items} align={row.mine ? "start" : "end"} testId="chat-message-menu" />
              </span>
            ) : null}
          </div>
        </div>
        <span className={row.stamp ? "sim-chat-time" : "sim-chat-sr"}>{row.time}</span>
      </div>
    </div>
  );
}

/**
 * The actions of a held message on a phone (the drawing's bottom sheet): crest, team name, @username, the actions, the block sentence, Cancel.
 * On a computer the small menu on the message does the same.
 */
export function ChatActionSheet({
  message,
  commissioner,
  mutedTeams,
  mutedKnown,
  onClose,
  onAction,
  person = false,
  place = "",
}: {
  /** Opened from a name or crest: about the person (profile, mute, block), not about one message. */
  person?: boolean;
  /** Their place in this league, "2nd place, 3-1". */
  place?: string;
  message: ChatMessage | null;
  commissioner: boolean;
  mutedTeams: ReadonlySet<string>;
  mutedKnown: boolean;
  onClose: () => void;
  onAction: (key: ChatActionKey, message: ChatMessage) => void;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [held, setHeld] = useState<ChatMessage | null>(null);
  // Keep the last held message while the sheet closes (so it does not go blank), and start each hold on the plain list.
  if (message && message !== held) {
    setHeld(message);
    setConfirming(false);
  }
  const m = message ?? held;
  const who = m ? authorLine(m) : { name: "", handle: null, team_id: null };
  const keys = m ? (person ? personActions : messageActions)(m, { commissioner, muted: mutedTeams, mutedKnown }) : [];
  const choose = (key: ChatActionKey) => {
    if (!m) return;
    if (key === "delete" && !confirming) {
      setConfirming(true);
      return;
    }
    onClose();
    if (key === "profile") {
      const path = profilePath(m);
      if (path) router.push(path);
      return;
    }
    onAction(key, m);
  };
  return (
    <Sheet open={message !== null} onClose={onClose} title={who.name || CHAT_MESSAGE_MENU} hideTitle size="sm" testId={person ? "chat-person-sheet" : "chat-action-sheet"}
      footer={<Button fullWidth variant="secondary" onClick={onClose} data-testid="chat-action-cancel">{CHAT_BLOCK_KEEP}</Button>}>
      {m ? (
        <div className="flex flex-col gap-3">
          <div className="sim-chat-sheet-who">
            <SimTeamLogo name={who.name} seat={who.team_id} size="card" />
            <span className="min-w-0">
              <b className="block">{who.name}</b>
              {who.handle ? <span className="block text-sm" style={muted}>{who.handle}</span> : null}
              {place ? <span className="block text-sm" style={muted} data-testid="chat-person-place">{place}</span> : null}
            </span>
          </div>
          <Surface padding="none">
            <ul className="sim-chat-actions" role="list">
              {keys.map((k) => (
                <li key={k}>
                  <button type="button" className="sim-chat-action" data-destructive={actionDestructive(k) ? "true" : undefined} onClick={() => choose(k)} data-testid={`chat-action-${k}`}>
                    {k === "delete" && confirming ? "Delete this message" : actionLabel(k, m)}
                  </button>
                </li>
              ))}
            </ul>
          </Surface>
          {keys.includes("block") ? <p className="m-0 text-sm" style={muted}>{CHAT_BLOCK_NOTE}</p> : null}
        </div>
      ) : null}
    </Sheet>
  );
}

export function ChatPendingRow({ pending, onRetry, onRemove }: { pending: ChatPending; onRetry: () => void; onRemove: () => void }) {
  const failed = pending.state === "failed";
  return (
    <div className="sim-chat-row" data-mine="true" data-head="false" data-testid="chat-pending" data-state={pending.state}>
      <div className="sim-chat-col">
        <div className="sim-chat-line">
          <p className="sim-chat-bubble" data-pending={pending.state}>{pending.text}</p>
        </div>
        <span className="sim-chat-state" role={failed ? "alert" : "status"}>
          {failed ? (
            <>
              <span>{CHAT_NOT_SENT}</span>
              <Button type="button" variant="ghost" size="sm" onClick={onRetry} data-testid="chat-try-again">{CHAT_TRY_AGAIN}</Button>
              <Button type="button" variant="ghost" size="sm" onClick={onRemove} data-testid="chat-remove-unsent">{CHAT_REMOVE_UNSENT}</Button>
            </>
          ) : (
            <span>{CHAT_SENDING}</span>
          )}
        </span>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------- the box

export function ChatComposer({
  value,
  onChange,
  onSend,
  placeholder,
  max,
  reason,
  calm,
  inputRef,
}: {
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  placeholder: string;
  max: number;
  reason: string;
  calm: boolean;
  inputRef?: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const hintId = useId();
  const count = countText(value.length, max);
  const ok = canSendText(value, max);
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (returnSends() && sendsOnKey({ key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing, altKey: e.altKey })) {
      e.preventDefault();
      if (ok) onSend();
    }
  };
  return (
    <div className="sim-chat-compose" data-testid="chat-composer">
      <div className="sim-chat-compose-row">
        <textarea
          ref={inputRef}
          className="glass-input sim-chat-input px-3 text-sm"
          style={{ color: "var(--color-text-primary)" }}
          rows={1}
          value={value}
          placeholder={placeholder}
          aria-label={CHAT_MESSAGE_LABEL}
          aria-describedby={hintId}
          aria-invalid={overLimit(value.length, max) || undefined}
          enterKeyHint="send"
          autoComplete="off"
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          data-testid="chat-input"
        />
        <Button type="button" className="sim-chat-send" onClick={onSend} disabled={!ok} aria-label={CHAT_SEND} data-testid="chat-send">
          <SendGlyph />
        </Button>
      </div>
      <div id={hintId}>
        {reason ? <p className="sim-chat-reason" role={calm ? "status" : "alert"} data-testid="chat-reason">{reason}</p> : null}
        {count ? <p className="sim-chat-count" data-over={overLimit(value.length, max)} data-testid="chat-count">{count}</p> : null}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------- sheets

/** First time, or the terms changed: the rules from the server, then (only when the account has no age answer) birth month and year, one button. */
export function ChatTermsSheet({ open, onClose, points, changed, onAgree }: { open: boolean; onClose: () => void; points: string[]; changed: boolean; onAgree: (birth: BirthPick | null) => Promise<string> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [age, setAge] = useState<ChatAge | null>(null);
  const [rules, setRules] = useState<string[] | null>(null);
  const [birth, setBirth] = useState<BirthPick>(EMPTY_BIRTH);
  useEffect(() => {
    if (!open || age) return;
    let live = true;
    api
      .getChatTerms()
      .then((res) => {
        if (!live || !res.ok) return;
        if (res.age) setAge(res.age);
        if (res.points?.length) setRules(res.points);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [open, age]);
  const asked = ageAsked(age);
  const under = age?.status === "under_13";
  const shown = rules ?? points;
  const body = asked ? birthBody(birth) : null;
  const agree = async () => {
    if (busy || (asked && !body)) return;
    setBusy(true);
    setError("");
    const why = await onAgree(asked ? birth : null);
    setBusy(false);
    if (why === UNDER_13_MARK) setAge({ status: "under_13", message: CHAT_REASON_TEXT.under_13 });
    else if (why) setError(why);
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={under ? CHAT_UNDER_13_TITLE : changed ? CHAT_TERMS_CHANGED_TITLE : CHAT_TERMS_TITLE}
      description={under ? undefined : changed ? CHAT_TERMS_CHANGED_NOTE : undefined}
      size="sm"
      footer={under ? undefined : <Button fullWidth loading={busy} disabled={asked && !body} onClick={() => void agree()} data-testid="chat-agree">{CHAT_AGREE}</Button>}
      testId="chat-terms-sheet"
    >
      {under ? (
        <p className="m-0 text-sm" role="status" data-testid="chat-under-13">{age?.message || CHAT_REASON_TEXT.under_13}</p>
      ) : (
        <div className="flex flex-col gap-4">
          <ul className="m-0 flex list-none flex-col gap-2 p-0 text-sm">
            {shown.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
          {asked ? <SimBirthFields value={birth} onChange={setBirth} invalid={Boolean(error)} /> : null}
          {error ? <p role="alert" className="m-0 text-sm" style={muted}>{error}</p> : null}
        </div>
      )}
    </Sheet>
  );
}

export function ChatRulesSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [points, setPoints] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!open || points) return;
    api
      .getChatTerms()
      .then((res) => (res.ok && res.points ? setPoints(res.points) : setFailed(true)))
      .catch(() => setFailed(true));
  }, [open, points]);
  return (
    <Sheet open={open} onClose={onClose} title={CHAT_RULES_TITLE} size="sm" testId="chat-rules-sheet">
      {points ? (
        <ul className="m-0 flex list-none flex-col gap-2 p-0 text-sm">{points.map((p) => <li key={p}>{p}</li>)}</ul>
      ) : (
        <p className="m-0 text-sm" style={muted}>{failed ? CHAT_ACTION_FAILED : "Loading"}</p>
      )}
    </Sheet>
  );
}

export function ChatReportSheet({ open, onClose, onReport }: { open: boolean; onClose: () => void; onReport: (reason: string) => Promise<string> }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const pick = async (reason: string) => {
    if (busy) return;
    setBusy(reason);
    setError("");
    const why = await onReport(reason);
    setBusy("");
    if (why) setError(why);
  };
  return (
    <Sheet open={open} onClose={onClose} title={CHAT_REPORT_TITLE} description={CHAT_REPORT_NOTE} size="sm" testId="chat-report-sheet">
      <div className="flex flex-col gap-3">
        <Surface padding="none">
          {CHAT_REPORT_REASONS.map((r) => (
            <ListRow key={r} title={CHAT_REPORT_LABELS[r] ?? r} onPress={() => void pick(r)} chevron={false} testId={`chat-report-${r}`} />
          ))}
        </Surface>
        {error ? <p role="alert" className="m-0 text-sm" style={muted}>{error}</p> : null}
      </div>
    </Sheet>
  );
}

export function ChatBlockSheet({ open, onClose, name, onBlock }: { open: boolean; onClose: () => void; name: string; onBlock: () => Promise<string> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const go = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    const why = await onBlock();
    setBusy(false);
    if (why) setError(why);
  };
  const keep = useRef<HTMLButtonElement>(null);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={name ? `Block ${name}` : "Block"}
      description={CHAT_BLOCK_NOTE}
      size="sm"
      initialFocusRef={keep}
      footer={
        <div className="flex flex-col gap-2">
          <Button fullWidth variant="danger" loading={busy} onClick={() => void go()} data-testid="chat-block-confirm">{CHAT_BLOCK_CONFIRM}</Button>
          <Button ref={keep} fullWidth variant="secondary" onClick={onClose} data-testid="chat-block-cancel">{CHAT_BLOCK_KEEP}</Button>
        </div>
      }
      testId="chat-block-sheet"
    >
      {error ? <p role="alert" className="m-0 text-sm" style={muted}>{error}</p> : null}
    </Sheet>
  );
}

export function ChatBlockedSheet({ open, onClose, onChange }: { open: boolean; onClose: () => void; onChange: () => void }) {
  const [rows, setRows] = useState<ChatBlockRow[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    let live = true;
    api
      .getChatBlocks()
      .then((res) => {
        if (!live) return;
        if (res.ok) setRows(res.blocks ?? []);
        else setError(reasonText(res));
      })
      .catch((e) => live && setError(simErrorText(e, CHAT_ACTION_FAILED)));
    return () => {
      live = false;
    };
  }, [open]);
  const unblock = async (row: ChatBlockRow) => {
    setError("");
    try {
      const res = await api.unblockChat(row.id);
      if (res.ok) {
        setRows((list) => (list ?? []).filter((r) => r.id !== row.id));
        onChange();
      } else setError(reasonText(res));
    } catch (e) {
      setError(simErrorText(e, CHAT_ACTION_FAILED));
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title={CHAT_BLOCKS_TITLE} description={CHAT_BLOCKS_NOTE} size="sm" testId="chat-blocked-sheet">
      <div className="flex flex-col gap-3">
        {rows === null && !error ? <SkeletonList label="blocked people" count={3} /> : null}
        {rows && rows.length === 0 ? <EmptyState title={CHAT_BLOCKS_EMPTY} centered /> : null}
        {rows && rows.length > 0 ? (
          <Surface padding="none">
            {rows.map((r) => (
              <ListRow
                key={r.id}
                avatar={<SimPersonLogo name={r.name} username={r.username} size="row" />}
                title={r.name}
                subtitle={blockedLine(r).handle ?? undefined}
                trailing={<Button type="button" variant="secondary" size="sm" onClick={() => void unblock(r)} aria-label={`${CHAT_UNBLOCK} ${r.name}`}>{CHAT_UNBLOCK}</Button>}
                testId={`chat-blocked-${r.id}`}
              />
            ))}
          </Surface>
        ) : null}
        {error ? <p role="alert" className="m-0 text-sm" style={muted}>{error}</p> : null}
      </div>
    </Sheet>
  );
}
