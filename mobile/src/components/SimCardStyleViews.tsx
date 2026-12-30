import { LinearGradient } from 'expo-linear-gradient';
import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';

import AppText from './AppText';
import ErrorState from './ErrorState';
import Icon from './Icon';
import PressableScale from './PressableScale';
import SectionHeading from './SectionHeading';
import { SkeletonCard } from './Skeleton';
import Surface from './GlassCard';
import { SimTeamLogo } from './SimTeamIdentity';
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
  cardLook,
  cardStylesFailed,
  hasAccent,
  pickerStyles,
  saveFailureText,
  tileCaption,
  tileLabel,
  tileMark,
  tileTappable,
  type CardLook,
  type CardStyleOption,
  type CardStyleRef,
  type CardStylesResponse,
} from '../lib/simCardStyles';
import { mixHex } from '../lib/simLeagueRanks';
import { simErrorText } from '../lib/simErrorText';
import { FS, radii, spacing, type ThemeColors } from '../theme';

/** The rim colour of a style: its base mixed with the text colour, so the frame reads on light and dark surfaces alike. */
function rimOf(look: CardLook, colors: ThemeColors): string {
  return mixHex(look.base, colors.textPrimary, 0.3);
}

/**
 * The look of a card style: a rim (a double rim for the two title styles), a light wash of the style colour from one corner and, for foil and
 * diamond, one soft sheen. Gradients only: no image, no animation. The text on the card keeps the theme's own colours.
 * Web twin: cardFrameStyle in SimCardStyles.tsx.
 */
export function cardFrameStyle(look: CardLook, colors: ThemeColors): ViewStyle {
  return { borderWidth: 2, borderColor: rimOf(look, colors), borderRadius: radii.lg };
}

/** The gradient layers of a style, drawn behind a card's content. Not tappable and not animated. */
export function CardWash({ look }: { look: CardLook }) {
  return (
    <>
      <LinearGradient pointerEvents="none" colors={[withAlpha(look.base, 0.24), withAlpha(look.base, 0)]} start={{ x: 0, y: 0 }} end={{ x: 0.62, y: 0.62 }} style={StyleSheet.absoluteFill} />
      {look.sheen ? (
        <LinearGradient
          pointerEvents="none"
          colors={[withAlpha(look.base, 0), withAlpha(look.base, 0.2), withAlpha(look.base, 0)]}
          start={{ x: 0.1, y: 0 }}
          end={{ x: 0.9, y: 1 }}
          locations={[0.38, 0.5, 0.62]}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
    </>
  );
}

/** The inner rim of a double-rim style (the title styles): a second line inside the first, so it differs by shape and not only by colour. */
export function DoubleRim({ look }: { look: CardLook }) {
  const { colors } = useThemeMode();
  if (look.rim !== 'double') return null;
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { margin: spacing.xs, borderWidth: 2, borderColor: rimOf(look, colors), borderRadius: radii.md }]} />;
}

/** A profile card in its style: the card wears the rim, the wash and (for a title style) the second rim. Plain starter card: nothing added. */
export function StyledCard({ card, children }: { card: CardStyleRef | null | undefined; children: React.ReactNode }) {
  const { colors } = useThemeMode();
  if (!hasAccent(card)) return <Surface primary>{children}</Surface>;
  const look = cardLook(card!.id);
  return (
    <Surface primary style={[cardFrameStyle(look, colors), { overflow: 'hidden' }]} testID="styled-card">
      <CardWash look={look} />
      <DoubleRim look={look} />
      {children}
    </Surface>
  );
}

/** The card style as a small tag on a profile card ("Steel card"). Nothing for the plain starter card or when there is none. */
export function CardNameTag({ card }: { card: CardStyleRef | null | undefined }) {
  return hasAccent(card) ? <Tag label={`${card!.name} card`} tone="neutral" /> : null;
}

/** A quiet accent around a team logo on a board row: a thin rim in the style colour. No rim for the plain card (and no extra read: the answer carries it). */
export function CardRing({ card, children }: { card: CardStyleRef | null | undefined; children: React.ReactNode }) {
  const { colors } = useThemeMode();
  if (!hasAccent(card)) return <>{children}</>;
  return (
    <View testID="card-ring" style={{ padding: spacing.xs, borderRadius: radii.md, borderWidth: 2, borderColor: rimOf(cardLook(card!.id), colors) }}>
      {children}
    </View>
  );
}

function Tile({ option, teamName, onPick, busy }: { option: CardStyleOption; teamName: string; onPick: (id: string) => void; busy: boolean }) {
  const { colors } = useThemeMode();
  const look = cardLook(option.id);
  const chosen = option.state === 'chosen';
  const locked = option.state === 'locked';
  const mark = tileMark(option);
  const face: ViewStyle = locked
    ? { borderWidth: 2, borderStyle: 'dashed', borderColor: colors.borderStrong, borderRadius: radii.md, opacity: 0.72 }
    : { ...cardFrameStyle(look, colors), borderRadius: radii.md };
  const body = (
    <>
      <View style={[tileStyles.face, face, { backgroundColor: colors.surfaceSolid }]}>
        {locked ? null : <CardWash look={look} />}
        {locked ? null : <DoubleRim look={look} />}
        <SimTeamLogo name={teamName} size="row" />
        <View style={[tileStyles.bar, { backgroundColor: colors.textSecondary }]} />
      </View>
      <View style={tileStyles.text}>
        <AppText style={{ fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary }}>{option.name}</AppText>
        <AppText style={{ fontSize: FS.caption, color: colors.textSecondary }}>{tileCaption(option)}</AppText>
        {mark ? (
          <View style={tileStyles.mark} testID="card-style-mark">
            {chosen ? <Icon name="check" size="sm" color={colors.textPrimary} /> : null}
            <AppText style={{ fontSize: FS.caption, fontWeight: '700', color: chosen ? colors.textPrimary : colors.textSecondary }}>{mark}</AppText>
          </View>
        ) : null}
      </View>
    </>
  );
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
      {body}
    </PressableScale>
  );
}

const tileStyles = StyleSheet.create({
  tile: { flexBasis: '30%', flexGrow: 1, minWidth: 0, gap: spacing.sm },
  face: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md, overflow: 'hidden' },
  bar: { height: spacing.xs, width: '60%', borderRadius: radii.pill, opacity: 0.55 },
  text: { gap: spacing.xs },
  mark: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
});

/**
 * Your own card style: the styles you can wear and how to earn the rest. The server decides what is open; a tap only asks for it.
 * Hidden when the server says card styles are not there (table missing or the feature off); a failed read says so with Try again and
 * never reads as "nothing earned". Web twin: CardStylePicker in SimCardStyles.tsx.
 */
export function CardStylePicker({ teamName }: { teamName: string }) {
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
      if (out.ok && pickerStyles(out)) setSaved(out);
      else setError(saveFailureText(out));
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
  const shown = pickerStyles(saved ?? res.data);
  if (!shown) return null;
  return (
    <View testID="card-style-section" style={{ gap: spacing.md }}>
      <SectionHeading title={CARD_STYLE_TITLE} caption={CARD_STYLE_NOTE} />
      <Surface>
        <View accessibilityRole="radiogroup" style={grid}>
          {shown.map((o) => <Tile key={o.id} option={o} teamName={teamName} onPick={(id) => void pick(id)} busy={busy} />)}
        </View>
        {error ? <AppText accessibilityLiveRegion="polite" style={{ marginTop: spacing.md, fontSize: FS.bodySm, color: colors.textSecondary }}>{error}</AppText> : null}
      </Surface>
    </View>
  );
}
