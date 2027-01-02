"use client";

import { PlayerName } from "@/components/PlayerName";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { AccentCard } from "@/components/AccentCard";
import { Button } from "@/components/Button";
import { CompactModule } from "@/components/ui/CompactModule";
import { Presence } from "@/components/ui/Presence";
import type { CompactPart } from "@/lib/compactModule";
import { simNoticeStore } from "@/lib/simMoments";
import type { SimCaps } from "@/lib/simSource";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { PlayerAccordionRow, usePlayerAccordion } from "@/components/ui/PlayerAccordionRow";
import { SimMoveButton, SimMoveStrip, type SimMoveHandle } from "@/components/SimMoveStrip";
import { simAccordionRowModel, simHasMove } from "@/lib/simMove";
import { PlayerIdentity } from "@/components/PlayerRow";
import type { PlayerListStat, PlayerListTag } from "@/lib/playerListRow";
import type { BadgeKind } from "@/lib/playerBadges";
import { SectionHeading } from "@/components/SectionHeading";
import { SheetHandle } from "@/components/SheetHandle";
import { PickOpenContext, PlayerOpenContext, TapScopeContext, type PickTapRef } from "@/components/ui/PlayerOpenContext";
import { SimTeamIdentity } from "@/components/SimTeamIdentity";
import type { SimTeamSize } from "@/lib/simTeamIdentity";
import { SimGlyph } from "@/components/SimGlyph";
import { ReviewGlyphIcon } from "@/components/SimReviewGlyph";
import { PositionBadge } from "@/components/PositionBadge";
import { ToneBadge } from "@/components/ToneBadge";
import {
  simProjText,
  simTrendText,
  simPlayerSubline,
  simGamePreviewLine,
  simHeadshotId,
  simGameDayLabel,
  simInjuryStatus,
  simPlayerInitials,
  simSlotRepeatsPosition,
  type SimGlyphName,
  type SimSlot,
  type SimPlayerRef,
  type SimGame,
  type SimGameEnvelope,
  type SimGamePlayer,
  type SimGamePreview,
  type SimGameTone,
} from "@/lib/simGame";
import { OverlayBack } from "@/components/OverlayBack";
import { overlayStack } from "@/lib/overlayStack";
import { useOverlay } from "@/lib/useOverlay";
import { useSheetDragDismiss } from "@/lib/useSheetDragDismiss";
import { simSeeAllLabel } from "@/lib/simLayout";
import { ProgressFill } from "@/components/Motion";
import { SheetCloseButton } from "@/components/ui/SheetChrome";

/** Semantic color token for a presentation tone (never a raw hex). */
/** Text version of a tone: the tone mixed toward the primary text color so small colored text clears AA on cards and tints. */
export function simToneInk(tone: SimGameTone): string {
  return `color-mix(in srgb, ${simToneColor(tone)} 78%, var(--color-text-primary))`;
}

export function simToneColor(tone: SimGameTone): string {
  switch (tone) {
    case "success":
      return "var(--color-success)";
    case "warning":
      return "var(--color-warning)";
    case "danger":
      return "var(--color-danger)";
    case "accent":
      return "var(--color-accent)";
    default:
      return "var(--color-text-secondary)";
  }
}

// Two columns only where both fit comfortably; a phone in landscape or a tablet stays single-column.
const SMALL_PHONE_QUERY = "(max-width: 359px)";

