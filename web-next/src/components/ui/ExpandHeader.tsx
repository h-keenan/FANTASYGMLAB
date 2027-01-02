import { Facts } from "@/components/ui/Facts";
import type { ReactNode } from "react";

import { TabGlyph } from "@/components/TabGlyph";
import type { CompactTone } from "@/lib/compactModule";
import { topicVar } from "@/lib/destinationAccent";
import type { TabIconName } from "@/lib/tabIcons";
import { TILE_GLYPH, TILE_RADIUS, TILE_SIZE, TILE_TINT, TILE_TINT_NEUTRAL, topicForIcon, type Topic } from "@/lib/topicColors";

/** Every expandable row on every page is at least this tall (px), so a stack of them has one rhythm. */
export const EXPAND_ROW_MIN_HEIGHT = 58;

export const EXPAND_TONE_COLOR: Record<CompactTone, string> = {
  success: "var(--color-success)",
  danger: "var(--color-danger)",
  warning: "var(--color-warning)",
  muted: "var(--color-text-muted)",
  accent: "var(--color-accent)",
  action: "var(--color-action)",
};

/**
 * THE icon tile frame (docs/ui-patterns.md, "Topic colours"): a rounded square of the shared size (36, radius 11), filled with the shared tint of
 * `color`, no outline, so the tint is what you see first. IconTile, the Account rows and the Sim setup chip all
 * draw through it. `neutral` is the grey tone, which keeps a softer tint so its glyph still reaches 3:1.
 */
export function IconTileFrame({ color, size = TILE_SIZE, neutral = false, testId = "expand-tile", children }: { color: string; size?: number; neutral?: boolean; testId?: string; children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      data-testid={testId}
      className="inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size, boxSizing: "border-box", borderRadius: TILE_RADIUS, background: `color-mix(in srgb, ${color} ${neutral ? TILE_TINT_NEUTRAL : TILE_TINT}%, transparent)`, color }}
    >
      {children}
    </span>
  );
}

/** The tinted rounded icon tile: the shared frame around a real registry glyph (no emoji). */
export function IconTile({ icon, tone, topic, size = TILE_SIZE, children }: { icon?: TabIconName; /** A state colour (success, warning, ...). Wins over the topic, so a warning or success glyph keeps its meaning. */ tone?: CompactTone; /** The page topic (lib/topicColors.ts) that sets the glyph colour. Left out, a registry glyph with a topic of its own (Players, Trades, ...) wears that one. */ topic?: Topic; size?: number; /** A custom glyph (the sim set) in place of a registry icon. */ children?: ReactNode }) {
  const color = tone ? EXPAND_TONE_COLOR[tone] : topicVar(topic ?? topicForIcon(icon) ?? "today");
  return (
    <IconTileFrame color={color} size={size} neutral={tone === "muted"}>
      {children ?? (icon ? <TabGlyph name={icon} size={size === TILE_SIZE ? TILE_GLYPH : Math.round((size * 0.625) / 4) * 4} /> : null)}
    </IconTileFrame>
  );
}

/** The one value chip on the right of a row ("TE -13.7", "42%", "3/9"): the number that matters, in a soft pill. `wrap` is for words (a rule's value): the chip shares the line, right-aligned, and the text wraps instead of being cut off. */
export function ValueChip({ children, tone, wrap = false }: { children: ReactNode; tone?: CompactTone; wrap?: boolean }) {
  const color = tone ? EXPAND_TONE_COLOR[tone] : "var(--color-text-primary)";
  return (
    <span
      data-testid="expand-value"
      className={`${wrap ? "min-w-0 max-w-[55%] break-words text-right" : "shrink-0 whitespace-nowrap"} text-sm font-extrabold tabular-nums`}
      style={{ color, padding: "4px 10px", borderRadius: wrap ? "var(--radius-control)" : "var(--radius-pill, 999px)", background: "color-mix(in srgb, var(--color-text-primary) 7%, transparent)" }}
    >
      {children}
    </span>
  );
}

/** The chevron's width, kept free by rows that do not open. */
export const EXPAND_CHEVRON_WIDTH = 14;

export function ExpandChevron({ open }: { open: boolean }) {
  return (
    <svg aria-hidden="true" width={EXPAND_CHEVRON_WIDTH} height={EXPAND_CHEVRON_WIDTH} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" className="ml-auto shrink-0" data-testid="compact-chevron" data-open={open ? "true" : "false"} style={{ color: "var(--color-text-muted)", transform: open ? "rotate(180deg)" : "none", transition: "transform var(--motion-fast, 160ms) ease" }}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

/**
 * The inside of every expandable row (docs/ui-patterns.md, "Expandable row"): icon tile, regular-weight title, ONE
 * truncated summary line, ONE value chip, chevron. The caller owns the button / link around it (aria-expanded etc).
 */
export function ExpandHeaderFace({
  icon,
  iconNode,
  tone,
  topic,
  title,
  summary,
  value,
  valueTone,
  open,
  showChevron = true,
  leading,
  info,
  wrapSummary = true,
  wrapTitle = true,
}: {
  icon: TabIconName;
  /** A custom glyph drawn inside the tile instead of `icon`. */
  iconNode?: ReactNode;
  tone?: CompactTone;
  /** The page topic that colours the tile glyph (see IconTile). */
  topic?: Topic;
  title: ReactNode;
  summary?: ReactNode;
  value?: ReactNode;
  valueTone?: CompactTone;
  open: boolean;
  showChevron?: boolean;
  /** Replaces the icon tile (a player avatar on a player row). */
  leading?: ReactNode;
  info?: ReactNode;
  /** The summary wraps onto more lines (default): it names teams, players and figures, and nothing is ever cut off with an ellipsis. Pass false only for a one-line strip with no names. */
  wrapSummary?: boolean;
  /** The title wraps (default); a long headline or team name reads in full. */
  wrapTitle?: boolean;
}) {
  return (
    <>
      {leading ?? <IconTile icon={icon} tone={tone} topic={topic}>{iconNode}</IconTile>}
      {/* min-w-[6rem]: the title never gets less than this (a column of single letters); the chip and chevron wrap under it instead. */}
      <span className="flex min-w-[6rem] flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className={`min-w-0 ${wrapTitle ? "break-words" : "truncate"} text-title-sm font-semibold leading-tight`} style={{ color: "var(--color-text-primary)" }}>
            {title}
          </span>
          {info}
        </span>
        {summary ? (
          <span className={`${wrapSummary ? "break-words" : "truncate"} text-body-sm leading-snug`} style={{ color: "var(--color-text-secondary)" }} data-testid="compact-summary">
            {typeof summary === "string" ? <Facts text={summary} /> : summary}
          </span>
        ) : null}
      </span>
      {value != null && value !== "" ? <ValueChip tone={valueTone}>{value}</ValueChip> : null}
      {showChevron ? <ExpandChevron open={open} /> : null}
    </>
  );
}

/** The expanded content's panel: a subtly tinted surface under the row, never another card. */
export function ExpandPanel({ tone = "accent", children }: { tone?: CompactTone; children: ReactNode }) {
  return (
    <div data-testid="expand-panel" className="flex flex-col gap-3 px-3 py-3 max-[359.98px]:px-2" style={{ borderRadius: 12, background: `color-mix(in srgb, ${EXPAND_TONE_COLOR[tone]} 5%, transparent)` }}>
      {children}
    </div>
  );
}
