"use client";

import { ListRow } from "@/components/ui/kit";
import { Button } from "@/components/Button";
import { SimGlyph } from "@/components/SimGlyph";
import {
  SimFold,
  SimPlayerChip,
  SimSeeAll,
  SimSheet,
  SimSectionTitle,
  SimTeamLink,
  SimToneBadge,
  type SimCtx,
} from "@/components/SimGameParts";
import { SimFace, SimFeedList } from "@/components/SimHomeParts";
import { SimTeamLogo } from "@/components/SimTeamIdentity";
import { ToneBadge } from "@/components/ToneBadge";
import { createContext, useContext, useState } from "react";
import {
  simMarginLine,
  simPlayoffStatusLabel,
  simStandingsWindow,
  type SimByeAlert,
  type SimGamePlayer,
  type SimHomeResponse,
  type SimTrendRow,
  type SimWaiverSuggestion,
} from "@/lib/simGame";
import { compactCount } from "@/lib/compactModule";
import type { SimTab } from "@/lib/simGameFlow";
import { simByeParts, simInboxParts, simInjuryParts, simStandingsParts, simWaiverParts } from "@/lib/simSummaries";
import { simPreview } from "@/lib/simLayout";
import {
  simByeRowView,
  simCoverRowView,
  simInjuryRowView,
  simOfferRowView,
  simRowName,
  simSpotlightPlayerView,
  simSpotlightRowView,
  simStandingRowView,
  simTransactionFeedItem,
  simTrendRowView,
  simWaiverRowView,
} from "@/lib/simHomeView";
import { metaPartsFromLine } from "@/lib/playerMetaFit";

type OnTab = (tab: SimTab) => void;

function LinkButton({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <Button variant="ghost" onClick={onClick}>
      {children}
    </Button>
  );
}

/** The one action under a player row: a claim, as a full-height button (the row above opens the player). */
/** Which player's Claim is reading the roster right now (that button shows its busy state; set by the Home page). */
export const SimClaimBusyContext = createContext<string | null>(null);

