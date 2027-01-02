"use client";

import { LeagueCrest } from "@/components/LeagueCrest";
import { SimTeamLogo } from "@/components/SimTeamIdentity";
import { TabGlyph } from "@/components/TabGlyph";
import type { SwitcherCrest } from "@/lib/placeSwitcher";

/** The picture for a place: a league crest, a Sim crest, or the overview / Fantasy Sim glyph in a soft circle. */
export function PlaceCrest({ crest, name, size = 36 }: { crest: SwitcherCrest; name: string; size?: number }) {
  if (crest.kind === "league") return <LeagueCrest leagueId={crest.seed} name={name} size={size} />;
  if (crest.kind === "sim") return <SimTeamLogo name={crest.seed} seat={crest.seat} size="row" />;
  return (
    <span
      aria-hidden="true"
      data-testid={`place-crest-${crest.kind}`}
      className="inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size, borderRadius: "50%", background: "var(--color-accent-soft)", color: "var(--color-accent)", border: "var(--border-width-default) solid var(--color-border-strong)" }}
    >
      <TabGlyph name={crest.kind === "all" ? "leagues" : "fantasySim"} size={Math.round(size * 0.55)} />
    </span>
  );
}
