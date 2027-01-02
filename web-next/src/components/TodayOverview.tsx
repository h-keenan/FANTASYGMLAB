"use client";

import { Facts } from "@/components/ui/Facts";
import { quietReasonLine } from "@/lib/computedSurface";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

import { ButtonLink } from "@/components/Button";
import { FreeLimitNote } from "@/components/FreeLimitNote";
import { SectionHeading } from "@/components/SectionHeading";
import { SkeletonAlsoToday, SkeletonBentoGrid } from "@/components/Skeleton";
import { InfoMark } from "@/components/ui/InfoMark";
import { useExperienceCopy } from "@/context/ExperienceLevelContext";
import { TRADES_BLOCK_COPY } from "@/lib/dashboardLayout";
import { CategoryTile, Tile } from "@/components/ui/Tile";
import { Collapse } from "@/components/ui/Presence";
import { StatusRingMark } from "@/components/ui/StatusHeader";
import { ToneBadge } from "@/components/ToneBadge";
import { Delta } from "@/components/ui/Delta";
import { statusRing } from "@/lib/statusHeader";
import { BENTO_GAP, BENTO_SLOTS } from "@/lib/todayBento";
import { PlayerName } from "@/components/PlayerName";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { playerSurname } from "@/lib/playerNameDisplay";
import { markAlertReadSynced } from "@/lib/alertReadSync";
import { thisWeekHref } from "@/lib/thisWeek";
import { matchupPlanParams } from "@/lib/todayView";
import type { Decision, DecisionSwap } from "@/lib/decisionQueue";
import { alsoToday, foldedKeys, moreToday, type AlsoTodayRow, type MoreTodayRow } from "@/lib/todayFirst";
import { overviewTermKeys } from "@/lib/beginnerWeekly";
import { isQuietRow, quietLine, wordClamp, type OverviewAction, type OverviewDetail, type OverviewKey, type OverviewPlayer, type OverviewRow, type TodayOverview as Overview } from "@/lib/todayOverview";
import { ALERTS_SECTION_HASH } from "@/components/DashboardAlerts";
import { Icon } from "@/components/ui/Icon";
import { availableLeagueHref } from "@/lib/leaguePlatform";
import { motionSafeScrollBehavior } from "@/lib/scrollBehavior";

/** The Matchup page with its lineup planner already on this swap (or on every suggested move when `swap` is null). */
export function swapHref(swap: Pick<DecisionSwap, "out" | "replacement"> | null, leagueId: string, leagueName: string): string {
  const params = new URLSearchParams({ name: leagueName, ...matchupPlanParams(swap) });
  return `/matchup/${encodeURIComponent(leagueId)}?${params.toString()}`;
}

function ref(p: OverviewPlayer) {
  return { id: p.id, name: p.name, position: p.position, team: p.team, tier: p.tier };
}

/** Where a row's action goes; null when it has no destination, so no button is drawn for it (never a dead "#"). */
export function actionHref(a: OverviewAction, leagueId: string, leagueName: string, tradeHref: string): string | null {
  // An imported league cannot open Waivers, Trade Ideas or the GM Plan: no button, never the "Not available" page.
  return availableLeagueHref(rawActionHref(a, leagueId, leagueName, tradeHref));
}

function rawActionHref(a: OverviewAction, leagueId: string, leagueName: string, tradeHref: string): string | null {
  const id = encodeURIComponent(leagueId);
  const query = `?name=${encodeURIComponent(leagueName)}`;
  switch (a.target) {
    case "matchup":
      return swapHref(a.swap, leagueId, leagueName);
    case "waivers":
      return thisWeekHref("waivers", leagueId, leagueName, a.playerId ?? "");
    case "trade_hub":
      return tradeHref;
    case "gm_plan":
      return `/gm-plan/${id}${query}`;
    case "my_team":
      return `/my-team/${id}${query}`;
    default:
      return a.link ?? null;
  }
}

function DetailLine({ d, leagueId, leagueName }: { d: OverviewDetail; leagueId: string; leagueName: string }) {
  return (
    <div className="flex items-center gap-2" data-testid="overview-detail">
      {d.player ? <PlayerAvatarSlot player={ref(d.player)} tier="row" /> : null}
      <span className="min-w-0 flex-1 text-sm" style={{ color: "var(--color-text-secondary)" }}>
        {d.text}
      </span>
      {d.swap ? (
        <ButtonLink href={swapHref(d.swap, leagueId, leagueName)} variant="secondary" size="sm" aria-label={`Swap: ${d.text}`} data-testid="overview-detail-action">
          Swap
        </ButtonLink>
      ) : null}
    </div>
  );
}

