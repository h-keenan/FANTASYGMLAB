"use client";

import { useState } from "react";

import { Button } from "@/components/Button";
import { PillRow } from "@/components/PillRow";
import { DraftChoiceField, useDraftOptions } from "@/components/SimDraftChoice";
import { SetupField } from "@/components/SimSetupParts";
import { Sheet } from "@/components/ui/Sheet";
import { Surface } from "@/components/ui/Surface";
import { api } from "@/lib/api";
import { simErrorText } from "@/lib/simErrorText";
import {
  DRAFT_CARD_CHANGE,
  DRAFT_CARD_TITLE,
  DRAFT_SHEET_NOTE,
  DRAFT_SHEET_NOTHING,
  DRAFT_SHEET_SAVE,
  draftCardLines,
  draftChoiceBody,
  draftChoiceChanged,
  draftChoiceOfRoom,
  draftChoiceProblem,
  draftChoiceStart,
  draftPlanOfRoom,
  draftRoomSettingsBody,
  type DraftChoice,
  type DraftPlan,
  type DraftRoom,
} from "@/lib/simLeagueDraft";
import { friendEditOutcome } from "@/lib/simFriendLeague";
import {
  RULES_ORDER_LABEL,
  RULES_ORDER_LOT,
  RULES_ORDER_LOT_NOTE,
  RULES_ORDER_SET,
  RULES_ORDER_SET_NOTE,
  draftOrderBody,
  draftOrderStart,
  moveRef,
  refName,
  type DraftOrderMode,
  type LobbyRules,
  type RefMember,
} from "@/lib/simFriendRules";
import type { SimLobby } from "@/lib/simLobby";

/**
 * The draft's own card, in the waiting room and in the draft room before the first pick: the current choice in words, and for the commissioner a
 * Change button that opens only the draft controls (type, when, seconds a pick, draft order) in a sheet. Everyone else sees the card without the
 * button. This is the one place the draft is changed. Mobile twin: mobile/src/components/SimDraftCard.tsx. Words: lib/simLeagueDraft.ts.
 */
const muted = { color: "var(--color-text-secondary)" } as const;
const warn = { color: "var(--color-warning)" } as const;

/** Who picks first: each person with an Up and a Down, the first pick at the top. */
export function DraftOrderList({ order, members, onMove }: { order: string[]; members: RefMember[]; onMove: (index: number, step: -1 | 1) => void }) {
  return (
    <Surface padding="none">
      <ol data-testid="friend-draft-order">
        {order.map((ref, i) => {
          const name = refName(ref, members);
          return (
            <li key={ref} className="flex items-center justify-between gap-3 p-3" style={i ? { borderTop: "1px solid var(--color-border)" } : undefined}>
              <span className="text-sm font-semibold">{i + 1}. {name}</span>
              <span className="flex gap-6">
                <Button size="sm" variant="ghost" disabled={i === 0} aria-label={`Move ${name} up`} onClick={() => onMove(i, -1)}>Up</Button>
                <Button size="sm" variant="ghost" disabled={i === order.length - 1} aria-label={`Move ${name} down`} onClick={() => onMove(i, 1)}>Down</Button>
              </span>
            </li>
          );
        })}
      </ol>
    </Surface>
  );
}

/** The card: the current choice in words (and the draft order), with Change for the commissioner only. */
export function DraftCard({ plan, orderText, inRoom = false, canChange, onChange }: { plan: DraftPlan | null | undefined; orderText?: string; /** The room's own header already says when it starts and the pick clock. */ inRoom?: boolean; canChange: boolean; onChange: () => void }) {
  const { headline, lines } = draftCardLines(plan);
  return (
    <Surface>
      <div className="flex flex-col gap-2" data-testid="draft-card">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-bold">{DRAFT_CARD_TITLE}</h2>
          {canChange ? <Button size="sm" variant="secondary" onClick={onChange}>{DRAFT_CARD_CHANGE}</Button> : null}
        </div>
        <p className="text-sm font-semibold" data-testid="draft-card-headline">{headline}</p>
        {(inRoom ? [] : lines).map((l) => <p key={l} className="text-sm" style={muted}>{l}</p>)}
        {orderText ? <p className="text-sm" style={muted} data-testid="draft-card-order">Order: {orderText}</p> : null}
      </div>
    </Surface>
  );
}

