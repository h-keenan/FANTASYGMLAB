import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle, Line, Polyline, Text as SvgText } from 'react-native-svg';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';

import AppText from './AppText';
import Button from './Button';
import PlayerAvatar from './PlayerAvatar';
import { SheetCloseButton } from './SheetChrome';
import { SheetModal } from './SwipeDismissSheet';
import HoldWhileClosing from './HoldWhileClosing';
import { closeOverlaysThen } from '../lib/afterOverlays';
import { CARD_WIDTH } from './ShareCardChrome';
import WrappedShareCard, { WRAPPED_SHARE_HEIGHT } from './WrappedShareCard';
import SeasonWrappedDeck from './SeasonWrappedDeck';
import { wrappedSlides } from '../lib/wrappedDeck';
import { useThemeMode } from '../context/ThemeModeContext';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import {
  normalizeWrappedDeck,
  wrappedGradeTone,
  wrappedPlayerLine,
  wrappedShareModel,
  wrappedShareText,
  wrappedShortName,
  wrappedView,
  type WrappedBlock,
  type WrappedCard,
  type WrappedDeck,
  type WrappedPickRow,
  type WrappedPlayer,
  type WrappedShareModel,
  type WrappedTone,
} from '../lib/wrapped';


function toneColor(colors: ThemeColors, tone: WrappedTone): string {
  return tone === 'good' ? colors.success : tone === 'warm' ? colors.warning : colors.textSecondary;
}

function Face({ player, size = 44 }: { player: WrappedPlayer; size?: number }) {
  return <PlayerAvatar playerId={player.headshot_id} name={player.name} position={player.pos} team={player.team} size={size} />;
}

function Chip({ label, tone, colors }: { label: string; tone: WrappedTone; colors: ThemeColors }) {
  const color = toneColor(colors, tone);
  return (
    <View style={{ alignSelf: 'flex-start' }}>
      <AppText style={{ color, fontSize: FS.caption, fontWeight: '700' }}>{label}</AppText>
    </View>
  );
}

function PickLine({ row, colors, styles }: { row: WrappedPickRow; colors: ThemeColors; styles: ReturnType<typeof createStyles> }) {
  return (
    <View style={styles.headRow}>
      {row.player ? <Face player={row.player} size={36} /> : null}
      <View style={{ flex: 1 }}>
        <AppText style={styles.nameSmall}>{row.player ? wrappedShortName(row.player.name) : ''}</AppText>
        <AppText style={styles.muted}>{row.text}</AppText>
      </View>
      {row.grade ? (
        <View style={{ alignItems: 'center', gap: 2 }}>
          <Chip label={row.grade} tone={wrappedGradeTone(row.grade)} colors={colors} />
          <AppText style={{ fontSize: FS.caption, fontWeight: '700', color: row.delta.startsWith('-') ? colors.textSecondary : colors.success }}>{row.delta}</AppText>
        </View>
      ) : row.delta ? (
        <Chip label={row.delta} tone="good" colors={colors} />
      ) : null}
    </View>
  );
}

