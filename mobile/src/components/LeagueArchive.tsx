import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import AppText from './AppText';
import Button from './Button';
import CompactModule from './CompactModule';
import LeagueCrest from './LeagueCrest';
import PressableScale from './PressableScale';
import { Sheet } from './Sheet';
import { useThemeMode } from '../context/ThemeModeContext';
import {
  ARCHIVE_COPY,
  archiveConfirmBody,
  archiveConfirmTitle,
  archiveMenuLabel,
  archivedFootnote,
  archivedSectionTitle,
  leagueProviderName,
  restoreButtonLabel,
  showArchivedSection,
} from '../lib/archivedLeagues';
import { FS, radii, spacing, type ThemeColors } from '../theme';
import Icon from './Icon';

export type ArchiveResult = { ok: boolean; message?: string };

/**
 * The league row's action menu (twin of web-next's components/LeagueArchive.tsx): a three-dot button opening a one-item
 * action sheet ("Archive league"), then the confirm sheet. Labeled for screen readers.
 */
export function LeagueArchiveMenu({
  leagueId,
  leagueName,
  onArchive,
}: {
  leagueId: string;
  leagueName: string;
  onArchive: (leagueId: string) => Promise<ArchiveResult>;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const confirm = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await onArchive(leagueId);
      if (result.ok) setConfirmOpen(false);
      else setError(result.message || ARCHIVE_COPY.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={archiveMenuLabel(leagueName)}
        accessibilityHint="Opens league actions"
        hitSlop={8}
        style={styles.kebab}
        onPress={() => setMenuOpen(true)}
      >
        <Icon name="more" size="md" color={colors.textSecondary} />
      </PressableScale>
      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title={leagueName || 'League'} size="sm" testID="league-menu">
        <PressableScale
          accessibilityRole="menuitem"
          accessibilityLabel={ARCHIVE_COPY.menuItem}
          style={styles.menuItem}
          onPress={() => {
            setMenuOpen(false);
            setError('');
            setConfirmOpen(true);
          }}
        >
          <Ionicons name="archive-outline" size={20} color={colors.accent} />
          <AppText style={styles.menuItemText}>{ARCHIVE_COPY.menuItem}</AppText>
        </PressableScale>
      </Sheet>
      <Sheet
        open={confirmOpen}
        onClose={() => {
          if (!busy) setConfirmOpen(false);
        }}
        title={archiveConfirmTitle(leagueName)}
        description={archiveConfirmBody(leagueId)}
        size="sm"
        testID="archive-confirm"
        footer={
          <View style={styles.buttons}>
            <Button label={ARCHIVE_COPY.cancel} variant="secondary" disabled={busy} onPress={() => setConfirmOpen(false)} style={styles.buttonFlex} />
            <Button label={ARCHIVE_COPY.confirm} variant="primary" loading={busy} onPress={() => void confirm()} style={styles.buttonFlex} />
          </View>
        }
      >
        <View style={styles.who}>
          <LeagueCrest leagueId={leagueId} name={leagueName} size={40} />
          <AppText style={styles.provider}>{leagueProviderName(leagueId)}</AppText>
        </View>
        {[ARCHIVE_COPY.hiddenBullet, ARCHIVE_COPY.alertsBullet].map((line) => (
          <View key={line} style={styles.bullet}>
            <Icon name="check" size="md" color={colors.accent} />
            <AppText style={styles.bulletText}>{line}</AppText>
          </View>
        ))}
        {error ? (
          <AppText accessibilityRole="alert" style={styles.error}>
            {error}
          </AppText>
        ) : null}
      </Sheet>
    </>
  );
}

/** "Archived (N)": collapsed by default, one row per archived league with its crest and a Restore button. Hidden when N is 0. */
export function ArchivedLeaguesSection({
  leagues,
  busyLeagueId,
  onRestore,
  notice,
}: {
  leagues: ReadonlyArray<{ league_id: string; league_name: string | null }>;
  busyLeagueId?: string | null;
  onRestore: (leagueId: string) => void | Promise<void>;
  /** A restore that did not work; Restore stays on the row to try again. */
  notice?: string | null;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (!showArchivedSection(leagues.length)) return null;
  return (
    <CompactModule
      id="leagues.archived"
      title={archivedSectionTitle(leagues.length)}
      parts={leagues.map((league) => ({ key: league.league_id, text: league.league_name || league.league_id }))}
      icon="league" tone="muted" testID="archived-leagues">
      <View>
        {leagues.map((league, index) => (
          <View key={league.league_id} style={[styles.archivedRow, index > 0 && styles.archivedRowDivider]}>
            <LeagueCrest leagueId={league.league_id} name={league.league_name} size={40} />
            <View style={styles.archivedText}>
              <AppText style={styles.archivedName}>{league.league_name || league.league_id}</AppText>
              <AppText style={styles.archivedSub}>{leagueProviderName(league.league_id)}</AppText>
            </View>
            <Button
              label={ARCHIVE_COPY.restore}
              accessibilityLabel={restoreButtonLabel(league.league_name)}
              variant="secondary"
              size="sm"
              disabled={busyLeagueId === league.league_id}
              onPress={() => void onRestore(league.league_id)}
            />
          </View>
        ))}
        {notice ? <AppText accessibilityRole="alert" style={styles.footnote}>{notice}</AppText> : null}
        <AppText style={styles.footnote}>{archivedFootnote(leagues.map((league) => league.league_id))}</AppText>
      </View>
    </CompactModule>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    kebab: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radii.md },
    menuItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48 },
    menuItemText: { fontSize: FS.body, fontWeight: '600', color: colors.accent },
    who: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.md },
    provider: { fontSize: FS.bodySm, color: colors.textTertiary },
    bullet: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, marginBottom: spacing.sm },
    bulletText: { flex: 1, fontSize: FS.bodySm, color: colors.textSecondary },
    error: { fontSize: FS.bodySm, color: colors.textSecondary, marginTop: spacing.sm },
    buttons: { flexDirection: 'row', gap: spacing.md },
    buttonFlex: { flex: 1 },
    archivedRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 64, paddingVertical: spacing.md },
    archivedRowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    archivedText: { flex: 1, minWidth: 0 },
    archivedName: { fontSize: FS.bodyLg, fontWeight: '700', color: colors.textPrimary },
    archivedSub: { fontSize: FS.caption, color: colors.textTertiary },
    footnote: { fontSize: FS.bodySm, color: colors.textTertiary, marginTop: spacing.sm },
  });
}
