import type { ReactNode } from "react";

import { CompactModule } from "@/components/ui/CompactModule";
import type { PlayerSectionModel } from "@/lib/playerPage";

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
          value={section.chip ?? undefined}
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
