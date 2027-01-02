import { Ionicons } from '@expo/vector-icons';
import type { SimCaps } from '../lib/simSource';
import { PickOpenContext, PlayerOpenContext, TapScopeContext, type PickTapRef } from './PlayerOpenContext';
import PressableScale from './PressableScale';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Pressable, StyleSheet, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';

import AccentCard from './AccentCard';
import { Presence } from './Presence';
import PlayerAccordionRow, { usePlayerAccordion } from './PlayerAccordionRow';
import { SimMoveButton, SimMoveStrip, type SimMoveHandle } from './SimMoveStrip';
import { simAccordionRowModel, simHasMove } from '../lib/simMove';
import AppText from './AppText';
import PlayerName from './PlayerName';
import Button from './Button';
import CompactModule from './CompactModule';
import type { CompactPart } from '../lib/compactModule';
import { simNoticeStore } from '../lib/simMoments';
import SimGlyph from './SimGlyph';
import PlayerAvatar from './PlayerAvatar';
import PositionBadge from './PositionBadge';
import SectionHeading from './SectionHeading';
import { SimTeamIdentity } from './SimTeamIdentity';
import type { SimTeamSize } from '../lib/simTeamIdentity';
import { SIM_GLYPH_ICONS } from './SimGlyph';
import { SheetModal, SheetScrollView, SwipeDismissCard } from './SwipeDismissSheet';
import ToneBadge, { withAlpha } from './ToneBadge';
import type { PlayerListStat, PlayerListTag } from '../lib/playerListRow';
import type { BadgeKind } from '../lib/playerBadges';
import { useThemeMode } from '../context/ThemeModeContext';
import {
  simGamePreviewLine,
  simHeadshotId,
  simGameDayLabel,
  simTrendText,
  simPlayerInitials,
  simBlockTag,
  simPlayerSubline,
  simSlotRepeatsPosition,
  type SimGlyphName,
  type SimSlot,
  type SimPlayerRef,
  type SimGame,
  type SimGameEnvelope,
  type SimGamePlayer,
  type SimGamePreview,
  type SimGameTone,
} from '../lib/simGame';
import { simSeeAllLabel } from '../lib/simLayout';
import { radii, scrim, sheetHeight, spacing, type ThemeColors, FS } from '../theme';
import { ProgressFill } from './Motion';
import { SheetCloseButton } from './SheetChrome';
import Icon from './Icon';
import { TapOutside } from './PopupBackdrop';

/** Semantic theme color for a presentation tone (never a raw hex). */
export function simToneColor(tone: SimGameTone, colors: ThemeColors): string {
  switch (tone) {
    case 'success':
      return colors.success;
    case 'warning':
      return colors.warning;
    case 'danger':
      return colors.danger;
    case 'accent':
      return colors.accent;
    default:
      return colors.textSecondary;
  }
}

/** What every game sub-screen needs from the controller (same shape as web). */
/** Estimated height of one player row in a roster list that mounts progressively (the spacer under the rows already shown). One value for every such list. */
export const SIM_PLAYER_ROW_HEIGHT = 76;

export interface SimCtx {
  gameId: string;
  game: SimGame;
  /** What this game can do (a shared league cannot advance, undo or skip); a solo game can do everything. */
  caps: SimCaps;
  preview: SimGamePreview | null;
  call: <T extends SimGameEnvelope>(fn: () => Promise<T>) => Promise<T | null>;
  setGame: (game: SimGame) => void;
  reloadGame: () => Promise<void>;
  notify: (message: string, tone?: SimGameTone) => void;
  /** Bumped after any change that other panels should refetch for. */
  tick: number;
  bump: () => void;
  openPlayer: (player: SimGamePlayer) => void;
  /** Open any team's scouting sheet (roster, record, strengths and needs). */
  openTeam: (teamId: string) => void;
  /** Opens the pick detail sheet (a tapped pick anywhere in the game). */
  openPick: (pick: PickTapRef) => void;
  /**
   * The game's player sheet (the shared quick view with the sim's own tabs and actions) as an element, for a surface that is itself
   * a full-screen Modal (the recap story): the sheet is drawn INSIDE that Modal as a layer, so opening a player never hides the
   * story and closing it shows the same page (lib/nestedLayers.ts). `leave` runs when an action leaves the surface (Add to trade).
   */
  renderPlayerSheet?: (player: SimGamePlayer, close: () => void, leave?: () => void) => ReactNode;
  /** Same for a team's scouting sheet (a standings row on the recap): an in-story layer, never a second top-level Modal. */
  renderTeamSheet?: (teamId: string, close: () => void, leave?: () => void) => ReactNode;
}

