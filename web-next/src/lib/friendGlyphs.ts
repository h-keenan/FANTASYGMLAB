/**
 * Line glyphs for the beginner league screens (sports, ways to play, link, shield, people). 24x24 grid, stroked with the caller's
 * colour at 1.75, round caps and joins: the same drawing rules as lib/iconPaths.ts, kept in their own table so the shared icon set
 * stays as it is. Every shape is path data only (circles are written as two arcs) so web (inline svg) and the app (react-native-svg)
 * draw exactly the same thing. Byte-identical lib twin (scripts/check_lib_twins.mjs).
 */
export const FRIEND_GLYPH_NAMES = ["football", "basketball", "baseball", "hockey", "people", "ticket", "practice", "link", "shield", "calendar", "trophy", "bolt", "flag", "sprout", "bars"] as const;
export type FriendGlyphName = (typeof FRIEND_GLYPH_NAMES)[number];

/** A circle as path data, so every glyph is a list of plain paths. */
function disc(cx: number, cy: number, r: number): string {
  return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
}

export const FRIEND_GLYPHS: Record<FriendGlyphName, string[]> = {
  football: ["M4.2 19.8C3 14.5 7 6.8 12.8 4.6c3.2-1.2 6-.6 6.6 0 .6.6 1.2 3.4-.1 6.8C17 17.2 9.5 21.2 4.2 19.8z", "M9.5 14.5l5-5M11.7 16.2l.9-.9M8 12.7l.9-.9M13.7 11.7l.9-.9"],
  basketball: [disc(12, 12, 9), "M3 12h18M12 3v18", "M6 5.7c3 3.3 3 9.3 0 12.6M18 5.7c-3 3.3-3 9.3 0 12.6"],
  baseball: [disc(12, 12, 9), "M7.2 4.6c2.6 3 2.6 11.8 0 14.8M16.8 4.6c-2.6 3-2.6 11.8 0 14.8"],
  hockey: ["M5 9c0-1.7 3.1-3 7-3s7 1.3 7 3-3.1 3-7 3-7-1.3-7-3z", "M5 9v5c0 1.7 3.1 3 7 3s7-1.3 7-3V9"],
  people: [disc(9, 8, 3), "M3.5 19c0-3 2.4-5 5.5-5s5.5 2 5.5 5", disc(17, 9, 2.3), "M16.2 14c2.8-.3 4.8 1.4 4.8 4"],
  ticket: ["M4 8a2 2 0 012-2h12a2 2 0 012 2v2a2 2 0 000 4v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2a2 2 0 000-4z", "M14.5 7.5v1.5M14.5 11.25v1.5M14.5 15v1.5"],
  practice: ["M7 8h10a4 4 0 014 4v2a3 3 0 01-5.2 2L14.5 14.5h-5L8.2 16A3 3 0 013 14v-2a4 4 0 014-4z", "M8.5 10.5v3M7 12h3"],
  link: ["M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1", "M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"],
  calendar: ["M5 6h14a1 1 0 011 1v11a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1z", "M4 10.5h16M8 4v4M16 4v4"],
  trophy: ["M8 4h8v5.5a4 4 0 01-8 0z", "M8 6H5v1.5A3 3 0 008 10.5M16 6h3v1.5a3 3 0 01-3 3", "M12 13.5V17M8.5 20h7M10 17h4"],
  bolt: ["M13.5 3L5.5 13.5h6L10.5 21l8-10.5h-6z"],
  flag: ["M6 3.5V21", "M6 4.5h11.5l-2.5 3.8 2.5 3.7H6"],
  sprout: ["M12 21v-8", "M12 13c0-3.3-2.4-5.5-6-5.5 0 3.6 2.4 5.5 6 5.5z", "M12 15c0-2.8 2-4.7 5.5-4.7 0 3.2-2 4.7-5.5 4.7z"],
  bars: ["M6 20v-6M12 20V6M18 20v-10"],
  shield: ["M12 3l7 3v5.5c0 4.3-3 7.8-7 9.5-4-1.7-7-5.2-7-9.5V6z", "M9 12l2.2 2.2L15.2 10"],
};
