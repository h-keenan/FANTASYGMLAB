import Link from "next/link";

import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { Delta } from "@/components/ui/Delta";
import { shortSurname, type BoardRow } from "@/lib/seo/rankingsBoard";
import { PLAYER_PATH } from "@/lib/seo/site";

/** "Biggest moves this week": up to three compact glass chips from real stored rating history. Renders nothing without moves. */
export function RankingsMoves({ moves }: { moves: readonly BoardRow[] }) {
  if (moves.length === 0) return null;
  return (
    <section aria-labelledby="rankings-moves-title" className="flex flex-col gap-2" data-testid="rankings-moves">
      <h2 id="rankings-moves-title" className="text-xs font-extrabold uppercase" style={{ color: "var(--color-text-muted)", letterSpacing: "0.08em" }}>
        Biggest moves this week
      </h2>
      <ul className="m-0 grid list-none grid-cols-3 gap-2 p-0">
        {moves.map(({ player, slug, weekDelta }) => {
          const body = (
            <>
              <PlayerAvatarSlot player={{ id: player.player_id, name: player.name, position: player.position, team: player.team, age: player.age, tier: player.tier }} tier="dense" nonInteractive="the chip is one link to the player page" eager />
              <span className="flex min-w-0 flex-col leading-tight">
                <span className="break-words text-xs font-extrabold" style={{ color: "var(--color-text-primary)" }}>{shortSurname(player.name)}</span>
                <span className="text-xs"><Delta value={weekDelta} /></span>
              </span>
            </>
          );
          return (
            <li key={player.player_id} className="min-w-0">
              {slug ? (
                <Link href={PLAYER_PATH(slug)} className="glass-surface flex min-w-0 items-center gap-2 px-2 py-2" aria-label={`${player.name}, rating ${weekDelta! > 0 ? "up" : "down"} ${Math.abs(weekDelta!)} this week`}>{body}</Link>
              ) : (
                <div className="glass-surface flex min-w-0 items-center gap-2 px-2 py-2">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