/** Shared status pill tinted from a presentation tone. */
export function SimToneBadge({ label, tone }: { label: string; tone: SimGameTone }) {
  const { colors } = useThemeMode();
  return <ToneBadge label={label} color={simToneColor(tone, colors)} size="xs" />;
}

/** Debounce a changing value (search boxes). */
export function useSimDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

/** Tracks the OS reduce-motion setting. Animations are skipped when true. */
export function useReducedMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (!cancelled) setReduce(Boolean(value));
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (value) => setReduce(Boolean(value)));
    return () => {
      cancelled = true;
      sub?.remove?.();
    };
  }, []);
  return reduce;
}

/**
 * Short, purposeful entrance for a result that just landed (recap score,
 * verdict, grade): fade plus a slight scale. Opacity/transform only; skipped
 * entirely under reduced motion. Mirrors web's `.enter-pop`.
 */
export function SimPopIn({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const reduce = useReducedMotion();
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce) {
      progress.setValue(1);
      return;
    }
    Animated.timing(progress, { toValue: 1, duration: 260, useNativeDriver: true }).start();
  }, [progress, reduce]);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: progress,
          transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** Small uppercase label used over card groups. */
export function SimKicker({ children }: { children: ReactNode }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return <AppText style={styles.kicker}>{children}</AppText>;
}

/** The one thin progress bar of the game screens (checklist, saved-game season progress). `done` of `total` segments, tone-coloured. */
export function SimProgressBar({ done, total, tone = 'accent', label }: { done: number; total: number; tone?: SimGameTone; label?: string }) {
  const { colors } = useThemeMode();
  const pct = total > 0 ? Math.max(0, Math.min(100, (done / total) * 100)) : 0;
  return (
    <View style={{ height: 6, borderRadius: radii.pill, overflow: 'hidden', backgroundColor: colors.glassInset }} accessibilityRole="progressbar" accessibilityLabel={label ?? `${done} of ${total}`}>
      <ProgressFill percent={pct} color={simToneColor(tone, colors)} />
    </View>
  );
}

/** A label over a value: the one small stat used in every game screen. */
export function SimStat({ label, value, tone = 'muted' }: { label: string; value: ReactNode; tone?: SimGameTone }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.stat}>
      <AppText style={styles.statLabel}>{label}</AppText>
      <AppText style={[styles.statValue, tone !== 'muted' && { color: simToneColor(tone, colors) }]}>{value}</AppText>
    </View>
  );
}

/**
 * The one identity block every game surface uses for a player, whether it is
 * a full list row or a mention inside a card (injury, MVP, waiver result,
 * feed move, draft pick, lineup alert): the shared Sleeper headshot with an
 * initials fallback, name, position badge, team subline and the Out chip.
 * `size` picks the avatar (40 in list rows, 32 inside cards); the box is
 * fixed, so a photo that fails to load never shifts the row.
 */
