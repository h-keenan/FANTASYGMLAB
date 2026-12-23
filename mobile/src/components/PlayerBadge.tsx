import React, { useState, useSyncExternalStore, type ReactNode } from 'react';
import { Icon } from './Icon';
import { Pressable, StyleSheet, View } from 'react-native';

import PositionBadge from './PositionBadge';

import AppText from './AppText';
import { Sheet } from './Sheet';
import { withAlpha } from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { BADGES, badgeKeyAnchor, badgeKeyEntries, badgeKeyFocus, badgeKeyTapLabel, badgeTitle, badgesAriaLabel, resolveBadges, type BadgeInput, type BadgeKeyId, type BadgeKind, type BadgeTone } from '../lib/playerBadges';
import { symbolKeyStore } from '../lib/symbolKeyStore';
import { spacing, type ThemeColors, FS } from '../theme';

function toneColor(tone: BadgeTone, colors: ThemeColors): string {
  switch (tone) {
    case 'success': return colors.success;
    case 'danger': return colors.danger;
    case 'warning': return colors.warning;
    case 'accent': return colors.accent;
    case 'action': return colors.accent;
    default: return colors.textTertiary;
  }
}

/**
 * ONE glyph badge (twin of web-next components/ui/PlayerBadge.tsx; docs/ui-patterns.md, "PlayerBadge"): a 20pt tinted
 * circle/capsule with a letter or symbol. The full word is the accessibility label (VoiceOver / TalkBack) and the legend
 * sheet; `showDetail` (quick view headers) adds the detail text ("Out 2 wks").
 */
export function PlayerBadge({ kind, detail, showDetail = false, keyable = true }: { kind: BadgeKind; detail?: string | null; showDetail?: boolean; keyable?: boolean }) {
  const { colors } = useThemeMode();
  const spec = BADGES[kind];
  const color = toneColor(spec.tone, colors);
  const title = badgeTitle({ kind, detail });
  const glyph = (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={title}
      testID="player-badge"
      style={[styles.badge, { backgroundColor: withAlpha(color, 0.15), borderColor: withAlpha(color, 0.45) }, showDetail && detail ? styles.withDetail : null]}
    >
      <AppText style={[styles.glyph, { color }]} importantForAccessibility="no">{spec.glyph}</AppText>
      {showDetail && detail ? <AppText style={[styles.detail, { color }]} importantForAccessibility="no">{detail}</AppText> : null}
    </View>
  );
  return keyable ? <SymbolKeyTap id={kind} label={BADGES[kind].label}>{glyph}</SymbolKeyTap> : glyph;
}

/**
 * Tap-to-key (twin of web's SymbolKeyTap): wraps ANY chip or letter badge so a tap opens the symbol key (SymbolKeyHost)
 * scrolled to `id` with that entry highlighted. The inner Pressable takes the touch, so a chip inside a tappable row never also fires the
 * row's action. VoiceOver / TalkBack read "<Symbol>. What this symbol means" as a button.
 */
export function SymbolKeyTap({ id, label, children }: { id: BadgeKeyId; label: string; children: ReactNode }) {
  return (
    <Pressable
      onPress={() => symbolKeyStore.open(id)}
      accessibilityRole="button"
      accessibilityLabel={badgeKeyTapLabel(label)}
      hitSlop={{ top: 12, bottom: 12, left: 6, right: 6 }}
      testID="symbol-key-tap"
    >
      {children}
    </Pressable>
  );
}

/** Mounted ONCE at the app root (PlayerQuickViewProvider): the one symbol-key sheet every SymbolKeyTap opens, never nested in another Modal. */
export function SymbolKeyHost() {
  const focus = useSyncExternalStore(symbolKeyStore.subscribe, symbolKeyStore.get, symbolKeyStore.get);
  // Keep the last focus while the sheet slides away.
  const [last, setLast] = useState<BadgeKeyId | null>(null);
  if (focus && focus !== last) setLast(focus);
  if (!focus && !last) return null;
  return <BadgeLegendSheet open={focus != null} onClose={symbolKeyStore.close} focus={focus ?? last} />;
}

