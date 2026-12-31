import React, { useState } from 'react';
import { View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import { DraftChoiceField, useDraftOptions } from './SimDraftChoice';
import { Sheet } from './Sheet';
import { useFriendStyles } from './SimFriendSettings';
import { SetupField } from './SimSetupParts';
import SegmentedTabBar from './SegmentedTabBar';
import Surface from './GlassCard';
import { api } from '../lib/api';
import { simErrorText } from '../lib/simErrorText';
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
} from '../lib/simLeagueDraft';
import { friendEditOutcome } from '../lib/simFriendLeague';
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
} from '../lib/simFriendRules';
import type { SimLobby } from '../lib/simLobby';

/**
 * The draft's own card, in the waiting room and in the draft room before the first pick: the current choice in words, and for the commissioner a
 * Change button that opens only the draft controls (type, when, seconds a pick, draft order) in a sheet. Everyone else sees the card without the
 * button. This is the one place the draft is changed. Web twin: web-next/src/components/SimDraftCard.tsx. Words: lib/simLeagueDraft.ts.
 */

/** Who picks first: each person with an Up and a Down, the first pick at the top. */
export function DraftOrderList({ order, members, onMove }: { order: string[]; members: RefMember[]; onMove: (index: number, step: -1 | 1) => void }) {
  const styles = useFriendStyles();
  return (
    <Surface padding="none">
      <View testID="friend-draft-order">
        {order.map((ref, i) => {
          const name = refName(ref, members);
          return (
            <View key={ref} style={styles.orderRow}>
              <AppText style={styles.text}>{i + 1}. {name}</AppText>
              <View style={styles.orderButtons}>
                <Button label="Up" size="sm" variant="ghost" disabled={i === 0} accessibilityLabel={`Move ${name} up`} onPress={() => onMove(i, -1)} />
                <Button label="Down" size="sm" variant="ghost" disabled={i === order.length - 1} accessibilityLabel={`Move ${name} down`} onPress={() => onMove(i, 1)} />
              </View>
            </View>
          );
        })}
      </View>
    </Surface>
  );
}

/** The card: the current choice in words (and the draft order), with Change for the commissioner only. */
export function DraftCard({ plan, orderText, inRoom = false, canChange, onChange }: { plan: DraftPlan | null | undefined; orderText?: string; /** The room's own header already says when it starts and the pick clock. */ inRoom?: boolean; canChange: boolean; onChange: () => void }) {
  const styles = useFriendStyles();
  const { headline, lines } = draftCardLines(plan);
  return (
    <Surface>
      <View style={styles.stack} testID="draft-card">
        <View style={styles.between}>
          <AppText style={styles.cardTitle} accessibilityRole="header">{DRAFT_CARD_TITLE}</AppText>
          {canChange ? <Button label={DRAFT_CARD_CHANGE} size="sm" variant="secondary" onPress={onChange} /> : null}
        </View>
        <AppText style={styles.text} testID="draft-card-headline">{headline}</AppText>
        {(inRoom ? [] : lines).map((l) => <AppText key={l} style={styles.body}>{l}</AppText>)}
        {orderText ? <AppText style={styles.body} testID="draft-card-order">Order: {orderText}</AppText> : null}
      </View>
    </Surface>
  );
}

function OrderField({ mode, order, members, onMode, onMove }: { mode: DraftOrderMode; order: string[]; members: RefMember[]; onMode: (m: DraftOrderMode) => void; onMove: (index: number, step: -1 | 1) => void }) {
  const styles = useFriendStyles();
  return (
    <SetupField label={RULES_ORDER_LABEL}>
      <SegmentedTabBar<string> options={[{ key: 'lot', label: RULES_ORDER_LOT }, { key: 'set', label: RULES_ORDER_SET }]} active={mode} onChange={(k) => onMode(k === 'set' ? 'set' : 'lot')} />
      <AppText style={styles.body}>{mode === 'set' ? RULES_ORDER_SET_NOTE : RULES_ORDER_LOT_NOTE}</AppText>
      {mode === 'set' ? <DraftOrderList order={order} members={members} onMove={onMove} /> : null}
    </SetupField>
  );
}

type SaveResult = { ok: true } | { ok: false; message: string };

/** The draft controls in a sheet. `onSave` gets what changed and says whether it worked; the sheet shows a refusal in the server's own words. */
function DraftSheet({ onClose, start, plan, canOrder, orderMode, orderMembers, orderStart, liveOnly, onSave }: {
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
  const styles = useFriendStyles();
  const options = useDraftOptions();
  const [choice, setChoice] = useState(start);
  const [mode, setMode] = useState(orderMode);
  const [order, setOrder] = useState(orderStart);
  const [touchedOrder, setTouchedOrder] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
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
    setMessage('');
    const res = await onSave(draftChanged ? choice : null, touchedOrder ? { mode, order } : null);
    setBusy(false);
    if (res.ok) onClose();
    else setMessage(res.message);
  };
  return (
    <Sheet open onClose={onClose} title="Change the draft" description={DRAFT_SHEET_NOTE} testID="draft-sheet">
      <View style={styles.stackLg}>
        {options ? <DraftChoiceField options={options} choice={choice} liveOnly={liveOnly} onChange={(next) => { setChoice(next); setMessage(''); }} /> : <AppText style={styles.body}>The draft choices are not available right now. Try again.</AppText>}
        {canOrder ? <OrderField mode={mode} order={order} members={orderMembers} onMode={(m) => { setMode(m); setTouchedOrder(true); }} onMove={(i, step) => { setOrder((cur) => moveRef(cur, i, step)); setTouchedOrder(true); }} /> : null}
        {message ? <AppText style={styles.warn} accessibilityRole="alert" accessibilityLiveRegion="polite">{message}</AppText> : null}
        <Button label={DRAFT_SHEET_SAVE} loading={busy} disabled={nothing} disabledReason={nothing ? DRAFT_SHEET_NOTHING : undefined} onPress={() => void save()} />
      </View>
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
    if (out.kind === 'saved') {
      onSaved(res?.lobby);
      return { ok: true };
    }
    return { ok: false, message: failure ? simErrorText(failure, out.message) : out.message };
  };
  return (
    <>
      <DraftCard plan={plan} orderText={orderText} canChange={canChange} onChange={() => setOpen(true)} />
      {canChange && open ? (
        <DraftSheet onClose={() => setOpen(false)} start={draftChoiceStart(plan, null)} plan={plan} canOrder={canOrder} orderMode={rules?.draft_order.current === 'set' && canOrder ? 'set' : 'lot'}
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
    if (ord) body.draft_order = ord.mode === 'lot' ? { mode: 'lot' } : { mode: 'set', order: ord.order };
    if (Object.keys(body).length === 0) return { ok: true };
    try {
      const out = await api.leagueDraftCommand(leagueId, 'settings', body);
      if (!out.ok) return { ok: false, message: out.message || 'Could not change the draft. Try again.' };
    } catch (e) {
      return { ok: false, message: simErrorText(e, 'Could not change the draft. Try again.') };
    }
    onSaved();
    return { ok: true };
  };
  return (
    <>
      <DraftCard plan={plan} inRoom canChange={canChange} onChange={() => setOpen(true)} />
      {canChange && open ? (
        <DraftSheet onClose={() => setOpen(false)} start={draftChoiceOfRoom(room.draft)} plan={plan} canOrder={people.length > 0} orderMode="set" orderMembers={people} orderStart={current} liveOnly onSave={save} />
      ) : null}
    </>
  );
}