export function SimPlayerChip({
  player,
  size = 32,
  muted = false,
  extra,
  hidePosition = false,
  onOpen,
  quick = false,
  nonInteractive,
  shortName = false,
}: {
  player: SimPlayerRef;
  size?: number;
  muted?: boolean;
  extra?: ReactNode;
  /** Drop the position chip when the row's slot label already says it. */
  hidePosition?: boolean;
  /** Make the chip itself tappable with this handler (it must not already sit inside a Pressable). */
  onOpen?: (player: SimGamePlayer) => void;
  /** Make the chip tappable with the shared default: the game's player detail (the shared Player Quick View fed by the sim row). */
  quick?: boolean;
  /** Opt out of the default tap (reason sentence): only where the chip sits inside another Pressable that already opens or does something. */
  nonInteractive?: string;
  /** Always the short form ("M. Hale"), the shared PlayerName `short` prop, for tight lists. */
  shortName?: boolean;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const openSheet = useContext(SimOpenPlayerContext);
  const inScope = useContext(TapScopeContext);
  // Tappable by default whenever the sim provides the opener (the standing "every player is tappable" rule).
  const handler = nonInteractive || inScope ? null : onOpen ?? openSheet;
  const body = (
    <View style={[styles.identity, muted && styles.muted]}>
      <PlayerAvatar playerId={simHeadshotId(player)} name={player.name} position={player.pos} team={player.team} size={size} />
      <View style={styles.identityText}>
        <PlayerName name={player.name} short={shortName} style={styles.playerName} />
        <View style={styles.sublineRow}>
          {hidePosition ? null : <PositionBadge position={player.pos} />}
          <AppText style={styles.subline}>
            {simPlayerSubline(player)}
          </AppText>
          {player.status === 'out' ? <ToneBadge label="Out" color={colors.danger} size="xs" /> : simGameDayLabel(player) ? <ToneBadge label={simGameDayLabel(player)!} color={simGameDayLabel(player) === 'Doubtful' ? colors.danger : colors.warning} size="xs" /> : null}
        </View>
        {extra ? <View style={styles.extra}>{extra}</View> : null}
      </View>
    </View>
  );
  if (!handler) return body;
  return (
    <PressableScale onPress={() => handler(player as SimGamePlayer)} accessibilityRole="button" accessibilityLabel={`${player.name}, ${player.pos}. Open player details`} style={{ minHeight: 44, justifyContent: 'center' }}>
      <TapScopeContext.Provider value>{body}</TapScopeContext.Provider>
    </PressableScale>
  );
}

/**
 * An inline player name inside a sentence ("dropping J. Mixon"): nested text that opens the player sheet, underlined like a
 * link. Plain text when the game provides no sheet, the player has no id, or it already sits inside a tap target. Twin of web
 * SimPlayerNameTap.
 */
export function SimPlayerNameTap({ player, children }: { player: { id: string; name: string; pos?: string | null }; children?: ReactNode }) {
  const openSheet = useContext(SimOpenPlayerContext);
  const inScope = useContext(TapScopeContext);
  if (!openSheet || inScope || !player.id) return <>{children ?? player.name}</>;
  return (
    <AppText
      onPress={() => openSheet('projection' in player ? (player as SimGamePlayer) : simPlayerFromRef({ id: player.id, name: player.name, position: player.pos }))}
      accessibilityRole="button"
      accessibilityLabel={`Open ${player.name}`}
      style={{ textDecorationLine: 'underline', textDecorationStyle: 'dotted' }}
    >
      {children ?? player.name}
    </AppText>
  );
}

/** One open row at a time across the whole game screen: the Move strip, the stats tile and the profile all live in the open row. */
const SimRowAccordionContext = createContext<{ isOpen: (id: string) => boolean; toggle: (id: string) => void } | null>(null);

export function SimRowAccordion({ children }: { children: ReactNode }) {
  const acc = usePlayerAccordion();
  const value = useMemo(() => ({ isOpen: acc.isOpen, toggle: acc.toggle }), [acc.openId]); // eslint-disable-line react-hooks/exhaustive-deps
  return <SimRowAccordionContext.Provider value={value}>{children}</SimRowAccordionContext.Provider>;
}

/**
 * One player row for every game list (board, roster, waivers, trades, search): the shared PlayerAccordionRow in `sim` mode
 * (avatar slot with initials fallback, name, position + badges, one stats line "TEAM · Age · Bye · PROJ" ending in the
 * letter-grade tile; ADP, grade and projection again in the open tile). The whole row is one tap target that expands in
 * place. The only always-visible trailing control is `trailing` (a primary like Draft) or, for a roster player, the single
 * Move button whose expansion is the inline action strip (`move`). Twin of web SimPlayerLine.
 */
export function SimPlayerLine({
  player,
  trailing,
  onOpen,
  selected = false,
  extra,
  hidePosition = false,
  positionLabel,
  tags,
  stats,
  week = null,
  suppressBadges,
  move,
  expandedExtra,
  note,
  noteSpoken,
  testID = 'sim-player-line',
}: {
  player: SimGamePlayer;
  trailing?: ReactNode;
  onOpen?: (player: SimGamePlayer) => void;
  /** Kept for callers that dimmed bench rows; a list row is never dimmed. */
  muted?: boolean;
  selected?: boolean;
  /** Extra info (an owner badge, "Starting elsewhere"): shown inside the open tile so the row stays two lines. */
  extra?: ReactNode;
  hidePosition?: boolean;
  /** The lineup slot ("RB1", "FLEX"), said at the start of the stats line when it has no column of its own. */
  positionLabel?: string;
  tags?: PlayerListTag[];
  /** Legacy list stats: PROJ / grade / ADP come from the player; any other stat (Pts) rides the stats line. */
  stats?: PlayerListStat[];
  /** Current game week, to flag a bye that is close. Omit when unknown (the bye still shows). */
  week?: number | null;
  /** Badge kinds true for the whole list (a rookie board is all Rookie, the IR group is all IR): not drawn. */
  suppressBadges?: BadgeKind[];
  /** Roster actions: shows the one Move button; the open row shows the strip of possible actions. */
  move?: SimMoveHandle;
  /** More controls for the open tile (a queue's up / down / remove). */
  expandedExtra?: ReactNode;
  /** One extra status line under the stats line (autosub's Sub / Backup line). */
  note?: ReactNode;
  noteSpoken?: string;
  testID?: string;
}) {
  const { colors } = useThemeMode();
  const acc = useContext(SimRowAccordionContext);
  const [localOpen, setLocalOpen] = useState(false);
  const open = acc ? acc.isOpen(player.id) : localOpen;
  const toggle = () => (acc ? acc.toggle(player.id) : setLocalOpen((v) => !v));
  const realGame = useContext(SimRealContext);
  const model = simAccordionRowModel(player, { real: realGame || undefined, week, stats: stats?.map((x) => ({ key: x.key, label: x.label, value: x.value })), tags });
  const badges = suppressBadges ? model.badges.filter((b) => !suppressBadges.includes(b.kind)) : model.badges;
  const hasMove = move ? simHasMove(move.specs) : false;
  const moveWithProfile = move && onOpen && !move.specs.some((s) => s.kind === 'profile') ? { ...move, specs: [...move.specs, { kind: 'profile' as const, label: 'Profile' }] } : move;
  const strip =
    moveWithProfile && moveWithProfile.specs.length > 0 && hasMove ? (
      <SimMoveStrip
        specs={moveWithProfile.specs}
        refusal={moveWithProfile.refusal}
        notes={moveWithProfile.notes}
        run={(kind, key) => (kind === 'profile' ? onOpen?.(player) : moveWithProfile.run(kind, key))}
      />
    ) : null;
  return (
    <View style={selected ? { backgroundColor: withAlpha(colors.accent, 0.12) } : undefined} testID={testID}>
      <PlayerAccordionRow
        mode="sim"
        open={open}
        onToggle={toggle}
        player={{ id: player.id, name: player.name, position: player.pos, team: player.team ?? null, age: player.age ?? null, headshotId: simHeadshotId(player) }}
        hidePosition={hidePosition}
        positionLabel={positionLabel}
        badges={badges}
        metaParts={model.metaParts}
        gradeTile={model.gradeTile}
        grade={model.gradeText}
        adp={model.adp}
        proj={model.proj}
        note={note}
        noteSpoken={noteSpoken}
        trailingAction={hasMove ? <SimMoveButton name={player.name} open={open} onToggle={toggle} /> : trailing}
        onOpenProfile={strip || !onOpen ? undefined : () => onOpen(player)}
      >
        {extra || model.textTags.length > 0 || expandedExtra ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }} testID="row-extra">
            {extra}
            {model.textTags.map((tag) => (
              <ToneBadge key={tag.key} label={tag.label} color={colors.textSecondary} size="xs" />
            ))}
            {expandedExtra}
          </View>
        ) : null}
        {strip}
      </PlayerAccordionRow>
    </View>
  );
}

