"use client";

import { Icon } from "@/components/ui/Icon";
import { SimGlyph } from "@/components/SimGlyph";
import { useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";

import { Sheet } from "@/components/ui/Sheet";
import { PositionBadge } from "@/components/PositionBadge";
import { BADGES, badgeKeyAnchor, badgeKeyEntries, badgeKeyFocus, badgeKeyTapLabel, badgeTitle, badgesAriaLabel, resolveBadges, type BadgeInput, type BadgeKeyId, type BadgeKind, type BadgeTone } from "@/lib/playerBadges";

const TONE_COLOR: Record<BadgeTone, string> = {
  success: "var(--color-success)",
  danger: "var(--color-danger)",
  warning: "var(--color-warning)",
  muted: "var(--color-text-muted)",
  accent: "var(--color-accent)",
  action: "var(--color-action)",
};

/**
 * ONE glyph badge (docs/ui-patterns.md, "PlayerBadge"): a 20px tinted circle (capsule for two characters) carrying a
 * letter or symbol, like Sleeper's purple R. The full word lives in `aria-label` and `title` (a long-press / hover
 * tooltip), never on screen, so a row's tag line stays one short strip. `showDetail` (quick view headers only) adds the
 * detail text beside the glyph ("Out 2 wks"). Same tint recipe as ToneBadge, existing tokens only.
 */
export function PlayerBadge({ kind, detail, showDetail = false, testId, keyable = true }: { kind: BadgeKind; detail?: string | null; showDetail?: boolean; testId?: string; keyable?: boolean }) {
  const spec = BADGES[kind];
  const color = TONE_COLOR[spec.tone];
  const title = badgeTitle({ kind, detail });
  const glyph = (
    <span
      role="img"
      aria-label={title}
      title={title}
      data-testid={testId ?? "player-badge"}
      data-badge={kind}
      className="inline-flex shrink-0 items-center justify-center gap-1 text-caption font-extrabold leading-none"
      style={{
        minWidth: 20,
        height: 20,
        padding: showDetail && detail ? "0 8px 0 6px" : "0 5px",
        borderRadius: "var(--radius-pill)",
        background: `color-mix(in srgb, ${color} var(--chip-fill-pct, 15%), transparent)`,
        boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${color} 45%, transparent)`,
        color: `color-mix(in srgb, ${color} 80%, var(--color-text-primary))`,
      }}
    >
      <span aria-hidden="true" className="inline-flex items-center">{kind === "untouchable" ? <SimGlyph name="shield" size={12} /> : spec.glyph}</span>
      {showDetail && detail ? (
        <span aria-hidden="true" className="font-bold">
          {detail}
        </span>
      ) : null}
    </span>
  );
  return keyable ? <SymbolKeyTap id={kind} label={BADGES[kind].label}>{glyph}</SymbolKeyTap> : glyph;
}

/**
 * Tap-to-key: wraps ANY chip or letter badge so a tap (or Enter / Space) opens the symbol key scrolled to `id` with that
 * entry highlighted. It is a span with role="button" (valid inside a row that is itself a button or link) and it stops the
 * tap, so a chip inside a tappable row never also fires the row action. The hit area grows past the 20px glyph with
 * padding and an equal negative margin, so rows keep their height.
 */
export function SymbolKeyTap({ id, label, children }: { id: BadgeKeyId; label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  // Mounted on the first tap only (hundreds of rows must not each carry a sheet), then toggled so it can animate out.
  const [used, setUsed] = useState(false);
  const stop = (e: MouseEvent | KeyboardEvent) => e.stopPropagation();
  return (
    <>
      <span
        role="button"
        tabIndex={0}
        aria-label={badgeKeyTapLabel(label)}
        data-testid="symbol-key-tap"
        data-key-id={id}
        className="inline-flex shrink-0 cursor-pointer items-center"
        style={{ padding: "10px 2px", margin: "-10px -2px" }}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setUsed(true);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            setUsed(true);
            setOpen(true);
          }
        }}
      >
        {children}
      </span>
      {used ? (
        // The sheet is portaled but React events still bubble to the row through the component tree: stop them here.
        <span style={{ display: "contents" }} onClick={stop} onKeyDown={stop}>
          <BadgeLegendSheet open={open} onClose={() => setOpen(false)} focus={id} />
        </span>
      ) : null}
    </>
  );
}

/**
 * A row's badge strip: severity order, context-suppressed kinds hidden, at most `max` glyphs and "+n" for the rest.
 * Each glyph is its own tap-to-key target (SymbolKeyTap), so the strip itself carries no action.
 */
export function PlayerBadges({
  badges,
  suppress,
  max,
  showDetail = false,
  testId = "player-badges",
}: {
  badges: ReadonlyArray<BadgeInput | null | undefined | false>;
  suppress?: ReadonlyArray<BadgeKind>;
  max?: number;
  showDetail?: boolean;
  testId?: string;
}) {
  const r = resolveBadges(badges, { suppress, max });
  if (r.shown.length === 0) return null;
  const strip = (
    <>
      {r.shown.map((b) => (
        <PlayerBadge key={b.kind} kind={b.kind} detail={b.detail} showDetail={showDetail} />
      ))}
      {r.overflow > 0 ? (
        <span className="text-caption font-bold" style={{ color: "var(--color-text-muted)" }} title={r.overflowLabels.join(", ")} role="img" aria-label={`plus ${r.overflow} more: ${r.overflowLabels.join(", ")}`}>
          +{r.overflow}
        </span>
      ) : null}
    </>
  );
  return (
    <span className="inline-flex shrink-0 items-center gap-1" data-testid={testId} aria-label={badgesAriaLabel(r)}>
      {strip}
    </span>
  );
}

/** The legend sheet: every symbol (or just `kinds`), its glyph and what it means. `focus` scrolls to that entry and highlights it. */
export function BadgeLegendSheet({ open, onClose, kinds, focus }: { open: boolean; onClose: () => void; kinds?: ReadonlyArray<BadgeKind>; focus?: BadgeKeyId | null }) {
  const entries = badgeKeyEntries(kinds, kinds ? focus === "position" : true);
  const target = badgeKeyFocus(focus, entries);
  return (
    <Sheet open={open} onClose={onClose} title="What the symbols mean">
      <ul className="flex flex-col" data-testid="badge-legend">
        {entries.map((entry) => {
          const on = entry.id === target;
          return (
            <li
              key={entry.id}
              id={badgeKeyAnchor(entry.id)}
              ref={(el) => {
                if (el && on) el.scrollIntoView?.({ block: "center" });
              }}
              aria-current={on ? "true" : undefined}
              data-highlight={on ? "true" : undefined}
              className="flex items-center gap-3 px-2 py-2"
              style={{ borderBottom: "1px solid color-mix(in srgb, var(--color-border) 55%, transparent)", background: on ? "var(--color-accent-soft)" : undefined }}
            >
              {entry.badge ? <PlayerBadge kind={entry.badge} testId="legend-badge" keyable={false} /> : <PositionBadge position={entry.glyph} />}
              <span className="flex min-w-0 flex-col leading-tight">
                <span className="text-sm font-bold">{entry.label}</span>
                <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>{entry.legend}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}

/** A small "Symbols" key for a list header: opens the legend sheet. */
export function BadgeLegendButton({ kinds }: { kinds?: ReadonlyArray<BadgeKind> }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label="What the symbols mean" className="inline-flex items-center justify-center gap-1 text-xs font-bold" style={{ color: "var(--color-text-muted)", minHeight: "var(--touch-target-min)", minWidth: "var(--touch-target-min)" }}>
        <Icon name="info" size="sm" />
        <span>Key</span>
      </button>
      <BadgeLegendSheet open={open} onClose={() => setOpen(false)} kinds={kinds} />
    </>
  );
}
