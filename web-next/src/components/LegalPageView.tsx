import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";

import legalContent from "@/data/legalContent.json";
import { BRAND_NAME } from "@/lib/brand";
import { absoluteUrl } from "@/lib/seo/site";
import { Icon } from "@/components/ui/Icon";

/**
 * Shared renderer for every legal document. Used by /legal/[pageKey] and by the
 * short public aliases (/privacy, /terms, /refund), so there is exactly one copy
 * of the text (src/data/legalContent.json, generated from modules/legal_pages.py).
 * No auth gate: readable signed out.
 */

interface LegalSection {
  title: string;
  paragraphs: string[];
  bullets: string[];
}

interface LegalPage {
  title: string;
  kicker: string;
  note: string;
  sections: LegalSection[];
}

const CONTENT = legalContent as { lastUpdated: string; pages: Record<string, LegalPage> };

export const LEGAL_PAGE_KEYS = Object.keys(CONTENT.pages);

/** Metadata for a legal page; `path` is its canonical public path. */
export function legalMetadata(pageKey: string, path: string): Metadata {
  const page = CONTENT.pages[pageKey];
  if (!page) return {};
  return {
    title: `${page.title} | ${BRAND_NAME}`,
    description: page.note,
    alternates: { canonical: absoluteUrl(path) },
  };
}

export function LegalPageView({ pageKey }: { pageKey: string }) {
  const page = CONTENT.pages[pageKey];
  if (!page) notFound();

  return (
    <main className="page-shell page-shell-prose">
      <div className="flex flex-col gap-2">
        <Link href="/" className="text-xs font-bold uppercase inline-flex items-center gap-1 self-start min-h-[var(--touch-target-min)]" style={{ color: "var(--color-text-muted)", letterSpacing: "0.03em" }}>
          <Icon name="arrow-left" size="sm" /> FantasyDesk
        </Link>
        <p className="text-xs font-bold uppercase" style={{ color: "var(--color-accent)", letterSpacing: "0.03em" }}>
          {page.kicker}
        </p>
        <h1 style={{ font: "var(--font-page-title)" }}>{page.title}</h1>
        <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          {page.note} Last updated {CONTENT.lastUpdated}.
        </p>
      </div>

      <div className="flex flex-col gap-6">
        {page.sections.map((section) => (
          <div key={section.title} className="flex flex-col gap-2">
            <h2 style={{ font: "var(--type-section-title)" }}>{section.title}</h2>
            {section.paragraphs.map((paragraph) => (
              <p key={paragraph} className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
                {paragraph}
              </p>
            ))}
            {section.bullets.length > 0 ? (
              <ul className="flex flex-col gap-1.5 pl-5 list-disc">
                {section.bullets.map((bullet) => (
                  <li key={bullet} className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
                    {bullet}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ))}
      </div>
    </main>
  );
}
