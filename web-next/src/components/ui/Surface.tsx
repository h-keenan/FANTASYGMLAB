"use client";

import type { CSSProperties, ReactNode } from "react";

import { normalizeSurfacePadding, normalizeSurfaceVariant, PRIMITIVE_TEST_IDS, SURFACE_PADDING, type SurfacePadding, type SurfaceVariant } from "@/lib/uiPrimitives";

import "./ui.css";

/**
 * THE card (kit foundation; twin of mobile/src/components/GlassCard.tsx, same prop names). One glass surface, radius 20
 * (`--radius-panel`), the frosted `.glass-surface` fill and rim. New screens use this instead of a per-feature card.
 *
 *   variant  "default" | "primary". `primary` is the ONE accent-glow module of a screen. Never on tiles, rows or lists.
 *   padding  "none" | "sm" | "md" | "lg" (0, 8, 12, 16). Use "none" when the card holds a ListRow group.
 *   onPress  makes the whole surface one button (min 44px). Without it the surface is a plain container.
 *
 * Each Surface carries its own backdrop blur, so do not stack or repeat it inside a long list: put the rows in ONE Surface.
 */
export function Surface({
  variant = "default",
  open = false,
  padding = "md",
  onPress,
  ariaLabel,
  className = "",
  style,
  children,
  testId = PRIMITIVE_TEST_IDS.surface,
}: {
  variant?: SurfaceVariant;
  /** An open section: plain content under a hairline, no fill, border or radius (the Apple dark default for page content). */
  open?: boolean;
  padding?: SurfacePadding;
  onPress?: () => void;
  /** Spoken name when the surface is a button. */
  ariaLabel?: string;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
  testId?: string;
}) {
  const classes = `${open ? "open-section" : "glass-surface"}${!open && normalizeSurfaceVariant(variant) === "primary" ? " glass-surface--primary" : ""}${onPress ? " kit-surface-tap" : ""} ${className}`.trim();
  const pad = SURFACE_PADDING[normalizeSurfacePadding(padding)];
  const box: CSSProperties = { ...(open ? { paddingBlock: pad, paddingInline: 0 } : { padding: pad }), ...(onPress ? { minHeight: "var(--touch-target-min)" } : null), ...style };
  if (onPress) {
    return (
      <button type="button" data-testid={testId} className={classes} style={box} onClick={onPress} aria-label={ariaLabel}>
        {children}
      </button>
    );
  }
  return (
    <div data-testid={testId} className={classes} style={box}>
      {children}
    </div>
  );
}
