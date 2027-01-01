import type { Metadata } from "next";

import { PlayoffSosTables } from "@/components/seo/PlayoffSosTables";
import { AppCta, NothingToRank, SeoPageShell } from "@/components/seo/SeoChrome";
import { itemListLd, webPageLd } from "@/lib/seo/jsonld";
import { fetchPlayoffSos, hasUsableSos, rankedAt, SOS_POSITIONS, type PlayoffSos } from "@/lib/seo/playoffSos";
import { formatUpdated } from "@/lib/seo/publicValues";
import { absoluteUrl, CHART_PATH, OG_IMAGE, RANKINGS_PATH, TRADE_ANALYZER_PUBLIC_PATH } from "@/lib/seo/site";
import { playoffSosInSeason, PLAYOFF_SOS_PATH, seasonMoment } from "@/lib/seasonalLanding";

// Season-gated: indexable only while fantasy playoffs are the live question (weeks 9-17) AND the API returned
// a rated schedule. Otherwise the page still renders (no 404 for linked visitors) but is noindex and says why.
// Rendered per request (fetchPlayoffSos caches for an hour): the build cannot reach the API and the gate follows the clock.
export const dynamic = "force-dynamic";

const ROWS = 10;

async function load() {
  const moment = seasonMoment();
  const sos = await fetchPlayoffSos();
  const live = playoffSosInSeason(moment) && hasUsableSos(sos);
  return { moment, sos: live ? sos : null, live };
}

function weeksLabel(sos: PlayoffSos | null): string {
  const w = sos?.weeks ?? [15, 16, 17];
  return `Weeks ${w[0]} to ${w[w.length - 1]}`;
}

export async function generateMetadata(): Promise<Metadata> {
  const { sos, live } = await load();
  const season = sos?.season ?? seasonMoment().season;
  const title = `Fantasy Football Playoff Strength of Schedule ${season}: Best and Worst Matchups by Position`;
  const description = `Which NFL teams have the easiest fantasy playoff schedules at QB, RB, WR and TE? ${weeksLabel(sos)} opponents ranked by points allowed to each position.`;
  const url = absoluteUrl(PLAYOFF_SOS_PATH);
  return {
    title,
    description,
    alternates: { canonical: url },
    robots: live ? undefined : { index: false, follow: true },
    openGraph: { title, description, url, type: "website", siteName: "FantasyDesk", images: [OG_IMAGE] },
    twitter: { card: "summary_large_image", title, description, images: [OG_IMAGE.url] },
  };
}

export default async function PlayoffSosPage() {
  const { sos, live, moment } = await load();
  const title = `Fantasy Football Playoff Strength of Schedule ${sos?.season ?? moment.season}`;
  const crumbs = [
    { name: "FantasyDesk", path: "/" },
    { name: "Dynasty tools", path: "/dynasty-tools" },
    { name: "Playoff strength of schedule", path: PLAYOFF_SOS_PATH },
  ];

  if (!live || !sos) {
    return (
      <SeoPageShell
        crumbs={crumbs}
        kicker="Strength of schedule"
        title={title}
        intro="Playoff schedule rankings appear here once the fantasy playoffs are close and enough games have been played to rate every defense."
        jsonLd={[]}
      >
        <NothingToRank
          text="There is nothing to rank right now. Until the fantasy playoffs are close, these work all year."
          links={[
            { href: RANKINGS_PATH("qb"), label: "Dynasty QB rankings" },
            { href: TRADE_ANALYZER_PUBLIC_PATH, label: "Free trade analyzer" },
            { href: CHART_PATH, label: "Dynasty trade value chart" },
          ]}
        />
        <AppCta title="See your own team's schedule" body="Connect a league to see your players' matchups week by week." campaign="playoff_sos_page" />
      </SeoPageShell>
    );
  }

  const updated = formatUpdated(sos.generated_at);
  const description = `${weeksLabel(sos)} opponents ranked by points allowed to each position.`;
  const lists = SOS_POSITIONS.map((pos) => ({ pos, ranked: rankedAt(sos, pos) })).filter((l) => l.ranked.length > 0);

  return (
    <SeoPageShell
      crumbs={crumbs}
      kicker="Strength of schedule"
      title={title}
      intro={`${weeksLabel(sos)} are the usual fantasy playoff weeks. Here is which offenses face the softest and toughest defenses at each position, ranked from the opponents' points allowed this season.`}
      updated={updated}
      nudge={{ text: "See these matchups for your own players", campaign: "playoff_sos_page" }}
      jsonLd={[
        webPageLd({ name: title, description, path: PLAYOFF_SOS_PATH, dateModified: sos.generated_at }),
        ...lists.slice(0, 1).map((l) =>
          itemListLd({ name: `Easiest ${l.pos} playoff schedules`, path: PLAYOFF_SOS_PATH, items: l.ranked.slice(0, ROWS).map((r) => ({ name: r.team.team })) }),
        ),
      ]}
    >
      <PlayoffSosTables sos={sos} />
      <AppCta
        title="See your own players' matchups"
        body="This page ranks every team. FantasyDesk reads your roster, weighs the opponent and the weather, and tells you who to start in the playoffs."
        campaign="playoff_sos_page"
      />
    </SeoPageShell>
  );
}