function subscribeSmallPhone(onChange: () => void) {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const media = window.matchMedia(SMALL_PHONE_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/** True on phones under 360px wide. */
function useSmallPhone(): boolean {
  return useSyncExternalStore(subscribeSmallPhone, () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(SMALL_PHONE_QUERY).matches, () => false);
}

const WIDE_QUERY = "(min-width: 1100px)";

function subscribeWide(callback: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const media = window.matchMedia(WIDE_QUERY);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

/** True on desktop-width viewports (two-column layouts); false on SSR and in jsdom. */
export function useSimWide(): boolean {
  return useSyncExternalStore(
    subscribeWide,
    () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(WIDE_QUERY).matches,
    () => false,
  );
}

/** What every game sub-screen needs from the controller. */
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
}

/** The shared status pill tinted from a presentation tone. */
export function SimToneBadge({ label, tone, size = "xs" }: { label: string; tone: SimGameTone; size?: "sm" | "xs" }) {
  return <ToneBadge label={label} color={simToneColor(tone)} size={size} />;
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

/** The one thin progress bar of the game screens (checklist, saved-game season progress). `done` of `total` segments, tone-coloured. */
export function SimProgressBar({ done, total, tone = "accent", label }: { done: number; total: number; tone?: SimGameTone; label?: string }) {
  const pct = total > 0 ? Math.max(0, Math.min(100, (done / total) * 100)) : 0;
  return (
    <div className="h-1.5 w-full overflow-hidden" style={{ borderRadius: "var(--radius-pill)", background: "var(--color-surface-muted)" }} role="img" aria-label={label ?? `${done} of ${total}`}>
      <ProgressFill percent={pct} color={simToneColor(tone)} />
    </div>
  );
}

/** A label over a value: the one small stat used in every game screen. */
export function SimStat({ label, value, tone = "muted" }: { label: string; value: ReactNode; tone?: SimGameTone }) {
  return (
    <div className="flex flex-col items-end leading-tight">
      <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
        {label}
      </span>
      <span className="text-sm font-bold" style={{ color: tone === "muted" ? "var(--color-text-primary)" : simToneColor(tone) }}>
        {value}
      </span>
    </div>
  );
}

/**
 * The one identity block every game surface uses for a player, whether it is
 * a full list row or a mention inside a card (injury, MVP, waiver result,
 * feed move, draft pick, lineup alert): position badge, Sleeper headshot
 * with an initials fallback, name, team subline and the Out chip. `size`
 * picks the avatar (40 in list rows, 32 inside cards); the box is fixed, so
 * a photo that fails to load never shifts the row.
 */
export function SimPlayerChip({
  player,
  size = 32,
  muted = false,
  extra,
  hidePosition = false,
  className = "min-w-0",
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
  className?: string;
  /** Make the chip itself tappable with this handler (it must not already sit inside a button). */
  onOpen?: (player: SimGamePlayer) => void;
  /**
   * Make the chip tappable with the shared default: the game's player detail,
   * which is the main app's Player Quick View fed by the sim row (see
   * SimPlayerSheet), same for real and synthetic players. Use it
   * wherever a chip is a mention (trade builder, offers, feed), never inside
   * another button.
   */
  quick?: boolean;
  /**
   * Opt out of the default tap, with the reason (a real sentence). Only for a chip that sits inside another button or
   * link that already does something; every other chip opens the player sheet when the game provides one.
   */
  nonInteractive?: string;
  /** Always the short form ("M. Hale"), the shared PlayerName `short` prop, for tight lists. */
  shortName?: boolean;
}) {
  const openSheet = useContext(SimOpenPlayerContext);
  const inScope = useContext(TapScopeContext);
  const real = simHeadshotId(player);
  const body = (
    <PlayerIdentity
      playerId={real}
      fallbackLabel={simPlayerInitials(player)}
      name={player.name}
      shortName={shortName}
      position={hidePosition ? null : player.pos}
      injuryStatus={simInjuryStatus(player)}
      muted={muted}
      avatarSize={size}
      className={className}
      after={extra}
    >
      {simPlayerSubline(player)}
    </PlayerIdentity>
  );
  void quick; // every chip is tappable by default now; kept so existing call sites compile
  const handler = nonInteractive || inScope ? null : onOpen ?? openSheet;
  if (!handler) return body;
  return (
    <button
      type="button"
      className={`block text-left ${className}`}
      style={{ minHeight: "var(--touch-target-min)" }}
      onClick={(event) => {
        event.stopPropagation();
        handler(player as SimGamePlayer);
      }}
    >
      <TapScopeContext.Provider value>{body}</TapScopeContext.Provider>
      <span className="sr-only">. Open player details</span>
    </button>
  );
}

/**
 * An inline player name inside a sentence ("dropping Joe Mixon"): a real button that opens the player sheet (44px tall,
 * underlined like a link). Plain text when the game provides no sheet or the player has no id.
 */
export function SimPlayerNameTap({ player, children, className = "" }: { player: { id: string; name: string; pos?: string | null }; children?: ReactNode; className?: string }) {
  const openSheet = useContext(SimOpenPlayerContext);
  const inScope = useContext(TapScopeContext);
  if (!openSheet || inScope || !player.id) return <>{children ?? player.name}</>;
  return (
    <button
      type="button"
      className={`inline-flex items-center text-left underline decoration-dotted underline-offset-2 ${className}`}
      style={{ minHeight: "var(--touch-target-min)", background: "none", border: 0, padding: 0, color: "inherit", font: "inherit" }}
      aria-label={`Open ${player.name}`}
      data-player-tap="true"
      onClick={(event) => {
        event.stopPropagation();
        openSheet("projection" in player ? (player as SimGamePlayer) : simPlayerFromRef({ id: player.id, name: player.name, position: player.pos }));
      }}
    >
      {children ?? player.name}
    </button>
  );
}

/** One open row at a time across the whole game screen: the Move strip, the stats tile and the profile all live in the open row. */
const SimRowAccordionContext = createContext<{ isOpen: (id: string) => boolean; toggle: (id: string) => void } | null>(null);

export function SimRowAccordion({ children }: { children: ReactNode }) {
  const acc = usePlayerAccordion();
  return <SimRowAccordionContext.Provider value={{ isOpen: acc.isOpen, toggle: acc.toggle }}>{children}</SimRowAccordionContext.Provider>;
}

/**
 * One player row for every game list (board, roster, waivers, trades, search): the shared PlayerAccordionRow in `sim`
 * mode (avatar slot with initials fallback, name, position + badges, one stats line "TEAM · Age · Bye · PROJ" ending in
 * the letter-grade tile; ADP, grade and projection again in the expanded tile). The whole row is one tap target that
 * expands in place. The only always-visible trailing control is `trailing` (a primary like Draft) or, for a roster
 * player, the single Move button whose expansion is the inline action strip (`move`).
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
  testId = "sim-player-line",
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
  testId?: string;
}) {
  const acc = useContext(SimRowAccordionContext);
  const [localOpen, setLocalOpen] = useState(false);
  const open = acc ? acc.isOpen(player.id) : localOpen;
  const toggle = () => (acc ? acc.toggle(player.id) : setLocalOpen((v) => !v));
  const realGame = useContext(SimRealContext);
  const model = simAccordionRowModel(player, {
    real: realGame || undefined,
    week,
    stats: stats?.map((x) => ({ key: x.key, label: x.label, value: x.value })),
    tags,
  });
  const badges = suppressBadges ? model.badges.filter((b) => !suppressBadges.includes(b.kind)) : model.badges;
  const hasMove = move ? simHasMove(move.specs) : false;
  const moveWithProfile = move && onOpen && !move.specs.some((s) => s.kind === "profile") ? { ...move, specs: [...move.specs, { kind: "profile" as const, label: "Profile" }] } : move;
  const strip = moveWithProfile && moveWithProfile.specs.length > 0 && hasMove ? (
    <SimMoveStrip
      specs={moveWithProfile.specs}
      refusal={moveWithProfile.refusal}
      notes={moveWithProfile.notes}
      run={(kind, key) => (kind === "profile" ? onOpen?.(player) : moveWithProfile.run(kind, key))}
    />
  ) : null;
  return (
    <div style={selected ? { background: "var(--color-accent-soft)" } : undefined} data-testid={testId} data-out={player.status === "out" ? "true" : undefined}>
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
        ariaLabel={`${player.name}, ${open ? "hide" : "show"} details`}
        note={note}
        trailingAction={hasMove ? <SimMoveButton name={player.name} open={open} onToggle={toggle} /> : trailing}
        onOpenProfile={strip || !onOpen ? undefined : () => onOpen(player)}
      >
        {extra || model.textTags.length > 0 || expandedExtra ? (
          <div className="flex flex-wrap items-center gap-1.5" data-testid="row-extra">
            {extra}
            {model.textTags.map((tag) => (
              <ToneBadge key={tag.key} label={tag.label} color="var(--color-text-secondary)" size="xs" />
            ))}
            {expandedExtra}
          </div>
        ) : null}
        {strip}
      </PlayerAccordionRow>
    </div>
  );
}

/**
 * THE roster row (lineup starters, bench, IR, taxi): one component, one info set. `slot` adds the leading slot-label column
 * (QB, RB1, FLEX ...); a flex-type slot also keeps the player's own position pill, since the slot label no longer says it.
 * `move` is the single Move button + inline strip (swap in, IR / taxi, cut, block, profile).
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
}: {
  player: SimGamePlayer;
  slot?: { slot: SimSlot; label: string };
  /** One extra status line under the stats line (autosub). */
  note?: ReactNode;
  trailing?: ReactNode;
  move?: SimMoveHandle;
  onOpen?: (player: SimGamePlayer) => void;
  extra?: ReactNode;
  week?: number | null;
  suppressBadges?: BadgeKind[];
}) {
  const narrow = useSmallPhone();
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
    />
  );
  // On the smallest phones the slot column would squeeze the name, so the slot leads the stats line instead ("FLEX · RB · PROJ 12.1").
  if (!slot || narrow) return slot ? <div data-testid="lineup-row">{line}</div> : line;
  return (
    <div className="flex items-stretch" data-testid="lineup-row">
      <span className="flex shrink-0 items-center justify-center" style={{ width: "3.25rem", borderBottom: "1px solid color-mix(in srgb, var(--color-border) 55%, transparent)" }}>
        <PositionBadge position={slot.slot} label={slot.label} />
      </span>
      <div className="min-w-0 flex-1">{line}</div>
    </div>
  );
}