/**
 * THE roster row (lineup starters, bench, IR, taxi): one component, one info set. `slot` adds the leading slot-label column
 * (QB, RB1, FLEX ...). `move` is the single Move button + inline strip (swap in, IR / taxi, cut, block, profile).
 */
export function SimRosterLine({
  player,
  slot,
  trailing,
  move,
  onOpen,
  extra,
  week = null,
  suppressBadges,
  note,
  noteSpoken,
}: {
  player: SimGamePlayer;
  slot?: { slot: SimSlot; label: string };
  /** One extra status line under the stats line (autosub). */
  note?: ReactNode;
  noteSpoken?: string;
  trailing?: ReactNode;
  move?: SimMoveHandle;
  onOpen?: (player: SimGamePlayer) => void;
  extra?: ReactNode;
  week?: number | null;
  suppressBadges?: BadgeKind[];
}) {
  const narrow = useWindowDimensions().width < 360;
  const line = (
    <SimPlayerLine
      player={player}
      week={week}
      hidePosition={slot && !narrow ? simSlotRepeatsPosition(slot.slot, player.pos) : false}
      positionLabel={narrow ? slot?.label : undefined}
      extra={extra}
      trailing={trailing}
      move={move}
      onOpen={onOpen}
      suppressBadges={suppressBadges}
      note={note}
      noteSpoken={noteSpoken}
    />
  );
  // On the smallest phones the slot column would squeeze the name, so the slot leads the stats line instead ("FLEX · RB · PROJ 12.1").
  if (!slot || narrow) return slot ? <View testID="lineup-row">{line}</View> : line;
  return (
    <View testID="lineup-row" style={{ flexDirection: 'row', alignItems: 'stretch' }}>
      <View style={{ width: 52, alignItems: 'center', justifyContent: 'center' }}>
        <PositionBadge position={slot.slot} label={slot.label} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>{line}</View>
    </View>
  );
}

