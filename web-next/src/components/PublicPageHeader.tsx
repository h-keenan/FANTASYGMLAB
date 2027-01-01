import Link from "next/link";
import type { ReactNode } from "react";

import { Icon } from "@/components/ui/Icon";
import { BRAND_NAME } from "@/lib/brand";

/**
 * The one header of a public text page (Support and Contact, Methodology, Terms, Privacy, Refunds): a back link to the
 * landing page, an optional accent kicker, the page's h1 and one lede line. Every public page renders this, so they read
 * as one kind of page. The app's bar (AppHeader) names the page too (PUBLIC_PAGE_TITLE_BY_SEGMENT).
 */
export function PublicPageHeader({ title, kicker, lede }: { title: string; kicker?: string; lede?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2" data-testid="public-page-header">
      <Link href="/" className="text-xs font-bold inline-flex items-center gap-1 self-start min-h-[var(--touch-target-min)]" style={{ color: "var(--color-text-muted)", letterSpacing: "0.03em" }}>
        <Icon name="arrow-left" size="sm" /> {BRAND_NAME}
      </Link>
      {kicker ? (
        <p className="text-xs font-bold" style={{ color: "var(--color-accent)", letterSpacing: "0.03em" }}>
          {kicker}
        </p>
      ) : null}
      <h1 style={{ font: "var(--font-page-title)" }}>{title}</h1>
      {lede ? (
        <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
          {lede}
        </p>
      ) : null}
    </div>
  );
}
