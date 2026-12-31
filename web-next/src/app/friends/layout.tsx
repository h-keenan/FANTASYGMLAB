import type { Metadata } from "next";
import type { ReactNode } from "react";

import { BRAND_NAME } from "@/lib/brand";
import { OG_IMAGE } from "@/lib/seo/site";

// Friends pages are signed-in pages and a friend link carries a private token: one generic title and share preview for every one of them
// (nothing about a person, a league or a code), and the pages stay out of search.
const TITLE = `Social · ${BRAND_NAME}`;
const DESCRIPTION = "Friends, chats and the trade feed: find friends, share your link and invite them to a Fantasy Sim league.";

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
