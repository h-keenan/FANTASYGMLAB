import type { CSSProperties } from "react";

import { normalizeTagTone, PRIMITIVE_TEST_IDS, type TagTone } from "@/lib/uiPrimitives";

/**
 * Small rounded status tag, sentence case (batch-1 primitive; twin of mobile/src/components/Tag.tsx, same props and
 * test id). Green positive, amber caution, neutral, accent. Never red: any red-ish tone is mapped to amber by
 * `normalizeTagTone`. One fact per tag, two per row at most. The text wraps instead of clipping.
 */
const TONE_VAR: Record<TagTone, string> = {
  positive: "var(--color-success)",
  caution: "var(--color-warning)",
  neutral: "var(--color-text-secondary)",
  accent: "var(--color-accent)",
};

export function Tag({ label, tone = "neutral", style, testId = PRIMITIVE_TEST_IDS.tag }: { label: string; tone?: TagTone | string; style?: CSSProperties; testId?: string }) {
  const color = TONE_VAR[normalizeTagTone(tone)];
  return (
    <span
      data-testid={testId}
      className="inline-flex max-w-full self-start px-2.5 py-0.5 text-label font-semibold"
      style={{
        borderRadius: "var(--radius-pill)",
        background: `color-mix(in srgb, ${color} 16%, transparent)`,
        color: `color-mix(in srgb, ${color} 85%, var(--color-text-primary))`,
        ...style,
      }}
    >
      {label}
    </span>
  );
}
