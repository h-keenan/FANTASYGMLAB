"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { AccentCard } from "@/components/AccentCard";
import { ButtonLink } from "@/components/Button";
import { DismissibleModule } from "@/components/DismissibleModule";
import { PhotoRow } from "@/components/ui/PhotoRow";
import { api } from "@/lib/api";
import {
  SEASON_MOMENT_COPY,
  deadlineCardView,
  deadlineIdeaRows,
  seasonCalendar,
  seasonMomentKey,
  type SeasonCalendar,
} from "@/lib/seasonMomentsView";
import { dismissedIds, dismissModule, subscribeDismissed } from "@/lib/todayDismiss";
import type { TodayTradeIdea } from "@/lib/todayView";
import { Icon } from "@/components/ui/Icon";

const MODULE_ID = "deadline";

/**
 * Today card one week before the trade deadline (lib/seasonMomentsView.ts deadlineCardDue: a real deadline week only,
 * weeks not dates). Top ideas are the real Trade Hub ideas with photos; with none it shows without rows. Dismissing (the X
 * or the Today swipe) hides it for this visit through the shared Today dismiss wrapper AND records the answer once per
 * league and season (user_settings.settings, same store as the direction check-in), so it does not come back this season.
 */
export function TradeDeadlineCard({
  leagueId,
  ideas,
  totalIdeas,
  href,
}: {
  leagueId: string;
  ideas: readonly (TodayTradeIdea | null | undefined)[];
  totalIdeas: number;
  href: string;
}) {
  const [calendar, setCalendar] = useState<SeasonCalendar | null>(null);
  const dismissed = useSyncExternalStore(subscribeDismissed, () => dismissedIds(leagueId).includes(MODULE_ID), () => false);
  const recorded = useRef(false);

  useEffect(() => {
    let cancelled = false;
    api
      .getDirectionCheckin(leagueId)
      .then((response) => {
        if (!cancelled) setCalendar(seasonCalendar(response?.calendar));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [leagueId]);

  const season = calendar?.season ?? null;
  useEffect(() => {
    if (!dismissed || recorded.current || season === null) return;
    recorded.current = true;
    // A save that fails is tried again the next time the effect runs (recorded is only kept once the server has the answer).
    api
      .answerDirectionCheckin(leagueId, seasonMomentKey(season, "deadline_card"), "dismissed")
      .catch(() => {
        recorded.current = false;
      });
  }, [dismissed, leagueId, season]);

  const view = calendar ? deadlineCardView(calendar, deadlineIdeaRows(ideas), totalIdeas) : null;
  if (!view) return null;

  return (
    <DismissibleModule leagueId={leagueId} id={MODULE_ID} label="trade deadline reminder">
      <AccentCard accent="var(--color-warning)" as="section" data-testid="trade-deadline-card">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-1">
            <p className="m-0 text-caption font-extrabold" style={{ color: "var(--color-warning)" }}>{view.eyebrow}</p>
            <h2 className="m-0" style={{ font: "var(--font-card-title)" }}>{view.title}</h2>
            <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>{view.sub}</p>
          </div>
          <button
            type="button"
            aria-label={SEASON_MOMENT_COPY.deadlineDismiss}
            onClick={() => dismissModule(leagueId, MODULE_ID)}
            className="tap-link justify-center shrink-0 text-sm"
            style={{ minWidth: "var(--touch-target-min)", color: "var(--color-text-muted)" }}
          >
            <Icon name="close" size="sm" />
          </button>
        </div>
        {view.ideas.length > 0 ? (
          <div className="flex flex-col">
            {view.ideas.map((row, i) => (
              <PhotoRow
                key={`${row.playerId ?? row.name}-${i}`}
                title={row.name}
                sub={row.sub}
                photo={{ playerId: row.playerId, name: row.name, position: row.position, team: row.team, tier: row.tier }}
                tags={row.position ? [{ label: row.position, tone: "neutral" }] : undefined}
                trailingTag={row.gain ? { label: row.gain, tone: "positive" } : undefined}
                last={i === view.ideas.length - 1}
              />
            ))}
          </div>
        ) : null}
        <ButtonLink href={href} fullWidth>{view.primary}</ButtonLink>
      </AccentCard>
    </DismissibleModule>
  );
}
