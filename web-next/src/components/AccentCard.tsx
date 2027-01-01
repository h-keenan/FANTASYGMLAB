import type { CSSProperties, ReactNode, Ref } from "react";

/**
 * The one content card: plain frosted glass (radius 20, the same rim on every side, NO coloured side bar) with the same padding
 * everywhere (`p-4`, `gap-3`). `compact` is the denser `p-3 gap-1` form for short fact cards. `accent` is kept for the callers
 * that still pass a semantic colour: it is no longer drawn as a bar, it is only exposed as `data-accent` (the meaning has to be
 * carried by an icon tile tint, a tag or words inside the card). Twin of mobile/src/components/AccentCard.tsx.
 */
export function AccentCard({
  accent,
  compact = false,
  glow = false,
  as: Tag = "article",
  className = "",
  style,
  children,
  ref,
  ...rest
}: {
  accent?: string;
  compact?: boolean;
  /** Urgent / immediate-action card: the shared premium glow. Use sparingly (one or two per screen). */
  glow?: boolean;
  as?: "article" | "section" | "div";
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
  ref?: Ref<HTMLElement>;
  "data-highlighted"?: string;
  "data-testid"?: string;
}) {
  return (
    <Tag
      ref={ref as Ref<HTMLDivElement>}
      className={`glass-surface flex flex-col ${compact ? "gap-1 p-3" : "gap-3 p-4"} ${glow ? "premium-glow-card " : ""}${className}`.trim()}
      data-accent={accent}
      style={style}
      {...rest}
    >
      {children}
    </Tag>
  );
}
