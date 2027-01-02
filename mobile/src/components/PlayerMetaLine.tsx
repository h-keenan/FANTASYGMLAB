import React, { useMemo, useState, type ReactNode } from 'react';
import { PixelRatio, StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Money from './Money';
import { useThemeMode } from '../context/ThemeModeContext';
import { positionColor } from '../theme';
import type { FactTone } from '../lib/playerAnatomy';
import { fitMetaParts, type MetaPart } from '../lib/playerMetaFit';
import type { ThemeColors } from '../theme';

import { FS } from '../theme';
function toneColor(tone: string | undefined, colors: ThemeColors): string | undefined {
  switch (tone as FactTone | undefined) {
    case 'success': return colors.success;
    case 'danger': return colors.danger;
    case 'warning': return colors.warning;
    case 'accent': return colors.accent;
    case 'muted': return colors.textTertiary;
    default: return undefined;
  }
}

/**
 * THE sub-line under a player name (module 3: 13px secondary text, the position first in its colour and bold), native twin of web-next/src/components/ui/PlayerMetaLine.tsx: parts leave by the ladder in
 * lib/playerMetaFit.ts (Age, then team, then a bye that is not soon) when the width is short, the projection / status never
 * leave, and what is left wraps instead of being cut (no numberOfLines / ellipsis). `trailing` (the grade tile) is beside it.
 */
export default function PlayerMetaLine({ parts, trailing, testID = 'row-meta' }: { parts: readonly MetaPart[]; trailing?: ReactNode; testID?: string }) {
  const { colors, isDark } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [width, setWidth] = useState<number | null>(null);
  // Each part's top edge once laid out: a joint whose next part wrapped to a new line is hidden, so no " ·" hangs at a line end.
  const [tops, setTops] = useState<Record<string, number>>({});
  const fontPx = FS.label * Math.min(PixelRatio.getFontScale(), 1.6);
  const shown = fitMetaParts(parts, width, fontPx);
  // Widest part that never leaves (about 0.62em a character): below this the grade drops under it instead of covering it.
  const minParts = Math.ceil(Math.max(0, ...shown.map((p) => p.text.length)) * fontPx * 0.62);
  return (
    <View style={styles.row} testID={testID}>
      <View style={[styles.parts, { minWidth: minParts }]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {shown.map((part, i) => (
          <AppText key={part.key} onLayout={(e) => { const y = Math.round(e.nativeEvent.layout.y); setTops((prev) => (prev[part.key] === y ? prev : { ...prev, [part.key]: y })); }} style={[styles.meta, part.key.startsWith('detail') ? { flexShrink: 1 } : null, part.key === 'pos' ? { color: positionColor(part.position, isDark, colors.textSecondary), fontWeight: '700' } : null, part.key === 'slot' ? { color: colors.textSecondary, fontWeight: '700' } : null, part.tone ? { color: toneColor(part.tone, colors) } : null, part.tone === 'warning' || part.key === 'proj' ? { fontWeight: '700' } : null]}>
            <Money>{part.text}</Money>
            {i < shown.length - 1 ? <AppText style={[styles.meta, (tops[shown[i + 1].key] ?? 0) > (tops[part.key] ?? 0) ? styles.jointHidden : null]}>{' · '}</AppText> : null}
          </AppText>
        ))}
      </View>
      {trailing}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', columnGap: 6 },
    parts: { flexGrow: 1, flexShrink: 1, flexBasis: 0, flexDirection: 'row', flexWrap: 'wrap' },
    meta: { fontSize: FS.label, color: colors.textSecondary, flexShrink: 0 },
    jointHidden: { color: 'transparent' },
  });
}
