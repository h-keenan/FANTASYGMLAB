"use client";

import Link from "next/link";
import { useEffect } from "react";

import { swapHref } from "@/components/TodayOverview";
import { CompactModule } from "@/components/ui/CompactModule";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { useExperienceLevel } from "@/context/ExperienceLevelContext";
import { trackWeeklyItemTapped, trackWeeklyViewed } from "@/lib/beginnerAnalytics";
import { beginnerWeeklySummary, beginnerWeeklyTitle, showsBeginnerWeekly, type BeginnerWeeklyItem } from "@/lib/beginnerWeekly";
import { thisWeekHref } from "@/lib/thisWeek";
import { Icon } from "@/components/ui/Icon";

export function beginnerWeeklyHref(item: BeginnerWeeklyItem, leagueId: string, leagueName: string): string {
  if (item.target === "waivers") return thisWeekHref("waivers", leagueId, leagueName, item.playerId ?? "");
  return item.swap ? swapHref(item.swap, leagueId, leagueName) : thisWeekHref("matchup", leagueId, leagueName);
}

/**
 * "Your 3 things this week": ONE compact card on Today for new_to_fantasy and beginner accounts only (advanced and
 * unanswered accounts never see it). Collapsed it is the title plus the first action; tapping expands up to three
 * plain actions, each with a one-sentence why and a link. Items come from lib/beginnerWeekly.ts, which reads the data
 * Today already loads, and a missing item is simply left out. Mobile twin: components/BeginnerWeeklyCard.tsx.
 */
export function BeginnerWeeklyCard({ items, leagueId, leagueName }: { items: readonly BeginnerWeeklyItem[]; leagueId: string; leagueName: string }) {
  const { level } = useExperienceLevel();
  const visible = showsBeginnerWeekly(level) && items.length > 0;
  const keys = items.map((i) => i.key).join(",");
  useEffect(() => {
    if (visible) trackWeeklyViewed(keys.split(","));
  }, [visible, keys]);
  if (!visible) return null;
  return (
    <CompactModule
      id="today.beginner_weekly"
      testId="beginner-weekly"
      title={beginnerWeeklyTitle(items.length)}
      icon="today"
      parts={beginnerWeeklySummary(items).map((text, i) => ({ key: `p${i}`, text, strong: i === 0 }))}
    >
      <ul className="m-0 flex list-none flex-col p-0">
        {items.map((item, i) => (
          <li key={item.key} style={i > 0 ? { borderTop: "1px solid var(--color-border)" } : undefined}>
            <Link
              href={beginnerWeeklyHref(item, leagueId, leagueName)}
              onClick={() => trackWeeklyItemTapped(item.key)}
              className="flex items-center gap-3 py-2"
              style={{ minHeight: "var(--touch-target-min)" }}
              data-testid={`beginner-weekly-${item.key}`}
            >
              <span className="flex shrink-0 items-center justify-center" style={{ width: 36, height: 36 }}>
                {item.player ? (
                  <PlayerAvatarSlot player={item.player} tier="row" nonInteractive="the row is the link" />
                ) : (
                  <span aria-hidden="true" className="flex items-center justify-center font-extrabold" style={{ width: 36, height: 36, borderRadius: "var(--radius-pill)", color: "var(--color-accent)", background: "color-mix(in srgb, var(--color-accent) 14%, transparent)", border: "1px solid var(--glass-nested-border)" }}>
                    vs
                  </span>
                )}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-sm font-bold">{item.title}</span>
                <span className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
                  {item.why}
                </span>
              </span>
              <span aria-hidden="true" style={{ color: "var(--color-accent)" }}>
                <Icon name="arrow-right" size="md" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </CompactModule>
  );
}