/**
 * Shared "action in flight" guard for every game button. `run(fn)` flips
 * `pending` on in the same event (one frame to a spinner/disabled state), ignores
 * a second call while the first is still running (a synchronous ref, so a
 * double tap in one frame cannot double submit) and clears when it settles.
 * mobile/src/components/SimGameParts.tsx has the same hook.
 */
export function useSimPending() {
  const inflight = useRef(false);
  const [pending, setPending] = useState(false);
  const run = async <T,>(fn: () => T | Promise<T>): Promise<T | undefined> => {
    if (inflight.current) return undefined;
    inflight.current = true;
    setPending(true);
    try {
      return await fn();
    } finally {
      inflight.current = false;
      setPending(false);
    }
  };
  return { pending, run };
}

/**
 * An icon-only control for dense rows (queue, draft). The label is the
 * accessible name. Instant feedback: on press it shows a pressed state and, when
 * the handler returns a promise, a spinner and a disabled state until it
 * settles (a synchronous ref guard blocks a double tap in the same frame).
 */
export function SimIconButton({
  label,
  onClick,
  pressed,
  primary = false,
  filled = false,
  disabled = false,
  busy = false,
  size = 36,
  width = 40,
  children,
}: {
  label: string;
  onClick: () => void | Promise<unknown>;
  pressed?: boolean;
  /** The row's main action: a compact accent-outlined secondary button. Solid cyan is reserved for `filled`. */
  primary?: boolean;
  /** Solid accent fill: only the selected / next player's action (one per list), never every row. */
  filled?: boolean;
  disabled?: boolean;
  busy?: boolean;
  /** Height in px (also the width unless `width` is set). */
  size?: number;
  width?: number;
  children: ReactNode;
}) {
  const { pending, run } = useSimPending();
  const on = primary || filled || pressed;
  const working = busy || pending;
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      aria-busy={working || undefined}
      disabled={disabled || working}
      onClick={(event) => {
        event.stopPropagation();
        void run(onClick);
      }}
      className="inline-flex shrink-0 items-center justify-center"
      style={{
        width: width ?? size,
        height: size,
        borderRadius: "var(--radius-control)",
        border: `var(--border-width-default) solid ${on ? "var(--color-accent)" : "transparent"}`,
        background: filled ? "var(--color-accent-strong)" : primary || pressed ? "var(--color-accent-soft)" : "var(--color-surface-muted)",
        color: filled ? "var(--color-on-accent)" : on ? "var(--color-accent)" : "var(--color-text-secondary)",
        opacity: disabled && !working ? 0.5 : 1,
        cursor: disabled || working ? "default" : "pointer",
        transition: "transform 90ms ease-out",
      }}
    >
      {working ? <span aria-hidden="true" className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" /> : children}
    </button>
  );
}

