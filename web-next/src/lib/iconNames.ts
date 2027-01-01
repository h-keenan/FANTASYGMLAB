/**
 * Shared icon vocabulary (web + app). Byte-identical lib twin (scripts/check_lib_twins.mjs).
 * Generic UI affordances only; domain glyphs (tabs, trophies, crests) keep their own registries.
 * Paths live in iconPaths.ts; components: web-next/src/components/ui/Icon.tsx, mobile/src/components/Icon.tsx.
 */
export const ICON_NAMES = [
  "chevron-right",
  "chevron-left",
  "chevron-down",
  "chevron-up",
  "arrow-right",
  "arrow-left",
  "arrow-up-right",
  "close",
  "check",
  "plus",
  "star",
  "star-filled",
  "info",
  "dot",
  "dot-outline",
  "trend-up",
  "trend-down",
  "swap",
  "more",
  "search",
  "sort",
  "share",
  "bell",
  "lock",
  "people",
  "clock",
  "trophy",
  "eye",
  "compare",
  "expand",
  "copy",
  "chat",
  "settings",
] as const;

export type IconName = (typeof ICON_NAMES)[number];

/** sm beside caption/label/body-sm text, md beside body text and in rows, lg beside title text and up. */
export const ICON_SIZES = { sm: 16, md: 20, lg: 24 } as const;
export type IconSize = keyof typeof ICON_SIZES;
/** A pixel size is only legal when it is one of the tokens. */
export type IconPx = (typeof ICON_SIZES)[IconSize];

export const ICON_DEFAULT_SIZE: IconSize = "md";

export function resolveIconSize(size: IconSize | IconPx | undefined): IconPx {
  if (size === undefined) return ICON_SIZES[ICON_DEFAULT_SIZE];
  if (typeof size === "number") {
    const ok = (Object.values(ICON_SIZES) as number[]).includes(size);
    return ok ? size : ICON_SIZES[ICON_DEFAULT_SIZE];
  }
  return ICON_SIZES[size] ?? ICON_SIZES[ICON_DEFAULT_SIZE];
}

/** Drawing constants shared by both platforms (24 grid, outline weight, round caps and joins). */
export const ICON_GRID = 24;
export const ICON_STROKE_WIDTH = 1.75;

/**
 * Accessible name to use when the icon is the ONLY content of a control and the caller passes none.
 * Never put this on an icon that sits beside visible words.
 */
export const ICON_DEFAULT_LABEL: Record<IconName, string> = {
  "chevron-right": "Open",
  "chevron-left": "Back",
  "chevron-down": "Expand",
  "chevron-up": "Collapse",
  "arrow-right": "Next",
  "arrow-left": "Back",
  "arrow-up-right": "Opens elsewhere",
  close: "Close",
  check: "Done",
  plus: "Add",
  star: "Add to watchlist",
  "star-filled": "On watchlist",
  info: "More info",
  dot: "Status",
  "dot-outline": "Pending",
  "trend-up": "Up",
  "trend-down": "Down",
  swap: "Swap",
  more: "More options",
  search: "Search",
  sort: "Sort",
  lock: "Locked",
  share: "Share",
  bell: "Alerts",
  people: "People",
  clock: "Time",
  trophy: "Trophy",
  eye: "Watch",
  compare: "Compare",
  expand: "Full page",
  copy: "Copy",
  chat: "Chat",
  settings: "Settings",
};

export type IconA11y = { hidden: true } | { hidden: false; label: string };

/** Decorative by default; labelled (an image with a name) only when a non-empty label is passed. */
export function iconA11y(label?: string | null): IconA11y {
  const name = label?.trim();
  return name ? { hidden: false, label: name } : { hidden: true };
}