/**
 * The shared bottom-sheet shell (SheetModal + SwipeDismissCard + scroll) every
 * other detail sheet uses, with a titled close button.
 */
export function SimSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <SheetModal visible transparent animationType="fade" onRequestClose={onClose}>
      <TapOutside style={styles.backdrop} onPress={onClose}>
        <SwipeDismissCard style={styles.sheet} onDismiss={onClose} testID="sim-sheet">
          <SheetScrollView contentContainerStyle={styles.sheetContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <View style={styles.sheetTop}>
              <AppText style={styles.sheetTitle} numberOfLines={2}>
                {title}
              </AppText>
              <SheetCloseButton label={`Close ${title}`} onClose={onClose} />
            </View>
            {children}
          </SheetScrollView>
        </SwipeDismissCard>
      </TapOutside>
    </SheetModal>
  );
}

/** The free-preview strip over a game; nothing for Pro. */
export function SimPreviewBanner({ preview }: { preview: SimGamePreview | null | undefined }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const line = simGamePreviewLine(preview);
  return (
    <Presence show={Boolean(line)} variant="collapse">
      {line ? (
        <AccentCard accent={colors.premium} compact>
          <View style={styles.previewRow}>
            <ToneBadge label="1 free season" color={colors.premium} size="xs" />
            <AppText style={styles.previewText} testID="sim-preview-line">
              {line}
            </AppText>
          </View>
        </AccentCard>
      ) : null}
    </Presence>
  );
}

export const NOTICE_ICON: Record<SimGameTone, React.ComponentProps<typeof Ionicons>['name']> = {
  success: 'trending-up',
  danger: 'medkit-outline',
  warning: 'clipboard-outline',
  accent: 'stats-chart-outline',
  muted: 'stats-chart-outline',
};

/**
 * The Sim's one notice entry point. Every `ctx.notify` message (a roster-limit refusal, "Trade completed", a failed action) used
 * to draw as a card at the top of the screen's scroll, out of sight once you had scrolled. It now goes to the pinned banner
 * (SimNoticeBannerHost in components/SimMoments, mounted at the app root) and this component draws nothing: it hands each new
 * message over and clears the owner's state, so the same words twice in a row banner twice. The banner owns dismissal and timing.
 */
export function SimNotice({ message, tone = 'warning', onDismiss }: { message: string; tone?: SimGameTone; onDismiss?: () => void }) {
  const clear = useRef(onDismiss);
  useEffect(() => {
    clear.current = onDismiss;
  }, [onDismiss]);
  useEffect(() => {
    if (!message) return;
    simNoticeStore.push({ tone, title: message });
    clear.current?.();
  }, [message, tone]);
  return null;
}

/** "You give" / "You get" label: fixed semantic color (muted out, green in) with a small swap glyph. */
export function SimSideLabel({ side }: { side: 'give' | 'get' }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const color = side === 'give' ? colors.textTertiary : simToneColor('success', colors); // Give is neutral grey, never red
  return (
    <View style={styles.sideLabel}>
      <Icon name="swap" size="sm" color={color} />
      <AppText style={[styles.sideLabelText, { color }]}>{side === 'give' ? 'You give' : 'You get'}</AppText>
    </View>
  );
}