/** Projection + range stat for trailing slots. */
export function SimProjection({ player }: { player: SimGamePlayer }) {
  return <SimStat label="Proj" value={simProjText(player)} />;
}

/**
 * The shared sheet shell (pqv-* classes: backdrop, glass modal, grab handle,
 * close X) the other detail sheets use, with Escape and scroll lock.
 */
export function SimSheet({ title, onClose, children, labelledBy = "sim-sheet-title" }: { title: string; onClose: () => void; children: ReactNode; labelledBy?: string }) {
  const { sheetRef, sheetStyle, backdropStyle } = useSheetDragDismiss<HTMLDivElement>({ onDismiss: onClose });
  // One pop-up at a time (lib/overlayStack.ts): scroll lock, history and layering belong to the overlay runtime.
  const overlay = useOverlay({ title, onClose });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && overlayStack.isTop(overlay.id)) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, overlay.id]);
  const modalRef = useRef<HTMLDivElement>(null);
  const visible = !overlay.hidden;
  useEffect(() => {
    // Focus moves into the dialog whenever it is the visible pop-up and returns to the trigger on close.
    if (!visible) return;
    const previous = document.activeElement as HTMLElement | null;
    modalRef.current?.focus({ preventScroll: true });
    return () => previous?.focus?.({ preventScroll: true });
  }, [visible]);
  const sheet = (
    <div
      className="pqv-backdrop"
      data-testid="sim-sheet-backdrop"
      style={backdropStyle}
      hidden={overlay.hidden}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) overlay.closeAll();
      }}
    >
      <div
        ref={(node) => {
          modalRef.current = node;
          sheetRef.current = node;
        }}
        tabIndex={-1}
        className="pqv-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        style={{ outline: "none", ...sheetStyle }}
      >
        <SheetHandle />
        <OverlayBack overlay={overlay} />
        <SheetCloseButton label={`Close ${title}`} onClose={overlay.closeAll} />
        <div className="pqv-scroll">
          <h2 id={labelledBy} className="sr-only">
            {title}
          </h2>
          {children}
        </div>
      </div>
    </div>
  );
  // Portaled to <body>: a position:fixed backdrop inside a transformed or
  // filtered ancestor (the game's enter-rise cards, glass panels) is
  // positioned against that ancestor, not the viewport, which pushed the
  // claim dialog off-screen for players far down a long list.
  return typeof document === "undefined" ? sheet : createPortal(sheet, document.body);
}

