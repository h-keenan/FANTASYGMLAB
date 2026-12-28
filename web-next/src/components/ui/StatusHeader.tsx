"use client";

import { ModuleMore } from "@/components/ui/ModuleMore";
import Link from "next/link";
import { useState, type ReactNode } from "react";

import { AccentCard } from "@/components/AccentCard";
import { ButtonLink, Button } from "@/components/Button";
import { chipsFromStatus } from "@/lib/appHeader";
import { useHeaderContext } from "@/lib/headerContext";
import { SkeletonRegion, SkeletonStatusHeader } from "@/components/Skeleton";
import { CompactPlayerCard } from "@/components/ui/CompactPlayerCard";
import { PlayerAccordionRow } from "@/components/ui/PlayerAccordionRow";
import {
  statusAttentionAria,
  statusHeaderModel,
  type StatusAttentionItem,
  type StatusHeaderModel,
  type StatusMiniStat,
  type StatusRing,
  type StatusTone,
} from "@/lib/statusHeader";
import { Icon } from "@/components/ui/Icon";

/**
 * THE players-first status header (docs/ui-patterns.md, "StatusHeader"): status ring + three mini stats, then a short
 * "Needs your attention" list of player rows (shared `PlayerRow`, so every row has an avatar), then the one primary
 * action in cyan, then optional CompactModules (`children`). Used on Today, My Team and Fantasy Sim Home; the page
 * hands it a `StatusHeaderModel` built by the pure adapters in lib/statusHeader.ts. Gold is never used here (it is for
 * premium meaning only). Mobile twin: mobile/src/components/StatusHeader.tsx.
 */

const TONE: Record<StatusTone, string> = {
  success: "var(--color-success)",
  danger: "var(--color-danger)",
  warning: "var(--color-warning)",
  accent: "var(--color-accent)",
  muted: "var(--color-text-muted)",
};