/** Previous / next page controls. */
export function SimPager({ page, pages, onPage }: { page: number; pages: number; onPage: (page: number) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (pages <= 1) return null;
  return (
    <View style={styles.pager}>
      <Button label="Previous" variant="secondary" size="sm" disabled={page <= 1} onPress={() => onPage(page - 1)} />
      <AppText style={styles.pagerText}>
        Page {page} of {pages}
      </AppText>
      <Button label="Next" variant="secondary" size="sm" disabled={page >= pages} onPress={() => onPage(page + 1)} />
    </View>
  );
}

/** Styles shared by the other game components (one place so rows match). */
export function createSimStyles(colors: ThemeColors) {
  return StyleSheet.create({
    stack: { gap: spacing.md },
    tight: { gap: spacing.xs },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    wrapRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
    grow: { flex: 1, minWidth: 0 },
    body: { fontSize: FS.body, lineHeight: 21, color: colors.textPrimary },
    bodyStrong: { fontSize: FS.body, lineHeight: 21, fontWeight: '700', color: colors.textPrimary },
    small: { fontSize: FS.label, lineHeight: 18, color: colors.textSecondary },
    muted: { fontSize: FS.label, lineHeight: 18, color: colors.textTertiary },
    title: { fontSize: FS.title, fontWeight: '800', color: colors.textPrimary },
    big: { fontSize: FS.display, fontWeight: '800', color: colors.textPrimary },
    center: { textAlign: 'center' },
    divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    slotCol: { width: 54, alignItems: 'flex-start' },
  });
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    kicker: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.1, color: colors.textTertiary },
    stat: { alignItems: 'flex-end' },
    statLabel: { fontSize: FS.caption, color: colors.textTertiary },
    statValue: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
    muted: { opacity: 0.7 },
    identity: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flex: 1, minWidth: 0 },
    identityText: { flex: 1, minWidth: 0, gap: 2 },
    playerName: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
    sublineRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.xs },
    subline: { fontSize: FS.label, color: colors.textTertiary, flexShrink: 1 },
    extra: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
    line: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: spacing.sm,
      paddingVertical: spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    lineSelected: { backgroundColor: colors.accentMuted },
    lineOpen: { flex: 1, minWidth: 200, minHeight: 44, justifyContent: 'center' },
    trailing: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginLeft: 'auto' },
    backdrop: { flex: 1, backgroundColor: scrim, justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: colors.surface,
      borderTopLeftRadius: radii.lg,
      borderTopRightRadius: radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      minHeight: sheetHeight.min,
      maxHeight: sheetHeight.max,
    },
    sheetContent: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
    sheetTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, minHeight: 28 },
    sheetTitle: { flex: 1, fontSize: FS.title, fontWeight: '800', color: colors.textPrimary },
    closeButton: {
      width: 28,
      height: 28,
      borderRadius: radii.pill,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.glassBorder,
      backgroundColor: colors.glassInset,
    },
    previewRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    previewText: { flex: 1, minWidth: 0, fontSize: FS.label, color: colors.textSecondary },
    sideLabel: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    sideLabelText: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.1 },
    mini: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minWidth: 0, flexShrink: 1 },
    miniRight: { flexDirection: 'row-reverse' },
    miniText: { flexShrink: 1, minWidth: 0, gap: 1 },
    miniName: { fontSize: FS.label, fontWeight: '700', color: colors.textPrimary },
    miniNameRight: { textAlign: 'right' },
    miniSub: { fontSize: FS.caption, color: colors.textTertiary },
    miniPress: { minHeight: 32, justifyContent: 'center', flexShrink: 1, minWidth: 0 },
    pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    pagerText: { fontSize: FS.label, color: colors.textTertiary },
  });
}

// ---------------------------------------------------------------------------
// Color and glyph building blocks shared by every game screen (mirrors web)

/**
 * A minimal sim player from a shared-template player ref (id, name, position, team, age, photo id). The player sheet
 * fetches the full detail by id, so a trade asset, a recap row or a draft cell can open it without holding the whole row.
 */