/** The free-preview strip over a game; nothing for Pro. */
export function SimPreviewBanner({ preview }: { preview: SimGamePreview | null | undefined }) {
  const line = simGamePreviewLine(preview);
  return (
    <Presence show={Boolean(line)} variant="collapse">
      {line ? (
        <AccentCard accent="var(--color-premium)" compact as="div">
          <div className="flex items-center gap-2">
            <ToneBadge label="1 free season" color="var(--color-premium)" size="xs" />
            <p className="text-xs flex-1 min-w-0" data-testid="sim-preview-line" style={{ color: "var(--color-text-secondary)" }}>
              {line}
            </p>
          </div>
        </AccentCard>
      ) : null}
    </Presence>
  );
}

/**
 * The Sim's one notice entry point. Every `ctx.notify` message (a roster-limit refusal, "Trade completed", a failed action) used
 * to draw as a card at the top of the page, out of sight once you had scrolled. It now goes to the pinned banner
 * (SimNoticeBannerHost, components/SimMoments) and this component draws nothing: it hands each new message over and clears the
 * owner's state, so the same words twice in a row banner twice. The banner owns dismissal and the 6s / 8s timing.
 */
export function SimNotice({ message, tone = "warning", onDismiss }: { message: string; tone?: SimGameTone; onDismiss?: () => void }) {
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
export function SimSideLabel({ side, note }: { side: "give" | "get"; note?: string }) {
  // Give is neutral grey (no red verdicts); Get stays green.
  const color = side === "give" ? "var(--color-text-muted)" : simToneColor("success");
  return (
    <p className="flex items-center gap-1 text-xs  font-extrabold" style={{ color, letterSpacing: "var(--letter-spacing-badge)" }}>
      <ReviewGlyphIcon glyph="trade" size={14} />
      {side === "give" ? "You give" : "You get"}
      {note ? <span className="normal-case font-medium" style={{ color: "var(--color-text-muted)" }}>{note}</span> : null}
    </p>
  );
}

/** Previous / next page controls. */
export function SimPager({ page, pages, onPage }: { page: number; pages: number; onPage: (page: number) => void }) {
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-between gap-2">
      <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </Button>
      <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
        Page {page} of {pages}
      </span>
      <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Color and glyph building blocks shared by every game screen

/**
 * A minimal sim player from a shared-template player ref (id, name, position, team, age, photo id). The player sheet
 * fetches the full detail by id, so a trade asset, a recap row or a draft cell can open it without holding the whole row.
 */
export function simPlayerFromRef(ref: { id?: string | null; name: string; position?: string | null; team?: string | null; age?: number | null; headshotId?: string | null }): SimGamePlayer {
  return { id: String(ref.id ?? ""), name: ref.name, pos: (ref.position ?? "WR") as SimGamePlayer["pos"], team: ref.team ?? null, age: ref.age ?? null, headshot_id: ref.headshotId ?? null, adp: null, projection: 0 } as SimGamePlayer;
}

/** Opens the game's own player sheet; provided once by the game screen so a chip can fall back to it. */
/** Whether the game under this tree is a real NFL league (set by SimOpenersProvider): its player rows draw no projection. */
export const SimRealContext = createContext(false);
export const SimOpenPlayerContext = createContext<((player: SimGamePlayer) => void) | null>(null);

/** Opens the team scouting sheet. Provided once by the game screen; a team link outside it is plain text. */
export const SimTeamOpenContext = createContext<((teamId: string) => void) | null>(null);

/**
 * THE sim opener scope: every player / team / pick tap inside it opens the SIM sheets (sim player id, sim PQV), never the
 * real-NFL Player Quick View. It wraps the game screen AND the sheets the game opens (team scouting report, player sheet,
 * pick sheet), because a sheet rendered outside it falls back to the real PQV and looks a fictional sim player up in real
 * data ("Player Score -", "No market value yet"). Any new sim surface renders under this provider.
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
  size = "chip",
  suffix,
  className = "",
  bold = true,
  hideName = false,
  stacked = false,
}: {
  teamId: string | null | undefined;
  name: string;
  isYou?: boolean;
  size?: SimTeamSize;
  suffix?: ReactNode;
  className?: string;
  bold?: boolean;
  /** Logo only (the name is printed beside it); the tap target keeps the name for screen readers. */
  hideName?: boolean;
  /** Logo above the name, centered (the matchup header). */
  stacked?: boolean;
}) {
  const open = useContext(SimTeamOpenContext);
  const body = <SimTeamIdentity name={name} seat={teamId} size={size} stacked={stacked} isYou={isYou} suffix={suffix} bold={bold} hideName={hideName} />;
  if (!open || !teamId) return <span className={`inline-flex min-w-0 ${className}`}>{body}</span>;
  return (
    <button
      type="button"
      onClick={() => open(teamId)}
      className={`tap-link inline-flex min-w-0 ${stacked ? "" : "text-left"} ${className}`}
      style={{ minHeight: "var(--touch-target-min)" }}
    >
      {body}
      <span className="sr-only">{hideName ? `${name}. Open team` : ". Open team"}</span>
    </button>
  );
}

