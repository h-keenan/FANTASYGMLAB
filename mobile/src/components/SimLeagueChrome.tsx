import React, { useMemo } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useHeaderHeight } from '@react-navigation/elements';

import AppText from './AppText';
import Chip from './Chip';
import EmptyState from './EmptyState';
import GridBackground from './GridBackground';
import KeyboardAvoid from './KeyboardAvoid';
import Tag from './Tag';
import { useThemeMode } from '../context/ThemeModeContext';
import { FOOTER_SCROLL } from '../lib/footerScroll';
import { useOrbClearance } from '../lib/orbLayout';
import { USERNAME_COPY } from '../lib/simUsername';
import { usePullRefresh } from '../lib/usePullRefresh';
import { LEAGUES_NOT_OPEN, REPORT_REASON_LABELS, REPORT_REASON_ORDER, twistOf, type LeagueTwist } from '../lib/simLeagues';
import { spacing, type ThemeColors, FS } from '../theme';

/** What every ranked league screen shares (the page scroll, the styles, the "not open" page, the report reasons). Used by SimLeagueViews and SimLeagueRankViews. */
export function useLeagueStyles() {
  const { colors } = useThemeMode();
  return useMemo(() => createStyles(colors), [colors]);
}

/** The scroll page every league screen shares: transparent root, clear of the header and the bottom bar, keyboard safe, pull to read again. */
export function LeagueScroll({ children, onRefresh }: { children: React.ReactNode; onRefresh?: () => void }) {
  const styles = useLeagueStyles();
  const orbClearance = useOrbClearance();
  const headerHeight = useHeaderHeight();
  const { refreshing, onRefresh: pull } = usePullRefresh(() => onRefresh?.());
  return (
    <View style={styles.root}>
      <GridBackground />
      <KeyboardAvoid style={{ flex: 1 }}>
        <ScrollView
          {...FOOTER_SCROLL}
          style={styles.container}
          contentContainerStyle={[styles.content, { paddingBottom: orbClearance, paddingTop: headerHeight + spacing.md }]}
          keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={pull} /> : undefined}
        >
          {children}
        </ScrollView>
      </KeyboardAvoid>
    </View>
  );
}

/** The season twist of a ranked league: its name and the one sentence of what changes. Nothing is drawn when the server sent none. */
export function TwistLine({ twist, tagged = false }: { twist?: LeagueTwist | null; tagged?: boolean }) {
  const styles = useLeagueStyles();
  const t = twistOf(twist);
  if (!t) return null;
  return (
    <View style={styles.wrap} testID="twist-line">
      {tagged ? <Tag label={t.name} tone="accent" /> : null}
      <AppText style={styles.body}>{tagged ? t.text : `${t.name}. ${t.text}`}</AppText>
    </View>
  );
}

/** A dashed line across a list with a small label on it: the cut line of a Gauntlet pool table or night board ("Top 2 advance"). Web twin: CutLine in SimLeagueParts.tsx. */
export function CutLine({ label, testID = 'cut-line' }: { label: string; testID?: string }) {
  const styles = useLeagueStyles();
  return (
    <View accessible accessibilityLabel={label} testID={testID} style={styles.cutRow}>
      <View style={styles.cutClip}><View style={styles.cutRule} /></View>
      <Tag label={label} tone="accent" />
    </View>
  );
}

/** A row the reader owns: a soft accent wash so it is findable at a glance (the "You" text stays for screen readers). */
export function YouWash({ on, children }: { on: boolean; children: React.ReactNode }) {
  const styles = useLeagueStyles();
  return on ? <View style={styles.youWash} testID="you-row">{children}</View> : <>{children}</>;
}

export function NotOpen() {
  return (
    <LeagueScroll>
      <EmptyState icon="trophy-outline" title={LEAGUES_NOT_OPEN.title} subtitle={LEAGUES_NOT_OPEN.subtitle} />
    </LeagueScroll>
  );
}

/** The reasons a team name can be reported for, one tap to pick (the same list in every report sheet). Lays itself out as a wrapping row. */
export function ReportReasonChips({ reason, onPick }: { reason: string; onPick: (key: string) => void }) {
  return (
    <>
      {REPORT_REASON_ORDER.map((key) => <Chip key={key} label={REPORT_REASON_LABELS[key]} selected={reason === key} onPress={() => onPick(key)} />)}
    </>
  );
}

/** Team name or username: which of the two this report is about (only when the person has a username). Web twin: ReportWhat in SimLeagueParts.tsx. */
export function ReportWhat({ what, onPick }: { what: 'team' | 'username'; onPick: (next: 'team' | 'username') => void }) {
  const styles = useLeagueStyles();
  return (
    <View style={styles.stack} accessibilityRole="radiogroup" accessibilityLabel={USERNAME_COPY.reportWhat}>
      <AppText style={styles.body}>{USERNAME_COPY.reportWhat}</AppText>
      <View style={styles.wrap}>
        <Chip label={USERNAME_COPY.reportTeam} selected={what === 'team'} onPress={() => onPick('team')} />
        <Chip label={USERNAME_COPY.reportUsername} selected={what === 'username'} onPress={() => onPick('username')} />
      </View>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: 'transparent' }, // the page background (navigation/screens.tsx) shows through
    container: { flex: 1, backgroundColor: 'transparent' },
    content: { paddingHorizontal: spacing.lg, gap: spacing.md },
    flex: { flex: 1 },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    between: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: spacing.sm },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    versus: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-around', gap: spacing.sm },
    stack: { gap: spacing.md },
    tight: { gap: spacing.xs },
    centerItems: { alignItems: 'center' },
    endCol: { alignItems: 'flex-end', gap: spacing.xs },
    centerText: { textAlign: 'center' },
    pageTitle: { fontSize: FS.title, fontWeight: '800', color: colors.textPrimary },
    srOnly: { position: 'absolute', width: 1, height: 1, opacity: 0 },
    cardTitle: { fontSize: FS.bodyLg, fontWeight: '700', color: colors.textPrimary },
    eyebrow: { fontSize: FS.label, fontWeight: '700', color: colors.textSecondary },
    label: { fontSize: FS.label, fontWeight: '700', color: colors.textSecondary },
    caption: { fontSize: FS.caption, color: colors.textSecondary },
    big: { fontSize: FS.headline, fontWeight: '800', color: colors.textPrimary },
    body: { fontSize: FS.bodySm, color: colors.textSecondary, lineHeight: 20 },
    warn: { fontSize: FS.bodySm, color: colors.warning, lineHeight: 20 },
    strong: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
    ladder: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm },
    ladderCell: { flex: 1, minWidth: 0, alignItems: 'center', gap: spacing.xs },
    cutRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingRight: spacing.md, paddingVertical: spacing.sm },
    // iPhone draws dashes only when all four sides have one, so a two point box is clipped to its top edge.
    cutClip: { flex: 1, height: 1, overflow: 'hidden' },
    cutRule: { height: 2, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.accent },
    centered: { alignSelf: 'center' },
    youWash: { backgroundColor: colors.accentMuted },
  });
}
