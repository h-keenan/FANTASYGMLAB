import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { PlayerHeroPanel } from "@/components/player/PlayerHeroPanel";
import { PlayerSectionRows } from "@/components/player/PlayerSectionRows";
import { PlayerStatTiles } from "@/components/player/PlayerStatTiles";
import { PlayerTrendCard } from "@/components/player/PlayerTrendCard";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { PositionBadge } from "@/components/PositionBadge";
import { CompactModule } from "@/components/ui/CompactModule";
import { Delta } from "@/components/ui/Delta";
import { posAccentStyle } from "@/lib/playerPresentation";
import { AppCta, ConnectNudge, SeoPageShell } from "@/components/seo/SeoChrome";
import { heroSubline, peakRatingTile, playerSections, valueTile, vsTradeTile, workloadTile, type PlayerTile } from "@/lib/playerPage";
import { tierTextLabel } from "@/lib/playerTier";
import { indexablePlayerSlugs, isPlayerPageIndexable, neighbors, playerDescription, playerFactEntries, trendLabel } from "@/lib/seo/content";
import { webPageLd } from "@/lib/seo/jsonld";
import { fetchBoard, fetchPublicRatingHistory, formatUpdated, PLAYER_PAGE_LIMIT } from "@/lib/seo/publicValues";
import {
  absoluteUrl,
  parsePosition,
  PLAYER_PATH,
  POSITION_NAMES,
  RANKINGS_PATH,
  OG_IMAGE,
} from "@/lib/seo/site";
import { findPlayerBySlug } from "@/lib/seo/slug";

// Top ~300 players by dynasty value. Generated on first request, cached daily
// (ISR); an unknown slug, a player outside the top 300, or a player without
// enough real data is a 404, never a placeholder page.
export const revalidate = 86400; // daily ISR (segment config must be a literal)
export const dynamicParams = true;
export function generateStaticParams() {
  return [];
}

async function load(slug: string) {
  // The 1QB board is the page itself (its failure throws, so ISR keeps the last good page). The superflex board only adds a
  // comparison: if just that one fails the page still renders without it, instead of every player page failing together.
  const [oneQb, superflex] = await Promise.all([fetchBoard("1qb"), fetchBoard("superflex").catch(() => null)]);
  const eligible = oneQb.players.filter((p) => p.overall_rank <= PLAYER_PAGE_LIMIT);
  const player = findPlayerBySlug(eligible, slug);
  if (!player) return null;
  const sf = superflex?.players.find((p) => p.player_id === player.player_id) ?? null;
  if (!isPlayerPageIndexable(player, oneQb, sf)) return null;
  return { oneQb, player, sf, slugs: indexablePlayerSlugs(oneQb, superflex) };
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const data = await load(slug);
  if (!data) return { robots: { index: false, follow: false } };
  const { player } = data;
  const pos = POSITION_NAMES[parsePosition(player.position) ?? "qb"].upper;
  const title = `${player.name} Dynasty Value: ${pos}${player.position_rank}, #${player.overall_rank} Overall`;
  const description = playerDescription(player);
  const url = absoluteUrl(PLAYER_PATH(slug));
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, type: "article", siteName: "FantasyDesk", images: [OG_IMAGE] },
    twitter: { card: "summary_large_image", title, description, images: [OG_IMAGE.url] },
  };
}