function CardBody({ card, colors, styles, onUnlock }: { card: WrappedCard; colors: ThemeColors; styles: ReturnType<typeof createStyles>; onUnlock: () => void }) {
  const view = wrappedView(card);
  const Rows = ({ rows }: { rows: { label: string; value: string }[] }) =>
    rows.length ? (
      <View style={styles.rows}>
        {rows.map((r) => (
          <View key={r.label} style={styles.row}>
            <AppText style={styles.rowLabel}>{r.label}</AppText>
            <AppText style={styles.rowValue}>{r.value}</AppText>
          </View>
        ))}
      </View>
    ) : null;
  const Head = ({ p, size = 44 }: { p: WrappedPlayer; size?: number }) => (
    <View style={styles.headRow}>
      <Face player={p} size={size} />
      <View style={{ flex: 1 }}>
        <AppText style={styles.name}>{wrappedShortName(p.name)}</AppText>
        <AppText style={styles.muted}>{[p.pos, p.team].filter(Boolean).join(' · ')}</AppText>
      </View>
    </View>
  );
  const Block = ({ b }: { b: WrappedBlock }) => (
    <View style={[styles.panel, { flex: 1 }]}>
      <View style={styles.rowBetween}>
        <AppText style={styles.rowLabel}>{b.label}</AppText>
        {b.badge ? <Chip label={b.badge} tone={b.tone} colors={colors} /> : null}
      </View>
      <AppText style={[styles.heroSmall, { fontSize: card.id === 'close' ? 34 : 52 }]}>
        {b.hero}
        {b.unit ? <AppText style={styles.unit}> {b.unit}</AppText> : null}
      </AppText>
      {b.sub ? <AppText style={styles.muted}>{b.sub}</AppText> : null}
    </View>
  );
  switch (view.kind) {
    case 'locked':
      return (
        <View style={[styles.panel, styles.locked]} testID="wrapped-locked">
          <View style={styles.lockDisc}><Ionicons name="lock-closed" size={16} color={colors.premium} /></View>
          <AppText style={styles.proTag}>PRO</AppText>
          <AppText style={[styles.name, { textAlign: 'center' }]}>{view.teaser}</AppText>
          <View style={styles.bar} />
          <View style={[styles.bar, { width: '66%' }]} />
          <Button label="Unlock with Pro" variant="primary" onPress={onUnlock} style={{ alignSelf: 'stretch' }} />
        </View>
      );
    case 'hero':
      return (
        <View style={styles.panel} testID={`wrapped-${card.id}`}>
          {view.player ? <Head p={view.player} /> : null}
          <View style={styles.center}>
            <AppText style={[styles.hero, { fontSize: view.hero.length > 6 ? 44 : 60 }]}>
              {view.hero}
              {view.unit ? <AppText style={styles.unit}> {view.unit}</AppText> : null}
            </AppText>
            {view.chip ? <Chip label={view.chip} tone={view.chipTone} colors={colors} /> : null}
          </View>
          <Rows rows={view.rows} />
          {view.second ? (
            <View style={[styles.headRow, styles.rows]}>
              <Face player={view.second} size={32} />
              <View style={{ flex: 1 }}>
                <AppText style={styles.nameSmall}>{wrappedShortName(view.second.name)}</AppText>
                <AppText style={styles.muted}>{view.secondLabel} · {view.second.pos} · {view.second.team}</AppText>
              </View>
            </View>
          ) : null}
          {view.foot ? <AppText style={[styles.muted, { textAlign: 'center' }]}>{view.foot}</AppText> : null}
        </View>
      );
    case 'blocks':
      return (
        <View style={{ gap: spacing.md }} testID={`wrapped-${card.id}`}>
          <View style={{ flexDirection: card.id === 'close' && view.blocks.length > 1 ? 'row' : 'column', gap: spacing.md }}>
            {view.blocks.map((b) => <Block key={b.label} b={b} />)}
          </View>
          {view.rows.length || view.miss ? (
            <View style={styles.panel}>
              <Rows rows={view.rows} />
              {view.miss ? (
                <View style={styles.headRow}>
                  <Face player={view.miss} size={36} />
                  <View style={{ flex: 1 }}>
                    <AppText style={styles.rowLabel}>BIGGEST MISS</AppText>
                    <AppText style={styles.nameSmall}>{wrappedPlayerLine(view.miss)}</AppText>
                    {view.missLine ? <AppText style={styles.muted}>{view.missLine}</AppText> : null}
                  </View>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      );
    case 'dots':
      return (
        <View style={{ gap: spacing.md }} testID="wrapped-consistency">
          {view.items.map((item, i) => (
            <View key={item.player.id} style={styles.panel}>
              <AppText style={styles.rowLabel}>{i === 0 ? 'MR. CONSISTENT' : 'ROLLERCOASTER'}</AppText>
              <View style={styles.rowBetween}>
                <Head p={item.player} size={36} />
                <Chip label={item.tally} tone="neutral" colors={colors} />
              </View>
              <View style={styles.dots}>
                {item.beat.map((b, k) => (
                  <View key={k} style={[styles.dot, { backgroundColor: b ? colors.accent : 'transparent' }]} />
                ))}
              </View>
              <AppText style={styles.muted}>{item.caption}</AppText>
            </View>
          ))}
        </View>
      );
    case 'trades':
      return (
        <View style={{ gap: spacing.md }} testID="wrapped-trades">
          {view.sides.map((s, i) => (
            <View key={i} style={styles.panel}>
              <View style={styles.rowBetween}>
                <AppText style={styles.rowLabel}>{`${i === 0 ? 'BEST TRADE' : 'WORST TRADE'} · WK ${s.week}`}</AppText>
                <Chip label={s.grade} tone={wrappedGradeTone(s.grade)} colors={colors} />
              </View>
              {[...s.got.map((p) => ({ p, tag: 'Got' })), ...s.sent.map((p) => ({ p, tag: 'Gave' }))].map(({ p, tag }) => (
                <View key={`${tag}${p.id}`} style={styles.headRow}>
                  <Face player={p} size={28} />
                  <AppText style={styles.nameSmall}>{wrappedShortName(p.name)}</AppText>
                  <AppText style={styles.muted}>{tag} · {p.pos} · {p.team}</AppText>
                </View>
              ))}
              <AppText style={[styles.netPill, { color: i === 0 ? colors.success : colors.textSecondary }]}>{s.net}</AppText>
            </View>
          ))}
        </View>
      );
    case 'luck':
      return (
        <View style={styles.panel} testID="wrapped-luck">
          {[{ label: view.actualLabel, value: view.actual, color: colors.textTertiary }, { label: view.expectedLabel, value: view.expected, color: colors.accent }].map((bar) => (
            <View key={bar.label} style={{ gap: 6 }}>
              <View style={styles.rowBetween}>
                <AppText style={styles.muted}>{bar.label}</AppText>
                <AppText style={styles.rowValue}>{Number.isInteger(bar.value) ? String(bar.value) : bar.value.toFixed(1)}</AppText>
              </View>
              <View style={styles.track}><View style={{ height: 8, borderRadius: radii.pill, width: `${Math.min(100, (bar.value / view.max) * 100)}%`, backgroundColor: bar.color }} /></View>
            </View>
          ))}
          <View style={styles.center}><Chip label={view.chip} tone="neutral" colors={colors} /></View>
        </View>
      );
    case 'journey': {
      const w = 300;
      const h = 130;
      const step = view.ranks.length > 1 ? w / (view.ranks.length - 1) : w;
      const y = (r: number) => 8 + ((r - 1) / Math.max(1, view.teams - 1)) * (h - 16);
      const pts = view.ranks.map((r, i) => `${(i * step).toFixed(1)},${y(r).toFixed(1)}`).join(' ');
      const best = view.ranks.indexOf(Math.min(...view.ranks));
      return (
        <View style={styles.panel} testID="wrapped-journey">
          <Svg viewBox={`-6 0 ${w + 12} ${h}`} width="100%" height={150} accessibilityLabel="League rank after each week">
            {[1, Math.ceil(view.teams / 2), view.teams].map((r) => (
              <React.Fragment key={r}>
                <Line x1={-6} x2={w + 6} y1={y(r)} y2={y(r)} stroke={colors.border} strokeDasharray="3 4" />
                <SvgText x={-4} y={y(r) - 3} fontSize={FS.caption} fill={colors.textTertiary}>{r === 1 ? '1st' : `${r}th`}</SvgText>
              </React.Fragment>
            ))}
            <Polyline points={pts} fill="none" stroke={colors.accent} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
            {best >= 0 ? <Circle cx={best * step} cy={y(view.ranks[best])} r={4.5} fill={colors.success} /> : null}
            <Circle cx={(view.ranks.length - 1) * step} cy={y(view.ranks[view.ranks.length - 1])} r={4.5} fill={colors.accent} />
          </Svg>
          <AppText style={[styles.muted, { textAlign: 'center' }]}>{view.note}</AppText>
        </View>
      );
    }
    case 'grade':
      return (
        <View style={[styles.panel, styles.center]} testID="wrapped-grade">
          <View style={[styles.gradeDisc, { borderColor: toneColor(colors, wrappedGradeTone(view.overall)) }]}>
            <AppText style={[styles.gradeLetter, { color: toneColor(colors, wrappedGradeTone(view.overall)) }]}>{view.overall}</AppText>
          </View>
          <AppText style={styles.muted}>Overall</AppText>
          <View style={[styles.rows, { alignSelf: 'stretch' }]}>
            {view.subs.map((s) => (
              <View key={s.label} style={styles.row}>
                <AppText style={styles.rowLabel}>{s.label}</AppText>
                <Chip label={s.letter} tone={wrappedGradeTone(s.letter)} colors={colors} />
              </View>
            ))}
          </View>
        </View>
      );
    case 'rounds':
      return (
        <View style={styles.panel} testID="wrapped-rounds">
          <View style={styles.center}>
            <View style={[styles.gradeDisc, { borderColor: toneColor(colors, wrappedGradeTone(view.grade)) }]}>
              <AppText style={[styles.gradeLetter, { color: toneColor(colors, wrappedGradeTone(view.grade)) }]}>{view.grade}</AppText>
            </View>
            <AppText style={styles.muted}>{`Draft grade${view.then ? ` (${view.then} on draft day)` : ''}`}</AppText>
          </View>
          {view.rows.map((r) => {
            const up = r.actual >= r.expected;
            return (
              <View key={r.label} style={{ gap: 6 }}>
                <View style={styles.rowBetween}>
                  <AppText style={styles.nameSmall}>{r.label}</AppText>
                  <AppText style={[styles.rowValue, { color: up ? colors.success : colors.textSecondary }]}>{`${Math.round(r.actual)} vs ${Math.round(r.expected)} expected`}</AppText>
                </View>
                <View style={styles.track}><View style={{ height: 8, borderRadius: radii.pill, width: `${Math.min(100, (r.actual / r.max) * 100)}%`, backgroundColor: up ? colors.success : colors.borderStrong }} /></View>
              </View>
            );
          })}
        </View>
      );
    case 'picks':
      return (
        <View style={styles.panel} testID={`wrapped-${card.id}`}>
          {view.rows.map((r, i) => <PickLine key={i} row={r} colors={colors} styles={styles} />)}
        </View>
      );
    case 'valuepair':
      return (
        <View style={{ gap: spacing.md }} testID="wrapped-value">
          {view.items.map((it) => (
            <View key={it.label} style={styles.panel}>
              <AppText style={[styles.rowLabel, { color: it.tone === 'good' ? colors.success : colors.textTertiary }]}>{it.label}</AppText>
              <PickLine row={it.row} colors={colors} styles={styles} />
            </View>
          ))}
        </View>
      );
    case 'summary':
      return (
        <View style={[styles.panel, styles.center]} testID="wrapped-summary">
          <View style={[styles.gradeDisc, { borderColor: toneColor(colors, wrappedGradeTone(view.letter)) }]}>
            <AppText style={[styles.gradeLetter, { color: toneColor(colors, wrappedGradeTone(view.letter)) }]}>{view.letter}</AppText>
          </View>
          <AppText style={styles.muted}>Draft grade</AppText>
          <View style={[styles.rows, { alignSelf: 'stretch' }]}>
            {view.rows.map((r) => (
              <View key={r.label} style={styles.row}>
                <AppText style={styles.rowLabel}>{r.label}</AppText>
                <AppText style={[styles.rowValue, r.tone === 'good' ? { color: colors.success } : null]}>{r.value}</AppText>
              </View>
            ))}
          </View>
        </View>
      );
    case 'persona':
      return (
        <View style={[styles.panel, styles.center]} testID="wrapped-persona">
          <View style={styles.glyphDisc}><Ionicons name={view.glyph === 'check' ? 'checkmark' : view.glyph === 'target' ? 'locate' : view.glyph === 'clock' ? 'time' : 'swap-horizontal'} size={26} color={colors.accent} /></View>
          <AppText style={styles.personaName}>{view.name}</AppText>
          {view.lines.map((l) => <AppText key={l} style={styles.muted}>{l}</AppText>)}
          {view.runnerUp ? <Chip label={view.runnerUp} tone="neutral" colors={colors} /> : null}
        </View>
      );
  }
}

/** The full-screen story: tap the sides to move, X to close. */
function LegacySeasonWrapped({ deck, visible, onClose, lastFooter }: { deck: WrappedDeck; visible: boolean; onClose: () => void; lastFooter?: React.ReactNode }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [index, setIndex] = useState(0);
  const [sharing, setSharing] = useState(false);
  const insets = useSafeAreaInsets();
  // The tap zones stop where the footer starts (its height changes with the last card's actions), so they never cover a button.
  const [footerH, setFooterH] = useState(90);
  const shareRef = useRef<View>(null);
  const last = deck.cards.length - 1;
  const card = deck.cards[Math.min(index, last)];
  const locked = card.locked || !card.data;
  const model = useMemo(() => wrappedShareModel(card, deck), [card, deck]);
  const go = (d: number) => setIndex((i) => Math.max(0, Math.min(last, i + d)));
  const onUnlock = () => {
    closeOverlaysThen(() => navigation.navigate('Paywall'));
  };
  const onShare = async () => {
    setSharing(true);
    try {
      const uri = await captureRef(shareRef, { format: 'png', quality: 1, result: 'tmpfile', width: CARD_WIDTH * 3, height: WRAPPED_SHARE_HEIGHT * 3 });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Share this card' });
        return;
      }
      throw new Error('sharing unavailable');
    } catch {
      Share.share({ message: wrappedShareText(model) }).catch(() => {});
    } finally {
      setSharing(false);
    }
  };
  return (
    <SheetModal visible={visible} animationType="fade" onRequestClose={onClose} statusBarTranslucent overlayTitle="Season Wrapped">
      <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]} testID="season-wrapped">
        <View style={styles.top}>
          <View style={styles.segments}>
            {deck.cards.map((c, i) => (
              <View key={c.id} style={[styles.segment, { backgroundColor: i <= index ? colors.accent : colors.backgroundElevated }]} />
            ))}
          </View>
          <SheetCloseButton label="Close" onClose={onClose} />
        </View>
        <ScrollView contentContainerStyle={styles.body}>
          <View style={{ gap: 4 }}>
            <AppText style={styles.eyebrow}>{card.id === 'intro' ? deck.season_label : card.eyebrow}</AppText>
            <AppText style={styles.title}>{card.title}</AppText>
            {card.sub ? <AppText style={styles.sub}>{card.sub}</AppText> : null}
          </View>
          <View style={{ marginTop: spacing.lg }}>
            <CardBody card={card} colors={colors} styles={styles} onUnlock={onUnlock} />
          </View>
        </ScrollView>
        <Pressable style={[styles.tap, { left: 0, top: insets.top + 56, bottom: footerH }]} onPress={() => go(-1)} accessibilityRole="button" accessibilityLabel="Previous card" />
        <Pressable style={[styles.tap, { right: 0, top: insets.top + 56, bottom: footerH }]} onPress={() => go(1)} accessibilityRole="button" accessibilityLabel="Next card" />
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, spacing.lg) }]} onLayout={(e) => setFooterH(e.nativeEvent.layout.height)}>
          {index === last && lastFooter ? <View style={{ gap: spacing.sm, marginBottom: spacing.sm }}>{lastFooter}</View> : null}
          {locked ? null : <Button label="Share this card" variant="secondary" onPress={onShare} loading={sharing} />}
        </View>
        {locked ? null : <WrappedShareCard model={model} shareRef={shareRef} />}
      </View>
    </SheetModal>
  );
}

