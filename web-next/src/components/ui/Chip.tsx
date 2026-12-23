"use client";

import type { ReactNode } from "react";

import { PRIMITIVE_TEST_IDS } from "@/lib/uiPrimitives";

import "./ui.css";

/**
 * THE filter chip (kit foundation; twin of mobile/src/components/Chip.tsx, same props). Pill, 44px target
 * (`--touch-target-min`), semibold label, bold + cyan tint when selected (`aria-pressed`), dimmed and inert when disabled,
 * the global focus ring and press feedback. For "All / QB / RB / WR" style filters. A short two-to-four option switch is a
 * SegmentedControl, not a row of chips.
 */
export function Chip({
  children,
  selected = false,
  disabled = false,
  onPress,
  testId = PRIMITIVE_TEST_IDS.chip,
}: {
  children: ReactNode;
  selected?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  testId?: string;
}) {
  return (
    <button type="button" data-testid={testId} className="kit-chip" aria-pressed={selected} disabled={disabled} onClick={onPress}>
      {children}
    </button>
  );
}
