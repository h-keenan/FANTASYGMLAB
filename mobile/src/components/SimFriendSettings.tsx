import React, { useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import SectionHeading from './SectionHeading';
import ListRow from './ListRow';
import SegmentedTabBar from './SegmentedTabBar';
import { ExpandRow } from './ExpandRow';
import { Sheet } from './Sheet';
import { SetupField, SetupToggleGroup, SetupToggleRow } from './SimSetupParts';
import Surface from './GlassCard';
import { useThemeMode } from '../context/ThemeModeContext';
import { DraftChoiceField, useDraftOptions } from './SimDraftChoice';
import { api } from '../lib/api';
import { draftChoiceBody, draftChoiceChanged, draftChoiceProblem, draftChoiceStart } from '../lib/simLeagueDraft';
import { simErrorText } from '../lib/simErrorText';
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
} from '../lib/simFriendLeague';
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
} from '../lib/simFriendRules';
import { TRADES_DEADLINE_LABEL, TRADES_REVIEW_LABEL, deadlinePillLabel, reviewPillLabel } from '../lib/simFriendTrades';
import { WAIVER_BUDGET_NOTE, WAIVER_LABEL, waiverDetail, waiverPillLabel, waiverStart, type WaiverMode } from '../lib/simFriendWaivers';
import type { SimLobby } from '../lib/simLobby';
import { spacing, type ThemeColors, FS } from '../theme';

/**
 * Fantasy Sim friend leagues: the league settings, app side. One set of controls (read from the server's `friend_settings.fields`, drawn
 * like the solo setup) for creating a lobby and for the host's "Edit settings". Web twin: web-next/src/components/SimFriendSettings.tsx.
 * Words and rules: lib/simFriendLeague.ts.
 */
export function useFriendStyles() {
  const { colors } = useThemeMode();
  return useMemo(() => createStyles(colors), [colors]);
}

function Problem({ text }: { text?: string }) {
  const styles = useFriendStyles();
  return text ? <AppText style={styles.warn} accessibilityRole="alert" accessibilityLiveRegion="polite">{text}</AppText> : null;
}

export function FriendSettingsFields({ options, values, errors, onChange }: { options: FriendOptions; values: Record<string, FriendValue>; errors: Record<string, string>; onChange: (key: string, value: FriendValue) => void }) {
  const styles = useFriendStyles();
  const rows: ReactNode[] = [];
  let toggles: FriendField[] = [];
  const flush = () => {
    if (!toggles.length) return;
    const group = toggles;
    toggles = [];
    rows.push(
      <View key={`toggles-${group[0].key}`} style={styles.stack}>
        <SetupToggleGroup>
          {group.map((f, i) => (
            <SetupToggleRow key={f.key} first={i === 0} label={f.label} note={friendChoiceText(f, values[f.key])} value={values[f.key] === true} onChange={(v) => onChange(f.key, v)} />
          ))}
        </SetupToggleGroup>
        {group.map((f) => <Problem key={f.key} text={errors[f.key]} />)}
      </View>,
    );
  };
  for (const f of options.fields) {
    if (friendControl(f) === 'toggle') {
      toggles.push(f);
      continue;
    }
    flush();
    const opts = friendFieldOptions(f);
    const note = friendChosenNote(f, values[f.key] ?? f.default);
    rows.push(
      <SetupField key={f.key} label={f.label}>
        {friendControl(f) === 'picker' ? (
          <FriendPicker field={f} value={values[f.key] ?? f.default} onChange={(v) => onChange(f.key, v)} />
        ) : (
          <SegmentedTabBar<string> options={opts} active={String(values[f.key] ?? f.default)} onChange={(key) => onChange(f.key, friendParseValue(f, key))} />
        )}
        {note ? <AppText style={styles.body} testID={`friend-note-${f.key}`}>{note}</AppText> : null}
        <Problem text={errors[f.key]} />
      </SetupField>,
    );
  }
  flush();
  return <View style={styles.stackLg} testID="friend-settings-fields">{rows}</View>;
}

/** A choice whose words would not fit a phone: one row that opens the list in a sheet. */
function FriendPicker({ field, value, onChange }: { field: FriendField; value: FriendValue; onChange: (v: FriendValue) => void }) {
  const [open, setOpen] = useState(false);
  const options = friendFieldOptions(field);
  const current = options.find((o) => o.key === String(value))?.label ?? field.label;
  return (
    <>
      <Button label={current} variant="secondary" onPress={() => setOpen(true)} />
      <Sheet open={open} onClose={() => setOpen(false)} title={field.label}>
        {options.map((o) => (
          <ListRow key={o.key} title={o.label} value={String(value) === o.key ? 'Chosen' : undefined} onPress={() => { onChange(friendParseValue(field, o.key)); setOpen(false); }} />
        ))}
      </Sheet>
    </>
  );
}

