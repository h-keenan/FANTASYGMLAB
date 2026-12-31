"use client";

import { GlyphChip } from "@/components/SimSetupParts";
import { ExpandRow } from "@/components/ui/ExpandRow";
import type { RuleRow } from "@/lib/simFriendRules";

/**
 * League rules, draft choices and settings as ONE list design: a glyph, a short name on the left, a short value on the right. A row whose
 * server sentence says more than the value opens on tap (the shared ExpandRow); the rest are plain lines. Used by the lobby, the invite
 * page, the running league and the commissioner page. Mobile twin: mobile/src/components/SimRuleRows.tsx.
 */
export function RuleRows({ rows, testId, ariaLabel }: { rows: Pick<RuleRow, "key" | "glyph" | "label" | "value" | "detail">[]; testId?: string; ariaLabel: string }) {
  if (rows.length === 0) return null;
  return (
    <ul className="m-0 flex list-none flex-col p-0 [&>li+li]:border-t [&>li+li]:border-[var(--color-border)]" aria-label={ariaLabel} data-testid={testId}>
      {rows.map((row) => (
        <ExpandRow
          key={row.key}
          leading={<GlyphChip glyph={row.glyph} size={32} />}
          title={row.label}
          value={row.value}
          valueWrap
          label={`${row.label}: ${row.value}`}
          testId={`rule-row-${row.key}`}
        >
          {row.detail ? <p className="text-sm" data-testid={`rule-detail-${row.key}`}>{row.detail}</p> : undefined}
        </ExpandRow>
      ))}
    </ul>
  );
}
