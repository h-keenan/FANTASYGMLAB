import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { ButtonLink } from "@/components/Button";
import { ExpandRow } from "@/components/ui/ExpandRow";
import { Icon } from "@/components/ui/Icon";
import legalContent from "@/data/legalContent.json";
import { BRAND_NAME } from "@/lib/brand";
import { legalSectionIcon, legalSectionId, splitBulletLeadIn } from "@/lib/legalSections";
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

/** One section's full text, verbatim: paragraphs, then bullets with the lead-in label in bold. */
function SectionBody({ section }: { section: LegalSection }) {
  return (
    <>
      {section.paragraphs.map((paragraph) => (
        <p key={paragraph} className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>
          {paragraph}
        </p>
      ))}
      {section.bullets.length > 0 ? (
        <ul className="m-0 flex flex-col gap-1.5 pl-5 list-disc">
          {section.bullets.map((bullet) => {
            const split = splitBulletLeadIn(bullet);
            return (
              <li key={bullet} className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
                {split ? (
                  <>
                    <strong style={{ color: "var(--color-text-primary)" }}>{split.lead}</strong>
                    {split.sep}
                    {split.rest}
                  </>
                ) : (
                  bullet
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
    </>
  );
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

      <ul className="m-0 flex list-none flex-col gap-3 p-0" data-testid="legal-sections">
        {page.sections.map((section, index) => (
          <ExpandRow
            key={section.title}
            testId={`legal-section-${legalSectionId(section.title)}`}
            className="onboarding-glass px-3"
            icon={legalSectionIcon(section.title)}
            title={section.title}
            label={section.title}
            defaultOpen={index === 0}
          >
            <SectionBody section={section} />
          </ExpandRow>
        ))}
      </ul>
      {/* Closed sections are not in the server HTML; keep the full text readable without JavaScript. */}
      <noscript>
        {page.sections.map((section) => (
          <section key={section.title} className="flex flex-col gap-2">
            <h2 style={{ font: "var(--type-section-title)" }}>{section.title}</h2>
            <SectionBody section={section} />
          </section>
        ))}
      </noscript>

      <ButtonLink href={`mailto:${SUPPORT_EMAIL}`} variant="primary" fullWidth data-testid="legal-contact">
        Email {SUPPORT_EMAIL}
      </ButtonLink>
    </main>
  );
}