function NotAvailable({ options }: { options: FriendOptions }) {
  const styles = useFriendStyles();
  const lines = friendNotAvailableLines(options);
  if (!lines.length) return null;
  return (
    <ExpandRow title="Not in friend leagues" label="Not in friend leagues">
      <View style={styles.stack}>{lines.map((l) => <AppText key={l} style={styles.body}>{l}</AppText>)}</View>
    </ExpandRow>
  );
}

export function FriendSettingsBlock({ options, values, teams, hours, errors, general, onChange }: { options: FriendOptions; values: Record<string, FriendValue>; teams: number; hours: number; errors: FriendRefusal['byField']; general: string; onChange: (key: string, value: FriendValue) => void }) {
  const styles = useFriendStyles();
  const [open, setOpen] = useState(false);
  const shown = open || Object.values(errors).some(Boolean) || Boolean(general);
  return (
    <Surface>
      <View style={styles.stack} testID="friend-settings-block">
        <AppText style={styles.cardTitle} accessibilityRole="header">{FRIEND_SETTINGS_TITLE}</AppText>
        <AppText style={styles.body} testID="friend-settings-line">{friendSummaryLine(options, values, teams, hours)}</AppText>
        {shown ? (
          <>
            <FriendSettingsFields options={options} values={values} errors={errors} onChange={onChange} />
            <Problem text={general} />
            <NotAvailable options={options} />
          </>
        ) : null}
        <Button label={shown ? FRIEND_SETTINGS_HIDE : FRIEND_SETTINGS_SHOW} variant="ghost" expanded={shown} onPress={() => setOpen(!shown)} />
      </View>
    </Surface>
  );
}

export function FriendSettingsSummary({ view, title = FRIEND_SETTINGS_TITLE, action, rules }: { view: FriendSettingsView; title?: string; action?: ReactNode; rules?: { key: string; label: string; text: string }[] }) {
  const styles = useFriendStyles();
  return (
    <Surface>
      <View style={styles.stack} testID="friend-settings-summary">
        <View style={styles.between}>
          <AppText style={styles.cardTitle} accessibilityRole="header">{title}</AppText>
          {action}
        </View>
        <AppText style={styles.body}>{view.headline}</AppText>
        {rules?.length ? (
          <View style={styles.tight} testID="friend-rules">
            {rules.map((r) => <AppText key={r.key} style={styles.body}>{r.label}: {r.text}</AppText>)}
          </View>
        ) : null}
        <ExpandRow title="All settings" label="All settings" testID="friend-all-settings">
          <View style={styles.stack}>
            {view.items.map((i) => (
              <View key={i.key} style={styles.tight}>
                <AppText style={styles.label}>{i.label}</AppText>
                <AppText style={styles.text}>{i.text}</AppText>
              </View>
            ))}
          </View>
        </ExpandRow>
      </View>
    </Surface>
  );
}

