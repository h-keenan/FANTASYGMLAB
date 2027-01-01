import type { Metadata } from "next";
import Link from "next/link";

import { AppCta, SeoPageShell } from "@/components/seo/SeoChrome";
import { itemListLd, webPageLd } from "@/lib/seo/jsonld";
import { fetchBoard } from "@/lib/seo/publicValues";
import { fetchPlayoffSos, hasUsableSos } from "@/lib/seo/playoffSos";
import { MIN_ROOKIES, rookieRows } from "@/lib/seo/rookies";
import { playoffSosInSeason, PLAYOFF_SOS_PATH, ROOKIE_RANKINGS_PATH, rookieContentInSeason, seasonMoment } from "@/lib/seasonalLanding";
import { absoluteUrl, CHART_PATH, HUB_PATH, POSITION_NAMES, RANKINGS_PATH, SEO_POSITIONS, OG_IMAGE, TRADE_ANALYZER_PUBLIC_PATH } from "@/lib/seo/site";

export const revalidate = 86400; // daily ISR (segment config must be a literal)

const TITLE = "Dynasty Fantasy Football Tools: Rankings and Trade Value Chart";
const DESCRIPTION =
  "Free dynasty fantasy football tools from FantasyDesk: positional dynasty rankings, a free trade analyzer, a 1QB and Superflex trade value chart, and player value pages, refreshed daily.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: absoluteUrl(HUB_PATH) },
  openGraph: { title: TITLE, description: DESCRIPTION, url: absoluteUrl(HUB_PATH), type: "website", siteName: "FantasyDesk", images: [OG_IMAGE] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: [OG_IMAGE.url] },
};

type Tool = { href: string; name: string; blurb: string };

const BASE_TOOLS: Tool[] = [
  {
    href: TRADE_ANALYZER_PUBLIC_PATH,
    name: "Fantasy football trade analyzer",
    blurb: "Search players for both sides of a trade and get an instant value total and fair/winner verdict, for 1QB or Superflex, with or without tight end premium.",
  },
  ...SEO_POSITIONS.map((p) => ({
    href: RANKINGS_PATH(p),
    name: `Dynasty ${POSITION_NAMES[p].upper} rankings`,
    blurb: `The top ${POSITION_NAMES[p].plural} by dynasty value, with age and workload trend. Each name links to a player value page.`,
  })),
  {
    href: CHART_PATH,
    name: "Dynasty trade value chart",
    blurb: "The top 100 players with 1QB and Superflex values side by side.",
  },
  {
    href: "/methodology",
    name: "How we value players",
    blurb: "What goes into a FantasyDesk dynasty value: market prices, age, production and role.",
  },
];

/**
 * The season-gated pages, linked from the hub only while they have something real to show (the same rule the sitemap uses), so the
 * hub never sends a visitor (or a crawler) to an "opens after the draft" placeholder. A failed read simply leaves the link out.
 */
async function seasonalTools(): Promise<Tool[]> {
  const moment = seasonMoment();
  const out: Tool[] = [];
  if (rookieContentInSeason(moment)) {
    try {
      const [oneQb, superflex] = await Promise.all([fetchBoard("1qb"), fetchBoard("superflex").catch(() => null)]);
      if (rookieRows(oneQb, superflex).length >= MIN_ROOKIES) {
        out.push({ href: ROOKIE_RANKINGS_PATH, name: "Dynasty rookie rankings", blurb: "The incoming rookie class ranked by dynasty value in 1QB and Superflex leagues." });
      }
    } catch {
      // Value API unavailable: leave the link out.
    }
  }
  if (playoffSosInSeason(moment)) {
    try {
      if (hasUsableSos(await fetchPlayoffSos())) {
        out.push({ href: PLAYOFF_SOS_PATH, name: "Fantasy playoff schedule strength", blurb: "Which NFL teams have the easiest fantasy playoff schedules at QB, RB, WR and TE, ranked by points allowed to each position." });
      }
    } catch {
      // Leave the link out.
    }
  }
  return out;
}

export default async function DynastyToolsHub() {
  const TOOLS = [...BASE_TOOLS.slice(0, -1), ...(await seasonalTools()), BASE_TOOLS[BASE_TOOLS.length - 1]];
  return (
    <SeoPageShell
      crumbs={[
        { name: "FantasyDesk", path: "/" },
        { name: "Dynasty tools", path: HUB_PATH },
      ]}
      kicker="Dynasty tools"
      title={TITLE}
      intro="Every page here is built from the same player values FantasyDesk uses inside the app, for a default 12-team PPR dynasty league, and is refreshed once a day."
      nudge={{ text: "Use these on your own league, not a default one", campaign: "seo_page" }}
      jsonLd={[
        webPageLd({ name: TITLE, description: DESCRIPTION, path: HUB_PATH }),
        itemListLd({ name: TITLE, path: HUB_PATH, items: TOOLS.map((t) => ({ name: t.name, path: t.href })) }),
      ]}
    >
      <ul className="flex flex-col gap-3">
        {TOOLS.map((tool) => (
          <li key={tool.href} className="glass-surface flex flex-col gap-1 p-4">
            <Link href={tool.href} className="text-base font-bold underline" style={{ color: "var(--color-accent)" }}>
              {tool.name}
            </Link>
            <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
              {tool.blurb}
            </p>
          </li>
        ))}
      </ul>
      <AppCta
        title="Make it specific to your league"
        body="These tools use default settings. Connect your Sleeper league and FantasyDesk values every player for your scoring and roster, then recommends trades and waiver moves."
      />
    </SeoPageShell>
  );
}