/** Overlapped player faces (the shared avatar slot, never an initials stand-in) with a "+N" bubble. */
function FaceStack({ players, more = 0, size = 28 }: { players: OverviewPlayer[]; more?: number; size?: number }) {
  if (players.length === 0) return null;
  return (
    <span className="flex shrink-0 items-center" data-testid="overview-faces">
      {players.map((p, i) => (
        <span key={p.id ?? `${p.name}-${i}`} className="flex shrink-0" style={{ marginLeft: i === 0 ? 0 : -8 }}>
          <PlayerAvatarSlot player={ref(p)} tier="dense" nonInteractive="the tile's toggle is the tap target" />
        </span>
      ))}
      {more > 0 ? (
        <span className="flex shrink-0 items-center justify-center text-caption font-extrabold" style={{ marginLeft: -8, width: size, height: size, borderRadius: "var(--radius-pill)", background: "var(--color-surface-raised)", color: "var(--color-text-secondary)", border: "1px solid var(--glass-nested-border)" }}>
          +{more}
        </span>
      ) : null}
    </span>
  );
}

const TEXT_MUTED = { color: "var(--color-text-muted)" } as const;
const TEXT_SECONDARY = { color: "var(--color-text-secondary)" } as const;

/** A tile that has nothing to draw (muted, or "all handled" with no figure): its one line of status, two lines at most. */
function StatusText({ r }: { r: OverviewRow }) {
  return (
    <span className="text-sm font-bold" style={r.state === "muted" ? TEXT_SECONDARY : undefined} data-testid="overview-status">
      {r.status}
    </span>
  );
}

/** The status the header dot used to carry, now a small chip under the figure (a check + "Set", a chevron + "Bye": the shared Icon, never a typed glyph). Only rows with a real, plain-language status. */
function statusChipFor(r: OverviewRow): { text: string; tone: "up" | "down"; icon: "check" | "chevron-down" } | null {
  // A lineup in trouble says so ONCE, through the swap it shows (never again as a chip); only "Set" is a chip.
  if (r.key === "lineup") return r.big && r.state === "ok" ? { text: "Set", tone: "up", icon: "check" } : null;
  if (r.key === "nextWeek" && r.big) return r.state === "ok" ? { text: "Clear", tone: "up", icon: "check" } : r.state === "act" ? { text: "Bye", tone: "down", icon: "chevron-down" } : null;
  return null;
}

function StatusChip({ r }: { r: OverviewRow }) {
  const chip = statusChipFor(r);
  if (!chip) return null;
  const color = chip.tone === "up" ? "var(--color-delta-up)" : "var(--color-delta-down)";
  return (
    <span className="mt-1 inline-flex w-fit max-w-full items-center gap-1 truncate text-caption font-extrabold " data-testid="overview-status-chip" data-tone={chip.tone} style={{ color, background: `color-mix(in srgb, ${color} 15%, transparent)`, border: `1px solid color-mix(in srgb, ${color} 38%, transparent)`, borderRadius: "var(--radius-pill)", padding: "1px 8px", letterSpacing: "var(--letter-spacing-badge)" }}>
      <Icon name={chip.icon} size="sm" />
      {chip.text}
    </span>
  );
}

function BigFigure({ r, color }: { r: OverviewRow; color?: string }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="flex h-8 items-center truncate text-3xl font-extrabold leading-none tabular-nums" style={{ color: color ?? "var(--color-text-primary)" }} data-testid="overview-big">
        {r.big}
      </span>
      {r.caption ? (
        <span className="pt-1 text-sm leading-tight" style={TEXT_MUTED} data-testid="overview-caption">
          {" "}
          {r.caption.split(" \u00B7 ").map((part, i) => (
            <span key={part} className="whitespace-nowrap">{i > 0 ? " \u00B7 " : ""}{part}</span>
          ))}
        </span>
      ) : null}
      <StatusChip r={r} />
    </span>
  );
}