/**
 * A summary-first card: the shared CompactModule with a tinted glyph title and
 * an always-visible summary. Open by default on desktop (two columns have the
 * room) and closed on phones unless `openOnPhone`; the player's own toggle is
 * remembered per `id`.
 */
export function SimFold({
  id,
  glyph,
  tone = "accent",
  title,
  summary,
  parts,
  openOnPhone = false,
  children,
  testId,
}: {
  id: string;
  glyph: SimGlyphName;
  tone?: SimGameTone;
  title: string;
  /** Legacy right-aligned node. Prefer `parts`. */
  summary?: ReactNode;
  /** The collapsed summary line (key numbers and status): a collapsed fold is never an empty header. */
  parts?: ReadonlyArray<CompactPart | null | undefined | false | "">;
  openOnPhone?: boolean;
  children: ReactNode;
  testId?: string;
}) {
  const wide = useSimWide();
  return (
    <CompactModule
      id={`${id}`}
      testId={testId}
      accent={simToneColor(tone)}
      defaultOpen={wide || openOnPhone}
      label={title}
      parts={parts}
      summary={summary}
      title={title}
      iconNode={<SimGlyph name={glyph} size={18} />}
      tone={tone === "accent" || tone === "success" || tone === "warning" || tone === "danger" ? tone : "muted"}
    >
      {children}
    </CompactModule>
  );
}

