"use client";

import { useState, type CSSProperties } from "react";

import { AccentCard } from "@/components/AccentCard";
import { SimFold, SimPlayerNameTap } from "@/components/SimGameParts";
import { ToneBadge } from "@/components/ToneBadge";
import { TrophyIcon } from "@/components/TrophyIcon";
import {
  simAchievementDate,
  simAchievementGroups,
  simAchievementLine,
  simAchievementProgressPct,
  simAchievementRarityLabel,
  simAchievementsParts,
  type SimAchievement,
  type SimAchievementsPayload,
  type SimTrophyRow,
} from "@/lib/simAchievements";
import { Collapse } from "@/components/ui/Presence";
import { BADGE_GRID, badgeLook, badgeStrokeWidth, badgeSymbolPx, badgeSymbol, badgeTagToken } from "@/lib/simBadge";
import { ProgressFill } from "@/components/Motion";

/**
 * The round badge: one symbol per achievement key (lib/simBadge.ts), filled by rarity (epic gold, rare teal, common and every bad badge
 * neutral, never red or green); locked is the same symbol in a muted outline. Decorative; the row carries the name and the rarity word.
 */
export function SimAchievementBadge({ a, size = 36 }: { a: Pick<SimAchievement, "rarity" | "tone" | "unlocked"> & Partial<Pick<SimAchievement, "key" | "detail" | "tier" | "progress">>; size?: number }) {
  const look = badgeLook(a);
  const sym = badgeSymbol(a);
  const locked = look.tone === "locked";
  const ink = look.ink ?? (locked ? "var(--color-text-muted)" : "var(--color-text-secondary)");
  const style: CSSProperties = {
    width: size,
    height: size,
    borderRadius: "var(--radius-pill)",
    color: ink,
    background: look.fill ?? (locked ? "transparent" : "color-mix(in srgb, var(--color-text-muted) 20%, transparent)"),
    boxShadow: locked ? "inset 0 0 0 2px var(--color-text-muted)" : undefined,
  };
  const inner = badgeSymbolPx(size);
  const stroke = badgeStrokeWidth(inner);
  return (
    <span className="inline-flex shrink-0 items-center justify-center" style={style} aria-hidden="true" data-testid="achievement-badge" data-rarity={a.rarity} data-tone={look.tone} data-unlocked={a.unlocked ? "true" : "false"}>
      {sym.kind === "number" ? (
        <span className="font-extrabold tabular-nums" style={{ fontSize: Math.round(size * (sym.text.length > 1 ? 0.4 : 0.46)) }} data-testid="streak-number">{sym.text}</span>
      ) : (
        <svg width={inner} height={inner} viewBox={`0 0 ${BADGE_GRID} ${BADGE_GRID}`} fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" focusable="false" data-testid="badge-symbol">
          {sym.paths.map((p, i) => (
            <path key={i} d={p.d} fill={p.mode === "fill" || p.mode === "both" ? "currentColor" : "none"} stroke={p.mode === "fill" ? "none" : "currentColor"} strokeWidth={p.w ? p.w * (stroke / 1.9) : stroke} />
          ))}
        </svg>
      )}
    </span>
  );
}

