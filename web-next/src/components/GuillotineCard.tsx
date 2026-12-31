"use client";

import { bestEffort } from "@/lib/bestEffort";
import { useEffect, useState } from "react";

import { PillRow } from "@/components/PillRow";
import { AccentCard } from "@/components/AccentCard";
import { StatStrip } from "@/components/StatStrip";
import { ToneBadge } from "@/components/ToneBadge";
import { api, type GuillotineResponse } from "@/lib/api";
import { guillotineView } from "@/lib/guillotine";
import { leagueServes } from "@/lib/leaguePlatform";

/** Fetches guillotine status for a league; null while loading, on error, or for normal leagues. */
export function useGuillotine(leagueId: string | undefined, lens: string = "Dynasty"): GuillotineResponse | null {
  return useGuillotineState(leagueId, lens).data;
}

export function useGuillotineState(leagueId: string | undefined, lens: string = "Dynasty") {
  // The answer is held with the league and lens it was read for: another league's status is never shown as this one's while it loads.
  const key = `${leagueId ?? ""}|${lens}`;
  const [held, setHeld] = useState<{ key: string; data: GuillotineResponse } | null>(null);
  const data = held && held.key === key ? held.data : null;
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (!leagueId || !leagueServes(leagueId, "/guillotine")) return; // an imported league has no guillotine format to read
    let cancelled = false;
    api
      .getGuillotine(leagueId, lens)
      .then((result) => {
        if (!cancelled) setHeld({ key, data: result });
      })
      .catch(bestEffort("guillotine_status")); // the card renders nothing on failure
    return () => {
      cancelled = true;
    };
  }, [leagueId, lens, nonce, key]);
  return { data, reload: () => setNonce((n) => n + 1) };
}

const TYPE_OPTIONS = [
  { label: "Auto", value: "auto" },
  { label: "Guillotine", value: "guillotine" },
  { label: "Standard", value: "standard" },
];

/** Manual league-type override (Auto / Guillotine / Standard). Hidden until status has loaded. */
export function LeagueTypeControl({
  leagueId,
  data,
  onChanged,
}: {
  leagueId: string;
  data: GuillotineResponse | null;
  onChanged: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!data || !data.ok || data.league_type_override === undefined) return null;
  const select = (value: string) => {
    if (saving) return;
    setSaving(true);
    setFailed(false);
    api
      .setLeagueType(leagueId, value as "guillotine" | "standard" | "auto")
      .then(onChanged)
      .catch(() => setFailed(true))
      .finally(() => setSaving(false));
  };
  return (
    <section className="flex flex-col gap-1" aria-label="League type">
      <span className="text-xs font-bold" style={{ color: "var(--color-text-secondary)" }}>
        League type
      </span>
      <PillRow options={TYPE_OPTIONS} active={data.league_type_override ?? "auto"} onSelect={select} />
      {failed ? (
        <p role="alert" className="text-xs" style={{ color: "var(--color-warning)" }}>
          Couldn&apos;t change the league type. Try again.
        </p>
      ) : null}
    </section>
  );
}

const GLYPHS = ["record", "power", "franchise", "starter"] as const;

/** Survival card for guillotine leagues (replaces win probability). */
export function GuillotineCard({ data }: { data: GuillotineResponse | null }) {
  const view = guillotineView(data);
  if (!view) return null;
  // Survival risk is a caution, not an injury or a destructive action: amber, never red.
  const color = view.badge.tone === "success" ? "var(--color-success)" : "var(--color-warning)";
  return (
    <AccentCard accent={color} as="section" compact>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-extrabold " style={{ color: "var(--color-text-muted)" }}>
          Guillotine
        </span>
        <ToneBadge label={view.badge.label} color={color} />
      </div>
      <StatStrip topic="leagues"
        columns={view.items.length > 3 ? 4 : 3}
        items={view.items.map((item, i) => ({ ...item, glyph: GLYPHS[i] }))}
      />
    </AccentCard>
  );
}
