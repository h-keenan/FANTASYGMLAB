import type { SurfaceChip, SurfaceTone } from "@/lib/computedSurface";

const TONE_COLOR: Record<SurfaceTone, string> = {
  accent: "var(--color-accent)",
  success: "var(--color-success)",
  warning: "var(--color-warning)",
  neutral: "var(--color-text-secondary)",
};

/**
 * One small tinted context chip (a computed fact the server sends: "Handcuff: Robinson", "Win % assumes 2 projected starters").
 * Caption type, pill shape, wraps instead of clipping. Never red: tones are accent, success, warning (amber) and neutral.
 * App twin: components/SurfaceChips.tsx.
 */
export function SurfaceChipPill({ chip, testId = "surface-chip" }: { chip: SurfaceChip; testId?: string }) {
  const color = TONE_COLOR[chip.tone];
  return (
    <span
      data-testid={testId}
      data-chip={chip.key}
      className="inline-flex items-center text-caption font-bold px-2 min-w-0 max-w-full break-words"
      style={{ color, borderRadius: "var(--radius-pill)", background: `color-mix(in srgb, ${color} 12%, transparent)`, lineHeight: "1.25rem" }}
    >
      {chip.label}
    </span>
  );
}

/**
 * A row of chips: `max` visible plus a "+N" count when more exist (`only="hidden"` draws just those extra chips, for the expansion
 * so the face row's chips are never repeated). Renders nothing for an empty list.
 */
export function SurfaceChipRow({ chips, max = 2, only = "visible", testId = "surface-chips", inline = false }: { chips: readonly SurfaceChip[]; max?: number; only?: "visible" | "hidden"; testId?: string; /** `display: contents` wrapper, so a parent flex-wrap row can share one line with other chips. */ inline?: boolean }) {
  const visible = chips.slice(0, max);
  const hidden = chips.slice(max);
  const shown = only === "visible" ? visible : hidden;
  if (shown.length === 0) return null;
  const body = (
    <>
      {shown.map((chip) => (
        <SurfaceChipPill key={chip.key} chip={chip} />
      ))}
      {only === "visible" && hidden.length > 0 ? (
        <span className="text-caption font-bold shrink-0" style={{ color: "var(--color-text-muted)" }}>
          +{hidden.length}
        </span>
      ) : null}
    </>
  );
  return (
    <span className={inline ? "contents" : "flex flex-wrap items-center gap-1 min-w-0 w-full"} data-testid={testId}>
      {body}
    </span>
  );
}
