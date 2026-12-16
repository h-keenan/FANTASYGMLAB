import type { Metadata } from "next";

import { LEGAL_PAGE_KEYS, LegalPageView, legalMetadata } from "@/components/LegalPageView";

/** Terms and Privacy live canonically at /terms and /privacy; the other documents stay here. */
const CANONICAL_PATHS: Record<string, string> = { terms: "/terms", privacy: "/privacy", refund: "/refund" };

export function generateStaticParams() {
  return LEGAL_PAGE_KEYS.map((pageKey) => ({ pageKey }));
}

export async function generateMetadata({ params }: { params: Promise<{ pageKey: string }> }): Promise<Metadata> {
  const { pageKey } = await params;
  return legalMetadata(pageKey, CANONICAL_PATHS[pageKey] ?? `/legal/${pageKey}`);
}

export default async function LegalPage({ params }: { params: Promise<{ pageKey: string }> }) {
  const { pageKey } = await params;
  return <LegalPageView pageKey={pageKey} />;
}
