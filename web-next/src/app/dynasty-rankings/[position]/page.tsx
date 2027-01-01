import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AppCta, SeoPageShell } from "@/components/seo/SeoChrome";
import { PillRow } from "@/components/PillRow";
import { RankingsBoard } from "@/components/seo/RankingsBoard";
import { RankingsMoves } from "@/components/seo/RankingsMoves";
import { indexablePlayerSlugs, isRankingsIndexable, RANKINGS_ROWS } from "@/lib/seo/content";
import { itemListLd, webPageLd } from "@/lib/seo/jsonld";
import { fetchBoard, fetchPublicRatingHistory, formatUpdated, playersAt, type PublicPlayer } from "@/lib/seo/publicValues";
import { biggestMoves, groupTiers, ratingChange, type BoardRow } from "@/lib/seo/rankingsBoard";
import {
  absoluteUrl,
  parsePosition,
  PLAYER_PATH,
  POSITION_NAMES,
  RANKINGS_PATH,
  SEO_POSITIONS,
  type SeoPosition,
  OG_IMAGE,
} from "@/lib/seo/site";

// Daily ISR. No build-time params: pages are generated on first request
// (the value API is not guaranteed reachable at build time) and then cached.
export const revalidate = 86400; // daily ISR (segment config must be a literal)
export const dynamicParams = true;
export function generateStaticParams() {
  return [];
}

async function load(position: SeoPosition) {
  // The Superflex board feeds the expanded row's other-format rank; a failure there must not take the page down.
  const [oneQb, superflex] = await Promise.all([fetchBoard("1qb"), fetchBoard("superflex").catch(() => null)]);
  const names = POSITION_NAMES[position];
  const players = playersAt(oneQb, names.upper).slice(0, RANKINGS_ROWS);
  return { oneQb, superflex, players, names };
}

/** `count` is the number of players the page really lists, so the title and description never promise a top 50 it does not show. */
function copy(position: SeoPosition, year: number, count: number) {
  const names = POSITION_NAMES[position];
  return {
    title: `Dynasty ${names.upper} Rankings ${year}: Top ${count} ${names.plural} by Value`,
    description: `Dynasty ${names.upper} rankings with value, age and workload trend for the top ${count} ${names.plural}, updated daily from FantasyDesk's player valuations.`,
  };
}

export async function generateMetadata({ params }: { params: Promise<{ position: string }> }): Promise<Metadata> {
  const key = parsePosition((await params).position);
  if (!key) return { robots: { index: false, follow: false } };
  const { oneQb, players } = await load(key);
  const { title, description } = copy(key, new Date(oneQb.source_updated_at).getUTCFullYear(), players.length);
  const url = absoluteUrl(RANKINGS_PATH(key));
  if (!isRankingsIndexable(players)) return { robots: { index: false, follow: false } };
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, type: "website", siteName: "FantasyDesk", images: [OG_IMAGE] },
    twitter: { card: "summary_large_image", title, description, images: [OG_IMAGE.url] },
  };
}

/** Stored rating history for the leading rows only (server-side, cached with the page), so the week change is real data. */
const HISTORY_ROWS = 40;
const HISTORY_BATCH = 10;
async function weekChanges(players: readonly PublicPlayer[]): Promise<Map<string, number | null>> {
  const out = new Map<string, number | null>();
  const lead = players.slice(0, HISTORY_ROWS);
  for (let i = 0; i < lead.length; i += HISTORY_BATCH) {
    await Promise.all(
      lead.slice(i, i + HISTORY_BATCH).map(async (p) => {
        out.set(p.player_id, ratingChange(await fetchPublicRatingHistory(p.player_id, 30)));
      }),
    );
  }
  return out;
}

export default async function DynastyRankingsPage({ params }: { params: Promise<{ position: string }> }) {
  const key = parsePosition((await params).position);
  if (!key) notFound();
  const { oneQb, superflex, players, names } = await load(key);
  if (!isRankingsIndexable(players)) notFound();

  const slugs = indexablePlayerSlugs(oneQb, superflex);
  const sfById = new Map((superflex?.players ?? []).map((p) => [p.player_id, p]));
  const changes = await weekChanges(players);
  const rows: BoardRow[] = players.map((player) => {
    const sf = sfById.get(player.player_id);
    return {
      rank: player.position_rank,
      player,
      slug: slugs.get(player.player_id) ?? null,
      other: sf ? { value: sf.score, rank: sf.position_rank } : null,
      weekDelta: changes.get(player.player_id) ?? null,
    };
  });
  const tiers = groupTiers(rows);
  const moves = biggestMoves(rows);

  const updated = formatUpdated(oneQb.source_updated_at);
  const { title, description } = copy(key, new Date(oneQb.source_updated_at).getUTCFullYear(), players.length);
  const path = RANKINGS_PATH(key);
  const intro =
    key === "qb"
      ? `The top ${players.length} dynasty quarterbacks ranked by FantasyDesk value in a 12-team PPR 1QB league, with the Superflex value alongside because quarterbacks gain the most when a second QB can start.`
      : `The top ${players.length} dynasty ${names.plural} ranked by FantasyDesk value in a 12-team PPR 1QB league. Players are grouped into tiers, with age, where each sits on his position's age curve and the model's workload trend shown for every player.`;

  return (
    <SeoPageShell
      crumbs={[
        { name: "FantasyDesk", path: "/" },
        { name: "Dynasty tools", path: "/dynasty-tools" },
        { name: `${names.upper} rankings`, path },
      ]}
      kicker="Dynasty rankings"
      title={title}
      intro={intro}
      updated={updated}
      nudge={{ text: `See these ${names.plural} ranked for your league and roster`, campaign: "rankings_page", content: key }}
      jsonLd={[
        webPageLd({ name: title, description, path, dateModified: oneQb.source_updated_at }),
        itemListLd({
          name: title,
          path,
          items: rows.map((r) => ({ name: r.player.name, path: r.slug ? PLAYER_PATH(r.slug) : undefined })),
        }),
      ]}
    >
      <PillRow
        variant="fill"
        ariaLabel="Position"
        active={key}
        options={SEO_POSITIONS.map((p) => ({ label: POSITION_NAMES[p].upper, value: p, href: RANKINGS_PATH(p) }))}
      />
      <RankingsMoves moves={moves} />
      <RankingsBoard tiers={tiers} otherLabel="Superflex" positionUpper={names.upper} />
      <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
        Value is FantasyDesk&apos;s dynasty score on a scale that tops out around 10,000, for a 12-team PPR league. See{" "}
        <Link href="/methodology" className="underline">
          how we value players
        </Link>
        .
      </p>
      <AppCta
        title="Rankings for your league, not a generic one"
        body={`These are default-settings values. FantasyDesk re-values every ${names.singular} for your league's scoring and roster, then tells you which trades and waiver moves to make.`}
        campaign="rankings_page"
        content={key}
      />
    </SeoPageShell>
  );
}
