import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Icon from './Icon';

import AppText from './AppText';
import PlayerAvatar from './PlayerAvatar';
import { PlayerTap } from './PlayerOpenContext';
import { AVATAR_BASE_SIZE, PLAYER_ROW_MIN_HEIGHT, PLAYER_ROW_TIER } from '../lib/playerAnatomy';
import PressableScale from './PressableScale';
import PlayerMetaLine from './PlayerMetaLine';
import type { MetaPart } from '../lib/playerMetaFit';
import Tag from './Tag';
import { useThemeMode } from '../context/ThemeModeContext';
import { PRIMITIVE_TEST_IDS, type TagTone } from '../lib/uiPrimitives';
import { fontWeights, spacing, type ThemeColors, FS } from '../theme';

export interface PhotoRowPlayer {
  playerId: string | null | undefined;
  name: string;
  position?: string | null;
  team?: string | null;
  tier?: string | null;
}

/**
 * Photo + title + one or two lines of sub text + optional trailing value or tag (batch-1 primitive; twin of
 * web-next components/ui/PhotoRow.tsx, same props and test ids). The sub text is shown IN FULL: it wraps, it is never
 * clamped with numberOfLines, and the title (a player name such as "J. Surname") is never ellipsized.
 * `photo` uses the shared PlayerAvatar; `leading` takes any node (league crest, icon tile).
 */
export default function PhotoRow({
  title,
  sub,
  metaParts,
  subSecondary,
  photo,
  leading,
  trailingValue,
  trailingLabel,
  trailingNote,
  trailingMoney,
  trailingTag,
  trailingChip,
  tags,
  extraPhoto,
  onPress,
  last,
  testID = PRIMITIVE_TEST_IDS.photoRow,
}: {
  title: string;
  sub?: string | null;
  /** A player row's one meta line (position in its colour, team, ...): drawn instead of `sub` (module 3). */
  metaParts?: readonly MetaPart[];
  subSecondary?: string | null;
  photo?: PhotoRowPlayer;
  leading?: React.ReactNode;
  /** Right-aligned value, e.g. "+150" (tabular). */
  trailingValue?: string | null;
  trailingLabel?: string | null;
  /** A quiet muted line under the label ("21.4 last wk"). */
  trailingNote?: string | null;
  /** Money is the only thing drawn green. Anything else is a plain white tabular number. */
  trailingMoney?: boolean;
  trailingTag?: { label: string; tone?: TagTone };
  /** A ready-made chip in the trailing slot (the roster's injury chip); wins over trailingTag. */
  trailingChip?: React.ReactNode;
  /** Small tags above the title (event type, Unconfirmed). Two at most. */
  tags?: { label: string; tone?: TagTone }[];
  /** A second photo drawn overlapped on the first (a two-player story). */
  extraPhoto?: PhotoRowPlayer;
  onPress?: () => void;
  /** Suppresses the hairline under the row. */
  last?: boolean;
  testID?: string;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const Wrapper = onPress ? PressableScale : View;
  const row = (
    <Wrapper
      testID={testID}
      style={[styles.row, !last && styles.divider]}
      {...(onPress ? { onPress, accessibilityRole: 'button' as const, activeOpacity: 0.7 } : null)}
    >
      {photo ? (
        <View style={extraPhoto ? styles.faces : undefined}>
          <PlayerAvatar playerId={photo.playerId} name={photo.name} position={photo.position} team={photo.team} tier={photo.tier} size={AVATAR_BASE_SIZE[PLAYER_ROW_TIER]} />
          {extraPhoto ? (
            <View style={styles.overlap}>
              <PlayerAvatar playerId={extraPhoto.playerId} name={extraPhoto.name} position={extraPhoto.position} team={extraPhoto.team} tier={extraPhoto.tier} size={AVATAR_BASE_SIZE[PLAYER_ROW_TIER]} />
            </View>
          ) : null}
        </View>
      ) : (
        leading
      )}
      <View style={styles.text}>
        {tags && tags.length > 0 ? (
          <View style={styles.tags}>
            {tags.map((tag) => (
              <Tag key={tag.label} label={tag.label} tone={tag.tone} />
            ))}
          </View>
        ) : null}
        <AppText style={styles.title}>{title}</AppText>
        {metaParts && metaParts.length > 0 ? <PlayerMetaLine parts={metaParts} /> : sub ? <AppText style={styles.sub}>{sub}</AppText> : null}
        {subSecondary ? <AppText style={styles.sub}>{subSecondary}</AppText> : null}
      </View>
      {trailingValue ? (
        <View style={styles.trailing}>
          <AppText style={[styles.value, trailingMoney && styles.money]}>{trailingValue}</AppText>
          {trailingLabel ? <AppText style={styles.valueLabel}>{trailingLabel}</AppText> : null}
          {trailingNote ? <AppText style={styles.valueNote} testID="row-trailing-note">{trailingNote}</AppText> : null}
        </View>
      ) : trailingChip ? (
        <View style={styles.trailingTag}>{trailingChip}</View>
      ) : trailingTag ? (
        <Tag label={trailingTag.label} tone={trailingTag.tone} style={styles.trailingTag} />
      ) : onPress ? (
        <Icon name="chevron-right" size="sm" color={colors.textTertiary} />
      ) : null}
    </Wrapper>
  );
  // A row with a player photo and no action of its own opens that player (the row that links somewhere else keeps its link).
  if (!onPress && photo?.playerId) {
    return <PlayerTap player={{ id: photo.playerId, name: photo.name, position: photo.position, team: photo.team, tier: photo.tier }}>{row}</PlayerTap>;
  }
  return row;
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: PLAYER_ROW_MIN_HEIGHT, paddingVertical: spacing.sm },
    divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
    faces: { flexDirection: 'row', alignItems: 'center' },
    overlap: { marginLeft: -spacing.md },
    tags: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginBottom: 2 },
    text: { flex: 1, minWidth: 0, gap: 2 },
    title: { fontSize: FS.bodyLg, fontWeight: fontWeights.semibold, color: colors.textPrimary },
    sub: { fontSize: FS.label, lineHeight: 18, color: colors.textSecondary },
    trailing: { alignItems: 'flex-end', flexShrink: 0 },
    trailingTag: { alignSelf: 'center' },
    value: { fontSize: FS.titleSm, fontWeight: fontWeights.bold, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    money: { color: colors.success },
    valueNote: { fontSize: FS.caption, color: colors.textTertiary, fontVariant: ['tabular-nums'] },
    valueLabel: { fontSize: FS.caption, color: colors.textTertiary },
  });
}
