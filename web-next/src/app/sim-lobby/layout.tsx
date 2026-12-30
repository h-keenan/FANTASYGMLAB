import type { Metadata } from "next";
import type { ReactNode } from "react";

import { BRAND_NAME } from "@/lib/brand";
import { OG_IMAGE } from "@/lib/seo/site";

// Friend lobbies are signed-in pages, and an invite link carries a private code: the title and the share preview are the same
// generic ones for every lobby (nothing about the lobby, its members or its code), and the page stays out of search.
const TITLE = `Play with friends · ${BRAND_NAME}`;
const DESCRIPTION = "Draft and play a Fantasy Sim season with friends. Open your invite link to join.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  robots: { index: false, follow: false },
  openGraph: { title: TITLE, description: DESCRIPTION, siteName: BRAND_NAME, type: "website", images: [OG_IMAGE] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: [OG_IMAGE.url] },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