export default async function DynastyPlayerPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const data = await load(slug);
  if (!data) notFound();
  const { oneQb, player, sf, slugs } = data;
  const key = parsePosition(player.position)!;
  const names = POSITION_NAMES[key];
  const entries = playerFactEntries(player, oneQb, sf);
  const factsFor = (group: string) => entries.filter((f) => f.group === group).map((f) => f.text);
  const intro = factsFor("intro")[0];
  const { above, below } = neighbors(player, oneQb);
  const title = `${player.name} Dynasty Value: ${names.upper}${player.position_rank}, #${player.overall_rank} Overall`;
  const path = PLAYER_PATH(slug);
  // Real stored daily rating snapshots (null when the history service is unreachable: the card then says so).
  const history = await fetchPublicRatingHistory(player.player_id);

  const trend = trendLabel(player.trend);
  // The strip: value, vs trade price, workload, peak (each only from a real number; a missing one is simply absent).
  const tiles: PlayerTile[] = [
    valueTile(player.score),
    vsTradeTile(player.score, player.trade_score),
    workloadTile(trend),
    peakRatingTile(history?.points ?? []),
  ].filter((t): t is PlayerTile => t !== null);

  const sections = playerSections({
    tier: tierTextLabel(player.tier),
    opportunityLabel: trend ? `Workload ${trend}` : null,
    age: player.age,
    contract: player.years_exp ? `${player.years_exp} NFL ${player.years_exp === 1 ? "year" : "years"}` : null,
    score: player.score,
    tradeScore: player.trade_score ?? null,
  }).filter((s) => s.id !== "news");
  const factList = (group: string) => (
    <ul className="flex flex-col gap-2 text-body-sm" style={{ color: "var(--color-text-secondary)" }}>
      {factsFor(group).map((fact) => (
        <li key={fact}>{fact}</li>
      ))}
    </ul>
  );
  const scoutingBody = (
    <div className="flex flex-col gap-2">
      {intro ? (
        <p className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>
          {intro}
        </p>
      ) : null}
      {factList("scouting")}
    </div>
  );
  const tradeBody = (
    <div className="flex flex-col gap-2">
      {factList("trade")}
      <p className="text-caption" style={{ color: "var(--color-text-muted)" }}>
        Values are for a default {oneQb.teams}-team PPR dynasty league. Your league&apos;s scoring and roster change them.
      </p>
    </div>
  );

  // Nearby players: each peer's real value gap to this player (peer.score - player.score), drawn as the shared Delta.
  const peerLink = (label: string, peer: typeof above) => {
    if (!peer) return null;
    // Only a peer whose page exists is linked (a thin one 404s).
    const peerSlug = slugs.get(peer.player_id) ?? null;
    return (
      <li key={label} className="pos-accent flex items-center gap-2" style={posAccentStyle(peer.position)} data-testid="nearby-player">
        <PlayerAvatarSlot player={{ id: peer.player_id, name: peer.name, position: peer.position, team: peer.team }} tier="dense" nonInteractive="the name beside it is the link" />
        <span className="flex min-w-0 flex-1 flex-col">
          {peerSlug ? (
            <Link href={PLAYER_PATH(peerSlug)} className="font-bold underline">
              {peer.name}
            </Link>
          ) : (
            <span className="font-bold">{peer.name}</span>
          )}
          <span className="text-caption" style={{ color: "var(--color-text-muted)" }}>
            {label} · {peer.score.toLocaleString("en-US")}
          </span>
        </span>
        <PositionBadge position={peer.position} />
        <Delta value={peer.score - player.score} />
      </li>
    );
  };

  return (
    <SeoPageShell
      wide
      headless
      crumbs={[
        { name: "FantasyDesk", path: "/" },
        { name: "Dynasty tools", path: "/dynasty-tools" },
        { name: `${names.upper} rankings`, path: RANKINGS_PATH(key) },
        { name: player.name, path },
      ]}
      kicker={`${names.upper}${player.team ? ` · ${player.team}` : ""}`}
      title={title}
      intro={intro}
      updated={formatUpdated(oneQb.source_updated_at)}
      jsonLd={[webPageLd({ name: title, description: playerDescription(player), path, dateModified: oneQb.source_updated_at })]}
    >
      <div className="pp-layout">
        <div className="pp-main">
          <PlayerHeroPanel
            playerId={player.player_id}
            name={player.name}
            headingSuffix={`Dynasty Value: ${names.upper}${player.position_rank}, #${player.overall_rank} Overall`}
            position={player.position}
            team={player.team}
            age={player.age}
            tier={player.tier}
            rating={player.overall_rating}
            positionRank={player.position_rank}
            sub={heroSubline({ tierLabel: tierTextLabel(player.tier), yearsExp: player.years_exp, overallRank: player.overall_rank })}
          />
          <PlayerTrendCard
            points={history?.points ?? []}
            status={history?.status ?? "unavailable"}
            firstDate={history?.first_date}
            currentRating={player.overall_rating ?? history?.current_rating ?? null}
            name={player.name}
          />
        </div>
        <div className="pp-rail">
          <PlayerStatTiles tiles={tiles} label="Dynasty value summary" />
          {/* Phones only: from 1024px the full pitch below is already in the rail beside the hero. */}
          <ConnectNudge className="pp-order-2 lg:hidden" text={`See what ${player.name} is worth in your league`} campaign="player_page" content={slug} />
          <div className="pp-order-5">
            <AppCta
              title={`What is ${player.name} worth to your team?`}
              body="FantasyDesk values him for your league's settings and your roster, then tells you whether a trade offer or waiver move makes sense."
              campaign="player_page"
              content={slug}
            />
          </div>
        </div>
        <div className="pp-rows pp-order-4">
          <PlayerSectionRows
            idPrefix="seo.player"
            sections={sections}
            open={["scouting"]}
            bodies={{ scouting: scoutingBody, contract: factList("contract"), trade: tradeBody }}
            extra={
              above || below ? (
                <CompactModule
                  id="seo.player.nearby"
                  title={`Nearby ${names.plural}`}
                  parts={[{ key: "n", text: [above ? `Above: ${above.name}` : null, below ? `Below: ${below.name}` : null].filter(Boolean).join(" · ") }]}
                  persist={false}
                  defaultOpen
                  testId="player-section-nearby"
                >
                  <ul className="flex flex-col gap-2 text-body-sm">
                    {peerLink("Ranked just above", above)}
                    {peerLink("Ranked just below", below)}
                  </ul>
                  <Link href={RANKINGS_PATH(key)} className="text-body-sm font-bold underline" style={{ color: "var(--color-accent)" }}>
                    See all dynasty {names.upper} rankings
                  </Link>
                </CompactModule>
              ) : null
            }
          />
        </div>
      </div>
    </SeoPageShell>
  );
}
