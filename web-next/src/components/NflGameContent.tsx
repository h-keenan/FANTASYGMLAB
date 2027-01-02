"use client";

import Link from "next/link";

import { GameKeyPlayersSection } from "@/components/GameKeyPlayersSection";
import { PageTitle } from "@/components/PageTitle";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { ListRow, Surface } from "@/components/ui/kit";
import { SectionTitle } from "@/components/ui/TitleKit";
import { TeamHelmet } from "@/components/ui/TeamHelmet";
import { startersBesideKey, type KeyPlayersPlan } from "@/lib/gameKeyPlayers";
import type { DeskGameStarter } from "@/lib/deskTypes";
import { NFL_GAMES_PATH, nflTeamName } from "@/lib/nflGames";
import { shortPlayerName } from "@/lib/playerNameDisplay";

export interface NflGameHeader {
  away: string;
  home: string;
  awayScore: string | null;
  homeScore: string | null;
  /** "Final", "Q4 2:11", "Sun 1:00 PM"; null when this feed does not carry the game (a link into an older week). */
  status: string | null;
  live: boolean;
}

/**
 * One NFL game (web twin of the app's GameDetailScreen): a score card with both helmets, which of your players are in it (when the
 * feed says), then the key players of both teams. Simple on purpose.
 */
export function NflGameContent({
  header,
  starters,
  plan,
  onRetryKeyPlayers,
  refreshFailed,
  onRefresh,
}: {
  header: NflGameHeader;
  /** undefined: the feed did not say (hide the section); an empty list: none of yours are in this game. */
  starters: ReadonlyArray<DeskGameStarter> | undefined;
  plan: KeyPlayersPlan;
  onRetryKeyPlayers: () => void;
  refreshFailed: boolean;
  onRefresh: () => void;
}) {
  const away = nflTeamName(header.away);
  const home = nflTeamName(header.home);
  const scored = header.awayScore != null && header.homeScore != null;
  // A player of yours who is also a key player shows once, in Key players, marked "Yours"; this part lists only the rest.
  const others = starters ? startersBesideKey(starters, plan) : undefined;
  const allInKey = Boolean(starters?.length) && others?.length === 0;
  return (
    <main className="page-shell page-shell-app" data-testid="nfl-game-page">
      <PageTitle page={`${away} at ${home}`} hideHeading />
      <Link href={NFL_GAMES_PATH} className="tap-link self-start text-sm font-semibold" style={{ color: "var(--color-accent)" }} data-testid="nfl-game-back">
        All games
      </Link>
      {refreshFailed ? <RefreshFailedStrip onRetry={onRefresh} /> : null}
      <Surface padding="md" testId="game-score-card">
        <h1 className="m-0 flex items-center justify-between gap-2" aria-label={`${away} at ${home}${header.status ? `. ${header.status}` : ""}`}>
          <TeamSide code={header.away} name={away} />
          <span className="flex shrink-0 flex-col items-center gap-0.5 text-center">
            {scored ? (
              <span className="tabular-nums font-bold" style={{ fontSize: "var(--text-headline)", color: "var(--color-text-primary)" }}>{`${header.awayScore} - ${header.homeScore}`}</span>
            ) : (
              <span className="text-base font-semibold" style={{ color: "var(--color-text-secondary)" }}>at</span>
            )}
            {header.status ? (
              <span className="text-sm font-semibold" style={{ color: header.live ? "var(--color-success)" : "var(--color-text-secondary)" }}>{header.status}</span>
            ) : null}
          </span>
          <TeamSide code={header.home} name={home} />
        </h1>
      </Surface>
      {others === undefined || allInKey ? null : (
        <section className="flex flex-col gap-2" data-testid="game-your-players">
          <SectionTitle>Your players</SectionTitle>
          {others.length ? (
            <Surface padding="none">
              {others.map((s) => {
                const ref = { id: s.player_id, name: s.name, position: s.position ?? null, team: s.team ?? null };
                return (
                  <ListRow
                    key={s.player_id}
                    testId={`game-your-player-${s.player_id}`}
                    player={ref}
                    avatar={<PlayerAvatarSlot player={ref} tier="row" nonInteractive="inside the row's own tap target, which opens the player" />}
                    title={shortPlayerName(s.name)}
                    subtitle={[s.position, s.team, ...(s.leagues ?? []).map((l) => l.league_name)].filter(Boolean).join(", ") || undefined}
                  />
                );
              })}
            </Surface>
          ) : (
            <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>None of your starters are in this game.</p>
          )}
        </section>
      )}
      <GameKeyPlayersSection plan={plan} onRetry={onRetryKeyPlayers} />
    </main>
  );
}

function TeamSide({ code, name }: { code: string; name: string }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col items-center gap-1">
      <TeamHelmet team={code} size={48} />
      <span className="text-sm font-semibold text-center" style={{ color: "var(--color-text-primary)" }}>{name}</span>
    </span>
  );
}
