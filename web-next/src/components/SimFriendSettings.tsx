"use client";

import { useState, type ReactNode } from "react";

import { Button } from "@/components/Button";
import { PillRow } from "@/components/PillRow";
import { SetupField, SetupToggleGroup, SetupToggleRow } from "@/components/SimSetupParts";
import { SectionHeading } from "@/components/SectionHeading";
import { Sheet } from "@/components/ui/Sheet";
import { ExpandRow } from "@/components/ui/ExpandRow";
import { Surface } from "@/components/ui/Surface";
import { DraftChoiceField, useDraftOptions } from "@/components/SimDraftChoice";
import { api } from "@/lib/api";
import { draftChoiceBody, draftChoiceChanged, draftChoiceProblem, draftChoiceStart } from "@/lib/simLeagueDraft";
import { simErrorText } from "@/lib/simErrorText";
import {
  FRIEND_CHANGES_EMPTY,
  FRIEND_CHANGES_TITLE,
  FRIEND_SETTINGS_CANCEL,
  FRIEND_SETTINGS_EDIT,
  FRIEND_SETTINGS_HIDE,
  FRIEND_SETTINGS_SAVE,
  FRIEND_SETTINGS_SHOW,
  FRIEND_SETTINGS_TITLE,
  friendChangeLines,
  friendChangesShown,
  friendChoiceText,
  friendChosenNote,
  friendControl,
  friendEditBody,
  friendEditOutcome,
  friendFieldOptions,
  friendInitialValues,
  friendNotAvailableLines,
  friendParseValue,
  friendSummaryLine,
  type FriendChange,
  type FriendEditResponse,
  type FriendField,
  type FriendOptions,
  type FriendRefusal,
  type FriendSettingsView,
  type FriendValue,
} from "@/lib/simFriendLeague";
import {
  RULES_AFTER_TEAMS,
  RULES_ORDER_LABEL,
  RULES_ORDER_LOT,
  RULES_ORDER_LOT_NOTE,
  RULES_ORDER_SET,
  RULES_ORDER_SET_NOTE,
  RULES_PLAYOFF_LABEL,
  draftOrderStart,
  moveRef,
  refName,
  rulesBody,
  switchList,
  switchesStart,
  type DraftOrderMode,
  type RefMember,
} from "@/lib/simFriendRules";
import { TRADES_DEADLINE_LABEL, TRADES_REVIEW_LABEL, deadlinePillLabel, reviewPillLabel } from "@/lib/simFriendTrades";
import { WAIVER_BUDGET_LABEL, WAIVER_BUDGET_NOTE, WAIVER_LABEL, waiverDetail, waiverPillLabel, waiverStart, type WaiverMode } from "@/lib/simFriendWaivers";
import type { SimLobby } from "@/lib/simLobby";

/**
 * Fantasy Sim friend leagues: the league settings. One set of controls (the solo setup's scoring, TE bonus, flex, bench and the rest, read
 * from the server's `friend_settings.fields`) used for creating a lobby and for the host's "Edit settings". Mobile twin:
 * mobile/src/components/SimFriendSettings.tsx. Words and rules: lib/simFriendLeague.ts.
 */
const muted = { color: "var(--color-text-secondary)" } as const;
const warn = { color: "var(--color-warning)" } as const;

function Problem({ text }: { text?: string }) {
  return text ? <p role="alert" className="text-sm" style={warn}>{text}</p> : null;
}

