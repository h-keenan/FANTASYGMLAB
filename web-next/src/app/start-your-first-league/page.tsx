import type { Metadata } from "next";

import { FirstLeagueGuide } from "@/components/FirstLeagueGuide";
import { JsonLd } from "@/components/seo/SeoChrome";
import { faqLd } from "@/lib/seo/jsonld";
import { GUIDE_FAQ } from "@/lib/seo/guideFaq";
import { GUIDE_COPY, GUIDE_WEB_PATH } from "@/lib/firstLeagueGuide";

export const metadata: Metadata = {
  title: GUIDE_COPY.title_web,
  description: GUIDE_COPY.intro,
  alternates: { canonical: GUIDE_WEB_PATH },
};

/** Public, no sign-in: the "Start your first league" guide (content in lib/firstLeagueGuide.ts, shared with the app). */
export default function StartYourFirstLeaguePage() {
  return (
    <main className="page-shell page-shell-prose">
      <JsonLd data={[faqLd(GUIDE_FAQ)]} />
      <FirstLeagueGuide />
    </main>
  );
}
