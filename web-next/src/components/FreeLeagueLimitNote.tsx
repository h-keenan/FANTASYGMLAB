"use client";

import Link from "next/link";

import { FreeLimitNote } from "@/components/FreeLimitNote";
import { slotLeagueLabel } from "@/lib/leagueSlots";
import { useLeagueSlots } from "@/lib/useLeagueSlots";

/**
 * "Free: 1 of 1 league" on the Add a league page, before the user picks a league and is told no, and the league that uses
 * the spot by name ("archived" when it is: an archived league is hidden elsewhere but still counts). The count and the names
 * come from the same rows (lib/leagueSlots.ts). Renders nothing until the plan, the cap and the rows are known, and for Pro
 * or an unreadable plan (profile_status "error").
 */
export function FreeLeagueLimitNote() {
  const { slots } = useLeagueSlots();
  if (slots.kind === "unknown" || slots.cap === null) return null;
  if (slots.kind === "full" && !slots.isPro) {
    // The spot is used: lead with whose it is (archived said so), then the two ways out.
    return (
      <p className="m-0 flex flex-wrap items-center gap-x-3 text-sm" style={{ color: "var(--color-text-secondary)" }} data-testid="league-spot-used">
        <span>
          Your {slots.cap === 1 ? "free league" : "leagues"} {slots.cap === 1 ? "is" : "are"} <strong>{slots.leagues.map(slotLeagueLabel).join(", ")}</strong>
        </span>
        <Link href="/premium" className="tap-link font-bold" style={{ color: "var(--color-premium)" }}>
          Upgrade
        </Link>
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <FreeLimitNote kind="cap" noun={slots.cap === 1 ? "league" : "leagues"} limit={slots.cap} used={slots.used} isPremium={slots.isPro} />
      {!slots.isPro && slots.leagues.length > 0 ? (
        <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }}>
          {slots.leagues.map(slotLeagueLabel).join(", ")}
        </p>
      ) : null}
    </div>
  );
}
