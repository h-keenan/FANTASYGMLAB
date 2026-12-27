"use client";

import { HeroCard } from "@/components/ui/HeroCard";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { TODAY_COPY, type TodayPriorityView } from "@/lib/todayHeroView";

/**
 * Today's one hero (twin of mobile/src/components/TodayPriorityCard.tsx): the top priority as one sentence, the two
 * player photos (in, then out), one big green number and one primary button. Everything else on Today sits below it, quieter.
 */
export function TodayPriorityCard({ view, href, kicker = TODAY_COPY.topPriority, note, blockColor, noPhotos }: { view: TodayPriorityView; href: string; kicker?: string; /** One quiet line under the title ("2 lineup issues"). */ note?: string | null; /** Sample league only: the made-up team colour for the header block. */ blockColor?: string; /** Sample league: the made-up players have no photo, so none is drawn. */ noPhotos?: boolean }) {
  // Only a real photo is drawn: a monogram in a ring is the look we left (the sample league's made-up players have no photo).
  const photos = noPhotos ? [] : view.players.filter((p) => p.id);
  const lead = photos[0];
  return (
    <HeroCard kicker={kicker} title={view.title} subtitle={note ?? undefined} primaryLabel={TODAY_COPY.setLineup} primaryHref={href} testId="today-priority" team={view.players[0]?.team} blockColor={blockColor} leading={lead ? <div data-testid="today-priority-player"><PlayerAvatarSlot player={{ id: lead.id, name: lead.name, position: lead.position, team: lead.team, tier: lead.tier }} tier="sheet" eager /></div> : undefined}>
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2 empty:hidden">
          {photos.slice(1).map((player, index) => (
            <div key={player.id ?? `p-${index}`} data-testid="today-priority-player">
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
