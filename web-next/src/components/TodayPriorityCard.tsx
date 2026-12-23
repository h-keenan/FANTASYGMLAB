"use client";

import { HeroCard } from "@/components/ui/HeroCard";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { TODAY_COPY, type TodayPriorityView } from "@/lib/todayHeroView";

/**
 * Today's one hero (twin of mobile/src/components/TodayPriorityCard.tsx): the top priority as one sentence, the two
 * player photos (in, then out), one big green number and one primary button. Everything else on Today sits below it, quieter.
 */
export function TodayPriorityCard({ view, href, kicker = TODAY_COPY.topPriority, note }: { view: TodayPriorityView; href: string; kicker?: string; /** One quiet line under the title ("2 lineup issues"). */ note?: string | null }) {
  return (
    <HeroCard kicker={kicker} title={view.title} subtitle={note ?? undefined} primaryLabel={TODAY_COPY.setLineup} primaryHref={href} testId="today-priority">
      <div className="flex items-center gap-3">
        <div className="flex items-center">
          {view.players.map((player, index) => (
            <div key={player.id ?? `p-${index}`} className={index > 0 ? "-ml-3" : undefined} data-testid="today-priority-player">
              <PlayerAvatarSlot player={{ id: player.id, name: player.name, position: player.position, team: player.team, tier: player.tier }} tier="sheet" eager />
            </div>
          ))}
        </div>
        {view.gainText ? (
          <div className="min-w-0">
            <p className="font-bold tabular-nums" data-testid="today-priority-gain" style={{ fontSize: "var(--text-display)", lineHeight: "var(--text-display--line-height)", color: "var(--color-success)" }}>
              {view.gainText}
            </p>
            <p className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{view.gainLabel}</p>
          </div>
        ) : null}
      </div>
    </HeroCard>
  );
}
