import { LinearGradient } from 'expo-linear-gradient';
import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient as SvgGradient, Rect, Stop } from 'react-native-svg';

import AppText from './AppText';
import ErrorState from './ErrorState';
import Icon from './Icon';
import PressableScale from './PressableScale';
import SectionHeading from './SectionHeading';
import { SkeletonCard } from './Skeleton';
import Surface from './GlassCard';
import { SimPersonLogo } from './SimTeamIdentity';
import { useLeagueLoad } from './SimLeagueHooks';
import Tag from './Tag';
import { withAlpha } from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import {
  CARD_STYLE_LOAD_ERROR,
  CARD_STYLE_NOTE,
  CARD_STYLE_SAVE_ERROR,
  CARD_STYLE_TITLE,
  RIM_WIDTH, RING_GAP, RING_WIDTH,
  SHEEN_ALPHA,
  WASH_ALPHA,
  cardLook,
  cardStylesFailed,
  hasAccent,
  metalStops,
  orderStyles,
  pickerStyles,
  proMark,
  saveFailureText,
  tileCaption,
  tileLabel,
  tileTappable,
  wornCard,
  type CardLook,
  type CardStyleOption,
  type CardStyleRef,
  type CardStylesResponse,
} from '../lib/simCardStyles';
import { simErrorText } from '../lib/simErrorText';
import { FS, radii, spacing } from '../theme';

/**
 * The skin of a card style, drawn over the card's own surface (the glass stays): a light wash of the metal from one corner, one soft sheen
 * band for the shiny styles, a 3 point metal rim (a light-to-dark-to-light gradient stroke that follows the radius) and, for the two title
 * styles, a second rim inside it. Gradients only: no image, no animation. The parent must clip (overflow hidden) and the content must come after it.
 * Web twin: CardSkin in SimCardStyles.tsx.
 */
export function CardSkin({ look, radius }: { look: CardLook; radius: number }) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [hi, lo, hi2] = metalStops(look);
  const band = SHEEN_ALPHA[look.sheen];
  const gid = `rim-${look.id}`;
  const stroke = `url(#${gid})`;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })} testID="card-skin">
      <LinearGradient pointerEvents="none" colors={[withAlpha(look.base, WASH_ALPHA), withAlpha(look.base, 0)]} start={{ x: 0, y: 0 }} end={{ x: 0.62, y: 0.62 }} style={StyleSheet.absoluteFill} />
      {band > 0 ? (
        <LinearGradient
          pointerEvents="none"
          colors={[withAlpha(look.base, 0), withAlpha(look.base, band), withAlpha(look.base, 0)]}
          start={{ x: 0.1, y: 0 }}
          end={{ x: 0.9, y: 1 }}
          locations={[0.36, 0.5, 0.64]}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      {box.w > 0 ? (
        <Svg width={box.w} height={box.h} style={StyleSheet.absoluteFill}>
          <Defs>
            <SvgGradient id={gid} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={hi} />
              <Stop offset="0.5" stopColor={lo} />
              <Stop offset="1" stopColor={hi2} />
            </SvgGradient>
          </Defs>
          <Rect x={RIM_WIDTH / 2} y={RIM_WIDTH / 2} width={box.w - RIM_WIDTH} height={box.h - RIM_WIDTH} rx={radius - RIM_WIDTH / 2} fill="none" stroke={stroke} strokeWidth={RIM_WIDTH} />
          {look.rim === 'double' ? (
            <Rect x={RIM_WIDTH + 3} y={RIM_WIDTH + 3} width={box.w - 2 * (RIM_WIDTH + 3)} height={box.h - 2 * (RIM_WIDTH + 3)} rx={Math.max(0, radius - RIM_WIDTH - 3)} fill="none" stroke={stroke} strokeWidth={2} />
          ) : null}
        </Svg>
      ) : null}
    </View>
  );
}

/** A profile card in its style: the card keeps its glass and wears the skin on top. The plain starter card: nothing added. */
export function StyledCard({ card, children }: { card: CardStyleRef | null | undefined; children: React.ReactNode }) {
  if (!hasAccent(card)) return <Surface primary>{children}</Surface>;
  const look = cardLook(card!.id);
  return (
    <Surface primary style={{ overflow: 'hidden' }} testID="styled-card">
      <CardSkin look={look} radius={radii.lg} />
      {children}
    </Surface>
  );
}

/** The card style as a small tag on a profile card ("Steel card"), with the normal gap under the line above. Nothing for the plain starter card or when there is none. */
export function CardNameTag({ card }: { card: CardStyleRef | null | undefined }) {
  return hasAccent(card) ? <View style={{ marginTop: spacing.sm, alignSelf: 'flex-start' }}><Tag label={`${card!.name} card`} tone="neutral" /></View> : null;
}

/** A quiet accent around a team logo on a board row: a thin metal ring (a double ring for the title styles). No extra read: the answer carries it. */
export function CardRing({ card, children }: { card: CardStyleRef | null | undefined; children: React.ReactNode }) {
  const { colors } = useThemeMode();
  if (!hasAccent(card)) return <>{children}</>;
  const look = cardLook(card!.id);
  let node: React.ReactNode = children;
  for (let i = 0; i < (look.rim === 'double' ? 2 : 1); i += 1) {
    node = (
      <LinearGradient colors={metalStops(look)} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ padding: RING_WIDTH, borderRadius: radii.md }}>
        <View style={[tileStyles.ringGap, { backgroundColor: colors.surfaceSolid }]}>{node}</View>
      </LinearGradient>
    );
  }
  return <View testID="card-ring">{node}</View>;
}

const FACE_HEIGHT = 120;