/** "See all (n more)" toggle under a previewed list. */
export function SimSeeAll({ hidden, expanded, onToggle, noun }: { hidden: number; expanded: boolean; onToggle: () => void; noun?: string }) {
  if (hidden <= 0 && !expanded) return null;
  return (
    <button
      type="button"
      className="tap-link self-start text-xs font-bold"
      style={{ color: "var(--color-accent)", minHeight: "var(--touch-target-min)" }}
      aria-expanded={expanded}
      onClick={onToggle}
    >
      {simSeeAllLabel(hidden, expanded, noun)}
    </button>
  );
}

/** Section title with a tinted glyph, on the shared SectionHeading. */
export function SimSectionTitle({
  glyph,
  tone = "accent",
  children,
  note,
  action,
  id,
}: {
  glyph: SimGlyphName;
  tone?: SimGameTone;
  children: ReactNode;
  note?: string;
  action?: ReactNode;
  id?: string;
}) {
  const title = (
    <span className="inline-flex items-center gap-2">
      <span className="inline-flex" style={{ color: simToneColor(tone) }}>
        <SimGlyph name={glyph} size={16} />
      </span>
      {children}
    </span>
  );
  return (
    <SectionHeading id={id} action={action} note={note}>
      {title}
    </SectionHeading>
  );
}

/** Green up / red down text for a points change. */
export function SimTrend({ delta, suffix = "" }: { delta: number | null | undefined; suffix?: string }) {
  const t = simTrendText(delta);
  return (
    <span className="inline-flex items-center gap-0.5 font-bold tabular-nums" style={{ color: simToneColor(t.tone) }} data-testid="sim-trend">
      {t.arrow ? <span aria-hidden="true" style={{ fontSize: "0.65em" }}>{t.arrow}</span> : null}
      {t.text}
      {suffix}
    </span>
  );
}

/** A compact photo + name + status chip for dense two-column surfaces (matchup, cover lists). */
export function SimMiniPlayer({
  player,
  align = "left",
  extra,
  onOpen,
  size = 28,
}: {
  /** @deprecated Names never wrap: they shorten to "F. Lastname" when tight (PlayerName). */
  wrap?: boolean;
  player: SimGamePlayer;
  align?: "left" | "right";
  extra?: ReactNode;
  onOpen?: (player: SimGamePlayer) => void;
  size?: number;
}) {
  const hurt = player.status === "out";
  const bye = player.status === "bye";
  const listed = simGameDayLabel(player);
  const body = (
    <span className={`flex w-full min-w-0 items-center gap-2 ${align === "right" ? "flex-row-reverse text-right" : ""}`}>
      <PlayerAvatar playerId={simHeadshotId(player)} name={player.name} position={player.pos} team={player.team} size={size} />
      <span className="flex min-w-0 flex-1 flex-col leading-tight">
        <PlayerName name={player.name} className="text-xs font-bold" style={{ color: hurt || bye ? "var(--color-text-muted)" : undefined, textDecoration: hurt ? "line-through" : undefined }} />
        <span className={`flex items-center gap-1 text-caption ${align === "right" ? "justify-end" : ""}`} style={{ color: "var(--color-text-muted)" }}>
          {hurt ? <SimToneBadge label="Out" tone="danger" /> : bye ? <SimToneBadge label="Bye" tone="warning" /> : listed ? <SimToneBadge label={listed} tone={listed === "Doubtful" ? "danger" : "warning"} /> : <span className="min-w-0 break-words">{player.team ?? "FA"}</span>}
          {extra}
        </span>
      </span>
    </span>
  );
  if (!onOpen) return <span className="block min-w-0">{body}</span>;
  return (
    <button type="button" className="block w-full min-w-0 text-left" style={{ minHeight: "var(--touch-target-min)" }} onClick={() => onOpen(player)}>
      {body}
      <span className="sr-only">. Open player details</span>
    </button>
  );
}
