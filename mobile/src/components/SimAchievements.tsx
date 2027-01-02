import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import AccentCard from './AccentCard';
import AppText from './AppText';
import Svg, { Path } from 'react-native-svg';
import { SimFold, SimPlayerNameTap, createSimStyles } from './SimGameParts';
import ToneBadge from './ToneBadge';
import TrophyIcon from './TrophyIcon';
import { useThemeMode } from '../context/ThemeModeContext';
import {
  simAchievementColor,
  simAchievementDate,
  simAchievementGroups,
  simAchievementLine,
  simAchievementProgressPct,
  simAchievementRarityLabel,
  simAchievementsParts,
  type SimAchievement,
  type SimAchievementsPayload,
  type SimTrophyRow,
} from '../lib/simAchievements';
import { Collapse } from './Presence';
import { BADGE_GRID, badgeLook, badgeStrokeWidth, badgeSymbol, badgeSymbolPx, badgeTagToken } from '../lib/simBadge';
import { ProgressFill } from './Motion';

import { FS, spacing } from '../theme';
/** The lib names web CSS tokens; the app resolves the same semantic tokens from its theme. */
export function useAchievementColor() {
  const { colors } = useThemeMode();
  return (a: Pick<SimAchievement, 'rarity' | 'tone' | 'unlocked'>): string => {
    const token = simAchievementColor(a);
    if (token.includes('premium')) return colors.premium;
    if (token.includes('danger')) return colors.danger;
    if (token.includes('warning')) return colors.warning;
    if (token.includes('success')) return colors.success;
    if (token.includes('accent')) return colors.accent;
    return colors.textTertiary;
  };
}

/**
 * The round badge: one symbol per achievement key (lib/simBadge.ts), filled by rarity (epic gold, rare teal, common and every bad badge
 * neutral, never red or green); locked is the same symbol in a muted outline. Decorative; the row carries the name and the rarity word.
 */
export function SimAchievementBadge({ a, size = 36 }: { a: Pick<SimAchievement, 'rarity' | 'tone' | 'unlocked'> & Partial<Pick<SimAchievement, 'key' | 'detail' | 'tier' | 'progress'>>; size?: number }) {
  const { colors } = useThemeMode();
  const look = badgeLook(a);
  const sym = badgeSymbol(a);
  const locked = look.tone === 'locked';
  const ink = look.ink ?? (locked ? colors.textTertiary : colors.textSecondary);
  const inner = badgeSymbolPx(size);
  const stroke = badgeStrokeWidth(inner);
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      testID="achievement-badge"
      style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: look.fill ?? (locked ? 'transparent' : colors.textTertiary + '2E'), borderWidth: locked ? 2 : 0, borderColor: colors.textTertiary }}
    >
      {sym.kind === 'number' ? (
        <AppText style={{ color: ink, fontSize: Math.max(12, Math.round(size * (sym.text.length > 1 ? 0.4 : 0.46))), fontWeight: '800' }} testID="streak-number">{sym.text}</AppText>
      ) : (
        <Svg width={inner} height={inner} viewBox={`0 0 ${BADGE_GRID} ${BADGE_GRID}`} testID="badge-symbol">
          {sym.paths.map((p, i) => (
            <Path key={i} d={p.d} fill={p.mode === 'fill' || p.mode === 'both' ? ink : 'none'} stroke={p.mode === 'fill' ? 'none' : ink} strokeWidth={p.w ? p.w * (stroke / 1.9) : stroke} strokeLinecap="round" strokeLinejoin="round" />
          ))}
        </Svg>
      )}
    </View>
  );
}

