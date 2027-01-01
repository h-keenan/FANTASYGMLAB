import { TabGlyph } from "@/components/TabGlyph";
import { topicVar } from "@/lib/destinationAccent";
import type { TabIconName } from "@/lib/tabIcons";
import { TILE_GLYPH, type Topic } from "@/lib/topicColors";
import type { ReactNode } from "react";

import { PRIMITIVE_TEST_IDS } from "@/lib/uiPrimitives";

/**
 * Sentence-case page title at the 34px `--text-display` size (batch-1 primitive; twin of mobile/src/components/TitleKit.tsx).
 * No caps, no eyebrow. Renders the page's h1.
 */
export function LargeTitle({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <h1
      id={id}
      data-testid={PRIMITIVE_TEST_IDS.largeTitle}
      className="font-bold"
      style={{ fontSize: "var(--text-display)", lineHeight: "var(--text-display--line-height)", letterSpacing: "-0.02em", color: "var(--color-text-primary)" }}
    >
      {children}
    </h1>
  );
}

/**
 * Sentence-case section heading with an optional right slot (a count, a link). The older SectionHeading stays for
 * pages not yet migrated; this is the default for new and restyled pages.
 */
export function SectionTitle({ children, right, count, id, style, icon, topic }: { children: ReactNode; right?: ReactNode; /** Optional count on the right (15px muted): "9" on Starters. */ count?: ReactNode; id?: string; style?: React.CSSProperties; /** A registry glyph before the title, in the topic colour. Only for a title that stands alone or heads a card; never beside a player photo. */ icon?: TabIconName; /** The page topic (lib/topicColors.ts) that colours `icon`. */ topic?: Topic }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2
        id={id}
        data-testid={PRIMITIVE_TEST_IDS.sectionTitle}
        className={icon ? "flex min-w-0 items-center gap-2 font-bold" : "min-w-0 font-bold"}
        style={{ fontSize: "var(--text-title)", lineHeight: "var(--text-title--line-height)", letterSpacing: "-0.01em", color: "var(--color-text-primary)", ...style }}
      >
        {icon ? (
          <span aria-hidden="true" className="inline-flex shrink-0" style={{ color: topicVar(topic ?? "today") }}>
            <TabGlyph name={icon} size={TILE_GLYPH} />
          </span>
        ) : null}
        {icon ? <span className="min-w-0">{children}</span> : children}
      </h2>
      {right || count != null ? (
        <div className="flex shrink-0 items-center gap-2">
          {count != null ? <span data-testid="section-count" className="text-body font-normal tabular-nums" style={{ color: "var(--color-text-muted)" }}>{count}</span> : null}
          {right}
        </div>
      ) : null}
    </div>
  );
}
