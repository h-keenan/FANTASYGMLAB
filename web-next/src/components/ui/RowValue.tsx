import type { ReactNode } from "react";

import { Money } from "@/components/Money";

export type RowValueTone = "default" | "money" | "success" | "danger" | "warning";

const COLOR: Record<RowValueTone, string> = {
  default: "var(--color-text-primary)",
  money: "var(--color-success)",
  success: "var(--color-success)",
  danger: "var(--color-danger)",
  warning: "var(--color-warning)",
};

/**
 * THE trailing number of a player row (module 3): ONE plain number, 17 bold, in the normal text colour, with a small muted 12 label
 * under it ("Value", "Overall", "Projected"). Colour only when it means something that already has a colour: green for money and a
 * positive change, red for an injury, yellow for Questionable. Twin of mobile/src/components/RowValue.tsx.
 */
export function RowValue({ value, label, tone = "default", testId = "row-trailing" }: { value: ReactNode; label?: ReactNode; tone?: RowValueTone; testId?: string }) {
  return (
    <span className="flex shrink-0 flex-col items-end" data-testid={testId}>
      <span className="font-bold tabular-nums leading-snug" style={{ fontSize: "var(--text-title-sm)", color: COLOR[tone] }}>{typeof value === "string" ? <Money>{value}</Money> : value}</span>
      {label ? <span className="leading-4" style={{ fontSize: "var(--text-caption)", color: "var(--color-text-muted)" }}>{label}</span> : null}
    </span>
  );
}