function ClaimAction({ player, onClaim, variant = "secondary" }: { player: SimGamePlayer; onClaim: (p: SimGamePlayer) => void; variant?: "primary" | "secondary" }) {
  const busyId = useContext(SimClaimBusyContext);
  return (
    <div className="flex justify-end px-4 pb-2">
      <Button size="sm" variant={variant} loading={busyId === player.id} onClick={() => onClaim(player)} aria-label={`Claim ${player.name}`}>{`Claim ${simRowName(player)}`}</Button>
    </div>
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
      <ul className="flex flex-col gap-2" aria-label="Bye week alerts">
        {shown.map((a) => {
          const v = simByeRowView(a);
          const fill = a.covered ? [] : a.replacements.slice(0, all ? undefined : 1);
          const cover = a.covered && a.covered_by ? simCoverRowView(a.covered_by, "Covers") : null;
          return (
            <li key={`${a.week}-${a.player.id}`} className="narrow-stack" data-testid="bye-alert">
              <ListRow
                avatar={<SimFace player={a.player} />}
                title={v.title}
                metaParts={metaPartsFromLine(a.player.pos, v.subtitle)}
                trailing={<ToneBadge label={v.badge ?? ""} color={"var(--color-warning)"} size="xs" />}
                onPress={() => ctx.openPlayer(a.player)}
                ariaLabel={v.spoken}
                divider={false}
              />
              {a.covered_by && cover ? (
                <ListRow avatar={<SimFace player={a.covered_by} />} title={cover.title} metaParts={metaPartsFromLine(a.covered_by.pos, cover.subtitle)} value={cover.value} valueLabel={cover.valueLabel} onPress={() => ctx.openPlayer(a.covered_by as SimGamePlayer)} ariaLabel={cover.spoken} divider={false} />
              ) : (
                fill.map((r) => {
                  const c = simCoverRowView(r, "Free agent");
                  return (
                    <div key={r.id}>
                      <ListRow avatar={<SimFace player={r} />} title={c.title} metaParts={metaPartsFromLine(r.pos, c.subtitle)} value={c.value} valueLabel={c.valueLabel} onPress={() => ctx.openPlayer(r)} ariaLabel={c.spoken} divider={false} />
                      <ClaimAction player={r} onClaim={onClaim} />
                    </div>
                  );
                })
              )}
            </li>
          );
        })}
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
        <ul className="flex flex-col gap-2" aria-label="Waiver suggestions">
          {shown.map((s) => {
            const v = simWaiverRowView(s, all);
            return (
              <li key={s.player.id} className="narrow-stack" data-testid="waiver-suggestion">
                <ListRow avatar={<SimFace player={s.player} />} title={v.title} metaParts={metaPartsFromLine(s.player.pos, v.subtitle)} value={v.value} valueLabel={v.valueLabel} onPress={() => ctx.openPlayer(s.player)} ariaLabel={v.spoken} divider={false} />
                {s.drop ? <p className="px-4 pb-1 text-xs" style={{ color: "var(--color-text-muted)" }}>{`Your roster is full: drop ${simRowName(s.drop)} (${s.drop.pos})`}</p> : null}
                <ClaimAction player={s.player} onClaim={onClaim} />
              </li>
            );
          })}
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
        <ul className="flex flex-col" aria-label="Trade offers">
          {shown.map((o) => {
            const v = simOfferRowView(o);
            return (
              <li key={o.id} data-testid="home-offer">
                <ListRow avatar={<SimTeamLogo name={o.from.name} seat={o.from.team_id} size="row" />} title={v.title} subtitle={v.subtitle} value={v.value} onPress={() => onTab("trades")} ariaLabel={v.spoken} />
              </li>
            );
          })}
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
        <ul className="flex flex-col" aria-label="Injuries on your roster">
          {list.map((i, idx) => {
            const v = simInjuryRowView(i);
            return (
              <li key={i.player.id} data-testid="home-injury" style={idx < list.length - 1 ? { borderBottom: "var(--border-width-default) solid var(--color-border)" } : undefined}>
                <ListRow avatar={<SimFace player={i.player} />} title={v.title} metaParts={metaPartsFromLine(i.player.pos, v.subtitle)} trailing={<SimToneBadge label={v.badge ?? ""} tone="danger" />} onPress={() => ctx.openPlayer(i.player)} ariaLabel={v.spoken} divider={false} />
              </li>
            );
          })}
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
          const v = simStandingRowView(r, standings.playoff_spots, simPlayoffStatusLabel(r.playoff_status));
          return (
            <li
              key={r.team_id}
              data-testid="home-standing-row"
              style={{
                borderBottom: v.cut ? "2px dashed var(--color-success)" : undefined,
                background: r.is_you ? "var(--color-accent-soft)" : undefined,
              }}
            >
              <ListRow avatar={<SimTeamLogo name={r.name} seat={r.team_id} size="row" />} title={v.title} subtitle={v.subtitle} value={v.value} onPress={() => ctx.openTeam(r.team_id)} ariaLabel={v.spoken} divider={!v.cut} />
            </li>
          );
        })}
      </ol>
      <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>Dashed line: top {standings.playoff_spots} make the playoffs.</p>
      <LinkButton onClick={() => onTab("league")}>Full standings</LinkButton>
    </SimFold>
  );
}

/** Last week's best and worst, as kit rows: the whole row opens the player; a wire row adds one claim button. */
function TrendList({ list, ctx, onClaim, claim = false }: { list: SimTrendRow[]; ctx: SimCtx; onClaim: (p: SimGamePlayer) => void; claim?: boolean }) {
  return (
    <ul className="flex flex-col" aria-label="Players">
      {list.map((t, idx) => {
        const v = simTrendRowView(t);
        return (
          <li key={t.player.id} data-testid="trend-row" style={!claim && idx < list.length - 1 ? { borderBottom: "var(--border-width-default) solid var(--color-border)" } : undefined}>
            <ListRow avatar={<SimFace player={t.player} />} title={v.title} metaParts={metaPartsFromLine(t.player.pos, v.subtitle)} value={v.value} valueLabel={v.valueLabel} onPress={() => ctx.openPlayer(t.player)} ariaLabel={v.spoken} divider={false} />
            {claim ? <ClaimAction player={t.player} onClaim={onClaim} /> : null}
          </li>
        );
      })}
    </ul>
  );
}