/** One badge row: tap to open its detail (what it is, when, how far along). */
function Row({ a }: { a: SimAchievement }) {
  const [open, setOpen] = useState(false);
  const color = `var(--color-${badgeTagToken(a)})`;
  const date = simAchievementDate(a);
  const pct = simAchievementProgressPct(a.progress);
  return (
    <li>
      <button
        type="button"
        className="flex w-full items-center gap-3 py-2 text-left"
        style={{ minHeight: "var(--touch-target-min)" }}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        data-testid="achievement-row"
        data-unlocked={a.unlocked ? "true" : "false"}
      >
        <SimAchievementBadge a={a} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="break-words text-sm font-extrabold" style={{ color: a.unlocked ? "var(--color-text-primary)" : "var(--color-text-secondary)" }}>{a.name}</span>
          <span className="truncate text-xs" style={{ color: "var(--color-text-muted)" }}>
            {a.unlocked ? date : a.progress ? a.progress.text : "Locked"}
          </span>
        </span>
        <ToneBadge label={simAchievementRarityLabel(a.rarity)} color={color} size="xs" />
      </button>
      {!a.unlocked && a.progress ? (
        <div className="mb-1 ml-12 h-1 overflow-hidden" style={{ borderRadius: "var(--radius-pill)", background: "var(--color-surface-muted)" }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${a.name} progress`}>
          <ProgressFill percent={pct} color={color} style={{ opacity: 0.8 }} />
        </div>
      ) : null}
      <Collapse open={open}>
        <p className="mb-2 ml-12 text-xs" style={{ color: "var(--color-text-secondary)" }} data-testid="achievement-detail">
          {simAchievementLine(a)}
          {a.unlocked && a.player ? <>{" ("}<SimPlayerNameTap player={a.player}>{a.player.name}</SimPlayerNameTap>{")"}</> : null}
        </p>
      </Collapse>
    </li>
  );
}

/**
 * The Achievements CompactModule (Home, the offseason review and the final Season in Review): the badges earned this season,
 * the career ladder and what is still locked with progress. Renders only what the server's `achievements` payload says.
 */
export function SimAchievementsModule({ payload, seasonNo, id = "home.achievements", openOnPhone = false }: { payload: SimAchievementsPayload | null | undefined; seasonNo?: number | null; id?: string; openOnPhone?: boolean }) {
  if (!payload || !Array.isArray(payload.items)) return null;
  const groups = simAchievementGroups(payload, seasonNo);
  return (
    <SimFold id={id} glyph="trophy" tone="warning" title="Achievements" parts={simAchievementsParts(payload)} openOnPhone={openOnPhone} testId="sim-achievements">
      {groups.length === 0 ? (
        <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>Nothing earned yet. Win a few, stack a streak, chase a title.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {groups.map((g) => (
            <section key={`${g.key}-${g.title}`} aria-label={g.title}>
              <p className="text-xs font-extrabold " style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>{g.title}</p>
              <ul>{g.items.map((a) => <Row key={a.id} a={a} />)}</ul>
            </section>
          ))}
        </div>
      )}
    </SimFold>
  );
}

/** A team's champion trophies, newest first (team history). Gold: a title is the premium meaning here. */
export function SimTrophyRow({ rows }: { rows: SimTrophyRow[] }) {
  if (rows.length === 0) return null;
  return (
    <section className="flex flex-col gap-2" aria-label="Championship trophies" data-testid="sim-trophy-row">
      <ul className="flex flex-wrap gap-2">
        {rows.map((r) => (
          <li key={r.label}>
            <AccentCard accent="var(--color-premium)" compact as="div">
              <div className="flex items-center gap-2">
                <TrophyIcon size={28} color="var(--color-premium)" />
                <span className="flex flex-col">
                  <span className="text-sm font-extrabold">{r.label}</span>
                  <span className="text-xs tabular-nums" style={{ color: "var(--color-text-secondary)" }}>{r.record}</span>
                </span>
              </div>
            </AccentCard>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Compact badge chips (your team page, a player's History tab). */
export function SimBadgeChips({ items, label = "Achievements" }: { items: SimAchievement[]; label?: string }) {
  if (items.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2" aria-label={label} data-testid="sim-badge-chips">
      {items.map((a) => (
        <li key={a.id} className="inline-flex items-center gap-2 pr-2" style={{ borderRadius: "var(--radius-pill)", background: "var(--color-surface-muted)" }} title={a.detail}>
          <SimAchievementBadge a={a} size={28} />
          <span className="text-xs font-bold">{a.name}<span style={{ color: "var(--color-text-muted)" }}> {a.season_label}</span></span>
          {a.detail ? <span className="sr-only">{a.detail}</span> : null}
        </li>
      ))}
    </ul>
  );
}
