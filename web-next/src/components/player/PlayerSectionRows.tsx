import type { ReactNode } from "react";

import { CompactModule } from "@/components/ui/CompactModule";
import { Delta } from "@/components/ui/Delta";
import { TierGems } from "@/components/ui/TierGems";
import { resolvePlayerTier } from "@/lib/playerTier";
import type { PlayerSectionModel } from "@/lib/playerPage";

/** The row's one chip: a trade-price gap is the shared Delta (real data only), a tier is its ramp colour with gem pips, anything else plain text. */
function sectionChip(section: PlayerSectionModel): ReactNode {
  if (section.id === "trade" && section.delta != null && section.delta !== 0) return <Delta value={section.delta} pill testId="player-trade-delta" />;
  if (section.id === "scouting" && section.tier) {
    const color = `var(${resolvePlayerTier(section.tier).colorVar})`;
    return (
      <span className="inline-flex items-center gap-1.5 font-extrabold" style={{ color }} data-testid="player-tier-chip">
        <TierGems tier={section.tier} />
        {section.chip}
      </span>
    );
  }
  return section.chip ?? undefined;
}

/**
 * The compact rows under the chart (scouting read, news, contract / age curve, trade value context): one line and one
 * value chip each, the detail opens on tap. `bodies` maps a section id to its expanded content; a section with no body
 * is a plain summary row. `open` ids start expanded (the public page opens the scouting read so its text is in the HTML).
 */
export function PlayerSectionRows({
  sections,
  bodies,
  open = [],
  idPrefix = "player",
  extra,
}: {
  sections: readonly PlayerSectionModel[];
  bodies: Partial<Record<PlayerSectionModel["id"], ReactNode>>;
  open?: readonly PlayerSectionModel["id"][];
  idPrefix?: string;
  /** More rows after the four (the public page's "Nearby players"). */
  extra?: ReactNode;
}) {
  return (
    <div className="pp-sections" data-testid="player-sections">
      {sections.map((section) => (
        <CompactModule
          key={section.id}
          id={`${idPrefix}.${section.id}`}
          title={section.title}
          parts={[{ key: "summary", text: section.summary }]}
          value={sectionChip(section)}
          persist={false}
          defaultOpen={open.includes(section.id)}
          testId={`player-section-${section.id}`}
        >
          {bodies[section.id]}
        </CompactModule>
      ))}
      {extra}
    </div>
  );
}
