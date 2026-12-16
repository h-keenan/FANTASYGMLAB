import type { Metadata } from "next";

import { PricingEntry } from "@/components/PricingEntry";
import { BRAND_NAME } from "@/lib/brand";
import { absoluteUrl } from "@/lib/seo/site";

const DESCRIPTION = `${BRAND_NAME} Pro plans and prices. Free to start; upgrade whenever you are ready and cancel anytime.`;

export const metadata: Metadata = {
  title: `Pricing | ${BRAND_NAME}`,
  description: DESCRIPTION,
  alternates: { canonical: absoluteUrl("/pricing") },
  openGraph: { title: `Pricing | ${BRAND_NAME}`, description: DESCRIPTION, url: absoluteUrl("/pricing") },
};

export default function PricingPage() {
  return <PricingEntry />;
}
