import type { ReactNode } from "react";

import { TabGlyph } from "@/components/TabGlyph";
import { topicVar } from "@/lib/destinationAccent";
import type { TabIconName } from "@/lib/tabIcons";
import { TILE_GLYPH, type Topic } from "@/lib/topicColors";

/**
 * Page-section title (module 5: 20px bold, sentence case, optional icon and count), with an optional
 * accent kicker above it and a muted note below it. Extracted from five
 * identical local copies (MyTeamContent, WaiversContent, MatchupContent,
 * LeagueRankingsContent, PlayerCompareContent's `SectionHeader`) that each
 * restated the same font/letter-spacing pair. Markup is unchanged from
 * those copies: a bare `<h2>` when there is no kicker/note, otherwise the
 * kicker/title/note column LeagueRankingsContent used.
 *
 *
 * See docs/ui-module-inventory.md: sentence-case section titles (Dashboard,
 * Draft Center, Live Draft, GM Plan) are a separate, still-undecided
 * variant and deliberately not folded in here.
 */
export function SectionHeading({
  children,
  kicker,
  note,
  id,
  className = "flex flex-col gap-1",
  action,
  help,
  icon,
  topic,
  count,
}: {
  children: ReactNode;
  /** Small accent label above the title (e.g. "Head-to-Head"). */
  kicker?: string;
  /** Muted caption line below the title. */
  note?: string;
  id?: string;
  /** Wrapper classes, only used when a kicker or note is present. */
  className?: string;
  /** Right-aligned slot on the title row (e.g. a "View All" link). */
  action?: ReactNode;
  /** Inline help (<InfoMark label=...>) placed directly after the title it explains, never at the far edge. */
  help?: ReactNode;
  /** Legacy flag, kept so callers compile: every heading is now the one sentence-case style. */
  sentenceCase?: boolean;
  /** A registry glyph (lib/tabIcons.ts) before the title, in the topic colour. Only for a title that stands alone or heads a card; never beside a player photo, never on a small field label. */
  icon?: TabIconName;
  /** The page topic (lib/topicColors.ts) that colours `icon`. */
  topic?: Topic;
  /** Optional count on the right of the title row (15px muted). */
  count?: ReactNode;
}) {
  // Module 5: ONE section-title style (the same as ui/TitleKit SectionTitle): 20px bold, primary ink, the icon in the page colour.
  const titleStyle = { fontSize: "var(--text-title)", lineHeight: "var(--text-title--line-height)", fontWeight: 700, letterSpacing: "-0.01em", color: "var(--color-text-primary)" } as const;
  const title = (
    <h2 id={id} style={titleStyle}>
      {icon ? (
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="inline-flex shrink-0" style={{ color: topicVar(topic ?? "today") }}>
            <TabGlyph name={icon} size={TILE_GLYPH} />
          </span>
          {children}
        </span>
      ) : (
        children
      )}
    </h2>
  );
  const titled = help ? (
    <div className="flex items-center min-w-0">
      {title}
      {help}
    </div>
  ) : (
    title
  );
  if (action || count != null) {
    return (
      <div className="flex items-center justify-between gap-3">
        {titled}
        <div className="flex shrink-0 items-center gap-2">
          {count != null ? <span data-testid="section-count" className="text-body font-normal tabular-nums" style={{ color: "var(--color-text-muted)" }}>{count}</span> : null}
          {/* .section-heading-action gives a bare link/button here the 44px
              touch target (globals.css) without each caller adding padding. */}
          {action ? <div className="section-heading-action shrink-0">{action}</div> : null}
        </div>
      </div>
    );
  }
  if (!kicker && !note) return titled;
  return (
    <div className={className}>
      {kicker ? (
        <span
          className=" font-extrabold"
          style={{ font: "var(--type-supporting-metadata)", color: "var(--color-accent)", letterSpacing: "var(--letter-spacing-badge)" }}
        >
          {kicker}
        </span>
      ) : null}
      {titled}
      {note ? (
        <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          {note}
        </p>
      ) : null}
    </div>
  );
}
