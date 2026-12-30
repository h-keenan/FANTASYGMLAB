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
import { api } from '../lib/api';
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
  const [open, setOpen] = useState(false);
  const lines = friendNotAvailableLines(options);
  if (!lines.length) return null;
  return (
    <View style={styles.stack}>
      <Button label="Not in friend leagues" variant="ghost" expanded={open} onPress={() => setOpen((v) => !v)} />
      {open ? lines.map((l) => <AppText key={l} style={styles.body}>{l}</AppText>) : null}
    </View>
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

export function FriendSettingsSummary({ view, title = FRIEND_SETTINGS_TITLE, action }: { view: FriendSettingsView; title?: string; action?: ReactNode }) {
  const styles = useFriendStyles();
  return (
    <Surface>
      <View style={styles.stack} testID="friend-settings-summary">
        <View style={styles.between}>
          <AppText style={styles.cardTitle} accessibilityRole="header">{title}</AppText>
          {action}
        </View>
        <AppText style={styles.body}>{view.headline}</AppText>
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

export function FriendSettingsEditor({ options, lobby, teamCounts, onSaved, onStale, onClose }: { options: FriendOptions; lobby: SimLobby; teamCounts: number[]; onSaved: (lobby: SimLobby | undefined) => void; onStale: (message: string) => void; onClose: () => void }) {
  const styles = useFriendStyles();
  const [values, setValues] = useState(() => friendInitialValues(options, lobby.settings?.current));
  const [teams, setTeams] = useState(lobby.teams);
  const [hours, setHours] = useState(lobby.week_hours);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const body = friendEditBody(options, lobby, values, teams, hours);
  const nothing = Object.keys(body).length === 0;

  const save = async () => {
    if (busy) return;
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
    actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.xs, paddingHorizontal: spacing.md },
  });
}
