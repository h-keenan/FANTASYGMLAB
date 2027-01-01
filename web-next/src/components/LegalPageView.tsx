import { PublicPageHeader } from "@/components/PublicPageHeader";
import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { ButtonLink } from "@/components/Button";
import { PublicSections } from "@/components/PublicProse";
import legalContent from "@/data/legalContent.json";
import { BRAND_NAME } from "@/lib/brand";
import { SUPPORT_EMAIL } from "@/lib/support";
import { absoluteUrl } from "@/lib/seo/site";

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
      <PublicPageHeader title={page.title} kicker={page.kicker} lede={`${page.note} Last updated ${CONTENT.lastUpdated}.`} />

      <PublicSections sections={page.sections} openFirstOnly testId="legal-sections" />

      <ButtonLink href={`mailto:${SUPPORT_EMAIL}`} variant="primary" fullWidth data-testid="legal-contact">
        Email {SUPPORT_EMAIL}
      </ButtonLink>
    </main>
  );
}
