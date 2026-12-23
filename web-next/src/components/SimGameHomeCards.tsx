"use client";

import { Icon } from "@/components/ui/Icon";
import { Button } from "@/components/Button";
import { PositionBadge } from "@/components/PositionBadge";
import { SimGlyph } from "@/components/SimGlyph";
import {
  SimFold,
  SimMiniPlayer,
  SimPlayerChip,
  SimPlayerNameTap,
  SimSeeAll,
  SimSheet,
  SimSectionTitle,
  SimTeamLink,
  SimToneBadge,
  SimTrend,
  type SimCtx,
} from "@/components/SimGameParts";
import { SimFeedList } from "@/components/SimHomeParts";
import { SimTeamIdentity } from "@/components/SimTeamIdentity";
import { ToneBadge } from "@/components/ToneBadge";
import { useState } from "react";
import {
  simFmtPts,
  simProjNote,
  simFmtRecord,
  simMarginLine,
  simPlayoffStatusLabel,
  simStandingsWindow,
  type SimByeAlert,
  type SimGamePlayer,
  type SimHomeResponse,
  type SimTrendRow,
  type SimWaiverSuggestion,
  simOutLine,
} from "@/lib/simGame";
import { compactCount } from "@/lib/compactModule";
import type { SimTab } from "@/lib/simGameFlow";
import { simByeParts, simInboxParts, simInjuryParts, simStandingsParts, simWaiverParts } from "@/lib/simSummaries";
import { simPreview } from "@/lib/simLayout";
import { simTransactionFeedItem } from "@/lib/simHomeView";

type OnTab = (tab: SimTab) => void;

function LinkButton({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button type="button" className="tap-link self-start text-xs font-bold" style={{ color: "var(--color-accent)", minHeight: "var(--touch-target-min)" }} onClick={onClick}>
      {children}
    </button>
  );
}