export function simPlayerFromRef(ref: { id?: string | null; name: string; position?: string | null; team?: string | null; age?: number | null; headshotId?: string | null }): SimGamePlayer {
  return { id: String(ref.id ?? ''), name: ref.name, pos: (ref.position ?? 'WR') as SimGamePlayer['pos'], team: ref.team ?? null, age: ref.age ?? null, headshot_id: ref.headshotId ?? null, adp: null, projection: 0 } as SimGamePlayer;
}

/** Opens the team scouting sheet. Provided once by the game screen; a team link outside it is plain text. */
/** Opens the game's own player detail; provided once by the game screen so a chip can use it. */
/** Whether the game under this tree is a real NFL league (set by SimOpenersProvider): its player rows draw no projection. */
export const SimRealContext = createContext(false);
export const SimOpenPlayerContext = createContext<((player: SimGamePlayer) => void) | null>(null);

export const SimTeamOpenContext = createContext<((teamId: string) => void) | null>(null);

/**
 * THE sim opener scope: every player / team / pick tap inside it opens the SIM sheets (sim player id, sim PQV), never the
 * real-NFL Player Quick View. It wraps the game screen AND the sheets the game opens (team scouting report, player sheet,
 * pick sheet): a sheet rendered outside it falls back to the real PQV and looks a fictional sim player up in real data.
 */
export function SimOpenersProvider({ ctx, children }: { ctx: SimCtx; children: ReactNode }) {
  const openPlayer = ctx.openPlayer;
  const refOpener = useCallback((ref: Parameters<typeof simPlayerFromRef>[0]) => openPlayer(simPlayerFromRef(ref)), [openPlayer]);
  return (
    <SimTeamOpenContext.Provider value={ctx.openTeam}>
      <SimOpenPlayerContext.Provider value={openPlayer}>
        <PlayerOpenContext.Provider value={refOpener}>
          <PickOpenContext.Provider value={ctx.openPick}><SimRealContext.Provider value={ctx.caps?.real === true}>{children}</SimRealContext.Provider></PickOpenContext.Provider>
        </PlayerOpenContext.Provider>
      </SimOpenPlayerContext.Provider>
    </SimTeamOpenContext.Provider>
  );
}

/**
 * A team's emblem and name as one tap target that opens its scouting sheet
 * (roster, record, strengths and needs) from anywhere: standings, matchup,
 * trade partner, league feed.
 */
export function SimTeamLink({
  teamId,
  name,
  isYou = false,
  size = 'chip',
  suffix,
  bold = true,
  hideName = false,
  stacked = false,
}: {
  teamId: string | null | undefined;
  name: string;
  isYou?: boolean;
  size?: SimTeamSize;
  suffix?: ReactNode;
  bold?: boolean;
  /** Logo only (the name is printed beside it); the tap target keeps the name for screen readers. */
  hideName?: boolean;
  /** Logo above the name, centered (the matchup header). */
  stacked?: boolean;
}) {
  const open = useContext(SimTeamOpenContext);
  const body = <SimTeamIdentity name={name} seat={teamId} size={size} stacked={stacked} isYou={isYou} suffix={suffix} bold={bold} hideName={hideName} />;
  if (!open || !teamId) return body;
  return (
    <Pressable
      onPress={() => open(teamId)}
      style={{ minHeight: 44, justifyContent: 'center', flexShrink: 1 }}
      accessibilityRole="button"
      accessibilityLabel={`${name}${isYou ? ' (you)' : ''}. Open team`}
    >
      {body}
    </Pressable>
  );
}

/** Section title with a tinted glyph, on the shared SectionHeading. */
export function SimSectionTitle({
  glyph,
  tone = 'accent',
  title,
  caption,
  right,
}: {
  glyph: SimGlyphName;
  tone?: SimGameTone;
  title: string;
  caption?: string | null;
  right?: ReactNode;
}) {
  const { colors } = useThemeMode();
  // SectionHeading takes an Ionicons name; the glyph map keeps web and app on the same names.
  return <SectionHeading title={title} icon={SIM_GLYPH_ICONS[glyph]} iconColor={simToneColor(tone, colors)} caption={caption} right={right} />;
}

/**
 * A summary-first card: the shared CompactModule with a tinted glyph title and
 * an always-visible summary. Open by default on wide screens and closed on
 * phones unless `openOnPhone` (mirrors web-next's SimFold).
 */
