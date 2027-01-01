import type { ReactNode } from "react";

import { ExpandRow } from "@/components/ui/ExpandRow";
import { legalSectionIcon, legalSectionId, splitBulletLeadIn } from "@/lib/legalSections";

/**
 * THE body of a public text page (Support and Contact, Methodology, Terms, Privacy, Refunds): a stack of section cards, each one
 * `ExpandRow` (icon, title, chevron) over the same text style (small secondary text, bullets in a list, a bold lead-in label where a
 * bullet already has one). PublicPageHeader is the page's one header; this is its one body, so the five pages read as one kind of
 * page. It only lays text out: it never adds, removes or rewrites a word of the source copy (legal text comes from modules/legal_pages.py).
 */

export interface ProseSection {
  title: string;
  paragraphs?: readonly string[];
  bullets?: readonly string[];
  /** Custom content after the paragraphs and bullets (a mailto link, a list of links). */
  extra?: ReactNode;
}

/** One section's full text, verbatim: paragraphs, then bullets with the lead-in label in bold. */
export function PublicSectionBody({ section }: { section: ProseSection }) {
  const paragraphs = section.paragraphs ?? [];
  const bullets = section.bullets ?? [];
  return (
    <>
      {paragraphs.map((paragraph) => (
        <p key={paragraph} className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>
          {paragraph}
        </p>
      ))}
      {bullets.length > 0 ? (
        <ul className="m-0 flex flex-col gap-1.5 pl-5 list-disc">
          {bullets.map((bullet) => {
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
      {section.extra}
    </>
  );
}

/**
 * The section cards. `openFirstOnly` opens only the first (a long document such as Terms); otherwise every section starts open, so a
 * short page and every crawler read all of its text. The noscript copy keeps closed sections readable without JavaScript.
 */
export function PublicSections({ sections, openFirstOnly = false, testId = "public-sections" }: { sections: readonly ProseSection[]; openFirstOnly?: boolean; testId?: string }) {
  return (
    <>
      <ul className="m-0 flex list-none flex-col gap-3 p-0" data-testid={testId}>
        {sections.map((section, index) => (
          <ExpandRow
            key={section.title}
            testId={`legal-section-${legalSectionId(section.title)}`}
            className="onboarding-glass px-3"
            icon={legalSectionIcon(section.title)}
            title={section.title}
            label={section.title}
            defaultOpen={openFirstOnly ? index === 0 : true}
          >
            <PublicSectionBody section={section} />
          </ExpandRow>
        ))}
      </ul>
      {openFirstOnly ? (
        <noscript>
          {sections.map((section) => (
            <section key={section.title} className="flex flex-col gap-2">
              <h2 style={{ font: "var(--type-section-title)" }}>{section.title}</h2>
              <PublicSectionBody section={section} />
            </section>
          ))}
        </noscript>
      ) : null}
    </>
  );
}
