"use client";

import { quietReasonLine } from "@/lib/computedSurface";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

import { ButtonLink } from "@/components/Button";
import { FreeLimitNote } from "@/components/FreeLimitNote";
import { SectionHeading } from "@/components/SectionHeading";
import { InfoMark } from "@/components/ui/InfoMark";
import { TRADES_BLOCK_COPY } from "@/lib/dashboardLayout";
import { useExperienceCopy } from "@/context/ExperienceLevelContext";
import { SkeletonAlsoToday } from "@/components/Skeleton";
import { Collapse } from "@/components/ui/Presence";
import { Delta } from "@/components/ui/Delta";
import { PlayerName } from "@/components/PlayerName";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { markAlertReadSynced } from "@/lib/alertReadSync";
import { thisWeekHref } from "@/lib/thisWeek";
import { matchupPlanParams } from "@/lib/todayView";
import type { Decision, DecisionSwap } from "@/lib/decisionQueue";
import { alsoToday, foldedKeys, moreToday, type AlsoTodayRow, type MoreTodayRow } from "@/lib/todayFirst";
import { type OverviewAction, type OverviewDetail, type OverviewKey, type OverviewPlayer, type OverviewRow, type TodayOverview as Overview } from "@/lib/todayOverview";
import { ALERTS_SECTION_HASH } from "@/components/DashboardAlerts";
import { Icon } from "@/components/ui/Icon";
import { motionSafeScrollBehavior } from "@/lib/scrollBehavior";

/** The Matchup page with its lineup planner already on this swap (or on every suggested move when `swap` is null). */
export function swapHref(swap: Pick<DecisionSwap, "out" | "replacement"> | null, leagueId: string, leagueName: string): string {
  const params = new URLSearchParams({ name: leagueName, ...matchupPlanParams(swap) });
  return `/matchup/${encodeURIComponent(leagueId)}?${params.toString()}`;
}

function ref(p: OverviewPlayer) {
  return { id: p.id, name: p.name, position: p.position, team: p.team, tier: p.tier };
}