export function StatusRingMark({ ring, size = 54 }: { ring: StatusRing; size?: number }) {
  const stroke = 5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const color = TONE[ring.tone];
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }} role="img" aria-label={ring.label} data-testid="status-ring" data-pct={ring.pct ?? ""}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-surface-muted)" strokeWidth={stroke} />
        {ring.pct != null ? (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={color}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${(c * ring.pct) / 100} ${c}`}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        ) : null}
      </svg>
      <span className="absolute whitespace-nowrap font-extrabold tabular-nums" style={{ color: "var(--color-text-primary)", fontSize: `${Math.max(10, Math.round((size - stroke * 2) * 0.3))}px`, letterSpacing: "-0.03em", lineHeight: 1 }} aria-hidden="true">
        {ring.center}
      </span>
    </span>
  );
}

function MiniStat({ stat }: { stat: StatusMiniStat }) {
  const body = (
    <>
      <span className="text-caption font-extrabold uppercase" style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>
        {stat.label}
      </span>
      <span className="min-w-min break-words text-base font-extrabold tabular-nums" style={{ color: stat.tone ? TONE[stat.tone] : "var(--color-text-primary)" }}>
        {stat.value}
      </span>
    </>
  );
  const className = "glass-surface flex min-w-0 flex-col gap-0.5 px-2.5 py-1.5";
  const style = { minHeight: "var(--touch-target-min)", borderRadius: "var(--radius-card, 12px)", color: "inherit", textDecoration: "none" } as const;
  return stat.href ? (
    <Link href={stat.href} className={className} style={style} aria-label={`${stat.label}: ${stat.value}`} data-testid={`status-stat-${stat.key}`}>
      {body}
    </Link>
  ) : (
    <div className={className} style={style} data-testid={`status-stat-${stat.key}`}>
      {body}
    </div>
  );
}

/** The right edge of an attention row: one figure (or one grade), never a cluster. */
function RowFigure({ item }: { item: StatusAttentionItem }) {
  if (item.grade) {
    return (
      <span className="flex flex-col items-end" data-testid="status-row-grade">
        <span className="text-base font-extrabold" style={{ color: "var(--color-accent)" }}>
          {item.grade}
        </span>
        <span className="text-caption font-extrabold uppercase" style={{ color: "var(--color-text-muted)" }}>
          GRADE
        </span>
      </span>
    );
  }
  if (!item.stat) return null;
  return (
    <span className="flex flex-col items-end">
      <span className="text-base font-extrabold tabular-nums" style={{ color: item.stat.tone ? TONE[item.stat.tone] : "var(--color-text-primary)" }}>
        {item.stat.value}
      </span>
      <span className="text-caption font-extrabold uppercase" style={{ color: "var(--color-text-muted)" }}>
        {item.stat.label}
      </span>
    </span>
  );
}

function AttentionRow({ item, first }: { item: StatusAttentionItem; first: boolean }) {
  const [open, setOpen] = useState(false);
  const border = first ? undefined : { borderTop: "var(--border-width-default) solid var(--color-border)" };
  const player = { id: item.playerId, name: item.name, position: item.position, team: item.team, tier: item.tier };
  // The shared player anatomy: the row is a PlayerAccordionRow (avatar slot included) when it has a sentence to
  // expand, otherwise a CompactPlayerCard that links out. One key figure (or one grade) sits at the right edge.
  if (item.detail) {
    const trailingFact = item.grade
      ? { key: "grade", label: "GRADE", value: item.grade, tone: "accent" as const }
      : item.stat
        ? { key: "stat", label: item.stat.label, value: item.stat.value, tone: item.stat.tone === "success" ? ("success" as const) : item.stat.tone === "danger" ? ("danger" as const) : item.stat.tone === "warning" ? ("warning" as const) : undefined }
        : null;
    return (
      <li style={border} data-testid="status-attention-row">
        <PlayerAccordionRow
          player={player}
          mode={item.grade ? "sim" : "desk"}
          metaText={item.meta}
          trailingFact={trailingFact}
          open={open}
          onToggle={() => setOpen(!open)}
          ariaLabel={`${statusAttentionAria(item)}. ${open ? "Collapse" : "Expand"}`}
          testId="status-attention-accordion"
        >
          <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>{item.detail}</p>
          {item.href ? (
            <ModuleMore href={item.href}>Open</ModuleMore>
          ) : null}
        </PlayerAccordionRow>
      </li>
    );
  }
  const card = <CompactPlayerCard player={player} detail={item.meta} trailing={<RowFigure item={item} />} />;
  return (
    <li style={border} data-testid="status-attention-row">
      {item.href ? (
        <div className="flex w-full items-center gap-1" style={{ minHeight: "var(--touch-target-min)" }}>
          <span className="min-w-0 flex-1">{card}</span>
          <Link href={item.href} aria-label={statusAttentionAria(item)} data-row-arrow className="tap-link inline-flex shrink-0 items-center justify-center" style={{ color: "var(--color-accent)", textDecoration: "none", minWidth: "var(--touch-target-min)", minHeight: "var(--touch-target-min)" }}>
            <span aria-hidden="true"><Icon name="arrow-right" size="md" /></span>
          </Link>
        </div>
      ) : (
        <div className="flex w-full items-center" style={{ minHeight: "var(--touch-target-min)" }} aria-label={statusAttentionAria(item)}>
          <span className="min-w-0 flex-1">{card}</span>
        </div>
      )}
    </li>
  );
}

export function StatusHeader({
  model: raw,
  attentionTitle = "Needs your attention",
  badge,
  lead,
  headerHref,
  onAction,
  actionLoading = false,
  testId = "status-header",
  headerChips = true,
  children,
}: {
  model: StatusHeaderModel;
  attentionTitle?: string;
  /** A small pill beside the kicker (archetype, status). */
  badge?: ReactNode;
  /** Team identity shown before the headline (Fantasy Sim Home: the user's team logo). */
  lead?: ReactNode;
  /** Makes the ring + headline block a link (Today: the matchup page). */
  headerHref?: string;
  /** Handles a primary action that has an `actionKey` instead of an href (the sim switches tabs). */
  onAction?: (actionKey: string) => void;
  actionLoading?: boolean;
  testId?: string;
  /** Publish the ring and mini stats to the app header ribbon (default). A page whose body already shows those numbers (the weekly recap) turns it off so they appear once. */
  headerChips?: boolean;
  /** CompactModules that follow the header (the "optional CompactModules" of the stack). */
  children?: ReactNode;
}) {
  const model = statusHeaderModel(raw);
  // The header's context ribbon (UI pass 7): the same glanceable facts, one tap away from the top of the page on every scroll position.
  useHeaderContext(headerChips ? chipsFromStatus(model) : []);
  const top = (
    <>
      {lead}
      {model.ring ? <StatusRingMark ring={model.ring} /> : null}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-caption font-extrabold uppercase" style={{ color: "var(--color-accent)", letterSpacing: "var(--letter-spacing-badge)" }}>
            {model.kicker}
          </span>
          {badge}
        </span>
        <span className="text-base font-extrabold leading-snug" data-testid="status-headline">
          {model.headline}
        </span>
        {model.context ? (
          <span className="text-sm leading-snug" style={{ color: "var(--color-text-secondary)" }} data-testid="status-context">
            {model.context}
          </span>
        ) : null}
      </span>
    </>
  );
  const primary = model.primary;
  return (
    <section className="flex flex-col gap-2" data-testid={testId} aria-label={model.kicker}>
      <AccentCard accent="var(--color-accent-strong)" as="div">
        {headerHref ? (
          <Link href={headerHref} className="flex items-center gap-3" style={{ minHeight: "var(--touch-target-min)", color: "inherit", textDecoration: "none" }} aria-label={[model.kicker, model.headline, model.context].filter(Boolean).join(". ")}>
            {top}
          </Link>
        ) : (
          <div className="flex items-center gap-3">{top}</div>
        )}
        {model.stats.length > 0 ? (
          <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${model.stats.length}, minmax(0, 1fr))` }} data-testid="status-stats">
            {model.stats.map((stat) => (
              <MiniStat key={stat.key} stat={stat} />
            ))}
          </div>
        ) : null}
        {model.attention.length > 0 ? (
          <div className="flex flex-col" data-testid="status-attention">
            <span className="text-caption font-extrabold uppercase" style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>
              {attentionTitle}
            </span>
            <ul className="m-0 flex list-none flex-col p-0">
              {model.attention.map((item, index) => (
                <AttentionRow key={item.key} item={item} first={index === 0} />
              ))}
            </ul>
          </div>
        ) : null}
        {primary ? (
          primary.href ? (
            <ButtonLink href={primary.href} variant="primary" fullWidth data-testid="status-primary">
              {primary.label}
            </ButtonLink>
          ) : (
            <Button variant="primary" fullWidth loading={actionLoading} onClick={() => primary.actionKey && onAction?.(primary.actionKey)} data-testid="status-primary">
              {primary.label}
            </Button>
          )
        ) : null}
      </AccentCard>
      {children}
    </section>
  );
}

/** The loading silhouette of `StatusHeader` (ring + headline, three stats, attention rows, primary button). */
export function StatusHeaderSkeleton({ label = "status", rows = 3 }: { label?: string; rows?: number }) {
  return (
    <SkeletonRegion label={label}>
      <SkeletonStatusHeader rows={rows} />
    </SkeletonRegion>
  );
}