function Tile({ option, teamName, username, onPick, busy }: { option: CardStyleOption; teamName: string; username?: string | null; onPick: (id: string) => void; busy: boolean }) {
  const { colors } = useThemeMode();
  const look = cardLook(option.id);
  const chosen = option.state === 'chosen';
  const locked = option.state === 'locked';
  const pro = proMark(option);
  return (
    <PressableScale
      accessibilityRole="radio"
      accessibilityState={{ checked: chosen, disabled: !tileTappable(option) && !chosen }}
      accessibilityLabel={tileLabel(option)}
      disabled={busy || !tileTappable(option)}
      onPress={() => onPick(String(option.id))}
      pressFeedback={tileTappable(option)}
      style={tileStyles.tile}
      testID={`card-style-tile-${option.id}`}
    >
      {/* The tile in use: an accent ring outside the rim. Every tile has the same box, so rows line up. */}
      <View style={[tileStyles.ring, { borderColor: chosen ? colors.accentStrong : 'transparent' }]}>
        <View style={[tileStyles.face, { backgroundColor: colors.surfaceSolid, opacity: locked ? 0.5 : 1 }]}>
          <CardSkin look={look} radius={radii.md} />
          <SimPersonLogo name={teamName} username={username} size="row" />
          <View style={[tileStyles.bar, { width: '56%', backgroundColor: colors.textSecondary, opacity: 0.55 }]} />
          <View style={[tileStyles.bar, { width: '32%', backgroundColor: colors.textSecondary, opacity: 0.35 }]} />
        </View>
        {pro ? <View style={[tileStyles.corner, { left: spacing.sm + spacing.xs }]} testID="card-style-pro"><Tag label={pro} tone="warning" /></View> : null}
        {chosen ? (
          <View style={[tileStyles.corner, tileStyles.badge, { right: spacing.sm + spacing.xs, backgroundColor: colors.accentStrong }]} testID="card-style-check">
            <Icon name="check" size="sm" color={colors.onAccent} />
          </View>
        ) : null}
        {locked ? (
          <View style={[tileStyles.corner, tileStyles.badge, { right: spacing.sm + spacing.xs, backgroundColor: colors.surfaceSolid }]} testID="card-style-lock">
            <Icon name="lock" size="sm" color={colors.textPrimary} />
          </View>
        ) : null}
      </View>
      <View style={tileStyles.text}>
        <AppText style={{ fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary }}>{option.name}</AppText>
        <AppText style={{ fontSize: FS.caption, color: colors.textSecondary }}>{tileCaption(option)}</AppText>
      </View>
    </PressableScale>
  );
}

const tileStyles = StyleSheet.create({
  tile: { flexBasis: '30%', flexGrow: 1, minWidth: 0, gap: spacing.sm },
  ringGap: { padding: RING_GAP, borderRadius: radii.md - RING_WIDTH },
  ring: { borderWidth: 2, borderRadius: radii.md + spacing.xs, padding: spacing.xs },
  face: { height: FACE_HEIGHT, alignItems: 'center', justifyContent: 'center', gap: spacing.sm, overflow: 'hidden', borderRadius: radii.md },
  bar: { height: spacing.sm - 2, borderRadius: radii.pill },
  corner: { position: 'absolute', top: spacing.sm + spacing.xs },
  badge: { width: spacing.xl, height: spacing.xl, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: spacing.xs },
});

/**
 * Your own card style: the styles you can wear and how to earn the rest. The server decides what is open; a tap only asks for it.
 * Hidden when the server says card styles are not there (table missing or the feature off); a failed read says so with Try again and
 * never reads as "nothing earned". Web twin: CardStylePicker in SimCardStyles.tsx.
 */
export function CardStylePicker({ teamName, username, onWorn }: { teamName: string; username?: string | null; onWorn?: (card: CardStyleRef) => void }) {
  const { colors } = useThemeMode();
  const res = useLeagueLoad<CardStylesResponse>(useCallback(() => api.getCardStyles(), []), () => null, CARD_STYLE_LOAD_ERROR, 'card-styles');
  const [saved, setSaved] = useState<CardStylesResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const grid = useMemo(() => ({ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }) as ViewStyle, []);
  const pick = async (id: string) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const out = await api.setCardStyle(id);
      if (out.ok && pickerStyles(out)) {
        setSaved(out);
        const worn = wornCard(out);
        if (worn) onWorn?.(worn);
      } else setError(saveFailureText(out));
    } catch (e) {
      setError(simErrorText(e, CARD_STYLE_SAVE_ERROR));
    } finally {
      setBusy(false);
    }
  };
  if (res.state === 'off') return null;
  if (res.state === 'loading') return <SkeletonCard />;
  if (res.state === 'error' || !res.data) return <ErrorState compact message={res.error || CARD_STYLE_LOAD_ERROR} onRetry={res.reload} />;
  if (cardStylesFailed(res.data)) return <ErrorState compact message={res.data.message || CARD_STYLE_LOAD_ERROR} onRetry={res.reload} />;
  const raw = pickerStyles(saved ?? res.data);
  if (!raw) return null;
  const shown = orderStyles(raw);
  return (
    <View testID="card-style-section" style={{ gap: spacing.md }}>
      <SectionHeading title={CARD_STYLE_TITLE} caption={CARD_STYLE_NOTE} />
      <Surface>
        <View accessibilityRole="radiogroup" style={grid}>
          {shown.map((o) => <Tile key={o.id} option={o} teamName={teamName} username={username} onPick={(id) => void pick(id)} busy={busy} />)}
        </View>
        {error ? <AppText accessibilityLiveRegion="polite" style={{ marginTop: spacing.md, fontSize: FS.bodySm, color: colors.textSecondary }}>{error}</AppText> : null}
      </Surface>
    </View>
  );
}
