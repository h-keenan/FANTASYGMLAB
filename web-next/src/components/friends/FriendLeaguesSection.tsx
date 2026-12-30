"use client";

import { useEffect, useState } from "react";

import { LeagueCrest } from "@/components/LeagueCrest";
import { SectionHeading } from "@/components/SectionHeading";
import { ListRow, Surface } from "@/components/ui/kit";
import { api } from "@/lib/api";
import { MY_LEAGUES_LABEL, leagueRowLine, myLeaguesFrom, type FriendLeague } from "@/lib/friendLeagues";

/**
 * The way back into a friends league: the person's own friends leagues, listed where their leagues already are. Renders nothing
 * until the server answers with at least one league, and nothing at all when friends leagues are unavailable (production today),
 * so a page that includes it is unchanged. Mobile twin: mobile/src/components/friends/FriendLeaguesSection.tsx.
 */
export function FriendLeaguesSection({ onNavigate }: { onNavigate?: () => void }) {
  const [leagues, setLeagues] = useState<FriendLeague[]>([]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve()
      .then(() => api.getMyFriendLeagues())
      .then((res) => {
        if (!cancelled) setLeagues(myLeaguesFrom(res));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (leagues.length === 0) return null;
  return (
    <section className="flex flex-col gap-2" aria-label={MY_LEAGUES_LABEL} data-testid="friend-leagues-section">
      <SectionHeading>{MY_LEAGUES_LABEL}</SectionHeading>
      <Surface padding="none">
        {leagues.map((l) => (
          <ListRow
            key={l.code}
            avatar={<LeagueCrest leagueId={l.code} name={l.name} size={40} />}
            title={l.name}
            subtitle={leagueRowLine(l)}
            chevron
            href={`/friends/${l.code}`}
            onPress={onNavigate}
            ariaLabel={`${l.name}, ${leagueRowLine(l)}`}
          />
        ))}
      </Surface>
    </section>
  );
}
