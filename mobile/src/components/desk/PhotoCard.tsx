import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';

import CardFrost from '../CardFrost';
import { withAlpha } from '../ToneBadge';
import AppText from '../AppText';
import PressableScale from '../PressableScale';
import { usePanel } from './DeskParts';
import { avatarChain, isRealHeadshotId } from '../../lib/avatarFallback';
import { teamBlockColor } from '../../lib/teamBlockColors';
import { FS, fontWeights, radii, spacing } from '../../theme';

export interface PhotoCardPlayer {
  id?: string | null;
  name?: string | null;
  team?: string | null;
  position?: string | null;
}

/**
 * The approved photo card (founders' picture, 2026-12-28): words on the left, the player's cut-out photo standing on his team's colour
 * on the right. Used by Today's Moves, the Moves page and Play. `gauges` is an optional row of the shared gauges (OvrGauge, tier gems...)
 * between the words and the one-line reason; the caller hides any gauge whose number the server did not send. The team colour is one flat block behind the photo, right of the words (never under them, never a gradient), so text keeps its contrast.
 * No photo: the team logo; no player at all: the card is words on the panel (never a made-up face).
 */
export default function PhotoCard({
  title,
  sub,
  detail,
  player,
  leading,
  trailing,
  trailingMuted,
  gauges,
  tall,
  done,
  onOpen,
  accessibilityLabel,
  accessibilityHint,
  style,
  testID,
}: {
  title: string;
  /** Accent-coloured line over the title's detail (what kind of move, which league). */
  sub?: string | null;
  detail?: string | null;
  player?: PhotoCardPlayer | null;
  leading?: React.ReactNode;
  /** A big number (points). */
  trailing?: string | null;
  /** The trailing text is a time ("5:25 AM"), not points: quiet colour and size, so a game not yet played never looks like a score. */
  trailingMuted?: boolean;
  /** Optional gauge row (shared OvrGauge / TierGems / Delta), drawn under the sub line. */
  gauges?: React.ReactNode;
  tall?: boolean;
  done?: boolean;
  /** Omit for a card that only shows something: it is then not a button (a tap that did nothing would look broken). */
  onOpen?: () => void;
  accessibilityLabel: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const { panel, colors, isDark } = usePanel();
  const [failed, setFailed] = React.useState<string | null>(null);
  const source = player ? avatarChain({ playerId: player.id, name: player.name, team: player.team, position: player.position }).find((s) => s.kind !== 'monogram' && s.key !== failed) : undefined;
  const logo = !source && player?.team ? avatarChain({ playerId: player.team, team: player.team, position: 'DEF' }).find((s) => s.kind === 'teamLogo') : undefined;
  const art = (source ?? logo) as { url: string; key: string; kind: string } | undefined;
  const cutout = art?.kind === 'headshot' && isRealHeadshotId(player?.id);
  const block = teamBlockColor(player?.team);
  const artWidth = tall ? 156 : 128;
  // The cut-out's own margins are empty, but the words stop where the photo starts. One static gradient per card blends the team colour in from the left.
  const textClear = artWidth + spacing.xs;
  return (
    <View style={[panel, styles.card, { minHeight: tall ? 132 : 108 }, style]}>
      <CardFrost radius={radii.lg} />
      {block ? (
        <LinearGradient pointerEvents="none" colors={[withAlpha(block, 0), withAlpha(block, 0.85), block]} locations={[0, 0.6, 1]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={[styles.wash, { width: artWidth + 12 }]} />
      ) : null}
      {art ? (
        <Image
          source={{ uri: art.url }}
          style={cutout ? [styles.cutout, { width: artWidth, height: tall ? 124 : 104 }] : [styles.logo, { width: tall ? 72 : 48, height: tall ? 72 : 48, marginTop: tall ? -36 : -24 }]}
          contentFit="contain"
          contentPosition="bottom"
          cachePolicy="disk"
          transition={120}
          accessible={false}
          onError={() => setFailed(art.key)}
        />
      ) : null}
      {leading}
      <Body onOpen={onOpen} accessibilityLabel={accessibilityLabel} accessibilityHint={accessibilityHint} style={[styles.body, !leading && { paddingLeft: spacing.lg }, { paddingRight: art ? textClear : spacing.lg }]} testID={testID}>
        <View style={styles.words}>
          <AppText style={[tall ? styles.titleTall : styles.title, { color: done ? colors.textSecondary : colors.textPrimary }, done && { textDecorationLine: 'line-through' }]} maxFontSizeMultiplier={1.3}>
            {title}
          </AppText>
          {sub ? <AppText style={[styles.sub, { color: colors.accent }]} maxFontSizeMultiplier={1.3}>{sub}</AppText> : null}
          {gauges ? <View style={styles.gauges}>{gauges}</View> : null}
          {detail ? <AppText style={[styles.detail, { color: colors.textSecondary }]} maxFontSizeMultiplier={1.3}>{detail}</AppText> : null}
        </View>
        {trailing ? <AppText style={[styles.trailing, trailingMuted ? styles.trailingTime : null, { color: trailingMuted ? colors.textSecondary : isDark ? colors.successBright : colors.success }]} maxFontSizeMultiplier={1.2}>{trailing}</AppText> : null}
      </Body>
    </View>
  );
}

/** The card's text area: a button when it opens something, a plain read-only view when it does not. */
function Body({ onOpen, accessibilityLabel, accessibilityHint, style, testID, children }: { onOpen?: () => void; accessibilityLabel: string; accessibilityHint?: string; style: StyleProp<ViewStyle>; testID?: string; children: React.ReactNode }) {
  if (!onOpen) return <View accessible accessibilityLabel={accessibilityLabel} style={style} testID={testID}>{children}</View>;
  return <PressableScale onPress={onOpen} accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityHint={accessibilityHint} style={style} testID={testID}>{children}</PressableScale>;
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'stretch', overflow: 'hidden', borderRadius: radii.lg },
  wash: { position: 'absolute', top: 0, bottom: 0, right: 0 },
  cutout: { position: 'absolute', right: 0, bottom: 0 },
  logo: { position: 'absolute', right: spacing.lg, top: '50%' },
  body: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md },
  gauges: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.md, paddingVertical: spacing.xs },
  words: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: FS.bodyLg, lineHeight: 22, fontWeight: fontWeights.bold },
  titleTall: { fontSize: FS.title, lineHeight: 26, fontWeight: fontWeights.bold },
  sub: { fontSize: FS.bodySm, lineHeight: 19, fontWeight: fontWeights.semibold },
  detail: { fontSize: FS.bodySm, lineHeight: 19 },
  trailing: { fontSize: FS.title, lineHeight: 26, fontWeight: fontWeights.bold },
  trailingTime: { fontSize: FS.bodySm, lineHeight: 20, fontWeight: fontWeights.semibold },
});