/** Your hottest and coldest players, and who is hot on the wire: three short lists of kit rows. */
export function SimHotColdCard({ ctx, hotCold, onClaim }: { ctx: SimCtx; hotCold: SimHomeResponse["hot_cold"]; onClaim: (p: SimGamePlayer) => void }) {
  const [all, setAll] = useState(false);
  if (!hotCold) return null;
  const { hot, cold, wire } = hotCold;
  if (hot.length + cold.length + wire.length === 0) return null;
  const hidden = [hot, cold, wire].reduce((n, list) => n + Math.max(0, list.length - 3), 0);
  const strip = (list: SimTrendRow[], glyph: "hot" | "cold" | "waiver", title: string, tone: "danger" | "accent" | "success", claim = false) =>
    list.length === 0 ? null : (
      <div className="flex flex-col gap-1" key={title}>
        <SimSectionTitle glyph={glyph} tone={tone}>{title}</SimSectionTitle>
        <TrendList list={all ? list : list.slice(0, 3)} ctx={ctx} onClaim={onClaim} claim={claim} />
      </div>
    );
  return (
    <SimFold id="home.hotcold" glyph="hot" tone="success" title="Hot and cold" parts={[{ key: "hot", text: `${hot.length} hot`, tone: "success" }, { key: "cold", text: `${cold.length} cold`, tone: "accent" }, { key: "wire", text: wire.length ? `${wire.length} on the wire` : "" }]}>
      {strip(hot, "hot", "Heating up", "success")}
      {strip(cold, "cold", "Cooling off", "accent")}
      {strip(wire, "waiver", "Hot on the wire", "success", true)}
      <SimSeeAll hidden={hidden} expanded={all} onToggle={() => setAll((v) => !v)} />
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
  const spotRow = spot ? simSpotlightRowView(spot) : null;
  const spotTeams = spot ? (
    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
      <SimTeamLink teamId={spot.team_a.team_id} name={spot.team_a.name} isYou={spot.team_a.is_you} size="row" stacked />
      <SimGlyph name="trade" size={18} />
      <SimTeamLink teamId={spot.team_b.team_id} name={spot.team_b.name} isYou={spot.team_b.is_you} size="row" stacked />
    </div>
  ) : null;
  return (
    <SimFold id="home.leaguemoves" glyph="league" tone="accent" title="Around the league" openOnPhone={Boolean(spot)} parts={[spot ? { key: "spot", text: "Trade to know", tone: "accent", strong: true } : null, { key: "mv", text: compactCount(league.recent.length, "move"), tone: "muted" }]}>
      {spot && spotRow ? (
        <div data-testid="trade-spotlight">
          <ListRow
            avatar={<SimGlyph name="trade" size={20} />}
            title={spotRow.title}
            subtitle={spotRow.subtitle}
            value={spotRow.value}
            valueLabel="Trade to know"
            onPress={() => setSpotOpen(true)}
            ariaLabel={spotRow.spoken}
            testId="trade-spotlight-open"
            divider={false}
          />
          <div className="py-2">{spotTeams}</div>
          <ul className="flex flex-col">
            {spot.players.map((p, idx) => {
              const v = simSpotlightPlayerView(p);
              return (
                <li key={`${p.role}-${p.id}`} style={idx < spot.players.length - 1 ? { borderBottom: "var(--border-width-default) solid var(--color-border)" } : undefined}>
                  <ListRow avatar={<SimFace player={{ ...p, team: p.team ?? null }} />} title={v.title} subtitle={v.subtitle} trailing={<ToneBadge label={v.badge ?? ""} color={p.role === "get" ? "var(--color-success)" : "var(--color-text-muted)"} size="xs" />} onPress={() => ctx.openPlayer(p as unknown as SimGamePlayer)} ariaLabel={v.spoken} divider={false} />
                </li>
              );
            })}
          </ul>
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
