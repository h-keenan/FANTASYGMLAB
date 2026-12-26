import React, { forwardRef } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import ShareCardChrome, { ShareGlass } from './ShareCardChrome';
import { BB_RECAP_COPY, type BbRecap } from '../lib/basketballRecap';
import { abbreviatePlayerName } from '../lib/formatPlayerName';
import { colors, FS, positionColor, radii, spacing } from '../theme';

export const BB_RECAP_CARD_HEIGHT = 640;
/** Rows drawn on the card; the rest are summed into "and N more". */
export const BB_RECAP_CARD_ROWS = 5;

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('');
}

/** Basketball week recap share card; the same BbRecap feeds web's Satori card. Initials only, never a real photo. */
const BasketballRecapShareCard = forwardRef<View, { recap: BbRecap }>(({ recap }, ref) => {
  const shown = recap.rows.slice(0, BB_RECAP_CARD_ROWS);
  const more = recap.rows.length - shown.length;
  return (
    <ShareCardChrome ref={ref} kind={BB_RECAP_COPY.shareKind} height={BB_RECAP_CARD_HEIGHT}>
      <ShareGlass style={styles.hero}>
        <AppText style={styles.label}>{recap.weekLabel || BB_RECAP_COPY.yourWeek}</AppText>
        <View style={styles.totalRow}>
          <AppText style={styles.total}>{recap.total}</AppText>
          <AppText style={styles.count}>{recap.countLabel}</AppText>
        </View>
        <AppText style={styles.average}>{recap.average}</AppText>
      </ShareGlass>
      <View style={styles.rows}>
        {shown.map((row) => {
          const ring = positionColor(row.pos);
          return (
            <ShareGlass key={row.playerId} style={[styles.row, row.best && { borderColor: colors.premium }]}>
              <View style={[styles.avatar, { borderColor: ring, backgroundColor: `${ring}29` }]}>
                <AppText style={[styles.avatarText, { color: ring }]}>{initials(row.name)}</AppText>
              </View>
              <View style={styles.flex}>
                <AppText style={styles.name} numberOfLines={1}>{abbreviatePlayerName(row.name)}</AppText>
                <AppText style={styles.meta} numberOfLines={1}>{[row.pos, row.game].filter(Boolean).join(' · ')}</AppText>
              </View>
              {row.best || row.repicked ? (
                <View style={[styles.tag, { borderColor: row.best ? colors.premium : colors.borderStrong }]}>
                  <AppText style={[styles.tagText, { color: row.best ? colors.premium : colors.textSecondary }]}>{row.best ? BB_RECAP_COPY.bestPick : BB_RECAP_COPY.repicked}</AppText>
                </View>
              ) : null}
              <AppText style={styles.points}>{row.pointsText}</AppText>
            </ShareGlass>
          );
        })}
        {more > 0 ? <AppText style={styles.meta}>{`and ${more} more`}</AppText> : null}
      </View>
      {recap.lesson ? (
        <ShareGlass style={styles.lesson}>
          <AppText style={styles.lessonTitle}>{BB_RECAP_COPY.lessonTitle}</AppText>
          <AppText style={styles.lessonBody}>{recap.lesson}</AppText>
        </ShareGlass>
      ) : null}
    </ShareCardChrome>
  );
});
BasketballRecapShareCard.displayName = 'BasketballRecapShareCard';

export default BasketballRecapShareCard;

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  hero: { padding: spacing.md, gap: spacing.xs, borderColor: `${colors.accent}80` },
  label: { fontSize: FS.caption, fontWeight: '700', color: colors.textSecondary },
  totalRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  total: { fontSize: FS.display, fontWeight: '900', color: colors.textPrimary },
  count: { fontSize: FS.label, fontWeight: '700', color: colors.textSecondary, paddingBottom: spacing.xs },
  average: { fontSize: FS.bodySm, color: colors.textSecondary },
  rows: { gap: spacing.xs, marginTop: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm },
  avatar: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: FS.caption, fontWeight: '800' },
  name: { fontSize: FS.body, fontWeight: '800', color: colors.textPrimary },
  meta: { fontSize: FS.caption, color: colors.textSecondary },
  tag: { borderWidth: 1, borderRadius: radii.pill, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  tagText: { fontSize: FS.caption, fontWeight: '800' },
  points: { fontSize: FS.titleSm, fontWeight: '900', color: colors.textPrimary },
  lesson: { padding: spacing.md, gap: spacing.xs, marginTop: spacing.sm },
  lessonTitle: { fontSize: FS.caption, fontWeight: '800', color: colors.accent, letterSpacing: 1.5 },
  lessonBody: { fontSize: FS.bodySm, color: colors.textPrimary },
});
