"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/Button";
import { LeagueCrest } from "@/components/LeagueCrest";
import {
  ARCHIVED_MANAGE_LABEL,
  REPLACE_CONFIRM_LABEL,
  openLeagueLabel,
  replaceConfirmBody,
  replaceConfirmTitle,
  replaceTargetLabel,
  slotLeagueLabel,
  slotLeagueName,
  slotsFullBody,
  slotsFullTitle,
  type LeagueSlots,
} from "@/lib/leagueSlots";
import { useRadioGroup } from "@/lib/useRadioGroup";

/**
 * Shown on Add a league when every league spot is used: says so before anything is saved, names the league that uses the spot
 * ("archived" when it is), and offers to open it, replace it with the league just picked, or upgrade. Replace asks once, naming both
 * leagues, then makes ONE save call that checks the new league first (the server removes the old one only after the new one saved).
 * Mobile twin: mobile/src/components/LeagueReplacePanel.tsx.
 */
export function LeagueReplacePanel({
  slots,
  newLeagueName,
  busy,
  error,
  onReplace,
  onOpen,
}: {
  slots: Extract<LeagueSlots, { kind: "full" }>;
  /** The league the person picked; null until they pick one. */
  newLeagueName: string | null;
  busy: boolean;
  error: string | null;
  onReplace: (replaceLeagueId: string, replaceName: string) => void;
  onOpen: (leagueId: string, leagueName: string) => void;
}) {
  const [targetId, setTargetId] = useState<string | null>(slots.leagues.length === 1 ? slots.leagues[0].league_id : null);
  const [confirming, setConfirming] = useState(false);
  const target = slots.leagues.find((l) => l.league_id === targetId) ?? null;
  const oldName = target ? slotLeagueName(target) : "";
  const radios = useRadioGroup(slots.leagues.findIndex((l) => l.league_id === targetId));
  const grouped = slots.leagues.length > 1;

  return (
    <section className="glass-surface flex flex-col gap-3 p-4" style={{ borderLeft: "var(--border-width-semantic) solid var(--color-premium)" }} data-testid="league-replace-panel">
      <div className="flex flex-col gap-1">
        <h2 style={{ font: "var(--font-card-title)" }}>{slotsFullTitle(slots)}</h2>
        <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>
          {slotsFullBody(slots)}
        </p>
      </div>
      <div className="flex flex-col gap-2" {...(grouped ? radios.group : {})} aria-label="Your leagues">
        {slots.leagues.map((league, leagueIndex) => {
          const on = league.league_id === targetId;
          return (
            <button
              key={league.league_id}
              type="button"
              {...(grouped ? radios.item(leagueIndex) : {})}
              onClick={() => {
                setTargetId(league.league_id);
                setConfirming(false);
              }}
              className="glass-input flex items-center gap-3 px-3 py-2 text-left"
              style={{ minHeight: "var(--touch-target-min)", color: "var(--color-text-primary)", borderLeft: on ? "var(--border-width-semantic) solid var(--color-accent)" : undefined }}
            >
              <LeagueCrest leagueId={league.league_id} name={league.league_name} size={32} />
              <span className="min-w-0 flex-1 break-words font-bold">{slotLeagueLabel(league)}</span>
            </button>
          );
        })}
      </div>
      {confirming && target && newLeagueName ? (
        <div role="alertdialog" aria-label={replaceConfirmTitle(oldName, newLeagueName)} className="flex flex-col gap-2">
          <p className="m-0 text-sm font-bold">{replaceConfirmTitle(oldName, newLeagueName)}</p>
          <p className="m-0 text-xs" style={{ color: "var(--color-text-secondary)" }}>
            {replaceConfirmBody(oldName)}
          </p>
          <div className="flex items-center gap-2">
            <Button variant="danger" size="sm" loading={busy} onClick={() => onReplace(target.league_id, oldName)}>
              {REPLACE_CONFIRM_LABEL}
            </Button>
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Button disabled={!target || !newLeagueName} onClick={() => setConfirming(true)}>
          {target ? replaceTargetLabel(target) : "Pick the league to replace"}
        </Button>
      )}
      {error ? (
        <p role="alert" className="m-0 text-xs" style={{ color: "var(--color-warning)" }}>
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-4">
        {target && !target.archived ? (
          <button
            type="button"
            className="tap-link text-sm font-bold"
            style={{ minHeight: "var(--touch-target-min)", color: "var(--color-accent)" }}
            onClick={() => onOpen(target.league_id, oldName)}
          >
            {openLeagueLabel(target)}
          </button>
        ) : null}
        {target?.archived ? (
          <Link href="/account" className="tap-link text-sm font-bold" style={{ minHeight: "var(--touch-target-min)", display: "inline-flex", alignItems: "center", color: "var(--color-accent)" }}>
            {ARCHIVED_MANAGE_LABEL}
          </Link>
        ) : null}
        {!slots.isPro ? (
          <Link href="/premium" className="tap-link text-sm font-bold" style={{ minHeight: "var(--touch-target-min)", display: "inline-flex", alignItems: "center", color: "var(--color-premium)" }}>
            Upgrade
          </Link>
        ) : null}
      </div>
    </section>
  );
}