export function actionHref(a: OverviewAction, leagueId: string, leagueName: string, tradeHref: string): string {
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
      return a.link ?? "#";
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

/** The trailing figure of a row: a bid is money (green), a value gain is the shared Delta, anything else plain secondary text. No pill. */
function AlsoChip({ chip }: { chip: NonNullable<AlsoTodayRow["chip"]> }) {
  if (chip.kind === "value" && chip.value != null) return <Delta value={chip.value} suffix="" label="value" testId="today-also-chip" className="text-body-sm" />;
  return <span className="text-body-sm font-semibold" style={{ color: chip.kind === "bid" ? "var(--color-money)" : "var(--color-text-secondary)" }} data-testid="today-also-chip">{chip.label}</span>;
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
    <div id={panelId} className="flex flex-col gap-2 pb-3" data-testid={`today-also-${r.key}-panel`}>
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

/**
 * Phone "Also today": the overview rows with something to do (waiver add, trade, news, and the lineup when more sits behind
 * the hero) as short rows in ONE grouped glass surface: category tile, faces, a one-line title, one chip, a chevron. A tap opens the
 * row's panel under it (one open at a time, shared with the tiles). Hidden from 1024 up, where the Top-moves rail owns the same decisions.
 */
function AlsoTodayGroup({ heading = "Also today", prefix = "today-also", noFaces = false, help, rows, byKey, openKey, setOpenKey, leagueId, leagueName, userId, tradeHref, newsBody }: { heading?: string; prefix?: string; noFaces?: boolean; help?: ReactNode; rows: ReadonlyArray<AlsoTodayRow | MoreTodayRow>; byKey: Map<OverviewKey, OverviewRow>; openKey: OverviewKey | null; setOpenKey: (k: OverviewKey | null) => void; leagueId: string; leagueName: string; userId: string; tradeHref: string; newsBody?: ReactNode }) {
  return (
    <div className="flex flex-col gap-[var(--heading-gap)]" data-testid={prefix}>
      <SectionHeading id={`${prefix}-heading`} sentenceCase help={help}>{heading}</SectionHeading>
      <ul className="plain-list" aria-labelledby={`${prefix}-heading`}>
        {rows.map((row) => {
          const r = byKey.get(row.key) as OverviewRow;
          const href = r.action ? actionHref(r.action, leagueId, leagueName, tradeHref) : null;
          const body = r.key === "news" ? newsBody : undefined;
          const open = openKey === row.key;
          const panelId = `today-also-panel-${row.key}`;
          const expandable = r.details.length > 0 || Boolean(r.action && href) || Boolean(r.reason) || body != null;
          return (
            <li key={row.key} className="min-w-0" data-testid={`${prefix}-row`} data-also-key={row.key}>
              <button
                type="button"
                onClick={expandable ? () => setOpenKey(open ? null : row.key) : undefined}
                aria-expanded={expandable ? open : undefined}
                aria-controls={expandable ? panelId : undefined}
                aria-label={[row.title, row.sub, row.chip?.label].filter(Boolean).join(". ")}
                data-testid={`today-also-${row.key}-toggle`}
                className="flex w-full min-w-0 items-center gap-3 py-2 text-left"
                style={{ minHeight: "var(--touch-target-min)", color: "inherit", background: "transparent", border: 0 }}
              >
                {!noFaces && row.players.length > 0 ? <FaceStack players={row.players} /> : null}
                <span className="flex min-w-0 flex-1 flex-col">
                  <AlsoTitle parts={row.parts} />
                  {row.sub ? <span className="text-body-sm [overflow-wrap:break-word]" style={TEXT_MUTED}>{row.sub}</span> : null}
                </span>
                {row.chip ? <span className="shrink-0"><AlsoChip chip={row.chip} /></span> : null}
                {expandable ? <span aria-hidden="true" className="shrink-0" style={{ color: "var(--color-text-muted)" }}><Icon name={open ? "chevron-down" : "chevron-right"} size="md" /></span> : null}
              </button>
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
  showHandled = false,
  sample = false,
}: {
  /** The kind of the "Do this first" decision above (lib/todayFirst.ts): its row is not drawn again below. `null`: no hero, every act row is listed. */
  heroKind?: Decision["kind"] | null;
  /** No hero is carrying the handled rows, so list them here (otherwise the "All clear" section owns them). */
  showHandled?: boolean;
  /** The labelled sample league: made-up players have no photo, so no faces are drawn. */
  sample?: boolean;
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
      </section>
    );
  }
  const planHref = `/gm-plan/${encodeURIComponent(leagueId)}?name=${encodeURIComponent(leagueName)}`;
  const { overflow } = overview;
  const byKey = new Map(overview.rows.map((r) => [r.key, r] as const));
  // One list for every breakpoint: rows with something to do ("Also today"), the standing rows ("More"), then what is quiet.
  const also = alsoToday(overview, heroKind);
  const more = moreToday(overview);
  const shown = new Set<OverviewKey>([...also.map((r) => r.key), ...more.map((m) => m.key), ...foldedKeys(overview, heroKind)]);
  // Rows with nothing to do stay reachable as plain lines: an unavailable row says why; a handled row is here only when no hero lists it under "All clear".
  const quiet = overview.rows.filter((r) => !shown.has(r.key) && (r.state === "muted" || (r.state === "ok" && showHandled)));
  // The beginner "?" that explains the week (and trades when the Trades row has an idea) sits on the first list heading.
  const weekHelp = (
    <InfoMark label="your week at a glance" lines={[copy.help("dashboardGamePlan"), overview.rows.every((r) => r.state !== "act") ? copy.help("dashboardNothingUrgent") : null, overview.rows.some((r) => r.key === "trades" && r.state === "act") && copy.isBeginner ? TRADES_BLOCK_COPY.beginnerExplainer : null]} glossary={["playoffs"]} beginnerOnly />
  );
  const quietReasonText = quietReasonLine(quietReason, overview.rows.length > 0 && overview.rows.every((r) => r.state !== "act"));
  return (
    <section className="today-overview flex flex-col gap-[var(--section-gap)]" aria-label="Your week" data-testid="today-overview" data-fgl-dashboard-useful="true" data-fgl-this-week="true" data-fgl-dashboard-complete="true">
      <h2 id="today-overview-heading" className="sr-only">
        This week
      </h2>
      {also.length > 0 ? <AlsoTodayGroup noFaces={sample} help={weekHelp} rows={also} byKey={byKey} openKey={openKey} setOpenKey={setOpenKey} leagueId={leagueId} leagueName={leagueName} userId={userId} tradeHref={tradeHref} newsBody={newsBody} /> : null}
      {more.length > 0 ? <AlsoTodayGroup heading="More" prefix="today-more" help={also.length === 0 ? weekHelp : undefined} rows={more} byKey={byKey} openKey={openKey} setOpenKey={setOpenKey} leagueId={leagueId} leagueName={leagueName} userId={userId} tradeHref={tradeHref} /> : null}
      {quiet.length > 0 ? (
        <div className="flex flex-col gap-[var(--heading-gap)]" data-testid="today-quiet">
          <SectionHeading sentenceCase>Status</SectionHeading>
          <ul className="plain-list">
            {quiet.map((r) => (
              <li key={r.key} id={r.key === "news" ? ALERTS_SECTION_HASH : undefined} className="flex min-w-0 flex-col py-2" data-testid={`overview-${r.key}`}>
                <span className="text-body font-semibold">{r.label}</span>
                <span className="text-body-sm [overflow-wrap:break-word]" style={TEXT_SECONDARY} data-testid="overview-status">{r.status}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {quietReasonText ? (
        <p className="m-0 text-sm" style={{ color: "var(--color-text-muted)" }} data-testid="overview-quiet-reason">
          {quietReasonText}
        </p>
      ) : null}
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
