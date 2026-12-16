import type { Metadata } from "next";

import { FirstLeagueGuide } from "@/components/FirstLeagueGuide";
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
      <FirstLeagueGuide />
    </main>
  );
}
