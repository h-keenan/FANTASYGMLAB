"use client";

import { Delta } from "@/components/ui/Delta";
import { posAccentStyle } from "@/lib/playerPresentation";
import Link from "next/link";

import { ButtonLink } from "@/components/Button";
import { SkeletonAvatar, SkeletonBlock } from "@/components/Skeleton";
import { actionHref } from "@/components/TodayOverview";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { markAlertReadSynced } from "@/lib/alertReadSync";
import type { TopMoveRow } from "@/lib/todayRail";
import { Icon } from "@/components/ui/Icon";
import { availableLeagueHref } from "@/lib/leaguePlatform";

const KICKER = { color: "var(--color-text-muted)" } as const;

/**
 * Desktop only (from 1024): the Top-moves rail beside the matchup hero. Each row is a face, one line of what and why, and
 * the one action; at most four, then "See all" (the GM Plan). Phones and tablets do not render it (CSS `.today-rail`), the
 * bento tiles below carry the same decisions there. Liquid-glass surface, no red.
 */
export function TodayTopMovesRail({ rows, leagueId, leagueName, tradeHref, userId, solo = false }: { rows: TopMoveRow[]; leagueId: string; leagueName: string; tradeHref: string; userId: string; solo?: boolean }) {
  const planHref = `/gm-plan/${encodeURIComponent(leagueId)}?name=${encodeURIComponent(leagueName)}`;
  return (
    <section className={`today-rail glass-surface flex-col gap-2 p-3.5${solo ? " today-rail-solo" : ""}`} aria-labelledby="today-rail-heading" data-testid="today-rail">
      <h2 id="today-rail-heading" className="m-0 text-title font-bold" style={{ color: "var(--color-text-primary)" }}>
        Top moves
      </h2>
      {rows.length === 0 ? (
        <p className="m-0 text-body-sm" style={{ color: "var(--color-text-secondary)" }} data-testid="today-rail-empty">
          No waiver or trade moves right now.
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {rows.map((row) => {
            const href = actionHref(row.action, leagueId, leagueName, tradeHref);
            return (
            <li key={row.key} className="pos-accent flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-2 rounded-[var(--radius-card,12px)] p-2" style={{ ...posAccentStyle(row.player.position), background: "color-mix(in srgb, var(--color-text-primary) 5%, transparent)", border: "1px solid var(--glass-nested-border, var(--color-border))" }} data-testid="today-rail-row">
              <PlayerAvatarSlot player={{ id: row.player.id, name: row.player.name, position: row.player.position, team: row.player.team, tier: row.player.tier }} tier="row" nonInteractive="the row's action is the tap target" />
              <span className="flex min-w-0 flex-1 basis-28 flex-col">
                <span className="truncate text-caption font-extrabold " style={{ ...KICKER, color: /trade/i.test(row.kicker) ? "var(--color-cat-trades)" : /waiver/i.test(row.kicker) ? "var(--color-cat-waivers)" : KICKER.color }}>{row.kicker}</span>
                <span className="text-body-sm font-extrabold leading-snug">{row.title}</span>
                {row.sub ? (
                  (() => {
                    // A "+14 value" sub-line is a real trade value change: the shared Delta (never a plain coloured string).
                    const m = /^([+\u2212-])\s?(\d[\d,]*(?:\.\d+)?)\s+value\b/i.exec(row.sub);
                    return m ? <Delta value={(m[1] === "+" ? 1 : -1) * Number(m[2].replace(/,/g, ""))} label="value" className="text-caption " /> : <span className="truncate text-caption" style={{ color: "var(--color-text-muted)" }}>{row.sub}</span>;
                  })()
                ) : null}
              </span>
              {href ? (
                <ButtonLink
                  href={href}
                  variant="secondary"
                  size="sm"
                  aria-label={`${row.action.label}: ${row.title}`}
                  onClick={row.action.alertKey ? () => void markAlertReadSynced(userId, leagueId, row.action.alertKey as string) : undefined}
                  data-testid="today-rail-action"
                  className="ml-auto shrink-0"
                >
                  {row.action.label}
                </ButtonLink>
              ) : null}
            </li>
            );
          })}
        </ul>
      )}
      {availableLeagueHref(planHref) ? (
      <Link href={planHref} className="tap-link mt-auto flex min-w-0 items-center text-body-sm font-bold" style={{ minHeight: "var(--touch-target-min)", color: "var(--color-accent)", textDecoration: "none" }} data-testid="today-rail-see-all">
        See all <Icon name="arrow-right" size="sm" />
      </Link>
      ) : null}
    </section>
  );
}

/** The rail's loading silhouette (desktop only, same box as the real rail so nothing moves when the rows land). */
export function TodayTopMovesRailSkeleton() {
  return (
    <div className="today-rail glass-surface flex-col gap-2 p-3.5" aria-hidden="true" data-testid="today-rail-loading">
      <SkeletonBlock width="30%" height={12} />
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center gap-2.5 p-2">
          <SkeletonAvatar size={40} />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <SkeletonBlock width="30%" height={10} />
            <SkeletonBlock width="80%" height={14} />
          </div>
        </div>
      ))}
    </div>
  );
}