function Row({ a }: { a: SimAchievement }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  const color = { premium: colors.premium, accent: colors.accent, 'text-secondary': colors.textSecondary, 'text-muted': colors.textTertiary }[badgeTagToken(a)];
  const pct = simAchievementProgressPct(a.progress);
  return (
    <View>
      <Pressable
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${a.name}, ${simAchievementRarityLabel(a.rarity)}, ${a.unlocked ? simAchievementDate(a) || 'unlocked' : a.progress?.text ?? 'locked'}`}
        testID="achievement-row"
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingVertical: 6 }}
      >
        <SimAchievementBadge a={a} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <AppText style={[common.bodyStrong, { color: a.unlocked ? colors.textPrimary : colors.textSecondary }]}>{a.name}</AppText>
          <AppText numberOfLines={1} style={common.muted}>{a.unlocked ? simAchievementDate(a) : a.progress ? a.progress.text : 'Locked'}</AppText>
        </View>
        <ToneBadge label={simAchievementRarityLabel(a.rarity)} color={color} size="xs" />
      </Pressable>
      {!a.unlocked && a.progress ? (
        <View style={{ marginLeft: 48, height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: colors.border }} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: pct }}>
          <ProgressFill percent={pct} color={color} style={{ opacity: 0.8 }} />
        </View>
      ) : null}
      <Collapse open={open}>
        <AppText style={[common.muted, { marginLeft: 48, marginBottom: spacing.sm, color: colors.textSecondary }]} testID="achievement-detail">
          {simAchievementLine(a)}
          {a.unlocked && a.player ? <>{' ('}<SimPlayerNameTap player={a.player}>{a.player.name}</SimPlayerNameTap>{')'}</> : null}
        </AppText>
      </Collapse>
    </View>
  );
}

/**
 * The Achievements CompactModule (Home, the offseason review and the final Season in Review). Twin of web's SimAchievementsModule:
 * renders only what the server's `achievements` payload says.
 */
export function SimAchievementsModule({ payload, seasonNo, id = 'home.achievements', openOnPhone = false }: { payload: SimAchievementsPayload | null | undefined; seasonNo?: number | null; id?: string; openOnPhone?: boolean }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  if (!payload || !Array.isArray(payload.items)) return null;
  const groups = simAchievementGroups(payload, seasonNo);
  return (
    <SimFold id={id} glyph="trophy" tone="warning" title="Achievements" parts={simAchievementsParts(payload)} openOnPhone={openOnPhone} testID="sim-achievements">
      {groups.length === 0 ? (
        <AppText style={common.muted}>Nothing earned yet. Win a few, stack a streak, chase a title.</AppText>
      ) : (
        <View style={{ gap: 12 }}>
          {groups.map((g) => (
            <View key={`${g.key}-${g.title}`} accessibilityLabel={g.title}>
              <AppText style={[common.muted, { fontWeight: '800' }]}>{g.title}</AppText>
              {g.items.map((a) => <Row key={a.id} a={a} />)}
            </View>
          ))}
        </View>
      )}
    </SimFold>
  );
}

/** A team's champion trophies, newest first (team history). Gold: a title is the premium meaning here. */
export function SimTrophyRow({ rows }: { rows: SimTrophyRow[] }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  if (rows.length === 0) return null;
  return (
    <View style={[common.wrapRow, { gap: 8 }]} accessibilityLabel="Championship trophies" testID="sim-trophy-row">
      {rows.map((r) => (
        <AccentCard key={r.label} accent={colors.premium} compact>
          <View style={[common.row, { gap: 8 }]}>
            <TrophyIcon size={28} color={colors.premium} />
            <View>
              <AppText style={common.bodyStrong}>{r.label}</AppText>
              <AppText style={common.muted}>{r.record}</AppText>
            </View>
          </View>
        </AccentCard>
      ))}
    </View>
  );
}

/** Compact badge chips (your team page, a player's History tab). */
export function SimBadgeChips({ items, label = 'Achievements' }: { items: SimAchievement[]; label?: string }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  if (items.length === 0) return null;
  return (
    <View style={[common.wrapRow, { gap: 8 }]} accessibilityLabel={label} testID="sim-badge-chips">
      {items.map((a) => (
        <View key={a.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: 10 }}>
          <SimAchievementBadge a={a} size={28} />
          <AppText style={[common.bodyStrong, { fontSize: FS.caption }]}>
            {a.name} <AppText style={common.muted}>{a.season_label}</AppText>
          </AppText>
        </View>
      ))}
    </View>
  );
}
