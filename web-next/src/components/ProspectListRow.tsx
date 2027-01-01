"use client";

import { Icon } from "@/components/ui/Icon";
import { PlayerName } from "@/components/PlayerName";
import { PlayerMetaLine } from "@/components/ui/PlayerMetaLine";
import { ProspectAvatar } from "@/components/ProspectAvatar";
import { ToneBadge } from "@/components/ToneBadge";
import type { CollegeProspect } from "@/lib/api";
import { positionLeadParts } from "@/lib/playerMetaFit";
import { positionBadgeLabel } from "@/lib/playerPresentation";
import { confidenceCaption, prospectListDetail, prospectStatColumns } from "@/lib/prospectProfile";
import type { ProspectFit } from "@/lib/scoutingLens";

/** The big projected number with its "Projected" tag and confidence. Shared by the list row and the Draft module. */
export function ProjectedScore({ prospect, size = "md", quietNoStats = false }: { prospect: CollegeProspect; size?: "md" | "sm"; /** The list already says once that nobody has stats yet, so this card stays silent. */ quietNoStats?: boolean }) {
  const rating = prospect.projected_rating;
  if (!rating && quietNoStats) return null;
  if (!rating) {
    return (
      <span className="flex flex-col items-end" data-testid="prospect-projected-rating">
        <span className="text-xs font-bold" style={{ color: "var(--color-text-muted)" }}>No stats yet</span>
      </span>
    );
  }
  return (
    <span className="flex flex-col items-end" data-testid="prospect-projected-rating" title="Automated estimate, not a grade from scouts.">
      <span className="font-bold leading-snug tabular-nums" style={{ fontSize: "var(--text-title-sm)", color: "var(--color-text-primary)" }} data-size={size}>{rating.value}</span>
      <span className="text-caption" style={{ color: "var(--color-text-muted)" }}>Projected</span>
      <span className="sr-only">Automated estimate, not a grade from scouts.</span>
      {size === "md" ? <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>{confidenceCaption(rating.confidence)}</span> : null}
    </span>
  );
}

/**
 * One compact prospect row: school logo, "J. Surname" (never an ellipsis) + position chip, school and class, three
 * position-specific stat columns from last season, the projected score, and a short Scout action. Mobile twin: components/ProspectListRow.tsx.
 */
export function ProspectListRow({
  prospect,
  canFollow,
  fit,
  onOpen,
  onToggleWatchlist,
  quietNoStats = false,
}: {
  /** True when no prospect in the list has stats: the list shows one note, so the card drops "No stats yet" and the per-card line. */
  quietNoStats?: boolean;
  prospect: CollegeProspect;
  /** Following is a Pro action; free viewers get the row without the star. */
  canFollow: boolean;
  fit?: ProspectFit | null;
  onOpen: () => void;
  onToggleWatchlist: () => void;
}) {
  const scouts = prospect.aggregate.scout_count;
  const hasReport = prospect.my_report != null;
  const stats = prospect.last_season ?? null;
  const columns = prospectStatColumns(prospect.position, stats);
  return (
    <article className="glass-surface flex flex-col gap-2 p-3" data-testid="prospect-row">
      <button type="button" onClick={onOpen} className="flex w-full items-start gap-3 text-left" aria-label={`Open ${prospect.name}`} data-testid="prospect-player">
        <ProspectAvatar logo={prospect.school_logo_url} position={prospect.position} name={prospect.name} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <PlayerName name={prospect.name} short className="text-body-lg font-semibold" style={{ color: "var(--color-text-primary)" }} />
          <PlayerMetaLine parts={[...positionLeadParts(prospect.position, prospect.position ? positionBadgeLabel(prospect.position) : null), { key: "detail", text: prospectListDetail(prospect.school, prospect.class_year, prospect.draft_year) }]} />
          <span className="flex flex-wrap items-center gap-1">
            {scouts > 0 ? <ToneBadge label={`Scouted by ${scouts}`} color="var(--color-text-muted)" size="xs" /> : null}
            {fit?.needsPosition ? <ToneBadge label="Fits your need" color="var(--color-success)" size="xs" /> : null}
            {fit?.pickNote ? <ToneBadge label={fit.pickNote} color="var(--color-information)" size="xs" /> : null}
          </span>
        </span>
        <ProjectedScore prospect={prospect} quietNoStats={quietNoStats} />
      </button>
      <div className="flex items-end gap-2 pt-2" style={{ borderTop: "var(--border-width-default) solid var(--color-border)" }}>
        {stats ? (
          <dl className="m-0 grid min-w-0 flex-1 grid-cols-3 gap-2" data-testid="prospect-stat-columns">
            {columns.map((col) => (
              <div key={col.label} className="flex min-w-0 flex-col">
                <dd className="m-0 whitespace-nowrap text-base font-extrabold tabular-nums" style={{ color: "var(--color-text-primary)" }}>{col.value}</dd>
                <dt className="whitespace-nowrap text-xs font-bold" style={{ color: "var(--color-text-muted)" }}>{col.label}</dt>
              </div>
            ))}
          </dl>
        ) : quietNoStats ? (
          <span className="min-w-0 flex-1" aria-hidden="true" />
        ) : (
          <p className="m-0 min-w-0 flex-1 text-sm" style={{ color: "var(--color-text-muted)" }} data-testid="prospect-no-stats">Stats appear after his first season.</p>
        )}
        <span className="flex shrink-0 items-center gap-1.5">
          {canFollow ? (
            <button
              type="button"
              onClick={onToggleWatchlist}
              aria-label={`Follow ${prospect.name}`}
              aria-pressed={prospect.on_watchlist}
              className="inline-flex items-center justify-center"
              style={{ width: "var(--touch-target-min)", minHeight: "var(--touch-target-min)", color: prospect.on_watchlist ? "var(--color-premium)" : "var(--color-text-secondary)" }}
            >
              <Icon name={prospect.on_watchlist ? "star-filled" : "star"} size="md" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={onOpen}
            aria-label={hasReport ? `Edit your grade: ${prospect.name}` : `Scout ${prospect.name}`}
            className="inline-flex items-center gap-1 rounded-full px-3 text-sm font-bold"
            style={{ minHeight: "var(--touch-target-min)", color: "var(--color-accent)", border: "var(--border-width-default) solid var(--color-accent)", background: "color-mix(in srgb, var(--color-accent) 10%, transparent)" }}
          >
            {hasReport ? null : <Icon name="plus" size="sm" />}
            {hasReport ? "Edit grade" : "Scout"}
          </button>
        </span>
      </div>
      {prospect.my_report?.grade != null ? (
        <span className="text-xs font-bold" style={{ color: "var(--color-accent)" }}>Your grade: {prospect.my_report.grade}/5</span>
      ) : null}
    </article>
  );
}