/** The sheet's order controls: by lot, or the people in an order the commissioner sets. */
function OrderField({ mode, order, members, onMode, onMove }: { mode: DraftOrderMode; order: string[]; members: RefMember[]; onMode: (m: DraftOrderMode) => void; onMove: (index: number, step: -1 | 1) => void }) {
  return (
    <SetupField label={RULES_ORDER_LABEL}>
      <PillRow ariaLabel={RULES_ORDER_LABEL} variant="fill" options={[{ label: RULES_ORDER_LOT, value: "lot" }, { label: RULES_ORDER_SET, value: "set" }]} active={mode} onSelect={(k) => onMode(k === "set" ? "set" : "lot")} />
      <p className="text-sm" style={muted}>{mode === "set" ? RULES_ORDER_SET_NOTE : RULES_ORDER_LOT_NOTE}</p>
      {mode === "set" ? <DraftOrderList order={order} members={members} onMove={onMove} /> : null}
    </SetupField>
  );
}

type SaveResult = { ok: true } | { ok: false; message: string };

/** The draft controls in a sheet. `onSave` gets what changed and says whether it worked; the sheet shows a refusal in the server's own words. */
function DraftSheet({ open, onClose, start, plan, canOrder, orderMode, orderMembers, orderStart, liveOnly, onSave }: {
  open: boolean;
  onClose: () => void;
  start: DraftChoice;
  plan: DraftPlan | null | undefined;
  canOrder: boolean;
  orderMode: DraftOrderMode;
  orderMembers: RefMember[];
  orderStart: string[];
  liveOnly: boolean;
  onSave: (choice: DraftChoice | null, order: { mode: DraftOrderMode; order: string[] } | null) => Promise<SaveResult>;
}) {
  const options = useDraftOptions();
  const [choice, setChoice] = useState(start);
  const [mode, setMode] = useState(orderMode);
  const [order, setOrder] = useState(orderStart);
  const [touchedOrder, setTouchedOrder] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const draftChanged = draftChoiceChanged(choice, plan);
  const problem = draftChoiceProblem(choice);
  const nothing = !draftChanged && !touchedOrder;
  const save = async () => {
    if (busy || nothing) return;
    if (problem) {
      setMessage(problem);
      return;
    }
    setBusy(true);
    setMessage("");
    const res = await onSave(draftChanged ? choice : null, touchedOrder ? { mode, order } : null);
    setBusy(false);
    if (res.ok) onClose();
    else setMessage(res.message);
  };
  return (
    <Sheet open={open} onClose={onClose} title="Change the draft" description={DRAFT_SHEET_NOTE} size="md" testId="draft-sheet">
      <div className="flex flex-col gap-4">
        {options ? <DraftChoiceField options={options} choice={choice} liveOnly={liveOnly} error={undefined} onChange={(next) => { setChoice(next); setMessage(""); }} /> : <p className="text-sm" style={muted}>The draft choices are not available right now. Try again.</p>}
        {canOrder ? (
          <OrderField mode={mode} order={order} members={orderMembers} onMode={(m) => { setMode(m); setTouchedOrder(true); }} onMove={(i, step) => { setOrder((cur) => moveRef(cur, i, step)); setTouchedOrder(true); }} />
        ) : null}
        {message ? <p role="alert" className="text-sm" style={warn}>{message}</p> : null}
        <Button fullWidth loading={busy} disabled={nothing} disabledReason={nothing ? DRAFT_SHEET_NOTHING : undefined} onClick={save}>{DRAFT_SHEET_SAVE}</Button>
      </div>
    </Sheet>
  );
}

