import EmptyState from '../EmptyState';
import React, { useMemo, useState } from 'react';
import KeyboardAvoid from '../KeyboardAvoid';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useHeaderHeight } from '@react-navigation/elements';
import { Ionicons } from '@expo/vector-icons';

import AppText from '../AppText';
import Button from '../Button';
import GridBackground from '../GridBackground';
import Input from '../Input';
import LeagueCrest from '../LeagueCrest';
import PremiumLock from '../PremiumLock';
import { Surface } from '../kit';
import { useThemeMode } from '../../context/ThemeModeContext';
import { api } from '../../lib/api';
import { FriendGlyph } from './FriendGlyph';
import type { FriendGlyphName } from '../../lib/friendGlyphs';
import { FOOTER_SCROLL } from '../../lib/footerScroll';
import { usePullRefresh } from '../../lib/usePullRefresh';
import {
  BIRTHDAY_BODY,
  BIRTHDAY_CTA,
  BIRTHDAY_TITLE,
  PRACTICE_NOTE_BODY,
  PRACTICE_NOTE_TITLE,
  ageCheckBody,
  birthdayError,
  friendReasonMessage,
  type FriendMember,
  type FriendUpsell as FriendUpsellData,
} from '../../lib/friendLeagues';
import { useOrbClearance } from '../../lib/orbLayout';
import { radii, spacing, type ThemeColors, FS } from '../../theme';

/** Shared look for every friends league screen (web twins: web-next/src/components/friends/*). Built from the kit; no new tokens. */
export function useFriendStyles() {
  const { colors } = useThemeMode();
  return useMemo(() => createStyles(colors), [colors]);
}

export function failureText(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'Could not reach FantasyDesk. Try again.';
}

export function FriendScroll({ children, onRefresh }: { children: React.ReactNode; onRefresh?: () => Promise<unknown> | unknown }) {
  const styles = useFriendStyles();
  const { colors } = useThemeMode();
  const pull = usePullRefresh(() => onRefresh?.());
  const orbClearance = useOrbClearance();
  const headerHeight = useHeaderHeight();
  return (
    <View style={styles.root}>
      <GridBackground />
      <KeyboardAvoid style={{ flex: 1 }}>
        <ScrollView
          {...FOOTER_SCROLL}
          refreshControl={onRefresh ? <RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} tintColor={colors.textSecondary} /> : undefined}
          style={styles.container} contentContainerStyle={[styles.content, { paddingBottom: orbClearance, paddingTop: headerHeight + spacing.md }]} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      </KeyboardAvoid>
    </View>
  );
}

export function NoteRow({ children, title, glyph }: { children: string; title?: string; glyph?: FriendGlyphName }) {
  const styles = useFriendStyles();
  const { colors } = useThemeMode();
  return (
    <Surface open>
      <View style={styles.noteRow}>
        {glyph ? <FriendGlyph name={glyph} size={20} color={colors.accent} /> : <Ionicons name="information-circle-outline" size={20} color={colors.accent} accessibilityElementsHidden importantForAccessibility="no" />}
        <AppText style={styles.noteText}>
          {title ? <AppText style={styles.strong}>{title} </AppText> : null}
          {children}
        </AppText>
      </View>
    </Surface>
  );
}

/** The honest-story card: practice scores are made up and real games start in 2027. Shown wherever practice shows up. */
export function PracticeNote() {
  return <NoteRow title={PRACTICE_NOTE_TITLE}>{PRACTICE_NOTE_BODY}</NoteRow>;
}

/** The existing upsell card, used when the server refuses a creator (premium_required, lobby_limit_reached). Nothing about plans is decided here. */
export function FriendUpsell({ reason, upsell }: { reason: string; upsell?: FriendUpsellData | null }) {
  return <PremiumLock title={upsell?.title ?? 'Making a league needs Pro'} description={upsell?.body ?? friendReasonMessage(reason)} feature="friends_league" />;
}

export function MemberAvatar({ member, size = 40 }: { member: Pick<FriendMember, 'team_name' | 'seat'>; size?: number }) {
  return <LeagueCrest leagueId={`${member.seat}-${member.team_name}`} name={member.team_name} size={size} />;
}

/**
 * Birth month and year, once, before making or joining a league. Only the two numbers go to the server, which keeps just
 * "13 or older" or not. They live in this component's state and are never written to the device.
 */
