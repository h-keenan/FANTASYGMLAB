import Link from "next/link";
import type { Metadata } from "next";

import { BRAND_NAME } from "@/lib/brand";
import { absoluteUrl } from "@/lib/seo/site";
import { SUPPORT_EMAIL, supportMailto } from "@/lib/support";
import { PublicPageHeader } from "@/components/PublicPageHeader";
import { PublicSections } from "@/components/PublicProse";

/**
 * Public support / contact page, shared by /support and /contact (one copy of
 * the text). The only real contact channel in the repo is SUPPORT_EMAIL
 * (lib/support.ts, same address as the legal pages), so that is the only one
 * shown. No auth gate.
 */

export const SUPPORT_DESCRIPTION = `Get help with ${BRAND_NAME}: billing, your account, connecting a league, or anything that looks wrong.`;

export function supportMetadata(path: string, title: string): Metadata {
  return {
    title: `${title} | ${BRAND_NAME}`,
    description: SUPPORT_DESCRIPTION,
    // /contact and /support are the same page; both point search engines at /support.
    alternates: { canonical: absoluteUrl("/support") },
    openGraph: { title: `${title} | ${BRAND_NAME}`, description: SUPPORT_DESCRIPTION, url: absoluteUrl(path) },
  };
}

const TOPICS = [
  "Billing, cancellation or a charge you do not recognize",
  "Signing in or changing your account",
  "Connecting a league or a roster that looks wrong",
  "Deleting your account or your data",
  "Anything else that looks broken",
] as const;

const RELATED_LINKS = [
  { href: "/pricing", label: "Pricing" },
  { href: "/refund", label: "Refunds and cancellation" },
  { href: "/terms", label: "Terms of Use" },
  { href: "/privacy", label: "Privacy Policy" },
] as const;

/** The iPhone app opens /support/app: the same page, without the Pricing link (an iPhone app never leads to buying on the web). */
export function relatedLinks(inApp: boolean) {
  return inApp ? RELATED_LINKS.filter((link) => link.href !== "/pricing") : RELATED_LINKS;
}

export function SupportPageView({ heading, inApp = false }: { heading: string; inApp?: boolean }) {
  return (
    <main className="page-shell page-shell-prose">
      <PublicPageHeader title={heading} lede={SUPPORT_DESCRIPTION} />

      <PublicSections
        testId="support-sections"
        sections={[
          {
            title: "Email us",
            extra: (
              <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>
                Write to{" "}
                <a href={supportMailto({ topic: "support_page" })} className="underline" style={{ color: "var(--color-accent)" }}>
                  {SUPPORT_EMAIL}
                </a>
                . Include the email on your account and what you were doing when it went wrong.
              </p>
            ),
          },
          { title: "What we can help with", bullets: TOPICS },
          {
            title: "Related pages",
            extra: (
              <ul className="m-0 flex flex-col gap-1.5 pl-5 list-disc">
                {relatedLinks(inApp).map((link) => (
                  <li key={link.href} className="text-sm">
                    <Link href={link.href} className="underline" style={{ color: "var(--color-text-secondary)" }}>
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            ),
          },
        ]}
      />
    </main>
  );
}
