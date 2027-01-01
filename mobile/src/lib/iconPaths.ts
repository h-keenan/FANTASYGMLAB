import type { IconName } from "./iconNames";

/**
 * 24x24 grid path data for every icon in iconNames.ts. Byte-identical lib twin (scripts/check_lib_twins.mjs).
 * Outline elements are stroked (1.75, round caps and joins) with the caller's color; `filled` elements are
 * filled with that same color and not stroked. Web draws these with an inline <svg>, the app with react-native-svg.
 */
export type IconElement = { tag: "path" | "circle"; attrs: Record<string, string | number>; filled?: boolean };

const STAR = "M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1.1 5.9L12 17l-5.3 2.7 1.1-5.9L3.5 9.7l5.9-.8z";

export const ICON_PATHS: Record<IconName, IconElement[]> = {
  "chevron-right": [{ tag: "path", attrs: { d: "M9 5l7 7-7 7" } }],
  "chevron-left": [{ tag: "path", attrs: { d: "M15 5l-7 7 7 7" } }],
  "chevron-down": [{ tag: "path", attrs: { d: "M5 9l7 7 7-7" } }],
  "chevron-up": [{ tag: "path", attrs: { d: "M5 15l7-7 7 7" } }],
  "arrow-right": [{ tag: "path", attrs: { d: "M4 12h16M14 6l6 6-6 6" } }],
  "arrow-left": [{ tag: "path", attrs: { d: "M20 12H4M10 6l-6 6 6 6" } }],
  "arrow-up-right": [{ tag: "path", attrs: { d: "M7 17L17 7M8 7h9v9" } }],
  close: [{ tag: "path", attrs: { d: "M6 6l12 12M18 6L6 18" } }],
  check: [{ tag: "path", attrs: { d: "M5 12.5l4.5 4.5L19 7" } }],
  plus: [{ tag: "path", attrs: { d: "M12 5v14M5 12h14" } }],
  star: [{ tag: "path", attrs: { d: STAR } }],
  "star-filled": [{ tag: "path", attrs: { d: STAR }, filled: true }],
  info: [
    { tag: "circle", attrs: { cx: 12, cy: 12, r: 9 } },
    { tag: "path", attrs: { d: "M12 11v5.5" } },
    { tag: "circle", attrs: { cx: 12, cy: 7.8, r: 1 }, filled: true },
  ],
  dot: [{ tag: "circle", attrs: { cx: 12, cy: 12, r: 4.5 }, filled: true }],
  "dot-outline": [{ tag: "circle", attrs: { cx: 12, cy: 12, r: 4.5 } }],
  "trend-up": [{ tag: "path", attrs: { d: "M12 7l6 10H6z" }, filled: true }],
  "trend-down": [{ tag: "path", attrs: { d: "M12 17L6 7h12z" }, filled: true }],
  swap: [{ tag: "path", attrs: { d: "M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7" } }],
  more: [
    { tag: "circle", attrs: { cx: 5, cy: 12, r: 1.7 }, filled: true },
    { tag: "circle", attrs: { cx: 12, cy: 12, r: 1.7 }, filled: true },
    { tag: "circle", attrs: { cx: 19, cy: 12, r: 1.7 }, filled: true },
  ],
  search: [
    { tag: "circle", attrs: { cx: 11, cy: 11, r: 6.5 } },
    { tag: "path", attrs: { d: "M20 20l-4.2-4.2" } },
  ],
  share: [{ tag: "path", attrs: { d: "M12 15V4M8 8l4-4 4 4M6 11H5v9h14v-9h-1" } }],
  bell: [
    { tag: "path", attrs: { d: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" } },
    { tag: "path", attrs: { d: "M10.3 21a1.94 1.94 0 0 0 3.4 0" } },
  ],
  sort: [{ tag: "path", attrs: { d: "M8 20V5M4 9l4-4 4 4M16 4v15M12 15l4 4 4-4" } }],
  lock: [
    { tag: "path", attrs: { d: "M5.5 11h13v9h-13z" } },
    { tag: "path", attrs: { d: "M8.5 11V8a3.5 3.5 0 0 1 7 0v3" } },
  ],
  people: [
    { tag: "circle", attrs: { cx: 9, cy: 8, r: 3.5 } },
    { tag: "path", attrs: { d: "M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" } },
    { tag: "path", attrs: { d: "M15.5 4.6a3.5 3.5 0 0 1 0 6.8M18 14.4c2 .8 3.5 2.6 3.5 5.6" } },
  ],
  clock: [
    { tag: "circle", attrs: { cx: 12, cy: 12, r: 9 } },
    { tag: "path", attrs: { d: "M12 7v5l3.5 2" } },
  ],
  trophy: [
    { tag: "path", attrs: { d: "M7 4h10v5a5 5 0 0 1-10 0z" } },
    { tag: "path", attrs: { d: "M7 6H4v1.5A3.5 3.5 0 0 0 7.5 11M17 6h3v1.5a3.5 3.5 0 0 1-3.5 3.5" } },
    { tag: "path", attrs: { d: "M12 14v4M8.5 20h7" } },
  ],
  eye: [
    { tag: "path", attrs: { d: "M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" } },
    { tag: "circle", attrs: { cx: 12, cy: 12, r: 2.8 } },
  ],
  compare: [{ tag: "path", attrs: { d: "M8 3v18M16 3v18M3 8h10M11 16h10" } }],
  expand: [{ tag: "path", attrs: { d: "M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" } }],
  copy: [
    { tag: "path", attrs: { d: "M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1z" } },
    { tag: "path", attrs: { d: "M5 15V5a1 1 0 0 1 1-1h10" } },
  ],
  chat: [{ tag: "path", attrs: { d: "M4 5h16v11H9l-5 4z" } }],
  settings: [
    { tag: "path", attrs: { d: "M4 7.5h7.5M18.5 7.5h1.5M4 16.5h1.5M12.5 16.5h7.5" } },
    { tag: "circle", attrs: { cx: 15, cy: 7.5, r: 2.5 } },
    { tag: "circle", attrs: { cx: 9, cy: 16.5, r: 2.5 } },
  ],
};