export function BirthdayCheck({ onPassed, onBlocked }: { onPassed: () => void; onBlocked?: () => void }) {
  const styles = useFriendStyles();
  const [month, setMonth] = useState('');
  const [year, setYear] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const problem = birthdayError(month, year);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.postAgeCheck(ageCheckBody(month, year));
      setMonth('');
      setYear('');
      if (res.ok && res.age === '13_plus') onPassed();
      else if (res.age === 'under_13' || res.reason === 'age_blocked') {
        setError(friendReasonMessage('age_blocked'));
        onBlocked?.();
      } else setError(friendReasonMessage(res.reason));
    } catch (e) {
      setError(failureText(e));
    }
    setBusy(false);
  };

  return (
    <Surface open>
      <View style={styles.stack} testID="birthday-check">
        <AppText style={styles.cardTitle} accessibilityRole="header">{BIRTHDAY_TITLE}</AppText>
        <AppText style={styles.body}>{BIRTHDAY_BODY}</AppText>
        <View style={styles.row2}>
          <View style={styles.flex}>
            <AppText style={styles.label}>Birth month</AppText>
            <Input value={month} keyboardType="number-pad" maxLength={2} placeholder="MM" accessibilityLabel="Birth month" autoComplete="off" onChangeText={(t) => setMonth(t.replace(/\D/g, ''))} />
          </View>
          <View style={styles.flex}>
            <AppText style={styles.label}>Birth year</AppText>
            <Input value={year} keyboardType="number-pad" maxLength={4} placeholder="YYYY" accessibilityLabel="Birth year" autoComplete="off" onChangeText={(t) => setYear(t.replace(/\D/g, ''))} />
          </View>
        </View>
        {error ? <AppText style={styles.body} accessibilityLiveRegion="polite">{error}</AppText> : null}
        <Button label={BIRTHDAY_CTA} loading={busy} onPress={() => void submit()} />
      </View>
    </Surface>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: 'transparent' }, // the page background (navigation/screens.tsx) shows through
    container: { flex: 1, backgroundColor: 'transparent' },
    content: { paddingHorizontal: spacing.lg, gap: spacing.md },
    flex: { flex: 1, gap: spacing.xs },
    row2: { flexDirection: 'row', gap: spacing.sm },
    rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    pageTitle: { fontSize: FS.title, fontWeight: '800', color: colors.textPrimary },
    stack: { gap: spacing.md },
    tight: { gap: spacing.xs },
    center: { alignItems: 'center', gap: spacing.sm },
    label: { fontSize: FS.label, fontWeight: '700', color: colors.textSecondary },
    body: { fontSize: FS.bodySm, color: colors.textSecondary, lineHeight: 20 },
    strong: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
    positive: { fontSize: FS.bodySm, color: colors.success },
    cardTitle: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary, flexShrink: 1 },
    big: { fontSize: FS.title, fontWeight: '800', color: colors.textPrimary },
    noteRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
    noteText: { flex: 1, fontSize: FS.bodySm, color: colors.textSecondary, lineHeight: 20 },
    link: { fontSize: FS.bodySm, fontWeight: '700', color: colors.accent, minHeight: 44, textAlignVertical: 'center' },
    choice: { borderWidth: 1, borderColor: colors.hairline, borderRadius: radii.md, padding: spacing.md, flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start', minHeight: 44 },
    choiceOn: { borderColor: colors.accent },
    radio: { width: 18, height: 18, borderRadius: radii.pill, borderWidth: 2, borderColor: colors.accent, marginTop: 2 },
    radioOn: { backgroundColor: colors.accent },
    bar: { height: 8, borderRadius: radii.pill, backgroundColor: colors.hairline, justifyContent: 'center' },
    barMark: { position: 'absolute', width: 4, height: 16, borderRadius: radii.pill, backgroundColor: colors.textPrimary },
    ring: { width: 72, height: 72, borderRadius: radii.pill, borderWidth: 5, alignItems: 'center', justifyContent: 'center' },
    ringValue: { fontSize: FS.body, fontWeight: '800', color: colors.textPrimary },
    ringUnit: { fontSize: FS.caption, color: colors.textSecondary },
    check: { width: 28, height: 28, borderRadius: radii.pill, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
    choiceRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    pill: { alignSelf: 'flex-start', minHeight: 36, borderRadius: radii.pill, paddingHorizontal: spacing.lg, alignItems: 'center', justifyContent: 'center', marginTop: spacing.xs },
    pillText: { fontSize: FS.body, fontWeight: '700' },
    openSeat: { width: 40, height: 40, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.hairline, alignItems: 'center', justifyContent: 'center' },
    plus: { width: 36, height: 36, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.hairline, alignItems: 'center', justifyContent: 'center' },
    score: { fontSize: FS.display, fontWeight: '800', color: colors.textPrimary },
  });
}

/** Why a league page has nothing to show. Each one says what happened and offers the next step (never a dead end). Web twin: FriendLeagueGone in FriendParts.tsx. */
export type FriendGoneReason = 'league_not_found' | 'not_member' | 'friend_leagues_unavailable';

export function goneReason(reason: string | undefined): FriendGoneReason {
  return reason === 'not_member' ? 'not_member' : reason === 'league_not_found' ? 'league_not_found' : 'friend_leagues_unavailable';
}

export function FriendLeagueGone({ reason, onBack, onOpenInvite }: { reason: FriendGoneReason; onBack: () => void; onOpenInvite: () => void }) {
  const notMember = reason === 'not_member';
  return (
    <FriendScroll>
      <EmptyState
        icon="people-outline"
        title={notMember ? 'You are not in this league' : reason === 'league_not_found' ? 'League not found' : 'Friends leagues are not here yet'}
        subtitle={reason === 'league_not_found' ? 'This league is gone. The commissioner may have closed it, or the code may be wrong.' : friendReasonMessage(reason)}
        actionLabel={notMember ? 'Open the invite' : 'Back to my leagues'}
        onPressAction={notMember ? onOpenInvite : onBack}
      />
    </FriendScroll>
  );
}