function ActionButton({ r, href, userId, leagueId }: { r: OverviewRow; href: string; userId: string; leagueId: string }) {
  const a = r.action as OverviewAction;
  return (
    <ButtonLink
      href={href}
      variant={r.state === "act" ? "primary" : "secondary"}
      size="sm"
      aria-label={`${a.label}: ${r.status}`}
      {...(a.target === "link" ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      onClick={a.alertKey ? () => void markAlertReadSynced(userId, leagueId, a.alertKey as string) : undefined}
      data-testid="overview-primary"
      className="shrink-0"
      style={{ alignSelf: "center" }}
    >
      {a.label}
    </ButtonLink>
  );
}

/** A "+14 value" trade chip is a real value delta: draw it as the shared Delta pill. Any other chip ("Bid $3-$6") stays a plain badge. */
const VALUE_CHIP = /^([+\u2212-])\s?(\d[\d,]*(?:\.\d+)?)\s+value\b/i;
function OverviewChip({ r }: { r: OverviewRow }) {
  const m = r.key === "trades" ? VALUE_CHIP.exec(r.chip ?? "") : null;
  if (m) {
    const n = Number(m[2].replace(/,/g, ""));
    return <Delta value={m[1] === "+" ? n : -n} pill suffix="" label="value" testId="overview-chip" className="text-caption " />;
  }
  return <ToneBadge label={r.chip ?? ""} color={r.key === "waivers" ? "var(--color-money)" : "var(--color-accent)"} size="xs" truncate testId="overview-chip" />;
}

/** Which tiles carry their action inside the tile; the rest (no room on a half tile) open it in the tap panel. */
const INLINE_ACTION: ReadonlySet<OverviewKey> = new Set(["lineup", "waivers", "trades"]);

function TileBody({ r, href, userId, leagueId }: { r: OverviewRow; href: string | null; userId: string; leagueId: string }) {
  const action = r.action && href && INLINE_ACTION.has(r.key) ? <ActionButton r={r} href={href} userId={userId} leagueId={leagueId} /> : null;
  switch (r.key) {
    case "lineup": {
      if (!r.big && !r.reason) return <StatusText r={r} />;
      if (r.state !== "act") {
        // Fine: "6/6 starters active" + "Set" chip, with a compact stack of the starters' faces on the right.
        return (
          <span className="flex min-w-0 items-center justify-between gap-3">
            <BigFigure r={r} />
            <FaceStack players={r.faces} more={r.facesMore} />
          </span>
        );
      }
      const swap = r.swap;
      const gain = swap?.gain != null && swap.gain > 0 ? `+${swap.gain.toFixed(1)} pts` : null;
      return (
        <>
          {r.big ? (
            <span className="flex min-w-0 items-center justify-between gap-2" data-testid="overview-issue">
              <span className="text-xl font-extrabold leading-none" style={{ color: "var(--color-warning)" }} data-testid="overview-big">{r.big}</span>
              <span className="shrink-0 text-sm font-bold" style={{ color: "var(--color-accent)" }} data-testid="overview-see-all-issues">see all</span>
            </span>
          ) : null}
          <span className="flex min-w-0 items-center gap-3" data-testid={r.big ? undefined : "overview-issue"}>
            {swap?.out && swap.replacement ? (
              <span className="flex shrink-0 items-center gap-2" data-testid="overview-swap-faces">
                <PlayerAvatarSlot player={ref(swap.out)} tier="card" nonInteractive="the tile's toggle is the tap target" />
                <span aria-hidden="true" style={TEXT_MUTED}><Icon name="arrow-right" size="sm" /></span>
                <PlayerAvatarSlot player={ref(swap.replacement)} tier="card" nonInteractive="the tile's toggle is the tap target" />
              </span>
            ) : (
              <FaceStack players={r.faces.slice(0, 3)} more={Math.max(0, r.faces.length - 3) + r.facesMore} />
            )}
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-base font-extrabold leading-snug [overflow-wrap:break-word]" data-testid="overview-swap">
                {swap?.out && swap.replacement ? `${playerSurname(swap.out.name)} \u2192 ${playerSurname(swap.replacement.name)}` : r.reason}
              </span>
              {gain ? <span className="text-sm font-bold" style={{ color: "var(--color-delta-up)" }} data-testid="overview-swap-gain">{gain}</span> : null}
            </span>
            {action}
          </span>
        </>
      );
    }
    case "playoffs": {
      if (!r.big) return <StatusText r={r} />;
      const tone = r.state === "ok" ? "success" : r.state === "act" ? "warning" : "muted";
      return (
        <>
          <span className="flex min-w-0 items-center gap-3">
            {r.ring != null ? <StatusRingMark ring={statusRing(r.ring, `${r.ring}%`, `Playoff odds ${r.ring}%`, tone)} size={52} /> : null}
            <BigFigure r={r} />
          </span>
          {r.reason ? (
            <span className="mt-auto break-words text-sm leading-snug" style={TEXT_SECONDARY} data-testid="overview-reason">
              {r.reason}
            </span>
          ) : null}
        </>
      );
    }
    case "waivers": {
      const lead = r.players[0];
      if (!lead) return <StatusText r={r} />;
      return (
        <>
          <span className="flex min-w-0 items-center gap-3">
            <PlayerAvatarSlot player={ref(lead)} tier="card" nonInteractive="the tile's toggle is the tap target" />
            <span className="flex min-w-0 flex-1 flex-col">
              <PlayerName name={lead.name} short className="block min-w-0 text-base font-extrabold" />
              {r.caption ? <span className="truncate text-sm" style={TEXT_MUTED}>{r.caption}</span> : null}
            </span>
            {r.drop ? (
              <span className="flex min-w-0 shrink-0 items-center gap-2" data-testid="overview-drop">
                <span aria-hidden="true" style={TEXT_MUTED}><Icon name="arrow-right" size="sm" /></span>
                <PlayerAvatarSlot player={ref(r.drop)} tier="dense" nonInteractive="the tile's toggle is the tap target" />
                <span className="flex max-w-[5.5rem] min-w-0 flex-col text-xs leading-tight" style={TEXT_MUTED}>
                  <span>drop </span>
                  <PlayerName name={r.drop.name} short className="block min-w-0" style={TEXT_SECONDARY} />
                </span>
              </span>
            ) : null}
          </span>
          <span className="mt-auto flex min-w-0 items-center justify-between gap-2">
            <span className="min-w-0 break-words text-sm leading-snug" style={TEXT_SECONDARY} data-testid="overview-reason">{r.reason ?? r.status}</span>
            {action}
          </span>
        </>
      );
    }
    case "trades": {
      if (r.state !== "act") {
        return (
          <>
            <StatusText r={r} />
            {r.caption ? <span className="truncate text-sm" style={TEXT_MUTED} data-testid="overview-caption">{r.caption}</span> : null}
          </>
        );
      }
      return (
        <span className="flex min-w-0 flex-1 items-center gap-3">
          <span className="flex shrink-0 items-center gap-2">
            <FaceStack players={r.give} />
            <span aria-hidden="true" style={TEXT_MUTED}><Icon name="swap" size="sm" /></span>
            <FaceStack players={r.get} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-base font-extrabold leading-snug [overflow-wrap:break-word] [text-wrap:balance]" data-testid="overview-name">{r.partner ? `with ${r.partner}` : r.status}</span>
            {r.caption ? <span className="text-sm" style={TEXT_MUTED} data-testid="overview-caption">{r.caption}</span> : null}
          </span>
          {action ? <span className="flex shrink-0 items-center self-stretch" data-testid="overview-action-slot">{action}</span> : null}
        </span>
      );
    }
    case "news": {
      const p = r.players[0];
      if (!p) return <StatusText r={r} />;
      return (
        <span className="flex min-w-0 items-center gap-3">
          <PlayerAvatarSlot player={ref(p)} tier="row" nonInteractive="the tile's toggle is the tap target" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="min-w-0 text-sm font-bold leading-snug [overflow-wrap:break-word]" title={r.status} data-testid="overview-status">{wordClamp(r.status)}</span>
            {r.reason ? <span className="pt-0.5 text-sm font-semibold leading-snug [overflow-wrap:break-word]" style={TEXT_SECONDARY} data-testid="overview-relevance">{r.reason}</span> : null}
            {r.caption ? <span className="truncate pt-0.5 text-sm" style={TEXT_MUTED} data-testid="overview-caption">{r.caption}</span> : null}
          </span>
        </span>
      );
    }
    default:
      // nextWeek
      if (!r.big) return <StatusText r={r} />;
      return (
        <>
          <BigFigure r={r} color={r.state === "act" ? "var(--color-warning)" : undefined} />
          <span className="mt-auto flex min-w-0"><FaceStack players={r.faces} /></span>
        </>
      );
  }
}

function DetailPanel({ r, panelId, leagueId, leagueName, userId, href, body, folded = false }: { folded?: boolean; r: OverviewRow; panelId: string; leagueId: string; leagueName: string; userId: string; href: string | null; body?: ReactNode }) {
  const action = r.action && href && !INLINE_ACTION.has(r.key) ? <ActionButton r={r} href={href} userId={userId} leagueId={leagueId} /> : null;
  return (
    <div id={panelId} className={`glass-surface flex flex-col gap-2 p-3${folded ? " today-phone-folded" : ""}`} style={{ gridColumn: "1 / -1" }} data-testid={`overview-${r.key}-panel`}>
      {r.details.map((d, i) => (
        <DetailLine key={`${d.text}-${i}`} d={d} leagueId={leagueId} leagueName={leagueName} />
      ))}
      {action ? <span className="flex">{action}</span> : null}
      {body}
    </div>
  );
}

/** The "Also today" chip: a bid is money (green), a value gain is the shared Delta pill, anything else a plain accent badge. */
function AlsoChip({ chip }: { chip: NonNullable<AlsoTodayRow["chip"]> }) {
  if (chip.kind === "value" && chip.value != null) return <Delta value={chip.value} pill suffix="" label="value" testId="today-also-chip" className="text-caption" />;
  return <ToneBadge label={chip.label} color={chip.kind === "bid" ? "var(--color-money)" : "var(--color-accent)"} size="xs" testId="today-also-chip" />;
}

/** A row title: plain words and player names (the shared PlayerName, "J. Surname", never cut or split). */
function AlsoTitle({ parts }: { parts: AlsoTodayRow["parts"] }) {
  return (
    <span className="text-body font-bold [overflow-wrap:break-word]" data-testid="today-also-title">
      {parts.map((part, i) => ("player" in part ? <PlayerName key={i} name={part.player} short className="inline" /> : <span key={i}>{part.text}</span>))}
    </span>
  );
}

/** What a tapped Also today row opens: the row's one-line reason, the cut, the other swaps, the roster-news feed and its one action. */
function AlsoPanel({ r, panelId, leagueId, leagueName, userId, href, body }: { r: OverviewRow; panelId: string; leagueId: string; leagueName: string; userId: string; href: string | null; body?: ReactNode }) {
  const action = r.action && href ? <ActionButton r={r} href={href} userId={userId} leagueId={leagueId} /> : null;
  return (
    <div id={panelId} className="flex flex-col gap-2 px-3 pb-3" data-testid={`today-also-${r.key}-panel`}>
      {r.key === "trades" && (r.give.length > 0 || r.get.length > 0) ? (
        <div className="flex items-center gap-2">
          <FaceStack players={r.give} />
          <span aria-hidden="true" style={TEXT_MUTED}><Icon name="swap" size="sm" /></span>
          <FaceStack players={r.get} />
        </div>
      ) : null}
      {r.key !== "lineup" && r.reason ? (
        <p className="m-0 text-sm leading-snug [overflow-wrap:break-word]" style={TEXT_SECONDARY} data-testid="overview-reason">{r.reason}</p>
      ) : null}
      {r.key === "waivers" && r.drop ? (
        <div className="flex min-w-0 items-center gap-2" data-testid="overview-drop">
          <PlayerAvatarSlot player={ref(r.drop)} tier="row" nonInteractive="the row is the toggle" />
          <span className="min-w-0 text-sm" style={TEXT_SECONDARY}>
            Drop <PlayerName name={r.drop.name} short className="inline" />
          </span>
        </div>
      ) : null}
      {r.details.map((d, i) => (
        <DetailLine key={`${d.text}-${i}`} d={d} leagueId={leagueId} leagueName={leagueName} />
      ))}
      {action ? <span className="flex">{action}</span> : null}
      {body}
    </div>
  );
}

function RowShell({ expandable, onToggle, open, panelId, label, testId, children }: { expandable: boolean; onToggle: () => void; open: boolean; panelId: string; label: string; testId: string; children: ReactNode }) {
  // Under 360px the chip and chevron wrap onto their own line when the title would be left with less than 7rem, so a name is never a column of single letters.
  const className = "flex w-full min-w-0 items-center gap-3 px-3 py-2 text-left max-[359.98px]:flex-wrap";
  const style = { minHeight: "var(--touch-target-min)", color: "inherit", background: "transparent", border: 0 } as const;
  if (!expandable) {
    return (
      <div className={className} style={style} data-testid={testId}>
        {children}
      </div>
    );
  }
  return (
    <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={panelId} aria-label={label} data-testid={testId} className={className} style={style}>
      {children}
    </button>
  );
}

/**
 * Phone "Also today": the overview rows with something to do (waiver add, trade, news, and the lineup when more sits behind
 * the hero) as short rows in ONE grouped glass surface: category tile, faces, a one-line title, one chip, a chevron. A tap opens the
 * row's panel under it (one open at a time, shared with the tiles). Hidden from 1024 up, where the Top-moves rail owns the same decisions.
 */
function AlsoTodayGroup({ heading = "Also today", prefix = "today-also", rows, byKey, openKey, setOpenKey, leagueId, leagueName, userId, tradeHref, newsBody }: { heading?: string; prefix?: string; rows: ReadonlyArray<AlsoTodayRow | MoreTodayRow>; byKey: Map<OverviewKey, OverviewRow>; openKey: OverviewKey | null; setOpenKey: (k: OverviewKey | null) => void; leagueId: string; leagueName: string; userId: string; tradeHref: string; newsBody?: ReactNode }) {
  return (
    <div className="flex flex-col gap-[var(--heading-gap)] lg:hidden" data-testid={prefix}>
      <SectionHeading id={`${prefix}-heading`} icon={prefix === "today-more" ? "more" : "feed"} topic="today">{heading}</SectionHeading>
      <ul className="glass-surface m-0 flex list-none flex-col overflow-hidden p-0" aria-labelledby={`${prefix}-heading`}>
        {rows.map((row, i) => {
          const r = byKey.get(row.key) as OverviewRow;
          const href = r.action ? actionHref(r.action, leagueId, leagueName, tradeHref) : null;
          const body = r.key === "news" ? newsBody : undefined;
          const open = openKey === row.key;
          const panelId = `today-also-panel-${row.key}`;
          const expandable = r.details.length > 0 || Boolean(r.action && href) || Boolean(r.reason) || body != null;
          return (
            <li key={row.key} className="min-w-0" style={i > 0 ? { borderTop: "1px solid var(--color-border)" } : undefined} data-testid={`${prefix}-row`} data-also-key={row.key}>
              {/* A row with nothing behind it is plain text, not a button that looks tappable and does nothing. */}
              <RowShell
                expandable={expandable}
                onToggle={() => setOpenKey(open ? null : row.key)}
                open={open}
                panelId={panelId}
                label={[row.title, row.sub, row.chip?.label].filter(Boolean).join(". ")}
                testId={`today-also-${row.key}-toggle`}
              >
                <CategoryTile category={row.key} />
                {row.players.length > 0 ? <FaceStack players={row.players} /> : null}
                <span className="flex min-w-0 flex-1 flex-col max-[359.98px]:min-w-[7rem]">
                  <AlsoTitle parts={row.parts} />
                  {row.sub ? <span className="text-body-sm [overflow-wrap:break-word]" style={TEXT_MUTED}><Facts text={row.sub} /></span> : null}
                </span>
                {row.chip ? <span className="shrink-0"><AlsoChip chip={row.chip} /></span> : null}
                {expandable ? <span aria-hidden="true" className="shrink-0 max-[359.98px]:ml-auto" style={{ color: "var(--color-text-muted)" }}><Icon name={open ? "chevron-down" : "chevron-right"} size="md" /></span> : null}
              </RowShell>
              <Collapse open={open} id={panelId}>
                <AlsoPanel r={r} panelId={`${panelId}-body`} leagueId={leagueId} leagueName={leagueName} userId={userId} href={href} body={body} />
              </Collapse>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * Today's "This week" overview (docs/ui-patterns.md, "This week overview"): ALWAYS the same six rows (Lineup, Waiver adds,
 * Trades, News, Next week, Playoffs) under the matchup card; each is a status mark, a label, one line, avatars where a
 * player is involved and at most one action. Rows never disappear: unavailable data is a muted reason. What the rows do not
 * cover (injury, draft and other briefing decisions) sits behind "See all" -> GM Plan. The model is lib/todayOverview.ts
 * (byte-identical twin of the app's). `newsBody` is the full roster-news feed behind the News row's tap (`#alerts` opens it).
 * Mobile twin: components/TodayOverview.tsx.
 */
export function TodayOverview({
  overview,
  leagueId,
  leagueName,
  userId,
  tradeHref,
  newsBody,
  pending = false,
  proUpsell,
  entitlement,
  quietReason,
  heroKind = null,
}: {
  /** The kind of the "Do this first" decision above (lib/todayFirst.ts): its row is not drawn again below. `null`: no hero, every act row is listed. */
  heroKind?: Decision["kind"] | null;
  /** The dashboard's `quiet_reason`: said as one muted line when every tile is quiet. */
  quietReason?: string | null;
  overview: Overview;
  leagueId: string;
  leagueName: string;
  userId: string;
  /** Where the Trades row's View opens (the best idea's page, or Trade Hub). */
  tradeHref: string;
  newsBody?: ReactNode;
  /** The matchup read has not settled: hold the place so nothing jumps when the rows fill in. */
  pending?: boolean;
  proUpsell?: { hidden: number } | null;
  entitlement?: { is_premium: boolean; visible_count: number; hidden_count: number; free_limit?: number };
}) {
  const copy = useExperienceCopy();
  // The one tile whose detail panel is open (a tap toggles it; `#alerts` opens News).
  const [openKey, setOpenKey] = useState<OverviewKey | null>(null);
  // `#alerts` (the retired Alerts route, the header bell) opens the News row and brings it into view.
  useEffect(() => {
    const check = () => {
      if (window.location.hash !== `#${ALERTS_SECTION_HASH}`) return;
      setOpenKey("news");
      // Phones fold the News tile into the Also today row (the tile is display:none there), so scroll to whichever is on screen.
      const tile = document.getElementById(ALERTS_SECTION_HASH);
      const target = tile && tile.offsetParent !== null ? tile : (document.querySelector('[data-also-key="news"]') ?? tile);
      target?.scrollIntoView?.({ block: "start", behavior: motionSafeScrollBehavior() });
    };
    check();
    window.addEventListener("hashchange", check);
    return () => window.removeEventListener("hashchange", check);
  }, []);

  if (pending) {
    return (
      <section className="today-overview flex flex-col gap-2" aria-busy="true" data-testid="today-overview-loading">
        <SkeletonAlsoToday />
        <SkeletonBentoGrid />
      </section>
    );
  }
  const planHref = `/gm-plan/${encodeURIComponent(leagueId)}?name=${encodeURIComponent(leagueName)}`;
  const { overflow } = overview;
  const byKey = new Map(overview.rows.map((r) => [r.key, r] as const));
  // Phones: rows with something to do live in the hero or the Also today group; their tiles fold away below 1024 (CSS .today-phone-folded).
  const also = alsoToday(overview, heroKind);
  const more = moreToday(overview);
  const folded = new Set([...foldedKeys(overview, heroKind), ...more.map((m) => m.key)]);
  const quietReasonText = quietReasonLine(quietReason, overview.rows.length > 0 && overview.rows.every((r) => r.state !== "act"));
  return (
    <section className="today-overview flex flex-col gap-[var(--heading-gap)]" aria-labelledby="today-overview-heading" data-testid="today-overview" data-fgl-dashboard-useful="true" data-fgl-this-week="true" data-fgl-dashboard-complete="true">
      <div className={also.length > 0 || more.length > 0 ? "hidden lg:block" : undefined}>
      <SectionHeading
        id="today-overview-heading"
        icon="overview"
        topic="today"
        help={<InfoMark label="your week at a glance" lines={[copy.help("dashboardGamePlan"), overview.rows.every((r) => r.state !== "act") ? copy.help("dashboardNothingUrgent") : null, overview.rows.some((r) => r.key === "trades" && r.state === "act") && copy.isBeginner ? TRADES_BLOCK_COPY.beginnerExplainer : null]} glossary={["playoffs"]} beginnerOnly />}
      >
        This week
      </SectionHeading>
      </div>
      {also.length > 0 ? <AlsoTodayGroup rows={also} byKey={byKey} openKey={openKey} setOpenKey={setOpenKey} leagueId={leagueId} leagueName={leagueName} userId={userId} tradeHref={tradeHref} newsBody={newsBody} /> : null}
      {more.length > 0 ? <AlsoTodayGroup heading="More" prefix="today-more" rows={more} byKey={byKey} openKey={openKey} setOpenKey={setOpenKey} leagueId={leagueId} leagueName={leagueName} userId={userId} tradeHref={tradeHref} /> : null}
      <div className="bento-rows grid grid-cols-2" style={{ gap: BENTO_GAP }} data-testid="overview-rows">
        {(() => {
          // The detail panel opens full width under the tile's grid row: after the second half tile, or right after a wide one.
          const out: ReactNode[] = [];
          let panel: ReactNode = null;
          let col = 0;
          // A run of quiet wide tiles (Lineup, Waiver add, Trades, News with nothing to draw) is ONE glass card of rows on the phone.
          let run: ReactNode[] = [];
          const flushRun = () => {
            if (run.length === 0) return;
            out.push(<div key={`group-${out.length}`} className="tile-group glass-surface" style={{ gridColumn: "1 / -1" }} data-testid="overview-status-rows">{run}</div>);
            run = [];
          };
          for (const slot of BENTO_SLOTS) {
            const r = byKey.get(slot.key);
            if (!r) continue;
            const a = r.action;
            const href = a ? actionHref(a, leagueId, leagueName, tradeHref) : null;
            const body = r.key === "news" ? newsBody : undefined;
            const hasPanel = r.details.length > 0 || body != null || Boolean(a && href && !INLINE_ACTION.has(r.key));
            const open = openKey === r.key && hasPanel;
            const panelId = `overview-panel-${r.key}`;
            const tile = (
              <Tile
                key={r.key}
                kicker={r.key === "waivers" && r.label === "Waiver adds" ? "Waiver add" : r.label}
                state={r.state}
                span={slot.span}
                quiet={isQuietRow(r)}
                summary={quietLine(r)}
                testId={`overview-${r.key}`}
                id={r.key === "news" ? ALERTS_SECTION_HASH : undefined}
                className={folded.has(r.key) ? "today-phone-folded" : ""}
                label={`${r.label}: ${r.status}`}
                onToggle={hasPanel ? () => setOpenKey((cur) => (cur === r.key ? null : r.key)) : undefined}
                expanded={hasPanel ? open : undefined}
                controls={hasPanel ? panelId : undefined}
                category={slot.key}
                info={overviewTermKeys(r).length > 0 ? <InfoMark label={r.label} glossary={overviewTermKeys(r)} beginnerOnly /> : undefined}
                trailing={r.chip && r.state === "act" ? <OverviewChip r={r} /> : undefined}
              >
                <TileBody r={r} href={href} userId={userId} leagueId={leagueId} />
              </Tile>
            );
            const wideQuiet = slot.span === 2 && isQuietRow(r);
            // A tile that is folded away on phones stays inside the run, so it never splits the list in two (News used to get its own card).
            if (wideQuiet || (run.length > 0 && folded.has(r.key))) run.push(tile);
            else {
              flushRun();
              out.push(tile);
            }
            if (open) panel = <DetailPanel key={`${r.key}-panel`} r={r} panelId={panelId} leagueId={leagueId} leagueName={leagueName} userId={userId} href={href} body={body} folded={folded.has(r.key)} />;
            col += slot.span;
            if (col >= 2) {
              col = 0;
              if (panel) {
                flushRun();
                out.push(panel);
                panel = null;
              }
            }
          }
          flushRun();
          if (panel) out.push(panel);
          return out;
        })()}
      </div>
      {quietReasonText ? (
        <p className="m-0 text-sm" style={{ color: "var(--color-text-muted)" }} data-testid="overview-quiet-reason">
          {quietReasonText}
        </p>
      ) : null}
      {availableLeagueHref(planHref) ? (
      <Link href={planHref} aria-label={overflow.count > 0 ? `See all ${overflow.count} more in the GM Plan` : "Open the full GM Plan"} className="tap-link flex min-w-0 items-center gap-2 text-body font-bold" style={{ minHeight: "var(--touch-target-min)", color: "var(--color-accent)", textDecoration: "none" }} data-testid="overview-see-all">
        <span className="flex min-w-0 flex-1 flex-col">
          <span>{overflow.count > 0 ? `${overflow.count} more in GM Plan` : "Full GM Plan"}</span>
          {overflow.count > 0 && overflow.lead ? (
            <span className="min-w-0 text-body-sm font-normal [overflow-wrap:break-word]" style={{ color: "var(--color-text-secondary)" }} data-testid="overview-overflow-lead">
              {overflow.lead}
            </span>
          ) : null}
        </span>
        <span className="shrink-0" aria-hidden="true"><Icon name="chevron-right" size="md" /></span>
      </Link>
      ) : null}
      {proUpsell ? (
        <Link href="/premium" className="glass-surface flex items-center justify-between gap-2 px-3" style={{ minHeight: 44, border: "var(--border-width-default) solid var(--color-premium)", color: "inherit", textDecoration: "none" }} data-testid="more-moves-upsell">
          <span className="text-sm font-bold">
            {proUpsell.hidden} more move{proUpsell.hidden === 1 ? "" : "s"} on Pro
          </span>
          <span className="text-sm font-bold shrink-0" style={{ color: "var(--color-premium)" }}>
            Upgrade <Icon name="arrow-right" size="sm" />
          </span>
        </Link>
      ) : entitlement ? (
        <FreeLimitNote kind="window" noun="next moves" limit={entitlement.free_limit} total={entitlement.visible_count + entitlement.hidden_count} shown={entitlement.visible_count} isPremium={entitlement.is_premium} />
      ) : null}
    </section>
  );
}
