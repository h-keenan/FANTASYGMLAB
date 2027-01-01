import type { Metadata } from "next";
import Link from "next/link";

import { AppCta, NothingToRank, SeoPageShell } from "@/components/seo/SeoChrome";
import { ValueTable, type ValueRow } from "@/components/seo/ValueTable";
import { indexablePlayerSlugs } from "@/lib/seo/content";
import { itemListLd, webPageLd } from "@/lib/seo/jsonld";
import { fetchBoard, formatUpdated } from "@/lib/seo/publicValues";
import { absoluteUrl, CHART_PATH, OG_IMAGE, PLAYER_PATH, RANKINGS_PATH } from "@/lib/seo/site";
import { MIN_ROOKIES, rookieRows } from "@/lib/seo/rookies";
import { ROOKIE_RANKINGS_PATH, rookieContentInSeason, seasonMoment } from "@/lib/seasonalLanding";

// Season-gated: only after the NFL draft through the start of the season, and only when the public value board
// actually contains a rookie class. Otherwise the page renders a noindex notice instead of an empty ranking.
// Rendered per request (the value fetches are cached for a day by fetch itself): the build cannot reach the API,
// and the season gate must follow the clock rather than freeze at build time.
export const dynamic = "force-dynamic";

async function load() {
  const moment = seasonMoment();
  if (!rookieContentInSeason(moment)) return { moment, oneQb: null, superflex: null, rookies: [], live: false as const };
  // In season, a failed board read throws (like the sibling ranking routes): a wrong "opens after the draft" page is never served as
  // an answer, marked noindex, or remembered. Only a board that was read and truly has no class yet renders the notice.
  const [oneQb, superflex] = await Promise.all([fetchBoard("1qb"), fetchBoard("superflex")]);
  const rookies = rookieRows(oneQb, superflex);
  return { moment, oneQb, superflex, rookies, live: rookies.length >= MIN_ROOKIES };
}

export async function generateMetadata(): Promise<Metadata> {
  const { moment, live } = await load();
  const year = moment.season + 1;
  const title = `Dynasty Rookie Rankings ${year}: Top Rookies by Dynasty Value`;
  const description = "The incoming rookie class ranked by dynasty value in 1QB and Superflex leagues, with position, team and age. Updated daily.";
  const url = absoluteUrl(ROOKIE_RANKINGS_PATH);
  return {
    title,
    description,
    alternates: { canonical: url },
    robots: live ? undefined : { index: false, follow: true },
    openGraph: { title, description, url, type: "website", siteName: "FantasyDesk", images: [OG_IMAGE] },
    twitter: { card: "summary_large_image", title, description, images: [OG_IMAGE.url] },
  };
}

export default async function DynastyRookieRankingsPage() {
  const { moment, oneQb, superflex, rookies, live } = await load();
  const year = moment.season + 1;
  const title = `Dynasty Rookie Rankings ${year}`;
  const crumbs = [
    { name: "FantasyDesk", path: "/" },
    { name: "Dynasty tools", path: "/dynasty-tools" },
    { name: "Rookie rankings", path: ROOKIE_RANKINGS_PATH },
  ];

  if (!live || !oneQb) {
    return (
      <SeoPageShell
        crumbs={crumbs}
        kicker="Dynasty rookies"
        title={title}
        intro="Rookie rankings open after the NFL draft, once the class has teams and values."
        jsonLd={[]}
      >
        <NothingToRank
          text="Nothing to rank yet. Until the draft, look at the players who are ranked now."
          links={[
            { href: RANKINGS_PATH("rb"), label: "Dynasty RB rankings" },
            { href: RANKINGS_PATH("wr"), label: "Dynasty WR rankings" },
            { href: CHART_PATH, label: "Dynasty trade value chart" },
          ]}
        />
        <AppCta title="Scout the class in the app" body="College scouting and Draft Center help you plan your rookie draft." campaign="rookie_rankings_page" />
      </SeoPageShell>
    );
  }

  const slugs = indexablePlayerSlugs(oneQb, superflex);
  const rows: ValueRow[] = rookies.map((r, i) => ({
    rank: i + 1,
    player: r.player,
    slug: slugs.get(r.player.player_id) ?? null,
    extra: r.superflex ? { value: r.superflex.score, rank: r.superflex.overall_rank } : null,
  }));
  const description = "The incoming rookie class ranked by dynasty value in 1QB and Superflex leagues.";

  return (
    <SeoPageShell
      crumbs={crumbs}
      kicker="Dynasty rookies"
      title={title}
      intro={`The ${rows.length} highest-valued first-year players on our public dynasty board, ranked by value in a 12-team PPR 1QB league, with the Superflex value alongside.`}
      updated={formatUpdated(oneQb.source_updated_at)}
      nudge={{ text: "Plan your rookie draft around your own picks", campaign: "rookie_rankings_page" }}
      jsonLd={[
        webPageLd({ name: title, description, path: ROOKIE_RANKINGS_PATH, dateModified: oneQb.source_updated_at }),
        itemListLd({ name: title, path: ROOKIE_RANKINGS_PATH, items: rows.map((r) => ({ name: r.player.name, path: r.slug ? PLAYER_PATH(r.slug) : undefined })) }),
      ]}
    >
      <ValueTable rows={rows} valueHeader="Value" extraHeader="Superflex" caption="Dynasty rookie rankings" />
      <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
        A rookie here is a player with no prior NFL seasons on the value board. Values are default 12-team PPR settings and move with landing spot and
        depth chart news.{" "}
        <Link href="/methodology" className="underline">
          How we value players
        </Link>
        .
      </p>
      <AppCta
        title="Rank rookies for your league"
        body="FantasyDesk values the class for your league's settings and your roster needs, then tells you who to take with your pick."
        campaign="rookie_rankings_page"
      />
    </SeoPageShell>
  );
}