/** Every server-offered setting as the solo setup draws it: pills for choices and numbers, switches for on/off. A refused value shows the server's words under its own control. */
export function FriendSettingsFields({
  options,
  values,
  errors,
  onChange,
}: {
  options: FriendOptions;
  values: Record<string, FriendValue>;
  errors: Record<string, string>;
  onChange: (key: string, value: FriendValue) => void;
}) {
  const rows: ReactNode[] = [];
  let toggles: FriendField[] = [];
  const flush = () => {
    if (!toggles.length) return;
    const group = toggles;
    toggles = [];
    rows.push(
      <div key={`toggles-${group[0].key}`} className="flex flex-col gap-2">
        <SetupToggleGroup>
          {group.map((f, i) => (
            <SetupToggleRow key={f.key} first={i === 0} label={f.label} note={friendChoiceText(f, values[f.key])} checked={values[f.key] === true} onChange={(v) => onChange(f.key, v)} />
          ))}
        </SetupToggleGroup>
        {group.map((f) => <Problem key={f.key} text={errors[f.key]} />)}
      </div>,
    );
  };
  for (const f of options.fields) {
    if (friendControl(f) === "toggle") {
      toggles.push(f);
      continue;
    }
    flush();
    const note = friendChosenNote(f, values[f.key] ?? f.default);
    rows.push(
      <SetupField key={f.key} label={f.label}>
        {friendControl(f) === "picker" ? (
          <FriendPicker field={f} value={values[f.key] ?? f.default} onChange={(v) => onChange(f.key, v)} />
        ) : (
          <PillRow
            ariaLabel={f.label}
            variant="fill"
            options={friendFieldOptions(f).map((o) => ({ label: o.label, value: o.key }))}
            active={String(values[f.key] ?? f.default)}
            onSelect={(key) => onChange(f.key, friendParseValue(f, key))}
          />
        )}
        {note ? <p className="text-sm" style={muted} data-testid={`friend-note-${f.key}`}>{note}</p> : null}
        <Problem text={errors[f.key]} />
      </SetupField>,
    );
  }
  flush();
  return <div className="flex flex-col gap-4" data-testid="friend-settings-fields">{rows}</div>;
}

