"use client";

import { ErrorState } from "@/components/ErrorState";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { SkeletonList } from "@/components/Skeleton";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { ListRow, Surface } from "@/components/ui/kit";
import { SectionTitle } from "@/components/ui/TitleKit";
import { Tag } from "@/components/ui/Tag";
import type { KeyPlayerRow, KeyPlayersPlan } from "@/lib/gameKeyPlayers";

/**
 * The "Key players" part of a game page (web twin of the app's components/desk/GameKeyPlayers.tsx): the best performers of both teams,
 * or names to watch before kickoff, one card, one row per player with the photo; a row opens the player. The words and the states come
 * from lib/gameKeyPlayers.ts; this file only draws them. A hidden plan draws nothing.
 */
export function GameKeyPlayersSection({ plan, onRetry }: { plan: KeyPlayersPlan; onRetry: () => void }) {
  if (plan.kind === "hidden") return null;
  if (plan.kind === "loading") {
    return (
      <section className="flex flex-col gap-2" data-testid="game-key-players-loading">
        <SectionTitle>Key players</SectionTitle>
        <Surface padding="sm">
          <SkeletonList label="Loading the key players" count={3} />
        </Surface>
      </section>
    );
  }
  if (plan.kind === "failed") {
    return (
      <section className="flex flex-col gap-2" data-testid="game-key-players-failed">
        <SectionTitle>{plan.title}</SectionTitle>
        <ErrorState compact message={plan.text} onRetry={onRetry} />
      </section>
    );
  }
  if (plan.kind === "note") {
    return (
      <section className="flex flex-col gap-2" data-testid="game-key-players-note">
        <SectionTitle>{plan.title}</SectionTitle>
        <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>{plan.text}</p>
      </section>
    );
  }
  return (
    <section className="flex flex-col gap-2" data-testid="game-key-players">
      <SectionTitle>{plan.title}</SectionTitle>
      {plan.caption ? <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>{plan.caption}</p> : null}
      {plan.refreshFailed ? <RefreshFailedStrip onRetry={onRetry} testId="game-key-players-refresh-failed" /> : null}
      <Surface padding="none">
        {plan.rows.map((row) => (
          <KeyPlayerListRow key={row.id} row={row} />
        ))}
      </Surface>
    </section>
  );
}

function KeyPlayerListRow({ row }: { row: KeyPlayerRow }) {
  return (
    <ListRow
      testId={`game-key-player-${row.id}`}
      player={{ id: row.player.id, name: row.player.name, position: row.player.position, team: row.player.team }}
      avatar={<PlayerAvatarSlot player={{ id: row.player.id, name: row.player.name, position: row.player.position, team: row.player.team }} tier="row" nonInteractive="inside the row's own tap target, which opens the player" />}
      title={row.name}
      titleExtra={row.yours ? <Tag label="Yours" tone="accent" /> : undefined}
      subtitle={[row.sub, row.statLine].filter(Boolean).join(", ") || undefined}
      value={row.points ?? undefined}
      valueLabel={row.points ? "pts" : undefined}
      ariaLabel={row.label}
    />
  );
}
