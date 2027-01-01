import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import Chip from './Chip';
import Input from './Input';
import { Sheet } from './Sheet';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import {
  CHECK_DELAY_MS,
  USERNAME_COPY,
  USERNAME_MAX,
  canSave,
  cleanUsernameInput,
  createLatest,
  ideaNames,
  localView,
  nextChangeText,
  viewFromCheck,
  worthChecking,
  type CheckView,
  type UsernameMe,
} from '../lib/simUsername';
import { spacing, type ThemeColors, FS } from '../theme';

export function UsernamePopup({ open, buttonLabel, current, onDone }: { open: boolean; buttonLabel: string; current?: UsernameMe | null; onDone: (saved: boolean, me?: UsernameMe) => void }) {
  return open ? <PopupBody buttonLabel={buttonLabel} current={current} onDone={onDone} /> : null;
}

/**
 * "Pick a username": the shared bottom sheet with an @ field, a live check about 400 ms after typing stops (a stale answer is ignored), three
 * ideas while the field is empty, and a Save button named by the caller ("Save and join", "Save and create", "Save"). Twin:
 * web-next/src/components/UsernamePopup.tsx. Logic and text: lib/simUsername.ts.
 *
 * `onDone(saved)`: true once a username is saved (or the service is down, which never blocks), false when it was closed.
 */
function PopupBody({ buttonLabel, current, onDone }: { buttonLabel: string; current?: UsernameMe | null; onDone: (saved: boolean, me?: UsernameMe) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [text, setText] = useState('');
  const [view, setView] = useState<CheckView>(localView(''));
  const [ideas, setIdeas] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const latest = useRef(createLatest());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finished = useRef(false);

  // Ideas are asked for once, when the popup opens (a closed popup is not mounted, so every opening starts empty).
  useEffect(() => {
    const pending = latest.current;
    let live = true;
    api.getUsernameSuggestions().then((out) => live && setIdeas(ideaNames(out)), () => live && setIdeas([]));
    return () => {
      live = false;
      pending.cancel();
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const change = (raw: string) => {
    const next = cleanUsernameInput(raw).slice(0, USERNAME_MAX + 4);
    setText(next);
    setError('');
    latest.current.cancel(); // whatever is still on its way back is for an older text
    if (timer.current) clearTimeout(timer.current);
    setView(localView(next));
    if (!worthChecking(next)) return;
    timer.current = setTimeout(() => {
      const id = latest.current.begin();
      setView({ kind: 'checking', message: USERNAME_COPY.checking, suggestions: [] });
      api.checkUsername(next).then(
        (out) => latest.current.isCurrent(id) && setView(viewFromCheck(next, out)),
        () => latest.current.isCurrent(id) && setView(viewFromCheck(next, null)),
      );
    }, CHECK_DELAY_MS);
  };

  const finish = (saved: boolean, me?: UsernameMe) => {
    if (finished.current) return;
    finished.current = true;
    onDone(saved, me);
  };

  const save = async () => {
    if (saving || !canSave(text, view)) return;
    setSaving(true);
    setError('');
    try {
      const out = await api.setUsername(text);
      if (out.ok) return finish(true, out);
      if (out.reason === 'unavailable') return finish(true); // the service is down: never block the action
      if (out.reason === 'taken') setView({ kind: 'taken', message: USERNAME_COPY.takenJustNow, suggestions: ideas });
      else setError(out.message || USERNAME_COPY.saveFailed);
    } catch {
      setError(USERNAME_COPY.saveFailed);
    }
    setSaving(false);
  };

  const when = nextChangeText(current);
  const chips = text ? view.suggestions : ideas;
  const showChips = chips.length > 0 && (view.kind === 'taken' || !text);
  const helper = view.kind === 'invalid' && view.message ? view.message : USERNAME_COPY.helper;
  const good = view.kind === 'free';
  const status = good ? view.message : view.kind === 'taken' || view.kind === 'checking' ? view.message : helper;

  return (
    <Sheet
      open
      onClose={() => finish(false)}
      title={USERNAME_COPY.title}
      description={USERNAME_COPY.line}
      testID="username-popup"
      footer={
        <View style={styles.footer}>
          <Button label={buttonLabel} loading={saving} disabled={!canSave(text, view)} onPress={() => void save()} testID="username-save" />
          <AppText style={styles.footnote}>{when ?? USERNAME_COPY.footer}</AppText>
        </View>
      }
    >
      <View style={styles.stack}>
        <View style={styles.fieldRow}>
          <AppText style={styles.at} accessibilityElementsHidden importantForAccessibility="no">@</AppText>
          <Input
            value={text}
            maxLength={USERNAME_MAX + 4}
            placeholder={USERNAME_COPY.placeholder}
            autoFocus
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            textContentType="nickname"
            autoComplete="username-new"
            returnKeyType="done"
            accessibilityLabel={USERNAME_COPY.fieldLabel}
            invalid={view.kind === 'invalid' || view.kind === 'taken'}
            style={[styles.input, good ? styles.inputGood : null]}
            testID="username-field"
            onChangeText={change}
            onSubmitEditing={() => void save()}
          />
        </View>
        <AppText style={[styles.status, good ? styles.good : null]} accessibilityLiveRegion="polite" testID="username-status">
          {status}
        </AppText>
        {error ? <AppText style={styles.status} accessibilityLiveRegion="assertive" testID="username-error">{error}</AppText> : null}
        {showChips ? (
          <View style={styles.stack}>
            <AppText style={styles.status}>{USERNAME_COPY.ideasLabel}</AppText>
            <View style={styles.wrap}>
              {chips.map((name) => <Chip key={name} label={`@${name}`} onPress={() => change(name)} testID="username-idea" />)}
            </View>
          </View>
        ) : null}
      </View>
    </Sheet>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    stack: { gap: spacing.md },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    fieldRow: { justifyContent: 'center' },
    at: { position: 'absolute', left: spacing.md, zIndex: 1, fontSize: FS.titleSm, color: colors.textTertiary },
    input: { paddingLeft: spacing.xl + spacing.xs },
    inputGood: { borderColor: colors.success },
    status: { fontSize: FS.bodySm, lineHeight: 20, color: colors.textSecondary, minHeight: 20 },
    good: { color: colors.success },
    footer: { gap: spacing.sm },
    footnote: { fontSize: FS.bodySm, lineHeight: 20, color: colors.textSecondary, textAlign: 'center' },
  });
}
