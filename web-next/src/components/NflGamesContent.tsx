"use client";

import Link from "next/link";

import { EmptyState } from "@/components/EmptyState";
import { PageTitle } from "@/components/PageTitle";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { Icon } from "@/components/ui/Icon";
import { Surface } from "@/components/ui/kit";
import { PageStatusLine } from "@/components/ui/PageStatusLine";
import { Tag } from "@/components/ui/Tag";
import { TeamHelmet } from "@/components/ui/TeamHelmet";
import { LargeTitle, SectionTitle } from "@/components/ui/TitleKit";
import type { DeskGameView } from "@/lib/deskView";
import { gameHref, gameSections, nflTeamName } from "@/lib/nflGames";

/** The sentence under the title when there is nothing to list (the server's own words for the off season, else a plain line). */
export function emptyGamesCopy(message: string | null | undefined): { title: string; subtitle: string } {
  return { title: "No games to show right now", subtitle: message?.trim() || "Games show up here once the week's schedule is out." };
}

/**
 * This week's NFL games (web twin of the games list the app opens from its Desk): live games first, then what is coming up, then the
 * finished ones. Every game is a link to its own page. Teams wear our own helmets, never an NFL logo.
 */
export function NflGamesContent({
  games,
  week,
  message,
  refreshFailed,
  onRefresh,
}: {
  games: ReadonlyArray<DeskGameView>;
  week?: number | null;
  message?: string | null;
  refreshFailed: boolean;
  onRefresh: () => void;
}) {
  const sections = gameSections(games);
  const empty = emptyGamesCopy(message);
  return (
    <main className="page-shell page-shell-app" data-testid="nfl-games-page">
      <PageTitle page="NFL games" hideHeading />
      {/* Title, week and refresh share one row: no lone icon floating on an empty line under the title. */}
      <div className="flex items-center justify-between gap-2" data-testid="nfl-games-title-row">
        <LargeTitle>NFL games</LargeTitle>
        <div className="shrink-0">
          <PageStatusLine context={week ? `Week ${week}` : undefined} onRefresh={onRefresh} refreshLabel="Refresh games" />
        </div>
      </div>
      {refreshFailed ? <RefreshFailedStrip onRetry={onRefresh} /> : null}
      {sections.length === 0 ? (
        <EmptyState title={empty.title} subtitle={empty.subtitle} topic="games" />
      ) : (
        sections.map((section) => (
          <section key={section.key} className="flex flex-col gap-2" aria-label={section.title} data-testid={`nfl-games-${section.key}`}>
            <SectionTitle>{section.title}</SectionTitle>
            <Surface padding="none">
              {section.games.map((g) => (
                <NflGameRow key={g.id} game={g} />
              ))}
            </Surface>
          </section>
        ))
      )}
    </main>
  );
}

function NflGameRow({ game }: { game: DeskGameView }) {
  const sides = [
    { code: game.away, score: game.awayScore },
    { code: game.home, score: game.homeScore },
  ];
  return (
    <Link href={gameHref(game)} className="kit-row" data-divider="auto" data-testid="nfl-game-row" aria-label={game.label}>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        {sides.map((side) => (
          <span key={side.code} className="flex items-center gap-2">
            <TeamHelmet team={side.code} size={28} />
            <span className="kit-row-title min-w-0 flex-1">
              <span className="max-[359px]:hidden">{nflTeamName(side.code)}</span>
              <span className="min-[360px]:hidden">{side.code}</span>
            </span>
            <span className="shrink-0 pl-2 tabular-nums font-bold" style={{ color: "var(--color-text-primary)" }}>{side.score ?? ""}</span>
          </span>
        ))}
      </span>
      <span className="kit-row-trailing min-w-[5.5rem] max-[359px]:min-w-0">
        <span className="text-sm font-semibold" style={{ color: game.live ? "var(--color-success)" : "var(--color-text-secondary)" }} data-live={game.live ? "true" : undefined}>
          {game.status}
        </span>
        {game.yourPlayers > 0 ? <Tag label={game.yourPlayers === 1 ? "1 of yours" : `${game.yourPlayers} of yours`} tone="accent" /> : null}
      </span>
      <span className="kit-row-chevron" aria-hidden="true">
        <Icon name="chevron-right" size="sm" />
      </span>
    </Link>
  );
}