/** A choice whose words would not fit a phone: one row that opens the list in a sheet. */
function FriendPicker({ field, value, onChange }: { field: FriendField; value: FriendValue; onChange: (v: FriendValue) => void }) {
  const [open, setOpen] = useState(false);
  const options = friendFieldOptions(field);
  const current = options.find((o) => o.key === String(value))?.label ?? "";
  return (
    <>
      <Button variant="secondary" fullWidth aria-haspopup="dialog" onClick={() => setOpen(true)}>{current || field.label}</Button>
      <Sheet open={open} onClose={() => setOpen(false)} title={field.label} size="sm">
        <ul className="m-0 flex list-none flex-col p-0" role="radiogroup" aria-label={field.label}>
          {options.map((o) => (
            <li key={o.key}>
              <button type="button" role="radio" aria-checked={String(value) === o.key} className="flex w-full items-center justify-between gap-3 text-left text-base"
                style={{ minHeight: 48, color: "inherit" }} onClick={() => { onChange(friendParseValue(field, o.key)); setOpen(false); }}>
                <span>{o.label}</span>
                {String(value) === o.key ? <span className="text-sm font-semibold" style={muted}>Chosen</span> : null}
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
    </>
  );
}

/** What a friend league cannot do, each with its reason, so the host is told instead of left to look for it. */
function NotAvailable({ options }: { options: FriendOptions }) {
  const lines = friendNotAvailableLines(options);
  if (!lines.length) return null;
  return (
    <ul className="m-0 flex list-none flex-col p-0">
      <ExpandRow title="Not in friend leagues" label="Not in friend leagues">
        <ul className="flex flex-col gap-1 text-sm" style={muted}>{lines.map((l) => <li key={l}>{l}</li>)}</ul>
      </ExpandRow>
    </ul>
  );
}

/** The create form's block: one line while folded, the controls when opened. */
export function FriendSettingsBlock({
  options,
  values,
  teams,
  hours,
  errors,
  general,
  onChange,
}: {
  options: FriendOptions;
  values: Record<string, FriendValue>;
  teams: number;
  hours: number;
  errors: FriendRefusal["byField"];
  general: string;
  onChange: (key: string, value: FriendValue) => void;
}) {
  const [open, setOpen] = useState(false);
  const shown = open || Object.values(errors).some(Boolean) || Boolean(general);
  return (
    <Surface>
      <div className="flex flex-col gap-3" data-testid="friend-settings-block">
        <div className="flex flex-col gap-1">
          <h2 className="text-base font-bold">{FRIEND_SETTINGS_TITLE}</h2>
          <p className="text-sm" style={muted} data-testid="friend-settings-line">{friendSummaryLine(options, values, teams, hours)}</p>
        </div>
        {shown ? (
          <>
        <FriendSettingsFields options={options} values={values} errors={errors} onChange={onChange} />
            <Problem text={general} />
            <NotAvailable options={options} />
          </>
        ) : null}
        <Button variant="ghost" aria-expanded={shown} onClick={() => setOpen(!shown)}>{shown ? FRIEND_SETTINGS_HIDE : FRIEND_SETTINGS_SHOW}</Button>
      </div>
    </Surface>
  );
}

/** The settings anyone with the code can read: one headline, the full list one tap away. */
export function FriendSettingsSummary({ view, title = FRIEND_SETTINGS_TITLE, action, rules }: { view: FriendSettingsView; title?: string; action?: ReactNode; rules?: { key: string; label: string; text: string }[] }) {
  return (
    <Surface>
      <div className="flex flex-col gap-2" data-testid="friend-settings-summary">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-bold">{title}</h2>
          {action}
        </div>
        <p className="text-sm" style={muted}>{view.headline}</p>
        {rules?.length ? (
          <ul className="flex flex-col gap-1 text-sm" style={muted} data-testid="friend-rules">
            {rules.map((r) => <li key={r.key}>{r.label}: {r.text}</li>)}
          </ul>
        ) : null}
        <ul className="m-0 flex list-none flex-col p-0">
          <ExpandRow title="All settings" label="All settings" testId="friend-all-settings">
            <dl className="flex flex-col gap-2 text-sm">
              {view.items.map((i) => (
                <div key={i.key} className="flex flex-col">
                  <dt className="text-label font-semibold" style={muted}>{i.label}</dt>
                  <dd>{i.text}</dd>
                </div>
              ))}
            </dl>
          </ExpandRow>
        </ul>
      </div>
    </Surface>
  );
}

/** Who picks first: each person with an Up and a Down, the first pick at the top. */
function DraftOrderList({ order, members, onMove }: { order: string[]; members: RefMember[]; onMove: (index: number, step: -1 | 1) => void }) {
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

/** The host's editor, before the start: the same controls, saved to the lobby. Stale or refused answers are said in plain words. */
export function FriendSettingsEditor({
  options,
  lobby,
  teamCounts,
  onSaved,
  onStale,
  onClose,
}: {
  options: FriendOptions;
  lobby: SimLobby;
  teamCounts: number[];
  onSaved: (lobby: SimLobby | undefined) => void;
  onStale: (message: string) => void;
  onClose: () => void;
}) {
  const [values, setValues] = useState(() => friendInitialValues(options, lobby.settings?.current));
  const [teams, setTeams] = useState(lobby.teams);
  const [hours, setHours] = useState(lobby.week_hours);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const rules = lobby.rules;
  const refMembers: RefMember[] = lobby.members;
  const canSetOrder = lobby.members.length > 0 && lobby.members.every((m) => m.ref);
  const [playoff, setPlayoff] = useState(rules?.playoff_teams.current ?? 0);
  const [mode, setMode] = useState<DraftOrderMode>(rules?.draft_order.current === "set" && canSetOrder ? "set" : "lot");
  const [order, setOrder] = useState(() => draftOrderStart(rules, refMembers));
  const [deadline, setDeadline] = useState<number | string>(rules?.trade_deadline?.current ?? "");
  const [review, setReview] = useState(rules?.trade_review?.current ?? "");
  const [waiver, setWaiver] = useState(() => waiverStart(rules));
  const [switches, setSwitches] = useState(() => switchesStart(rules));
  const draftOptions = useDraftOptions();
  const [choice, setChoice] = useState(() => draftChoiceStart(rules?.draft, null));
  const [choiceTouched, setChoiceTouched] = useState(false);
  const draftChanged = Boolean(draftOptions) && draftChoiceChanged(choice, rules?.draft);
  const teamsChanged = teams !== lobby.teams;
  const deadlineNote = rules?.trade_deadline?.choices.find((c) => c.id === deadline)?.text ?? "";
  const reviewNote = rules?.trade_review?.choices.find((c) => c.id === review)?.text ?? "";
  const playoffNote = rules?.playoff_teams.choices.find((c) => c.id === playoff)?.text ?? "";
  const body = { ...friendEditBody(options, lobby, values, teams, hours), ...rulesBody(rules, refMembers, { playoff, mode, order, deadline, review, waiver, switches }, teamsChanged), ...(draftChanged ? draftChoiceBody(choice) : {}) };
  const choiceProblem = draftOptions && choiceTouched ? draftChoiceProblem(choice) : "";
  const nothing = Object.keys(body).length === 0;

  const save = async () => {
    if (busy) return;
    if (draftOptions && draftChoiceProblem(choice)) {
      setChoiceTouched(true);
      return;
    }
    setBusy(true);
    setMessage("");
    setErrors({});
    let res: FriendEditResponse | null = null;
    let failure: unknown = null;
    try {
      res = await api.editSimLobbySettings(lobby.code, body);
    } catch (e) {
      failure = e;
    }
    const out = friendEditOutcome(res, failure, options.fields);
    setBusy(false);
    if (out.kind === "saved") onSaved(res?.lobby);
    else if (out.kind === "stale") onStale(out.message);
    else if (out.kind === "refused") {
      setErrors(out.refusal.byField);
      setMessage(out.refusal.general || (Object.keys(out.refusal.byField).length ? "" : out.message));
    } else setMessage(failure ? simErrorText(failure, out.message) : out.message);
  };

  return (
    <Surface>
      <div className="flex flex-col gap-4" data-testid="friend-settings-editor">
        <h2 className="text-base font-bold">{FRIEND_SETTINGS_EDIT}</h2>
        <SetupField label="Teams">
          <PillRow ariaLabel="Teams" variant="fill" options={teamCounts.map((n) => ({ label: String(n), value: String(n) }))} active={String(teams)} onSelect={(k) => setTeams(Number(k))} />
        </SetupField>
        <SetupField label="Week length">
          <PillRow ariaLabel="Week length" variant="fill" options={options.week_hours.map((w) => ({ label: `${w.hours}h ${w.label}`, value: String(w.hours) }))} active={String(hours)} onSelect={(k) => setHours(Number(k))} />
        </SetupField>
        {rules?.playoff_teams.editable ? (
          <SetupField label={RULES_PLAYOFF_LABEL}>
            {teamsChanged ? (
              <p className="text-sm" style={muted}>{RULES_AFTER_TEAMS}</p>
            ) : (
              <>
                <PillRow ariaLabel={RULES_PLAYOFF_LABEL} variant="fill" options={rules.playoff_teams.choices.map((c) => ({ label: String(c.id), value: String(c.id) }))} active={String(playoff)} onSelect={(k) => setPlayoff(Number(k))} />
                {playoffNote ? <p className="text-sm" style={muted} data-testid="friend-note-playoff_teams">{playoffNote}</p> : null}
              </>
            )}
          </SetupField>
        ) : null}
        {rules?.draft_order.editable && canSetOrder ? (
          <SetupField label={RULES_ORDER_LABEL}>
            <PillRow ariaLabel={RULES_ORDER_LABEL} variant="fill" options={[{ label: RULES_ORDER_LOT, value: "lot" }, { label: RULES_ORDER_SET, value: "set" }]} active={mode} onSelect={(k) => setMode(k === "set" ? "set" : "lot")} />
            <p className="text-sm" style={muted}>{mode === "set" ? RULES_ORDER_SET_NOTE : RULES_ORDER_LOT_NOTE}</p>
            {mode === "set" ? <DraftOrderList order={order} members={refMembers} onMove={(i, step) => setOrder((cur) => moveRef(cur, i, step))} /> : null}
          </SetupField>
        ) : null}
        {rules?.trade_deadline?.editable ? (
          <SetupField label={TRADES_DEADLINE_LABEL}>
            <PillRow ariaLabel={TRADES_DEADLINE_LABEL} variant="fill" options={rules.trade_deadline.choices.map((c) => ({ label: deadlinePillLabel(c.id), value: String(c.id) }))} active={String(deadline)} onSelect={(k) => setDeadline(rules.trade_deadline?.choices.find((c) => String(c.id) === k)?.id ?? k)} />
            {deadlineNote ? <p className="text-sm" style={muted} data-testid="friend-note-trade_deadline">{deadlineNote}</p> : null}
          </SetupField>
        ) : null}
        {rules?.trade_review?.editable ? (
          <SetupField label={TRADES_REVIEW_LABEL}>
            <PillRow ariaLabel={TRADES_REVIEW_LABEL} variant="fill" options={rules.trade_review.choices.map((c) => ({ label: reviewPillLabel(c.id), value: c.id }))} active={review} onSelect={setReview} />
            {reviewNote ? <p className="text-sm" style={muted} data-testid="friend-note-trade_review">{reviewNote}</p> : null}
          </SetupField>
        ) : null}
        {rules?.waiver?.editable ? (
          <SetupField label={WAIVER_LABEL}>
            <PillRow ariaLabel={WAIVER_LABEL} variant="fill" options={rules.waiver.choices.map((c) => ({ label: waiverPillLabel(c.id), value: c.id }))} active={waiver.mode} onSelect={(k) => setWaiver((cur) => ({ ...cur, mode: k as WaiverMode }))} />
            <p className="text-sm" style={muted} data-testid="friend-note-waiver">{waiverDetail(rules.waiver, waiver.mode)}</p>
            {waiver.mode === "bidding" ? (
              <>
                <PillRow ariaLabel={WAIVER_BUDGET_LABEL} variant="fill" options={rules.waiver.budgets.map((b) => ({ label: String(b), value: String(b) }))} active={String(waiver.budget)} onSelect={(k) => setWaiver((cur) => ({ ...cur, budget: Number(k) }))} />
                <p className="text-sm" style={muted} data-testid="friend-note-waiver-budget">{WAIVER_BUDGET_NOTE}</p>
              </>
            ) : null}
          </SetupField>
        ) : null}
        {draftOptions ? <DraftChoiceField options={draftOptions} choice={choice} error={choiceProblem || errors.draft} onChange={(next) => { setChoice(next); setChoiceTouched(true); }} /> : null}
        {switchList(rules).some(({ sw }) => sw.editable) ? (
          <SetupToggleGroup>
            {switchList(rules).map(({ key, sw }, i) => (
              <SetupToggleRow key={key} first={i === 0} label={sw.label} note={sw.choices?.find((c) => c.id === (switches[key] ?? sw.current))?.text ?? sw.text}
                checked={switches[key] ?? sw.current} onChange={(v) => setSwitches((cur) => ({ ...cur, [key]: v }))} />
            ))}
          </SetupToggleGroup>
        ) : null}
        <FriendSettingsFields options={options} values={values} errors={errors} onChange={(k, v) => setValues((cur) => ({ ...cur, [k]: v }))} />
        <Problem text={message} />
        <Button fullWidth loading={busy} disabled={nothing} disabledReason={nothing ? "Change something to save." : undefined} onClick={save}>{FRIEND_SETTINGS_SAVE}</Button>
        <Button variant="ghost" onClick={onClose}>{FRIEND_SETTINGS_CANCEL}</Button>
      </div>
    </Surface>
  );
}

/** Who changed what, and when in your own time zone. Members only (the server sends nobody else the list). */
export function FriendChanges({ changes }: { changes: FriendChange[] | undefined }) {
  const [all, setAll] = useState(false);
  const { shown, hidden } = friendChangesShown(friendChangeLines(changes), all);
  const lines = shown;
  return (
    <section className="flex flex-col gap-2" aria-label={FRIEND_CHANGES_TITLE} data-testid="friend-changes">
      <SectionHeading>{FRIEND_CHANGES_TITLE}</SectionHeading>
      <Surface padding="none">
        {lines.length === 0 ? (
          <p className="p-4 text-sm" style={muted}>{FRIEND_CHANGES_EMPTY}</p>
        ) : (
          <ul>
            {lines.map((l, i) => (
              <li key={l.key} className="flex flex-col gap-1 p-4" style={i > 0 ? { borderTop: "1px solid var(--color-border)" } : undefined}>
                <span className="text-sm">{l.text}</span>
                <span className="text-caption" style={muted}>{l.when}</span>
              </li>
            ))}
          </ul>
        )}
      </Surface>
      {hidden > 0 || all ? <Button variant="ghost" onClick={() => setAll((v) => !v)}>{all ? "Show fewer" : `Show all ${lines.length + hidden}`}</Button> : null}
    </section>
  );
}