/** Upcoming byes that leave a starter hole, with the bench cover or free agents to claim. */
export function SimByeCard({ ctx, alerts, onTab, onClaim }: { ctx: SimCtx; alerts: SimByeAlert[]; onTab: OnTab; onClaim: (p: SimGamePlayer) => void }) {
  const [all, setAll] = useState(false);
  if (alerts.length === 0) return null;
  const uncovered = alerts.filter((a) => !a.covered).length;
  const { shown, hidden } = simPreview(alerts, all, 2);
  return (
    <SimFold
      id="home.bye"
      glyph="bye"
      tone={uncovered ? "warning" : "success"}
      title="Bye-week cover"
      parts={simByeParts(alerts)}
    >
      <ul className="flex flex-col gap-3" aria-label="Bye week alerts">
        {shown.map((a) => (
          <li key={`${a.week}-${a.player.id}`} className="flex flex-col gap-1.5" data-testid="bye-alert">
            <div className="flex flex-wrap items-center gap-1.5">
              <ToneBadge label={a.weeks_away === 0 ? "This week" : `Week ${a.week}`} color={"var(--color-warning)"} size="xs" />
              <PositionBadge position={a.player.pos} label={a.pos_label} />
              <ToneBadge label={a.covered ? "Covered" : "Needs cover"} color={a.covered ? "var(--color-success)" : "var(--color-warning)"} size="xs" />
            </div>
            <SimPlayerChip player={{ ...a.player, status: "bye" }} size={28} hidePosition quick />
            <p className="text-xs" style={{ color: "var(--color-text-secondary)" }}>{a.message}</p>
            {a.covered && a.covered_by ? (
              <div className="flex items-center gap-2 text-xs" style={{ color: "var(--color-success)" }}>
                <SimGlyph name="check" size={14} />
                <SimMiniPlayer player={a.covered_by} onOpen={ctx.openPlayer} />
              </div>
            ) : a.replacements.length > 0 ? (
              <ul className="flex flex-col gap-1" aria-label="Free agents who could fill in">
                {a.replacements.slice(0, all ? undefined : 1).map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2">
                    <SimMiniPlayer player={r} onOpen={ctx.openPlayer} />
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="text-xs font-bold tabular-nums">{simProjNote(r) ?? `${simFmtPts(r.projection)} proj`}</span>
                      <Button size="sm" onClick={() => onClaim(r)} aria-label={`Claim ${r.name}`}>Claim</Button>
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>
      <SimSeeAll hidden={hidden} expanded={all} onToggle={() => setAll((v) => !v)} />
      {uncovered ? <LinkButton onClick={() => onTab("players")}>Open the waiver wire</LinkButton> : null}
    </SimFold>
  );
}

/** Free agents who would improve your lineup, each with the factors behind the suggestion. */
export function SimWaiverCard({ ctx, suggestions, onClaim, onTab }: { ctx: SimCtx; suggestions: SimWaiverSuggestion[]; onClaim: (p: SimGamePlayer) => void; onTab: OnTab }) {
  const [all, setAll] = useState(false);
  const { shown, hidden } = simPreview(suggestions, all, 2);
  return (
    <SimFold
      id="home.waivers"
      glyph="waiver"
      tone="success"
      title="Waiver targets"
      openOnPhone={suggestions.length > 0}
      parts={simWaiverParts(suggestions)}
    >
      {suggestions.length === 0 ? (
        <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>Nothing on the wire beats your roster right now. Check back after the next games.</p>
      ) : (
        <ul className="flex flex-col gap-3" aria-label="Waiver suggestions">
          {shown.map((s) => (
            <li key={s.player.id} className="flex flex-col gap-1" data-testid="waiver-suggestion">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <div className="min-w-[9rem] flex-1">
                  <SimPlayerChip player={s.player} size={32} />
                </div>
                <span className="flex shrink-0 flex-col items-end leading-tight">
                  <SimTrend delta={Math.max(s.gain_now, s.gain_ros)} />
                  <span className="text-caption" style={{ color: "var(--color-text-muted)" }}>{s.gain_now >= s.gain_ros ? "this week" : "per week"}</span>
                </span>
                <Button size="sm" onClick={() => onClaim(s.player)} aria-label={`Claim ${s.player.name}`}>Claim</Button>
              </div>
              <ul className="flex flex-col gap-0.5 pl-1">
                {s.reasons.slice(0, all ? undefined : 1).map((r) => (
                  <li key={r} className="flex items-start gap-1.5 text-xs" style={{ color: "var(--color-text-secondary)" }}>
                    <span aria-hidden="true" style={{ color: "var(--color-success)" }}><Icon name="plus" size="sm" /></span>
                    <span className="min-w-0">{r}</span>
                  </li>
                ))}
                {s.drop ? (
                  <li className="flex items-start gap-1.5 text-xs" style={{ color: "var(--color-text-muted)" }}>
                    <span aria-hidden="true" style={{ color: "var(--color-text-muted)" }}>-</span>
                    <span className="min-w-0">Your roster is full: drop <SimPlayerNameTap player={s.drop}>{s.drop.name}</SimPlayerNameTap> ({s.drop.pos})</span>
                  </li>
                ) : null}
              </ul>
            </li>
          ))}
        </ul>
      )}
      <SimSeeAll hidden={hidden} expanded={all} onToggle={() => setAll((v) => !v)} />
      <LinkButton onClick={() => onTab("players")}>Browse every free agent</LinkButton>
    </SimFold>
  );
}

/** Trade offers waiting on you: one compact line each (who, give/get names, expiry); the Trades tab has the detail. */
export function SimInboxCard({ inbox, onTab }: { ctx?: SimCtx; inbox: SimHomeResponse["inbox"]; onTab: OnTab }) {
  const [all, setAll] = useState(false);
  if (!inbox || !inbox.open) return null;
  const { count, items } = inbox;
  const { shown, hidden } = simPreview(items, all, 2);
  const names = (list: SimGamePlayer[]) =>
    list.map((p, i) => (
      <span key={`${p.id}-${i}`}>
        {i > 0 ? ", " : ""}
        <SimPlayerNameTap player={p}>{p.name}</SimPlayerNameTap>
      </span>
    ));
  return (
    <SimFold
      id="home.inbox"
      glyph="trade"
      tone={count ? "accent" : "muted"}
      title="Trade inbox"
      openOnPhone={count > 0}
      parts={simInboxParts(inbox)}
    >
      {count === 0 ? (
        <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>No offers waiting. AI managers send new ones most weeks.</p>
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Trade offers">
          {shown.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                className="flex w-full flex-col gap-1 text-left"
                style={{ minHeight: "var(--touch-target-min)", background: "none", border: 0, color: "inherit", font: "inherit", cursor: "pointer" }}
                aria-label={`Trade offer from ${o.from.name}. Give ${names(o.you_give)}. Get ${names(o.you_get)}. Expires week ${o.expires_week}. Open trades`}
                onClick={() => onTab("trades")}
                data-testid="home-offer"
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <SimTeamIdentity name={o.from.name} size="chip" />
                  <span className="ml-auto shrink-0 text-xs" style={{ color: "var(--color-text-muted)" }}>expires wk {o.expires_week}</span>
                  <span className="shrink-0" aria-hidden="true" style={{ color: "var(--color-text-muted)" }}><Icon name="chevron-right" size="sm" /></span>
                </span>
                <span className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
                  <span style={{ color: "var(--color-text-muted)" }} className="font-bold">Give</span> {names(o.you_give)}
                  {" · "}
                  <span style={{ color: "var(--color-success)" }} className="font-bold">Get</span> {names(o.you_get)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <SimSeeAll hidden={hidden} expanded={all} onToggle={() => setAll((v) => !v)} />
      <Button size="sm" variant={count ? "primary" : "secondary"} onClick={() => onTab("trades")}>{count ? "Review offers" : "Open Trades"}</Button>
    </SimFold>
  );
}

/** Injured players on your roster, starters first. */
export function SimInjuriesCard({ ctx, injuries }: { ctx: SimCtx; injuries: SimHomeResponse["injuries"] }) {
  const list = injuries ?? [];
  return (
    <SimFold
      id="home.injuries"
      glyph="injury"
      tone={list.length ? "warning" : "muted"}
      title="Injury report"
      parts={simInjuryParts(list)}
    >
      {list.length === 0 ? (
        <p className="flex items-center gap-2 text-sm" style={{ color: "var(--color-success)" }}><SimGlyph name="check" size={14} />Everyone on your roster is healthy.</p>
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Injuries on your roster">
          {list.map((i) => (
            <li key={i.player.id} className="flex items-center justify-between gap-2" data-testid="home-injury">
              <div className="min-w-0 flex-1">
                <SimPlayerChip player={i.player} size={28} />
              </div>
              <span className="flex shrink-0 flex-col items-end gap-1">
                <SimToneBadge label={i.player.injury ? simOutLine({ out_weeks: i.out_weeks, injury: i.player.injury }) : `Out ${i.out_weeks} wk`} tone="warning" />
                <span className="text-caption" style={{ color: i.starting ? "var(--color-warning)" : "var(--color-text-muted)" }}>{i.starting ? "In your lineup" : i.note}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </SimFold>
  );
}

/** Where you sit and the playoff cut line. Phones see the six rows around the cut first. */
export function SimStandingsCard({ ctx, standings, onTab }: { ctx: SimCtx; standings: SimHomeResponse["standings"]; onTab: OnTab }) {
  if (!standings) return null;
  const rows = simStandingsWindow(standings.rows, 6);
  const margin = simMarginLine(standings);
  const mTone = standings.margin == null ? "var(--color-text-secondary)" : standings.margin >= 0 ? "var(--color-success)" : "var(--color-warning)";
  return (
    <SimFold
      id="home.standings"
      glyph="standings"
      tone={standings.in_playoffs ? "success" : "warning"}
      title="Playoff picture"
      openOnPhone
      parts={simStandingsParts(standings)}
    >
      {margin ? <p className="text-xs font-bold" style={{ color: mTone }}>{margin}</p> : null}
      <ol className="flex flex-col" aria-label="Standings snapshot">
        {rows.map((r) => {
          const cut = r.rank === standings.playoff_spots;
          const label = simPlayoffStatusLabel(r.playoff_status);
          return (
            <li
              key={r.team_id}
              style={{
                borderBottom: cut ? "2px dashed var(--color-success)" : "var(--border-width-default) solid var(--color-border)",
                background: r.is_you ? "var(--color-accent-soft)" : undefined,
              }}
            >
              <button
                type="button"
                className="grid w-full grid-cols-[1.25rem_1fr_auto_auto_auto] items-center gap-2 px-1 text-left"
                style={{ minHeight: "var(--touch-target-min)", background: "none", border: 0, color: "inherit", font: "inherit", cursor: "pointer" }}
                aria-label={`${r.name}${r.is_you ? " (you)" : ""}, rank ${r.rank}, ${simFmtRecord(r)}${label ? `, ${label}` : ""}. Open team`}
                onClick={() => ctx.openTeam(r.team_id)}
                data-testid="home-standing-row"
              >
                <span className="text-xs font-extrabold tabular-nums" style={{ color: r.rank <= standings.playoff_spots ? "var(--color-success)" : "var(--color-text-muted)" }}>{r.rank}</span>
                <SimTeamIdentity name={r.name} isYou={r.is_you} size="chip" bold={r.is_you} />
                <span className="text-xs tabular-nums" style={{ color: r.streak?.startsWith("W") ? "var(--color-success)" : r.streak?.startsWith("L") ? "var(--color-warning)" : "var(--color-text-muted)" }}>{r.streak ?? ""}</span>
                <span className="text-sm font-bold tabular-nums" title={label || undefined}>{simFmtRecord(r)}</span>
                <span aria-hidden="true" style={{ color: "var(--color-text-muted)" }}><Icon name="chevron-right" size="sm" /></span>
              </button>
            </li>
          );
        })}
      </ol>
      <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>Dashed line: top {standings.playoff_spots} make the playoffs.</p>
      <LinkButton onClick={() => onTab("league")}>Full standings</LinkButton>
    </SimFold>
  );
}

/** A horizontally scrolling strip of compact player tiles: one row of chips instead of a tall list. */
function TrendStrip({ list, ctx, onClaim, claim = false }: { list: SimTrendRow[]; ctx: SimCtx; onClaim: (p: SimGamePlayer) => void; claim?: boolean }) {
  return (
    <ul className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1" aria-label="Players">
      {list.map((t) => (
        <li key={t.player.id} className="flex w-36 shrink-0 snap-start flex-col gap-1 p-2" style={{ borderRadius: "var(--radius-card, 12px)", border: "var(--border-width-default) solid var(--color-border)" }} data-testid="trend-row">
          <SimMiniPlayer player={t.player} onOpen={ctx.openPlayer} size={24} />
          <span className="flex items-center justify-between text-xs">
            <span className="tabular-nums font-bold">{simFmtPts(t.last_week)}</span>
            <SimTrend delta={t.delta} />
          </span>
          {claim ? <Button size="sm" variant="secondary" onClick={() => onClaim(t.player)} aria-label={`Claim ${t.player.name}`}>Claim</Button> : null}
        </li>
      ))}
    </ul>
  );
}

/** Your hottest and coldest players, and who is hot on the wire (swipeable strips). */
export function SimHotColdCard({ ctx, hotCold, onClaim }: { ctx: SimCtx; hotCold: SimHomeResponse["hot_cold"]; onClaim: (p: SimGamePlayer) => void }) {
  if (!hotCold) return null;
  const { hot, cold, wire } = hotCold;
  if (hot.length + cold.length + wire.length === 0) return null;
  const strip = (list: SimTrendRow[], glyph: "hot" | "cold" | "waiver", title: string, tone: "danger" | "accent" | "success", claim = false) =>
    list.length === 0 ? null : (
      <div className="flex flex-col gap-1" key={title}>
        <SimSectionTitle glyph={glyph} tone={tone}>{title}</SimSectionTitle>
        <TrendStrip list={list} ctx={ctx} onClaim={onClaim} claim={claim} />
      </div>
    );
  return (
    <SimFold id="home.hotcold" glyph="hot" tone="danger" title="Hot and cold" parts={[{ key: "hot", text: `${hot.length} hot`, tone: "danger" }, { key: "cold", text: `${cold.length} cold`, tone: "accent" }, { key: "wire", text: wire.length ? `${wire.length} on the wire` : "" }]}>
      {strip(hot, "hot", "Heating up", "danger")}
      {strip(cold, "cold", "Cooling off", "accent")}
      {strip(wire, "waiver", "Hot on the wire", "success", true)}
    </SimFold>
  );
}

/** The most interesting trade this week, then the latest moves around the league. Every row opens its story. */
export function SimLeagueMovesCard({ ctx, league, names, onTab }: { ctx: SimCtx; league: SimHomeResponse["league"]; names: Record<string, string>; onTab: OnTab }) {
  const [all, setAll] = useState(false);
  const [spotOpen, setSpotOpen] = useState(false);
  if (!league) return null;
  const spot = league.spotlight;
  if (!spot && league.recent.length === 0) return null;
  const { shown, hidden } = simPreview(league.recent, all, 3);
  const moves = shown.map((m, i) => simTransactionFeedItem(m, i, names));
  const spotTeams = spot ? (
    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
      <SimTeamLink teamId={spot.team_a.team_id} name={spot.team_a.name} isYou={spot.team_a.is_you} size="row" stacked />
      <SimGlyph name="trade" size={18} />
      <SimTeamLink teamId={spot.team_b.team_id} name={spot.team_b.name} isYou={spot.team_b.is_you} size="row" stacked />
    </div>
  ) : null;
  return (
    <SimFold id="home.league" glyph="league" tone="accent" title="Around the league" openOnPhone={Boolean(spot)} parts={[spot ? { key: "spot", text: "Trade to know", tone: "accent", strong: true } : null, { key: "mv", text: compactCount(league.recent.length, "move"), tone: "muted" }]}>
      {spot ? (
        <div className="flex flex-col gap-2 p-2" style={{ borderRadius: "var(--radius-card, 12px)", background: "color-mix(in srgb, var(--color-premium) 10%, transparent)" }} data-testid="trade-spotlight">
          <button
            type="button"
            className="flex w-full flex-col gap-2 text-left"
            style={{ minHeight: "var(--touch-target-min)", background: "none", border: 0, color: "inherit", font: "inherit", cursor: "pointer" }}
            aria-haspopup="dialog"
            aria-label={`Trade to know, week ${spot.week}. ${spot.headline}. ${spot.team_a.name} and ${spot.team_b.name}. Open trade`}
            onClick={() => setSpotOpen(true)}
            data-testid="trade-spotlight-open"
          >
            <span className="flex items-center gap-2"><SimGlyph name="spark" size={14} /><ToneBadge label="Trade to know" color="var(--color-premium)" size="xs" /><span className="flex-1 text-xs" style={{ color: "var(--color-text-muted)" }}>Week {spot.week}</span><span aria-hidden="true" style={{ color: "var(--color-text-muted)" }}><Icon name="chevron-right" size="sm" /></span></span>
            <span className="text-sm font-bold">{spot.headline}</span>
            <span className="text-xs" style={{ color: "var(--color-text-secondary)" }}>{spot.text}</span>
          </button>
          {spotTeams}
          <div className="flex flex-wrap gap-2">
            {spot.players.map((p) => (
              <span key={`${p.role}-${p.id}`} className="flex items-center gap-1"><ToneBadge label={p.role} color={p.role === "get" ? "var(--color-success)" : "var(--color-text-muted)"} size="xs" /><SimPlayerChip player={p} size={24} quick /></span>
            ))}
          </div>
          {spotOpen ? (
            <SimSheet title={spot.headline} onClose={() => setSpotOpen(false)}>
              <div className="flex flex-col gap-3 pt-1" data-testid="trade-spotlight-sheet">
                <p className="pr-10 text-xs font-bold" style={{ color: "var(--color-text-muted)" }}>{`Trade to know · Week ${spot.week}`}</p>
                <p className="text-sm">{spot.text}</p>
                {spotTeams}
                {spot.players.map((p) => (
                  <div key={`${p.role}-${p.id}`} className="flex items-center gap-2"><ToneBadge label={p.role} color={p.role === "get" ? "var(--color-success)" : "var(--color-text-muted)"} size="xs" /><SimPlayerChip player={p} size={32} quick /></div>
                ))}
              </div>
            </SimSheet>
          ) : null}
        </div>
      ) : null}
      <SimFeedList items={moves} names={names} onOpenPlayer={ctx.openPlayer} onOpenTeam={ctx.openTeam} showWeek label="Recent moves" />
      <SimSeeAll hidden={hidden} expanded={all} onToggle={() => setAll((v) => !v)} />
      <LinkButton onClick={() => onTab("league")}>See the full feed</LinkButton>
    </SimFold>
  );
}
