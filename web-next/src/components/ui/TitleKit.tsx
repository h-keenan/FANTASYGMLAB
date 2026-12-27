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
 * The shared page header row: the large title with the page's tab control. The tabs sit beside the title only when they fit
 * (15rem minimum); otherwise they drop to their own full-width row under it. The title never wraps. Used by every page that
 * pairs a title with a view switch (Trade Hub, Rankings, News), so none of them re-solves the narrow-phone case.
 */
export function PageHeaderRow({ title, tabs, testId, tabsBasis, oneLine }: { title: ReactNode; tabs?: ReactNode; testId?: string; tabsBasis?: string; oneLine?: boolean }) {
  return (
    <div className="page-head" data-testid={testId} data-one-line={oneLine ? "" : undefined}>
      <div className="page-head-title">{title}</div>
      {tabs ? <div className="page-head-tabs" style={tabsBasis ? { flexBasis: tabsBasis } : undefined}>{tabs}</div> : null}
    </div>
  );
}

/**
 * Sentence-case section heading with an optional right slot (a count, a link). The older SectionHeading stays for
 * pages not yet migrated; this is the default for new and restyled pages.
 */
export function SectionTitle({ children, right, id, style }: { children: ReactNode; right?: ReactNode; id?: string; style?: React.CSSProperties }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2
        id={id}
        data-testid={PRIMITIVE_TEST_IDS.sectionTitle}
        className="min-w-0 font-bold"
        style={{ fontSize: "var(--text-title)", lineHeight: "var(--text-title--line-height)", letterSpacing: "-0.01em", color: "var(--color-text-primary)", ...style }}
      >
        {children}
      </h2>
      {right ? <div className="shrink-0">{right}</div> : null}
    </div>
  );
}
