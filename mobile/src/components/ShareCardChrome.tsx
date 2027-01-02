import React, { forwardRef } from 'react';
import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import AppText from './AppText';
import QRCode from 'react-native-qrcode-svg';
import Svg, { Defs, Line, RadialGradient, Rect, Stop } from 'react-native-svg';

import { colors, radii, spacing, FS } from '../theme';
import { SHARE_DOMAIN, SHARE_QR_URL } from '../lib/shareLinks';

const CARD_WIDTH = 360;
const CARD_HEIGHT = 540;
const QR_SIZE = 52;
/** assets/share-lockup-white.png is web-next's public/share-card/lockup-white.png
 * (the real FantasyDesk mark + wordmark, white), 1102x160. */
const LOCKUP_HEIGHT = 20;
const LOCKUP_WIDTH = Math.round(LOCKUP_HEIGHT * (1102 / 160));

/**
 * Glass panel for exported share graphics: the same translucent raised
 * surface + hairline rim as web's `.glass-surface` share cards, drawn from
 * the fixed dark palette (never useThemeMode, and no live blur, so the
 * captured PNG is identical on every device and in light mode). Every share
 * card builds its panels from this instead of restyling its own.
 */
export function ShareGlass({ style, children }: { style?: StyleProp<ViewStyle>; children?: React.ReactNode }) {
  return <View style={[styles.glass, style]}>{children}</View>;
}

/** 1-3 segment confidence meter, fixed palette (see ConfidenceMeter for the
 * in-app, themed twin). Level 1 = low, 2 = medium, 3 = high. */
export function ShareConfidenceBars({ level, label }: { level: number; label: string }) {
  const color = level >= 3 ? colors.successText : level === 2 ? colors.premium : '#F59E0B';
  return (
    <View style={styles.meter}>
      <View style={styles.meterBars}>
        {[1, 2, 3].map((n) => (
          <View
            key={n}
            style={[styles.meterBar, { height: 5 + n * 3, backgroundColor: n <= level ? color : colors.borderStrong }]}
          />
        ))}
      </View>
      <AppText style={styles.meterLabel}>{label}</AppText>
    </View>
  );
}

/** Teal glow top left, soft violet glow top right, violet for the second glow. Static, drawn once. */
const GLOW_TEAL = '#22D3EE';
const GLOW_VIOLET = '#8B5CF6';
/** Thin diagonal light streaks as fractions of the card width, with their opacity. */
const STREAKS: readonly { x: number; a: number }[] = [
  { x: 0.16, a: 0.05 },
  { x: 0.4, a: 0.08 },
  { x: 0.64, a: 0.04 },
  { x: 0.86, a: 0.07 },
  { x: 1.1, a: 0.05 },
];

/** The stadium look behind every share card: dark base, the two glows and the streaks. Same look as web's ShareBackdrop. */
function ShareBackdrop({ width, height }: { width: number; height: number }) {
  const run = height * 0.45;
  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <RadialGradient id="glowTeal" cx={0} cy={0} r={width * 1.05} gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor={GLOW_TEAL} stopOpacity={0.3} />
          <Stop offset="1" stopColor={GLOW_TEAL} stopOpacity={0} />
        </RadialGradient>
        <RadialGradient id="glowViolet" cx={width} cy={0} r={width * 0.95} gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor={GLOW_VIOLET} stopOpacity={0.24} />
          <Stop offset="1" stopColor={GLOW_VIOLET} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect x={0} y={0} width={width} height={height} fill="url(#glowTeal)" />
      <Rect x={0} y={0} width={width} height={height} fill="url(#glowViolet)" />
      {STREAKS.map((streak) => (
        <Line key={streak.x} x1={width * streak.x} y1={0} x2={width * streak.x - run} y2={height} stroke="#FFFFFF" strokeOpacity={streak.a} strokeWidth={1} />
      ))}
    </Svg>
  );
}

/**
 * Shared chrome for every branded share-card PNG: the FantasyDesk lockup
 * header (with a small plain `kind` label beside it, e.g. "Trade idea", and an
 * optional per-card right-side slot (a TierBadge, a league name, etc.)) over the
 * stadium backdrop, and the footer ("FantasyDesk" bold, "fantasydesk.app" muted, the QR at the right). Every share surface (player, compare, trade,
 * portfolio, recap) renders this exact header/footer so they read as one
 * family — same "shared primitive, card supplies the content" convention the
 * rest of the app uses for list rows (see UI_HIERARCHY_DIRECTIVE.md §9-10),
 * and the same layout as web-next's lib/shareCard frame.
 *
 * Always uses the fixed dark `colors` palette (never useThemeMode) and a
 * fixed CARD_WIDTH x `height` logical size, same as every exported share
 * graphic — the captured PNG must look identical regardless of the viewer's
 * light/dark setting or device. `children` is the card-specific content; the
 * QR row's `marginTop: 'auto'` pins it to the bottom of the fixed-height
 * card regardless of how tall the content is.
 */
const ShareCardChrome = forwardRef<
  View,
  {
    kind?: string;
    headerRight?: React.ReactNode;
    height?: number;
    children: React.ReactNode;
  }
>(({ kind, headerRight, height = CARD_HEIGHT, children }, ref) => {
  return (
    <View ref={ref} collapsable={false} style={[styles.card, { height }]}>
      <ShareBackdrop width={CARD_WIDTH} height={height} />
      <View style={styles.headerRow}>
        <View style={styles.brandRow}>
          <Image
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            source={require('../../assets/share-lockup-white.png')}
            style={styles.lockup}
            resizeMode="contain"
            accessibilityLabel="FantasyDesk"
          />
          {kind ? <AppText style={styles.kind}>{kind}</AppText> : null}
        </View>
        {headerRight}
      </View>

      {children}

      <View style={styles.qrRow}>
        <View style={styles.qrTextGroup}>
          <AppText style={styles.qrBrand}>FantasyDesk</AppText>
          <AppText style={styles.qrDomain}>{SHARE_DOMAIN}</AppText>
        </View>
        <View style={styles.qrWrap}>
          <QRCode value={SHARE_QR_URL} size={QR_SIZE} color={colors.background} backgroundColor="#fff" ecl="M" />
        </View>
      </View>
    </View>
  );
});
ShareCardChrome.displayName = 'ShareCardChrome';

export default ShareCardChrome;
export { CARD_WIDTH, CARD_HEIGHT };

const styles = StyleSheet.create({
  card: {
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    backgroundColor: colors.background,
    borderRadius: radii.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    overflow: 'hidden',
  },
  glass: {
    backgroundColor: 'rgba(38,44,52,0.78)',
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    borderTopColor: 'rgba(255,255,255,0.22)',
  },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  lockup: { width: LOCKUP_WIDTH, height: LOCKUP_HEIGHT },
  kind: { fontSize: FS.caption, fontWeight: '600', color: colors.textSecondary },
  qrRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 'auto',
    paddingTop: spacing.sm,
    gap: spacing.md,
  },
  qrTextGroup: { flex: 1 },
  qrBrand: { fontSize: FS.bodyLg, fontWeight: '800', color: colors.textPrimary },
  qrDomain: { fontSize: FS.caption, fontWeight: '500', color: colors.textSecondary, marginTop: 2 },
  qrWrap: { padding: spacing.xs, backgroundColor: '#fff', borderRadius: radii.sm },
  meter: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radii.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  meterBars: { flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  meterBar: { width: 4, borderRadius: 1 },
  meterLabel: { fontSize: FS.caption, fontWeight: '700', color: colors.textSecondary },
});
