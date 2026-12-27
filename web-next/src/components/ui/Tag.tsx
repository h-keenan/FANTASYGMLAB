import type { CSSProperties } from "react";

import { normalizeTagTone, PRIMITIVE_TEST_IDS, type TagTone } from "@/lib/uiPrimitives";

/**
 * Plain status text (Apple dark: no pill, no fill), sentence case (batch-1 primitive; twin of mobile/src/components/Tag.tsx, same props and
 * test id). Green positive, amber caution, neutral, accent. Never red: any red-ish tone is mapped to amber by
 * `normalizeTagTone`. One fact per tag, two per row at most. A tag is ONE line that never wraps (labels are short on purpose), and `count`
 * makes it a round, centered count badge (min-width, tabular numerals) for a bare number such as the News total.
 */
const TONE_VAR: Record<TagTone, string> = {
  positive: "var(--color-success)",
  caution: "var(--color-warning)",
  neutral: "var(--color-text-secondary)",
  accent: "var(--color-accent)",
};

export function Tag({ label, tone = "neutral", count = false, style, testId = PRIMITIVE_TEST_IDS.tag }: { label: string; tone?: TagTone | string; count?: boolean; style?: CSSProperties; testId?: string }) {
  const color = TONE_VAR[normalizeTagTone(tone)];
  return (
    <span
      data-testid={testId}
      className={`inline-flex shrink-0 self-start items-center justify-center whitespace-nowrap py-0.5 text-label font-semibold ${count ? "tabular-nums" : ""}`}
      style={{
        color: `color-mix(in srgb, ${color} 85%, var(--color-text-primary))`,
        ...style,
      }}
    >
      {label}
    </span>
  );
}
