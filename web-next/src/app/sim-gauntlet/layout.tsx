import type { Metadata } from "next";
import type { ReactNode } from "react";

import { BRAND_NAME } from "@/lib/brand";

// Signed-in pages for one account's Gauntlet entry and place: generic title, out of search.
export const metadata: Metadata = {
  title: `The Gauntlet · ${BRAND_NAME}`,
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
