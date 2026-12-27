import type { CSSProperties, ReactNode, Ref } from "react";

/**
 * The one open block (Apple dark: no card, no coloured rail, no glow): content under a hairline with the same vertical padding everywhere (`p-4`, `gap-3`). `compact`
 * is the denser `p-3 gap-1` form for short fact cards. `accent` is a CSS
 * color expression (a semantic token, never a raw hex).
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
  accent: string;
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
      className={`open-section flex flex-col ${compact ? "gap-1 py-3" : "gap-3 py-4"} ${className}`.trim()}
      style={{ borderTop: "1px solid var(--color-border)", ...style }}
      {...rest}
    >
      {children}
    </Tag>
  );
}
