import type { CSSProperties } from "react";

import { FRIEND_GLYPHS, type FriendGlyphName } from "@/lib/friendGlyphs";

/** One beginner-league line glyph (lib/friendGlyphs.ts), tinted by the parent's text colour. Decorative. Mobile twin: mobile/src/components/friends/FriendGlyph.tsx. */
export function FriendGlyph({ name, size = 24 }: { name: FriendGlyphName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" style={{ display: "inline-block", flexShrink: 0 }} data-glyph={name}>
      {FRIEND_GLYPHS[name].map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}

/** A glyph in a round well, as drawn on the beginner screens (48 for choices, 40 inline). */
export function GlyphWell({ name, size = 48, tone }: { name: FriendGlyphName; size?: number; tone?: "accent" }) {
  const style: CSSProperties = {
    width: size,
    height: size,
    borderRadius: "var(--radius-pill, 999px)",
    background: "color-mix(in srgb, var(--color-text-primary) 10%, transparent)",
    color: tone === "accent" ? "var(--color-accent)" : "var(--color-text-secondary)",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  };
  return (
    <span style={style} aria-hidden="true">
      <FriendGlyph name={name} size={Math.round(size * 0.5)} />
    </span>
  );
}