/** A row's badge strip: severity order, context-suppressed kinds hidden, at most `max` glyphs and "+n". Each glyph is its own tap-to-key target. */
export function PlayerBadges({
  badges,
  suppress,
  max,
  showDetail = false,
}: {
  badges: ReadonlyArray<BadgeInput | null | undefined | false>;
  suppress?: ReadonlyArray<BadgeKind>;
  max?: number;
  showDetail?: boolean;
}) {
  const { colors } = useThemeMode();
  const r = resolveBadges(badges, { suppress, max });
  if (r.shown.length === 0) return null;
  const strip = (
    <>
      {r.shown.map((b) => (
        <PlayerBadge key={b.kind} kind={b.kind} detail={b.detail} showDetail={showDetail} />
      ))}
      {r.overflow > 0 ? <AppText style={[styles.more, { color: colors.textTertiary }]} importantForAccessibility="no">+{r.overflow}</AppText> : null}
    </>
  );
  return (
    <View style={styles.strip} testID="player-badges">
      {strip}
    </View>
  );
}

/** The legend sheet: every symbol (or just `kinds`), its glyph and what it means. `focus` scrolls to that entry and highlights it. */
export function BadgeLegendSheet({ open, onClose, kinds, focus }: { open: boolean; onClose: () => void; kinds?: ReadonlyArray<BadgeKind>; focus?: BadgeKeyId | null }) {
  const { colors } = useThemeMode();
  const entries = badgeKeyEntries(kinds, kinds ? focus === 'position' : true);
  const target = badgeKeyFocus(focus, entries);
  // Where the highlighted row sits in the list, measured on layout; the sheet scrolls there (with a little context above it).
  const [targetY, setTargetY] = useState<number | null>(null);
  return (
    <Sheet open={open} onClose={onClose} title="What the symbols mean" scrollToY={targetY}>
      <View testID="badge-legend">
        {entries.map((entry) => {
          const on = entry.id === target;
          return (
            <View
              key={entry.id}
              nativeID={badgeKeyAnchor(entry.id)}
              onLayout={on ? (e) => setTargetY(Math.max(0, e.nativeEvent.layout.y - 48)) : undefined}
              accessibilityState={on ? { selected: true } : undefined}
              testID={on ? 'badge-key-highlight' : undefined}
              style={[styles.legendRow, { borderBottomColor: colors.border }, on && { backgroundColor: withAlpha(colors.accent, 0.14) }]}
            >
              {entry.badge ? <PlayerBadge kind={entry.badge} keyable={false} /> : <PositionBadge position={entry.glyph} />}
              <View style={{ flex: 1, minWidth: 0 }}>
                <AppText style={{ fontSize: FS.bodySm, fontWeight: '800', color: colors.textPrimary }}>{entry.label}</AppText>
                <AppText style={{ fontSize: FS.caption, color: colors.textTertiary }}>{entry.legend}</AppText>
              </View>
            </View>
          );
        })}
      </View>
    </Sheet>
  );
}

/** A small "Key" button for a list header: opens the legend sheet. */
export function BadgeLegendButton({ kinds }: { kinds?: ReadonlyArray<BadgeKind> }) {
  const { colors } = useThemeMode();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel="What the symbols mean" style={styles.keyButton}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Icon name="info" size="sm" color={colors.textTertiary} />
          <AppText style={{ fontSize: FS.caption, fontWeight: '800', color: colors.textTertiary }}>Key</AppText>
        </View>
      </Pressable>
      <BadgeLegendSheet open={open} onClose={() => setOpen(false)} kinds={kinds} />
    </>
  );
}

const styles = StyleSheet.create({
  badge: { minWidth: 20, height: 20, paddingHorizontal: 5, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth * 2, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 4 },
  withDetail: { paddingLeft: 6, paddingRight: 8 },
  glyph: { fontSize: FS.caption, fontWeight: '800', lineHeight: 14 },
  detail: { fontSize: FS.caption, fontWeight: '700', lineHeight: 14 },
  more: { fontSize: FS.caption, fontWeight: '700' },
  strip: { flexDirection: 'row', alignItems: 'center', columnGap: spacing.xs, alignSelf: 'flex-start' },
  legendRow: { flexDirection: 'row', alignItems: 'center', columnGap: spacing.md, paddingVertical: spacing.sm, paddingHorizontal: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  keyButton: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
});
