import React, { useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import AppText from './AppText';
import SegmentedTabBar from './SegmentedTabBar';
import { SetupField } from './SimSetupParts';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import {
  DRAFT_CHOICE_AUTO_NOTE,
  DRAFT_CHOICE_LABEL,
  DRAFT_CHOICE_LIVE_NOTE,
  DRAFT_SECONDS_LABEL,
  pickTimeShort,
  DRAFT_START_LABEL,
  DRAFT_WHEN_LABEL,
  DRAFT_WHEN_MANUAL,
  DRAFT_WHEN_MANUAL_NOTE,
  DRAFT_WHEN_SET,
  draftDayChoices,
  draftOptionsUsable,
  draftPartsOf,
  draftStartIso,
  draftStartLocalText,
  draftSupportsManual,
  draftTypeChoices,
  type DraftChoice,
  type DraftOptions,
  type TimeParts,
} from '../lib/simLeagueDraft';

const HOURS = Array.from({ length: 12 }, (_, i) => i + 1);
const MINUTES = [0, 15, 30, 45] as const;

/** The draft options, read once. Null while loading and for ANY failure (a 404 from an older server too): the choice is simply not drawn. */
export function useDraftOptions(): DraftOptions | null {
  const [options, setOptions] = useState<DraftOptions | null>(null);
  useEffect(() => {
    let off = false;
    Promise.resolve()
      .then(() => api.getLeagueDraftOptions())
      .then((res) => !off && setOptions(draftOptionsUsable(res) ? res : null))
      .catch(() => !off && setOptions(null));
    return () => {
      off = true;
    };
  }, []);
  return options;
}

/**
 * The commissioner's draft choice: a live draft (the default, listed first) that starts when the commissioner starts it or at a set time, with
 * seconds a pick, or an automatic draft. The same control in the create form and in the draft card's sheet (`liveOnly` leaves out the type choice
 * once a league is in its draft room). The day and time are the person's own clock. Web twin: web-next/src/components/SimDraftChoice.tsx.
 */
export function DraftChoiceField({ options, choice, onChange, error, liveOnly = false, bare = false }: { options: DraftOptions; choice: DraftChoice; onChange: (next: DraftChoice) => void; error?: string; liveOnly?: boolean; /** Inside a card that already titles it: no "Draft" label above the controls. */ bare?: boolean }) {
  const { colors } = useThemeMode();
  const [days] = useState(() => draftDayChoices(Date.now()));
  const [parts, setParts] = useState<TimeParts>(() => draftPartsOf(choice.startAt) ?? { day: '', hour: 8, minute: 0, pm: true });
  const live = choice.type === 'live';
  const setPart = (next: Partial<TimeParts>) => {
    const merged = { ...parts, ...next };
    setParts(merged);
    onChange({ ...choice, startAt: draftStartIso(merged) });
  };
  const types = draftTypeChoices(options);
  const manualOk = draftSupportsManual(options);
  const when = manualOk ? choice.when : 'set';
  const Wrap = bare ? Bare : SetupFieldLabelled;
  return (
    <Wrap>
      <View style={{ gap: 12 }} testID="draft-choice">
        {liveOnly ? null : (
          <>
            <SegmentedTabBar<string>
              options={types.map((t) => ({ key: t.id, label: t.label }))}
              active={choice.type}
              onChange={(key) => onChange({ ...choice, type: key === 'auto' ? 'auto' : 'live' })}
            />
            <AppText style={{ color: colors.textSecondary }}>{live ? DRAFT_CHOICE_LIVE_NOTE : DRAFT_CHOICE_AUTO_NOTE}</AppText>
          </>
        )}
        {live ? (
          <>
            {manualOk ? (
              <View style={{ gap: 8 }}>
                <AppText style={{ color: colors.textPrimary, fontWeight: '600' }}>{DRAFT_WHEN_LABEL}</AppText>
                <SegmentedTabBar<string> options={[{ key: 'manual', label: DRAFT_WHEN_MANUAL }, { key: 'set', label: DRAFT_WHEN_SET }]} active={when} onChange={(key) => onChange({ ...choice, when: key === 'set' ? 'set' : 'manual' })} />
                {when === 'manual' ? <AppText style={{ color: colors.textSecondary }} testID="draft-choice-manual-note">{DRAFT_WHEN_MANUAL_NOTE}</AppText> : null}
              </View>
            ) : null}
            {when === 'set' ? (
              <View style={{ gap: 8 }}>
                <AppText style={{ color: colors.textPrimary, fontWeight: '600' }}>{DRAFT_START_LABEL}</AppText>
                <SegmentedTabBar<string> scrollable options={days.map((d) => ({ key: d.key, label: d.label }))} active={parts.day} onChange={(key) => setPart({ day: key })} />
                <SegmentedTabBar<string> scrollable options={HOURS.map((h) => ({ key: String(h), label: String(h) }))} active={String(parts.hour)} onChange={(key) => setPart({ hour: Number(key) })} />
                <SegmentedTabBar<string> options={MINUTES.map((m) => ({ key: String(m), label: `:${String(m).padStart(2, '0')}` }))} active={String(parts.minute)} onChange={(key) => setPart({ minute: Number(key) as TimeParts['minute'] })} />
                <SegmentedTabBar<string> options={[{ key: 'am', label: 'AM' }, { key: 'pm', label: 'PM' }]} active={parts.pm ? 'pm' : 'am'} onChange={(key) => setPart({ pm: key === 'pm' })} />
                {choice.startAt ? <AppText style={{ color: colors.textPrimary, fontWeight: '600' }} testID="draft-choice-time">{draftStartLocalText(choice.startAt)} (your time)</AppText> : null}
              </View>
            ) : null}
            <View style={{ gap: 8 }}>
              <AppText style={{ color: colors.textPrimary, fontWeight: '600' }}>{DRAFT_SECONDS_LABEL}</AppText>
              <SegmentedTabBar<string> scrollable options={options.seconds.map((s) => ({ key: String(s.id), label: pickTimeShort(Number(s.id)) }))} active={String(choice.seconds)} onChange={(key) => onChange({ ...choice, seconds: Number(key) })} />
            </View>
          </>
        ) : null}
        {error ? <AppText style={{ color: colors.warning }} accessibilityRole="alert">{error}</AppText> : null}
      </View>
    </Wrap>
  );
}

function Bare({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

function SetupFieldLabelled({ children }: { children: ReactNode }) {
  return <SetupField label={DRAFT_CHOICE_LABEL}>{children}</SetupField>;
}
