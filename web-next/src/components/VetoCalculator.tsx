"use client";

import { ExpandingSearch } from "@/components/ui/ExpandingSearch";
import { ListEmpty } from "@/components/ui/ListControls";
import { toUserErrorMessage } from "@/lib/errorMessages";
import { TeamNameLink } from "@/components/TeamNameLink";
import { useMemo, useState } from "react";
import { useLatestGate } from "@/lib/useLatestGate";

import { AccentCard } from "@/components/AccentCard";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { PillRow } from "@/components/PillRow";
import { PremiumUpsellCard } from "@/components/PremiumUpsellCard";
import { SectionHeading } from "@/components/SectionHeading";
import { ToneBadge } from "@/components/ToneBadge";
import { SnapshotTile } from "@/components/SnapshotTile";
import { TradeAssetRow } from "@/components/TradeAssetExchange";
import { mergeSearchMatches, useLeaguePlayerSearch } from "@/lib/leaguePlayerSearch";
import { api, type DraftPickAsset, type RankedPlayer, type TeamProfile } from "@/lib/api";
import {
  buildVetoRequest,
  formatSigned,
  vetoBandTone,
  vetoHasResult,
  vetoSideDirection,
  vetoAssetLabel,
  vetoStandingLine,
  vetoDeltaTone,
  vetoMeterPercent,
  VETO_BAND_TICKS,
  vetoStatusMessage,
  vetoWorstPositionLine,
  VETO_BAND_LABEL,
  type VetoBand,
  type VetoCheckResponse,
  type VetoSide,
} from "@/lib/commissionerIntegrity";
import { pickToTradeAsset, playerToTradeAsset } from "@/lib/tradeAnalyzerPresentation";
import { SkeletonText } from "@/components/Skeleton";
import { teamPickerLabel } from "@/lib/teamLabel";

/**
 * Commissioner: Trade veto calculator. The commissioner enters a proposed
 * two-team trade (Sleeper does not publish pending trades) and the server
 * (modules/trade_veto.py) grades it for BOTH whole rosters at each team's own
 * posture, so a rebuilding team that sells a vet for youth or picks can lose
 * market value and still read fine. Nothing is computed here. A decision aid:
 * the league's rules decide. Mirrors mobile's CommissionerScreen section.
 */

const TONE_COLOR = {
  success: "var(--color-success)",
  warning: "var(--color-warning)",
  danger: "var(--color-danger)",
  muted: "var(--color-text-muted)",
} as const;

function bandColor(band: VetoBand): string {
  return TONE_COLOR[vetoBandTone(band)];
}

interface TeamOption {
  rosterId: string;
  label: string;
  playerIds: Set<string>;
}

interface PoolData {
  teams: TeamOption[];
  rankings: RankedPlayer[];
  picks: DraftPickAsset[];
}

const MAX_RESULTS = 40;

/** A pick on the owner's own list: no owner line, and no "(owner)" repeated in the label. */
function ownedPickAsset(pick: DraftPickAsset) {
  return { ...pickToTradeAsset(pick), label: vetoAssetLabel(pick.label, pick.owner_team_name), owner_team_name: undefined };
}

function Caption({ children }: { children: string }) {
  return (
    <span className="text-xs font-bold " style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>
      {children}
    </span>
  );
}

function AssetChips({ label, items, fromTeam }: { label: string; items: string[]; fromTeam: string }) {
  return (
    <div className="flex flex-col gap-1" data-testid={`veto-${label.toLowerCase()}`}>
      <Caption>{label}</Caption>
      {items.length ? (
        <ul className="flex flex-wrap gap-1.5">
          {items.map((name, i) => (
            <li
              key={`${name}-${i}`}
              className="glass-surface px-2 py-1 text-sm"
              style={{ color: "var(--color-text-primary)" }}
            >
              {vetoAssetLabel(name, fromTeam)}
            </li>
          ))}
        </ul>
      ) : (
        <span className="text-sm" style={{ color: "var(--color-text-muted)" }}>
          Nothing
        </span>
      )}
    </div>
  );
}