/** The waiting room's draft card. The commissioner's Change saves the draft (and the order) to the lobby in one call. */
export function LobbyDraftCard({ lobby, orderText, onSaved }: { lobby: SimLobby; orderText?: string; onSaved: (lobby: SimLobby | undefined) => void }) {
  const [open, setOpen] = useState(false);
  const rules = lobby.rules as LobbyRules | undefined;
  const plan = rules?.draft;
  const members: RefMember[] = lobby.members;
  const canOrder = Boolean(rules?.draft_order.editable) && lobby.members.length > 0 && lobby.members.every((m) => m.ref);
  const canChange = Boolean(lobby.is_host && !lobby.started && (plan?.editable ?? rules?.draft_order.editable));
  const save = async (choice: DraftChoice | null, ord: { mode: DraftOrderMode; order: string[] } | null): Promise<SaveResult> => {
    const body = { ...(choice ? draftChoiceBody(choice) : {}), ...(ord ? draftOrderBody(rules, members, ord.mode, ord.order) : {}) };
    if (Object.keys(body).length === 0) return { ok: true };
    let res = null;
    let failure: unknown = null;
    try {
      res = await api.editSimLobbySettings(lobby.code, body);
    } catch (e) {
      failure = e;
    }
    const out = friendEditOutcome(res, failure, []);
    if (out.kind === "saved") {
      onSaved(res?.lobby);
      return { ok: true };
    }
    return { ok: false, message: failure ? simErrorText(failure, out.message) : out.message };
  };
  return (
    <>
      <DraftCard plan={plan} orderText={orderText} canChange={canChange} onChange={() => setOpen(true)} />
      {canChange && open ? (
        <DraftSheet open onClose={() => setOpen(false)} start={draftChoiceStart(plan, null)} plan={plan} canOrder={canOrder} orderMode={rules?.draft_order.current === "set" && canOrder ? "set" : "lot"}
          orderMembers={members} orderStart={draftOrderStart(rules, members)} liveOnly={false} onSave={save} />
      ) : null}
    </>
  );
}

/** The draft room's card before the first pick. Same sheet, saved through the room (`draft/settings`); the type is not changed here (the room has its own "Let the computer draft for everyone"). */
export function RoomDraftCard({ room, leagueId, onSaved }: { room: DraftRoom; leagueId: string; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const canChange = Boolean(room.commissioner?.can.settings);
  const people: RefMember[] = (room.teams ?? []).filter((t) => t.is_person && t.ref).map((t) => ({ team_name: t.name, ref: t.ref ?? undefined }));
  const byId = Object.fromEntries((room.teams ?? []).map((t) => [t.team_id, t]));
  const current = (room.order ?? []).map((o) => byId[o.team_id]?.ref).filter((r): r is string => Boolean(r));
  const plan = draftPlanOfRoom(room.draft);
  const save = async (choice: DraftChoice | null, ord: { mode: DraftOrderMode; order: string[] } | null): Promise<SaveResult> => {
    const body: Record<string, unknown> = { ...(choice ? draftRoomSettingsBody(choice, room.draft) : {}) };
    if (ord) body.draft_order = ord.mode === "lot" ? { mode: "lot" } : { mode: "set", order: ord.order };
    if (Object.keys(body).length === 0) return { ok: true };
    try {
      const out = await api.leagueDraftCommand(leagueId, "settings", body);
      if (!out.ok) return { ok: false, message: out.message || "Could not change the draft. Try again." };
    } catch (e) {
      return { ok: false, message: simErrorText(e, "Could not change the draft. Try again.") };
    }
    onSaved();
    return { ok: true };
  };
  return (
    <>
      <DraftCard plan={plan} inRoom canChange={canChange} onChange={() => setOpen(true)} />
      {canChange && open ? (
        <DraftSheet open onClose={() => setOpen(false)} start={draftChoiceOfRoom(room.draft)} plan={plan} canOrder={people.length > 0} orderMode="set" orderMembers={people} orderStart={current}
          liveOnly onSave={save} />
      ) : null}
    </>
  );
}
