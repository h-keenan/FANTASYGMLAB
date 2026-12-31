import type { Metadata } from "next";
import type { ReactNode } from "react";

import { BRAND_NAME } from "@/lib/brand";
import { OG_IMAGE } from "@/lib/seo/site";

// The invite link carries a private league code. Naming the league in the chat preview would need the page's server render to read it from
// the API on every request (slower, and the one server address would share a single rate limit bucket for every link), so the title and
// the preview are the same good general ones for every invite, and the page stays out of search.
const TITLE = `You're invited to a Fantasy Sim league · ${BRAND_NAME}`;
const DESCRIPTION = "A friend saved you a seat. Make a free account, take your team and draft with them. No card needed.";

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