function VetoSideCard({ side, hurt, otherName, leagueId }: { side: VetoSide; hurt: boolean; otherName: string; leagueId?: string }) {
  const posture = vetoSideDirection(side);
  const standing = vetoStandingLine(side);
  const worst = vetoWorstPositionLine(side);
  return (
    <AccentCard accent={hurt ? "var(--color-warning)" : "var(--color-border)"} as="article">
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-col min-w-0">
          <TeamNameLink leagueId={leagueId} rosterId={side.roster_id} name={side.team_name} className="text-base font-extrabold" />
          {standing ? (
            <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
              {standing}
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
          {hurt ? <ToneBadge label="Hurt most" color="var(--color-warning)" /> : null}
          {posture ? <ToneBadge label={posture} color="var(--color-text-muted)" /> : null}
        </div>
      </div>
      <AssetChips label="Gives" items={side.sends} fromTeam={side.team_name} />
      <AssetChips label="Gets" items={side.receives} fromTeam={otherName} />
      <div className="grid grid-cols-2 gap-2">
        <SnapshotTile compact label="Market value" value={formatSigned(side.market_delta)} tone={vetoDeltaTone(side.market_delta)} glyph="power" />
        <SnapshotTile compact label="Lineup pts/wk" value={formatSigned(side.points_per_week, 1)} tone={vetoDeltaTone(side.points_per_week)} glyph="starter" />
      </div>
      {worst ? (
        <span className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
          {worst}
        </span>
      ) : null}
    </AccentCard>
  );
}

function OutrageMeter({ outrage, color }: { outrage: number; color: string }) {
  const pct = vetoMeterPercent(outrage);
  return (
    <div
      className="relative w-full"
      style={{ height: 8 }}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      aria-label="Outrage score"
      data-testid="veto-meter"
    >
      <div className="absolute inset-0" style={{ background: "var(--color-border)", borderRadius: 4 }} />
      <div className="absolute inset-y-0 left-0" style={{ width: `${pct}%`, background: color, borderRadius: 4 }} />
      {VETO_BAND_TICKS.map((tick) => (
        <div
          key={tick}
          className="absolute"
          style={{ left: `${tick}%`, top: -2, bottom: -2, width: 2, background: "var(--color-text-muted)", opacity: 0.6 }}
          data-testid="veto-tick"
        />
      ))}
    </div>
  );
}

export function VetoResult({ result, leagueId }: { result: VetoCheckResponse; leagueId?: string }) {
  if (!vetoHasResult(result)) return null;
  const band = result.band as VetoBand;
  const color = bandColor(band);
  return (
    <section className="flex flex-col gap-3" aria-label="Veto check result" data-testid="veto-result">
      <AccentCard accent={color} as="section">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-baseline gap-1.5 shrink-0 whitespace-nowrap">
            <span className="font-black" style={{ fontSize: "var(--text-hero)", lineHeight: 1, color }} data-testid="veto-outrage">
              {Math.round(result.outrage ?? 0)}
            </span>
            <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
              / 100
            </span>
          </div>
          <ToneBadge label={VETO_BAND_LABEL[band] ?? result.label ?? band} color={color} wrap />
        </div>
        <OutrageMeter outrage={result.outrage ?? 0} color={color} />
        {result.advice ? (
          <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
            {result.advice}
          </p>
        ) : null}
      </AccentCard>
      <div className="grid gap-3 md:grid-cols-2">
        {(result.sides ?? []).map((side, i, all) => (
          <VetoSideCard
            key={side.roster_id}
            side={side}
            hurt={String(side.roster_id) === String(result.hurt_roster_id)}
            otherName={all[1 - i]?.team_name ?? ""}
            leagueId={leagueId}
          />
        ))}
      </div>
      {result.reasons?.length ? (
        <div className="glass-surface p-4 flex flex-col gap-2">
          <SectionHeading>Why</SectionHeading>
          <ul className="flex flex-col gap-1 list-disc pl-4">
            {result.reasons.map((reason) => (
              <li key={reason} className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
                {reason}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {result.limits?.length ? (
        <details className="glass-surface p-4" data-testid="veto-limits">
          <summary className="text-sm font-bold cursor-pointer" style={{ color: "var(--color-text-primary)" }}>
            How this is calculated
          </summary>
          <ul className="flex flex-col gap-1 list-disc pl-4 mt-2">
            {result.limits.map((limit) => (
              <li key={limit} className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                {limit}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

function VetoBuilder({ leagueId, lens, pool }: { leagueId: string; lens: string; pool: PoolData }) {
  const [teamA, setTeamA] = useState("");
  const [teamB, setTeamB] = useState("");
  const [side, setSide] = useState<"a" | "b">("a");
  const [assetType, setAssetType] = useState<"players" | "picks">("players");
  const [search, setSearch] = useState("");
  const [aPlayers, setAPlayers] = useState<RankedPlayer[]>([]);
  const [bPlayers, setBPlayers] = useState<RankedPlayer[]>([]);
  const [aPicks, setAPicks] = useState<DraftPickAsset[]>([]);
  const [bPicks, setBPicks] = useState<DraftPickAsset[]>([]);
  const [checking, setChecking] = useState(false);
  // The answer and the exact trade (league, lens, teams, assets) it was computed for: it is only ever shown for that trade.
  const [answered, setAnswered] = useState<{ key: string; result: VetoCheckResponse | null; failure: string | null } | null>(null);

  const activeId = side === "a" ? teamA : teamB;
  const activeTeam = pool.teams.find((t) => t.rosterId === activeId);

  // A verdict is only ever shown for the exact trade it was computed for: any edit retires the request still out.
  const gate = useLatestGate();
  function clearResult() {
    gate.cancel();
    setChecking(false);
    setAnswered(null);
  }

  function chooseTeam(which: "a" | "b", id: string) {
    if (which === "a") {
      setTeamA(id);
      setAPlayers([]);
      setAPicks([]);
      if (teamB === id) setTeamB("");
    } else {
      setTeamB(id);
      setBPlayers([]);
      setBPicks([]);
      if (teamA === id) setTeamA("");
    }
    clearResult();
  }

  const selectedPlayerIds = useMemo(() => new Set([...aPlayers, ...bPlayers].map((p) => p.player_id)), [aPlayers, bPlayers]);
  const selectedPickIds = useMemo(() => new Set([...aPicks, ...bPicks].map((p) => p.pick_id)), [aPicks, bPicks]);

  // `pool.rankings` is the top-300 window; a rostered player ranked below it
  // must still be findable, so server search matches are merged in.
  const searchMatches = useLeaguePlayerSearch(leagueId, lens, search);
  const searchablePlayers = useMemo(() => mergeSearchMatches(pool.rankings, searchMatches), [pool.rankings, searchMatches]);

  const playerResults = useMemo(() => {
    if (!activeTeam) return [];
    const q = search.trim().toLowerCase();
    return searchablePlayers
      .filter((p) => activeTeam.playerIds.has(p.player_id) && !selectedPlayerIds.has(p.player_id))
      .filter((p) => !q || (p.name ?? "").toLowerCase().includes(q))
      .slice(0, MAX_RESULTS);
  }, [searchablePlayers, activeTeam, search, selectedPlayerIds]);

  const pickResults = useMemo(() => {
    if (!activeTeam) return [];
    const q = search.trim().toLowerCase();
    return pool.picks
      .filter((p) => String(p.owner_roster_id) === activeTeam.rosterId && !selectedPickIds.has(p.pick_id))
      .filter((p) => !q || (p.label ?? "").toLowerCase().includes(q))
      .slice(0, MAX_RESULTS);
  }, [pool.picks, activeTeam, search, selectedPickIds]);

  const request = buildVetoRequest({
    rosterA: teamA,
    rosterB: teamB,
    aPlayers: aPlayers.map((p) => p.player_id),
    bPlayers: bPlayers.map((p) => p.player_id),
    aPicks: aPicks.map((p) => p.pick_id),
    bPicks: bPicks.map((p) => p.pick_id),
    lens,
  });

  // The trade, league and lens this request is for. An answer for any other key is never shown, however the trade changed.
  const requestKey = JSON.stringify([leagueId, request]);
  const result = answered?.key === requestKey ? answered.result : null;
  const failure = answered?.key === requestKey ? answered.failure : null;

  async function check() {
    if (!request) return;
    clearResult();
    const isCurrent = gate.begin();
    setChecking(true);
    try {
      const answer = await api.postCommissionerVetoCheck(leagueId, request);
      if (isCurrent()) setAnswered({ key: requestKey, result: answer, failure: null });
    } catch (err) {
      if (isCurrent()) setAnswered({ key: requestKey, result: null, failure: toUserErrorMessage(err, "Could not check this trade.") });
    } finally {
      if (isCurrent()) setChecking(false);
    }
  }

  const teamOptions = pool.teams.map((t) => ({ label: t.label, value: t.rosterId }));
  const nameOf = (id: string) => pool.teams.find((t) => t.rosterId === id)?.label ?? "";

  function sendList(which: "a" | "b") {
    const players = which === "a" ? aPlayers : bPlayers;
    const picks = which === "a" ? aPicks : bPicks;
    const setPlayers = which === "a" ? setAPlayers : setBPlayers;
    const setPicks = which === "a" ? setAPicks : setBPicks;
    return (
      <div
        className="glass-surface flex flex-col gap-1 min-w-0 p-3"
        style={side === which ? { borderColor: "var(--color-accent)" } : undefined}
        data-testid={`veto-send-${which}`}
      >
        <Caption>{`${nameOf(which === "a" ? teamA : teamB) || (which === "a" ? "Team A" : "Team B")} sends`}</Caption>
        {players.length + picks.length === 0 ? (
          <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
            None selected yet
          </span>
        ) : (
          <div className="flex flex-col divide-y" style={{ borderColor: "var(--color-border)" }}>
            {players.map((p) => (
              <button
                key={p.player_id}
                type="button"
                className="w-full text-left"
                aria-label={`Remove ${p.name ?? "player"}`}
                onClick={() => {
                  setPlayers((prev) => prev.filter((x) => x.player_id !== p.player_id));
                  clearResult();
                }}
              >
                <TradeAssetRow asset={playerToTradeAsset(p)} disableQuickView />
              </button>
            ))}
            {picks.map((p) => (
              <button
                key={p.pick_id}
                type="button"
                className="w-full text-left"
                aria-label={`Remove ${p.label ?? "pick"}`}
                onClick={() => {
                  setPicks((prev) => prev.filter((x) => x.pick_id !== p.pick_id));
                  clearResult();
                }}
              >
                <TradeAssetRow asset={ownedPickAsset(p)} />
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Caption>Team A</Caption>
        <PillRow options={teamOptions} active={teamA} onSelect={(v) => chooseTeam("a", v)} variant="scroll" ariaLabel="Team A" />
      </div>
      <div className="flex flex-col gap-1">
        <Caption>Team B</Caption>
        <PillRow
          options={teamOptions.filter((o) => o.value !== teamA)}
          active={teamB}
          onSelect={(v) => chooseTeam("b", v)}
          variant="scroll"
          ariaLabel="Team B"
        />
      </div>

      {teamA && teamB ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            {sendList("a")}
            {sendList("b")}
          </div>
          <div className="flex flex-col gap-2">
            <Caption>Add to the trade</Caption>
            <PillRow
              options={[
                { label: `${nameOf(teamA)} sends`, value: "a" },
                { label: `${nameOf(teamB)} sends`, value: "b" },
              ]}
              active={side}
              onSelect={(v) => {
                setSide(v === "b" ? "b" : "a");
                setSearch("");
              }}
              variant="scroll"
              ariaLabel="Whose assets to add"
            />
            <PillRow
              options={[
                { label: "Players", value: "players" },
                { label: "Picks", value: "picks" },
              ]}
              active={assetType}
              onSelect={(v) => setAssetType(v === "picks" ? "picks" : "players")}
            />
            <ExpandingSearch field value={search} onChange={setSearch} label={assetType === "picks" ? "Search picks" : "Search players"} placeholder={assetType === "picks" ? "Search picks" : "Search players"} />
            <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
              Tap an asset to add it. Tap a selected one to remove it.
            </span>
            <div className="flex flex-col divide-y max-h-72 overflow-y-auto" style={{ borderColor: "var(--color-border)" }}>
              {assetType === "picks" ? (
                pickResults.length ? (
                  pickResults.map((pick) => (
                    <button
                      key={pick.pick_id}
                      type="button"
                      className="w-full text-left"
                      onClick={() => {
                        (side === "a" ? setAPicks : setBPicks)((prev) => [...prev, pick]);
                        clearResult();
                      }}
                    >
                      <TradeAssetRow asset={ownedPickAsset(pick)} />
                    </button>
                  ))
                ) : (
                  search.trim() ? <ListEmpty query={search} position="PICKS" filtersOn={0} onClearSearch={() => setSearch("")} onClearFilters={() => setSearch("")} /> : (
                  <p className="text-sm py-2" style={{ color: "var(--color-text-muted)" }}>
                    No picks to add.
                  </p>
                  )
                )
              ) : playerResults.length ? (
                playerResults.map((player) => (
                  <button
                    key={player.player_id}
                    type="button"
                    className="w-full text-left"
                    onClick={() => {
                      (side === "a" ? setAPlayers : setBPlayers)((prev) => [...prev, player]);
                      clearResult();
                    }}
                  >
                    <TradeAssetRow asset={playerToTradeAsset(player)} disableQuickView />
                  </button>
                ))
              ) : (
                search.trim() ? <ListEmpty query={search} filtersOn={0} onClearSearch={() => setSearch("")} onClearFilters={() => setSearch("")} /> : (
                <p className="text-sm py-2" style={{ color: "var(--color-text-muted)" }}>
                  No players to add.
                </p>
                )
              )}
            </div>
          </div>
          <Button variant="primary" fullWidth loading={checking} disabled={!request} onClick={check}>
            Check this trade
          </Button>
        </>
      ) : (
        <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>
          Pick the two teams in the trade, then add what each one sends.
        </p>
      )}

      {checking ? (
        <SkeletonText label="both rosters" lines={3} />
      ) : failure ? (
        <ErrorState message={failure} onRetry={check} />
      ) : result ? (
        result.status === "locked" ? (
          <PremiumUpsellCard
            kicker="Trade veto calculator"
            leagueName=""
            upsell={result.upsell ?? null}
            fallbackTitle="Check a trade before it processes"
            fallbackBody="The trade veto calculator is a Pro feature: it grades a proposed trade for both whole rosters."
            bare
          />
        ) : result.status === "ok" && vetoHasResult(result) ? (
          <VetoResult result={result} leagueId={leagueId} />
        ) : result.status === "error" || result.status === "unavailable" ? (
          <ErrorState message={vetoStatusMessage(result)} onRetry={check} />
        ) : (
          <EmptyState title="Can't check this trade" subtitle={vetoStatusMessage(result)} />
        )
      ) : null}
    </div>
  );
}

export function VetoCalculator({ leagueId, lens }: { leagueId: string; lens: string }) {
  const [open, setOpen] = useState(false);
  const [pool, setPool] = useState<PoolData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [rankings, picks, rosters, profiles] = await Promise.all([
        api.getLeagueRankings(leagueId, lens),
        api.getLeagueDraftPicks(leagueId, lens).catch(() => ({ picks: [] as DraftPickAsset[] })),
        api.getLeagueRosters(leagueId),
        api.getLeagueTeamProfiles(leagueId).catch(() => ({ profiles: {} as Record<string, TeamProfile> })),
      ]);
      const teams = rosters.rosters
        .map((roster) => {
          const rosterId = String((roster.roster_id as string | number | undefined) ?? "");
          const players = Array.isArray(roster.players) ? (roster.players as unknown[]) : [];
          const profile = profiles.profiles[rosterId];
          const label = teamPickerLabel(profile?.team_name, profile?.owner_name, `Team ${rosterId}`);
          return { rosterId, label, playerIds: new Set(players.map(String)) };
        })
        .filter((t) => t.rosterId)
        .sort((a, b) => a.label.localeCompare(b.label));
      setPool({ teams, rankings: rankings.players, picks: picks.picks });
    } catch (err) {
      setError(toUserErrorMessage(err, "Could not load the league's teams."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="glass-surface flex flex-col gap-3 p-4" aria-label="Trade veto calculator" data-testid="veto-calculator">
      <SectionHeading icon="analyzer" topic="commissioner" note="Enter a proposed trade and see how lopsided it reads for each team's whole roster, at that team's own direction. A decision aid: the league's rules decide.">
        Trade veto calculator
      </SectionHeading>
      {!open ? (
        <Button
          variant="secondary"
          onClick={() => {
            setOpen(true);
            if (!pool) void load();
          }}
        >
          Check a proposed trade
        </Button>
      ) : loading || (!pool && !error) ? (
        <SkeletonText label="the league’s teams" lines={2} />
      ) : error || !pool ? (
        <ErrorState message={error || "Could not load the league's teams."} onRetry={() => void load()} />
      ) : pool.teams.length < 2 ? (
        <EmptyState title="Not enough teams" subtitle="This league needs at least two teams with rosters." />
      ) : (
        <VetoBuilder leagueId={leagueId} lens={lens} pool={pool} />
      )}
    </section>
  );
}