/**
 * The Season Wrapped story. A season deck (it has an intro card: real leagues and the Fantasy Sim season) is the swipeable deck
 * (SeasonWrappedDeck, shared StoryCarousel); a deck without one (the Draft and Watch report) keeps the plain card list above.
 */
export function SeasonWrapped(props: { deck: WrappedDeck; visible: boolean; onClose: () => void; lastFooter?: React.ReactNode }) {
  const slides = useMemo(() => wrappedSlides(props.deck), [props.deck]);
  // Held while its Modal dismisses, so the native dismissal is a real signal (components/HoldWhileClosing.tsx).
  if (slides) return <HoldWhileClosing>{props.visible ? <SeasonWrappedDeck deck={props.deck} slides={slides} onClose={props.onClose} /> : null}</HoldWhileClosing>;
  return <LegacySeasonWrapped {...props} />;
}

/** A button that loads a deck and opens the story. `load` resolves the /wrapped body's deck (or null: nothing to wrap yet). */
export function SeasonWrappedLauncher({ label, load, variant = 'secondary', fullWidth = false }: { label: string; load: () => Promise<unknown>; variant?: 'primary' | 'secondary'; fullWidth?: boolean }) {
  const { colors } = useThemeMode();
  const [deck, setDeck] = useState<WrappedDeck | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const open = async () => {
    setBusy(true);
    setNote(null);
    try {
      const parsed = normalizeWrappedDeck(await load());
      if (parsed) setDeck(parsed);
      else setNote('Nothing to wrap yet. Play a few more weeks.');
    } catch {
      setNote('Could not load your wrapped. Try again.');
    } finally {
      setBusy(false);
    }
  };
  const close = useCallback(() => setDeck(null), []);
  return (
    <View style={fullWidth ? { gap: 4, alignSelf: 'stretch' } : { gap: 4 }}>
      <Button label={label} variant={variant} onPress={open} loading={busy} style={fullWidth ? { alignSelf: 'stretch' } : undefined} />
      {note ? <AppText style={{ color: colors.textTertiary, fontSize: FS.caption }}>{note}</AppText> : null}
      <HoldWhileClosing>{deck ? <SeasonWrapped deck={deck} visible onClose={close} /> : null}</HoldWhileClosing>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    top: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg },
    segments: { flex: 1, flexDirection: 'row', gap: 4 },
    segment: { flex: 1, height: 4, borderRadius: radii.pill },
    body: { flexGrow: 1, padding: spacing.lg, paddingTop: spacing.xl, justifyContent: 'flex-start' },
    eyebrow: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 1.2, color: colors.textTertiary },
    title: { fontSize: FS.display, fontWeight: '800', color: colors.textPrimary, lineHeight: 40 },
    sub: { fontSize: FS.bodySm, color: colors.textSecondary },
    tap: { position: 'absolute', width: '25%' },
    footer: { padding: spacing.lg },
    panel: { backgroundColor: colors.sheetBacking, borderWidth: 1, borderColor: colors.border, borderRadius: radii.lg, padding: spacing.lg, gap: spacing.md },
    locked: { alignItems: 'center', borderColor: colors.premium },
    // Rings and pill as on web (SeasonWrapped.tsx there): the lock in premium, the takeaway glyph in accent, grades in their own tone.
    lockDisc: { width: 36, height: 36, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.premium, alignItems: 'center', justifyContent: 'center' },
    glyphDisc: { width: 56, height: 56, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.accent, backgroundColor: colors.accentMuted, alignItems: 'center', justifyContent: 'center' },
    proTag: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 1.2, color: colors.premium },
    bar: { height: 8, borderRadius: radii.pill, backgroundColor: colors.backgroundElevated, alignSelf: 'stretch' },
    center: { alignItems: 'center', gap: spacing.sm },
    hero: { fontWeight: '800', color: colors.textPrimary },
    heroSmall: { fontWeight: '800', color: colors.textPrimary },
    unit: { fontSize: FS.body, fontWeight: '700', color: colors.textTertiary },
    name: { fontSize: FS.bodyLg, fontWeight: '800', color: colors.textPrimary },
    nameSmall: { fontSize: FS.label, fontWeight: '700', color: colors.textPrimary },
    muted: { fontSize: FS.caption, color: colors.textTertiary },
    headRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    rows: { gap: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing.md },
    row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md },
    rowLabel: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 1, color: colors.textTertiary },
    rowValue: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary, flexShrink: 1, textAlign: 'right' },
    dots: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    dot: { width: 12, height: 12, borderRadius: radii.pill, borderWidth: 2, borderColor: colors.accent },
    netPill: { textAlign: 'center', fontSize: FS.caption, fontWeight: '700', paddingVertical: spacing.xs, paddingHorizontal: spacing.md, borderRadius: radii.pill, backgroundColor: colors.glassInset, overflow: 'hidden' },
    track: { height: 8, borderRadius: radii.pill, backgroundColor: colors.backgroundElevated },
    gradeDisc: { width: 68, height: 68, borderRadius: radii.pill, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
    gradeLetter: { fontSize: FS.display, fontWeight: '800' },
    personaName: { fontSize: FS.headline, fontWeight: '800', color: colors.textPrimary, textAlign: 'center' },
  });
}