/** Who picks first: each person with an Up and a Down, the first pick at the top. */
function DraftOrderList({ order, members, onMove }: { order: string[]; members: RefMember[]; onMove: (index: number, step: -1 | 1) => void }) {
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

export function FriendSettingsEditor({ options, lobby, teamCounts, onSaved, onStale, onClose }: { options: FriendOptions; lobby: SimLobby; teamCounts: number[]; onSaved: (lobby: SimLobby | undefined) => void; onStale: (message: string) => void; onClose: () => void }) {
  const styles = useFriendStyles();
  const [values, setValues] = useState(() => friendInitialValues(options, lobby.settings?.current));
  const [teams, setTeams] = useState(lobby.teams);
  const [hours, setHours] = useState(lobby.week_hours);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const rules = lobby.rules;
  const refMembers: RefMember[] = lobby.members;
  const canSetOrder = lobby.members.length > 0 && lobby.members.every((m) => m.ref);
  const [playoff, setPlayoff] = useState(rules?.playoff_teams.current ?? 0);
  const [mode, setMode] = useState<DraftOrderMode>(rules?.draft_order.current === 'set' && canSetOrder ? 'set' : 'lot');
  const [order, setOrder] = useState(() => draftOrderStart(rules, refMembers));
  const [deadline, setDeadline] = useState<number | string>(rules?.trade_deadline?.current ?? '');
  const [review, setReview] = useState(rules?.trade_review?.current ?? '');
  const [waiver, setWaiver] = useState(() => waiverStart(rules));
  const [switches, setSwitches] = useState(() => switchesStart(rules));
  const draftOptions = useDraftOptions();
  const [choice, setChoice] = useState(() => draftChoiceStart(rules?.draft, null));
  const [choiceTouched, setChoiceTouched] = useState(false);
  const draftChanged = Boolean(draftOptions) && draftChoiceChanged(choice, rules?.draft);
  const teamsChanged = teams !== lobby.teams;
  const deadlineNote = rules?.trade_deadline?.choices.find((c) => c.id === deadline)?.text ?? '';
  const reviewNote = rules?.trade_review?.choices.find((c) => c.id === review)?.text ?? '';
  const playoffNote = rules?.playoff_teams.choices.find((c) => c.id === playoff)?.text ?? '';
  const body = { ...friendEditBody(options, lobby, values, teams, hours), ...rulesBody(rules, refMembers, { playoff, mode, order, deadline, review, waiver, switches }, teamsChanged), ...(draftChanged ? draftChoiceBody(choice) : {}) };
  const choiceProblem = draftOptions && choiceTouched ? draftChoiceProblem(choice) : '';
  const nothing = Object.keys(body).length === 0;

  const save = async () => {
    if (busy) return;
    if (draftOptions && draftChoiceProblem(choice)) {
      setChoiceTouched(true);
      return;
    }
    setBusy(true);
    setMessage('');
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
    if (out.kind === 'saved') onSaved(res?.lobby);
    else if (out.kind === 'stale') onStale(out.message);
    else if (out.kind === 'refused') {
      setErrors(out.refusal.byField);
      setMessage(out.refusal.general || (Object.keys(out.refusal.byField).length ? '' : out.message));
    } else setMessage(failure ? simErrorText(failure, out.message) : out.message);
  };

  return (
    <Surface>
      <View style={styles.stackLg} testID="friend-settings-editor">
        <AppText style={styles.cardTitle} accessibilityRole="header">{FRIEND_SETTINGS_EDIT}</AppText>
        <SetupField label="Teams">
          <SegmentedTabBar<string> options={teamCounts.map((n) => ({ key: String(n), label: String(n) }))} active={String(teams)} onChange={(k) => setTeams(Number(k))} />
        </SetupField>
        <SetupField label="Week length">
          <SegmentedTabBar<string> options={options.week_hours.map((w) => ({ key: String(w.hours), label: `${w.hours}h ${w.label}` }))} active={String(hours)} onChange={(k) => setHours(Number(k))} />
        </SetupField>
        {rules?.playoff_teams.editable ? (
          <SetupField label={RULES_PLAYOFF_LABEL}>
            {teamsChanged ? (
              <AppText style={styles.body}>{RULES_AFTER_TEAMS}</AppText>
            ) : (
              <>
                <SegmentedTabBar<string> options={rules.playoff_teams.choices.map((c) => ({ key: String(c.id), label: String(c.id) }))} active={String(playoff)} onChange={(k) => setPlayoff(Number(k))} />
                {playoffNote ? <AppText style={styles.body} testID="friend-note-playoff_teams">{playoffNote}</AppText> : null}
              </>
            )}
          </SetupField>
        ) : null}
        {rules?.draft_order.editable && canSetOrder ? (
          <SetupField label={RULES_ORDER_LABEL}>
            <SegmentedTabBar<string> options={[{ key: 'lot', label: RULES_ORDER_LOT }, { key: 'set', label: RULES_ORDER_SET }]} active={mode} onChange={(k) => setMode(k === 'set' ? 'set' : 'lot')} />
            <AppText style={styles.body}>{mode === 'set' ? RULES_ORDER_SET_NOTE : RULES_ORDER_LOT_NOTE}</AppText>
            {mode === 'set' ? <DraftOrderList order={order} members={refMembers} onMove={(i, step) => setOrder((cur) => moveRef(cur, i, step))} /> : null}
          </SetupField>
        ) : null}
        {rules?.trade_deadline?.editable ? (
          <SetupField label={TRADES_DEADLINE_LABEL}>
            <SegmentedTabBar<string> options={rules.trade_deadline.choices.map((c) => ({ key: String(c.id), label: deadlinePillLabel(c.id) }))} active={String(deadline)} onChange={(k) => setDeadline(rules.trade_deadline?.choices.find((c) => String(c.id) === k)?.id ?? k)} />
            {deadlineNote ? <AppText style={styles.body} testID="friend-note-trade_deadline">{deadlineNote}</AppText> : null}
          </SetupField>
        ) : null}
        {rules?.trade_review?.editable ? (
          <SetupField label={TRADES_REVIEW_LABEL}>
            <SegmentedTabBar<string> options={rules.trade_review.choices.map((c) => ({ key: c.id, label: reviewPillLabel(c.id) }))} active={review} onChange={setReview} />
            {reviewNote ? <AppText style={styles.body} testID="friend-note-trade_review">{reviewNote}</AppText> : null}
          </SetupField>
        ) : null}
        {rules?.waiver?.editable ? (
          <SetupField label={WAIVER_LABEL}>
            <SegmentedTabBar<string> options={rules.waiver.choices.map((c) => ({ key: c.id, label: waiverPillLabel(c.id) }))} active={waiver.mode} onChange={(k) => setWaiver((cur) => ({ ...cur, mode: k as WaiverMode }))} />
            <AppText style={styles.body} testID="friend-note-waiver">{waiverDetail(rules.waiver, waiver.mode)}</AppText>
            {waiver.mode === 'bidding' ? (
              <>
                <SegmentedTabBar<string> options={rules.waiver.budgets.map((b) => ({ key: String(b), label: String(b) }))} active={String(waiver.budget)} onChange={(k) => setWaiver((cur) => ({ ...cur, budget: Number(k) }))} />
                <AppText style={styles.body} testID="friend-note-waiver-budget">{WAIVER_BUDGET_NOTE}</AppText>
              </>
            ) : null}
          </SetupField>
        ) : null}
        {draftOptions ? <DraftChoiceField options={draftOptions} choice={choice} error={choiceProblem || errors.draft} onChange={(next) => { setChoice(next); setChoiceTouched(true); }} /> : null}
        {switchList(rules).some(({ sw }) => sw.editable) ? (
          <SetupToggleGroup>
            {switchList(rules).map(({ key, sw }, i) => (
              <SetupToggleRow key={key} first={i === 0} label={sw.label} note={sw.choices?.find((c) => c.id === (switches[key] ?? sw.current))?.text ?? sw.text}
                value={switches[key] ?? sw.current} onChange={(v) => setSwitches((cur) => ({ ...cur, [key]: v }))} />
            ))}
          </SetupToggleGroup>
        ) : null}
        <FriendSettingsFields options={options} values={values} errors={errors} onChange={(k, v) => setValues((cur) => ({ ...cur, [k]: v }))} />
        <Problem text={message} />
        <Button label={FRIEND_SETTINGS_SAVE} loading={busy} disabled={nothing} disabledReason={nothing ? 'Change something to save.' : undefined} onPress={() => void save()} />
        <Button label={FRIEND_SETTINGS_CANCEL} variant="ghost" onPress={onClose} />
      </View>
    </Surface>
  );
}

export function FriendChanges({ changes }: { changes: FriendChange[] | undefined }) {
  const styles = useFriendStyles();
  const [all, setAll] = useState(false);
  const { shown: lines, hidden } = friendChangesShown(friendChangeLines(changes), all);
  return (
    <View style={styles.stack} testID="friend-changes">
      <SectionHeading title={FRIEND_CHANGES_TITLE} />
      <Surface>
        {lines.length === 0 ? (
          <AppText style={styles.body}>{FRIEND_CHANGES_EMPTY}</AppText>
        ) : (
          <View style={styles.stack}>
            {lines.map((l, i) => (
              <View key={l.key} style={[styles.tight, i > 0 ? styles.divided : null]}>
                <AppText style={styles.text}>{l.text}</AppText>
                <AppText style={styles.caption}>{l.when}</AppText>
              </View>
            ))}
          </View>
        )}
      </Surface>
      {hidden > 0 || all ? <Button label={all ? 'Show fewer' : `Show all ${lines.length + hidden}`} variant="ghost" onPress={() => setAll((v) => !v)} /> : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    stack: { gap: spacing.md },
    stackLg: { gap: spacing.lg },
    tight: { gap: spacing.xs },
    divided: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing.md },
    between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    cardTitle: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary, flexShrink: 1 },
    body: { fontSize: FS.bodySm, color: colors.textSecondary, lineHeight: 20 },
    text: { fontSize: FS.bodySm, color: colors.textPrimary, lineHeight: 20 },
    label: { fontSize: FS.label, fontWeight: '700', color: colors.textSecondary },
    caption: { fontSize: FS.caption, color: colors.textSecondary },
    warn: { fontSize: FS.bodySm, color: colors.warning, lineHeight: 20 },
    orderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, padding: spacing.md },
    orderButtons: { flexDirection: 'row', gap: spacing.xl },
    actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.xs, paddingHorizontal: spacing.md },
  });
}