export function SimFold({ id, glyph, tone = 'accent', title, summary, parts, openOnPhone = false, children, testID }: { id: string; glyph: SimGlyphName; tone?: SimGameTone; title: string; summary?: ReactNode; parts?: ReadonlyArray<CompactPart | null | undefined | false | ''>; openOnPhone?: boolean; children: ReactNode; testID?: string }) {
  const { colors } = useThemeMode();
  const color = simToneColor(tone, colors);
  return (
    <CompactModule
      id={id}
      testID={testID}
      accent={color}
      defaultOpen={openOnPhone}
      label={title}
      parts={parts}
      title={title}
      iconNode={<SimGlyph name={glyph} color={color} size={18} />}
      tone={tone === 'accent' || tone === 'success' || tone === 'warning' || tone === 'danger' ? tone : 'muted'}
      summary={summary}
    >
      {children}
    </CompactModule>
  );
}

/** "See all (n more)" toggle under a previewed list. */
export function SimSeeAll({ hidden, expanded, onToggle, noun }: { hidden: number; expanded: boolean; onToggle: () => void; noun?: string }) {
  const { colors } = useThemeMode();
  if (hidden <= 0 && !expanded) return null;
  return (
    <Pressable onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded }} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
      <AppText style={{ fontSize: FS.label, fontWeight: '800', color: colors.accent }}>{simSeeAllLabel(hidden, expanded, noun)}</AppText>
    </Pressable>
  );
}

/** Green up / red down text for a points change. */
export function SimTrend({ delta, suffix = '' }: { delta: number | null | undefined; suffix?: string }) {
  const { colors } = useThemeMode();
  const t = simTrendText(delta);
  return (
    <AppText style={{ fontSize: FS.label, fontWeight: '800', color: simToneColor(t.tone, colors) }} testID="sim-trend">
      {t.arrow ? `${t.arrow} ` : ''}
      {t.text}
      {suffix}
    </AppText>
  );
}

/** A compact photo + name + status chip for dense two-column surfaces (matchup, cover lists). */
export function SimMiniPlayer({
  player,
  align = 'left',
  onOpen,
  size = 28,
  nonInteractive,
}: {
  /** Opt out of the default tap (reason sentence): only inside another Pressable that already does something. */
  nonInteractive?: string;
  /** @deprecated Names never wrap: they shorten to "F. Lastname" when tight (PlayerName). */
  wrap?: boolean;
  player: SimGamePlayer;
  align?: 'left' | 'right';
  onOpen?: (player: SimGamePlayer) => void;
  size?: number;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const openSheet = useContext(SimOpenPlayerContext);
  const inScope = useContext(TapScopeContext);
  const handler = nonInteractive || inScope ? null : onOpen ?? openSheet;
  const hurt = player.status === 'out';
  const bye = player.status === 'bye';
  const listed = simGameDayLabel(player);
  const body = (
    <View style={[styles.mini, align === 'right' && styles.miniRight]}>
      <PlayerAvatar playerId={simHeadshotId(player)} name={player.name} position={player.pos} team={player.team} size={size} />
      <View style={styles.miniText}>
        <PlayerName name={player.name} style={[styles.miniName, align === 'right' && styles.miniNameRight, (hurt || bye) && { color: colors.textTertiary }, hurt && { textDecorationLine: 'line-through' }]} />
        {hurt ? (
          <ToneBadge label="Out" color={colors.danger} size="xs" />
        ) : bye ? (
          <ToneBadge label="Bye" color={colors.warning} size="xs" />
        ) : listed ? (
          <ToneBadge label={listed} color={listed === 'Doubtful' ? colors.danger : colors.warning} size="xs" />
        ) : (
          <AppText style={[styles.miniSub, align === 'right' && styles.miniNameRight]}>
            {player.team ?? 'FA'}
          </AppText>
        )}
      </View>
    </View>
  );
  if (!handler) return body;
  return (
    <PressableScale onPress={() => handler(player)} accessibilityRole="button" accessibilityLabel={`${player.name}, ${player.pos}. Open player details`} style={[styles.miniPress, { minHeight: 44, justifyContent: 'center' }]}>
      <TapScopeContext.Provider value>{body}</TapScopeContext.Provider>
    </PressableScale>
  );
}
