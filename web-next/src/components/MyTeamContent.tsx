import { useIsDesktop } from "@/components/useIsDesktop";
import { TERMS } from "@/lib/terms";
import { PageTabBar } from "@/components/PageTabBar";
import { BEGINNER_HELP } from "@/lib/experienceCopy";
import { PlayerIdentity } from "@/components/PlayerRow";
import Link from "next/link";
import { ButtonLink } from "@/components/Button";
import { HighlightTarget } from "@/components/HighlightTarget";
import { EmptyState } from "@/components/EmptyState";
import { ExpandRow } from "@/components/ui/ExpandRow";
import { usePlayerAccordion } from "@/components/ui/PlayerAccordionRow";
import { usePlayerQuickView } from "@/context/PlayerQuickViewContext";
import { LineupFaces, PositionStrength, RankBarsModule, RosterGroups, TeamHeroCompact, type HeroChip } from "@/components/MyTeamCompact";
import { buildLineupFaces, buildStrengthTiles, lineupHealth, needActionLabel, summarizeGroup, valueSplitLine, type FacePlayer, type GroupSummary, type RankBar } from "@/lib/myTeamCompact";
import { nextStepHref } from "@/components/NextSteps";
import { ToneBadge } from "@/components/ToneBadge";
import { InfoMark } from "@/components/ui/InfoMark";
import { RosterRow, COMPOSITION_COLOR, type RosterTab } from "@/components/MyTeamSections";
import { useGuillotineState } from "@/components/GuillotineCard";
import { buildTeamStatusHeader, ordinalRank } from "@/lib/statusHeader";
import { isActionableLineupIssue } from "@/lib/lineupLock";
import { buildRosterComposition, buildTeamAnalysisRows } from "@/lib/myTeamAnalysis";
import type { ReactNode } from "react";
import { PillRow } from "@/components/PillRow";
import type { KeepersResponse, MyTeamNeedsResponse, MyTeamResponse, TeamRanking } from "@/lib/api";
import { usePageHelp } from "@/components/PageHelpLines";
import { formatRank, rankFill } from "@/components/SnapshotTile";
import {
  buildConstructionObservations,
  buildPositionGroupItems,
  formatScore,
  myTeamReasonMessage,
  openSlotsMessage,
  sumScore,
} from "@/lib/myTeamPresentation";
import { percentileFromRank, positionTextClass } from "@/lib/playerPresentation";
import { buildRosterBasis } from "@/lib/rosterBasis";
import { ValuesCredit } from "@/components/ValuesCredit";
import { TeamArchetypeRead, hasArchetypeRead } from "@/components/TeamArchetypeRead";
import { PageTitle } from "@/components/PageTitle";
import { FreshnessLabel } from "@/components/ui/FreshnessLabel";

/**
 * Ports modules/my_team_ui.py's render_my_team_workspace for Revision 2 —
 * see the PR description for the exact section-by-section scope line.
 * Covered: Team Snapshot (Team Value ring + archetype + Roster Signals
 * tiles), Strength & Pressure, Position Groups, and the full Starters/
 * Bench lineup with the circular OVR gauge and canonical position colors.
 * Deliberately NOT covered (same "lineup view only" boundary
 * GET .../my-team's own docstring already draws): the Strategy gateway
 * (team-strategy override, persisted roles), Roster Decisions
 * (Untouchables/trade-hold/drop — persisted per-user tags), the Roster
 * Actions tiles (Trade/Waiver/Immediate — fed by the untouchables-aware
 * trade engine), and the Prospect Watchlist. Those all need either new
 * stateful product surface or heavier recommendation-engine wiring, not a
 * thin wrapper — an explicit, separate follow-up rather than a silent
 * scope cut.
 */

function positionRoomText(room: string): ReactNode {
  const cls = positionTextClass(room);
  return (
    <span key={room} className={cls} style={cls ? undefined : { color: "var(--color-text-primary)" }}>
      {room}
    </span>
  );
}

function joinRooms(rooms: string[]): ReactNode {
  return rooms.map((room, index) => (
    <span key={room}>
      {index > 0 ? " / " : null}
      {positionRoomText(room)}
    </span>
  ));
}

/** Fewest teams for which a league percentile is shown (mobile twin: MyTeamScreen). */
const MIN_TEAMS_FOR_PERCENTILE = 4;

const KEEPER_BASIS_LABEL: Record<string, string> = {
  league_setting: "from the league setting",
  previous_draft: "from last year's draft keepers",
  declared_keepers: "from your declared keepers",
};

export function MyTeamContent({
  leagueId = "",
  leagueName,
  myTeam,
  needs,
  teamRanking,
  leagueSize,
  highlightPlayerId,
  keepers = null,
  onKeeperRoundPenalty,
}: {
  /** Enables the "Act on a need" links; omitted: no links. */
  leagueId?: string;
  leagueName: string;
  myTeam: MyTeamResponse;
  needs: MyTeamNeedsResponse | null;
  teamRanking: TeamRanking | null;
  leagueSize: number;
  /** See components/HighlightTarget.tsx — a GM Plan/Dashboard injury-alert or
   * value-trend tile's specific roster player, threaded through as
   * ?playerId= (gamePlanTileHref). */
  highlightPlayerId?: string;
  /** GET .../keepers (keeper leagues only); null/absent renders nothing. */
  keepers?: KeepersResponse | null;
  /** Persist the per-league keeper round penalty; omit to hide the control. */
  onKeeperRoundPenalty?: (penalty: number) => void;
}) {
  const guillotine = useGuillotineState(leagueId || undefined);
  const accordion = usePlayerAccordion();
  const { openPlayer } = usePlayerQuickView();
  // From 1024 the bench is a rail beside the lineup, so it starts open.
  const desktop = useIsDesktop();
  const pageHelp = usePageHelp([BEGINNER_HELP.myTeamIntro, BEGINNER_HELP.myTeamValueTiers]);
  const notice = myTeam.reason ? myTeamReasonMessage(myTeam.reason) : null;
  if (notice) {
    return (
      <main className="flex-1 flex items-center justify-center px-4">
        <p className="text-sm text-center" style={{ color: "var(--color-text-muted)" }}>
          {notice}
        </p>
      </main>
    );
  }

  const starters = myTeam.starters;
  const bench = myTeam.bench;
    // One roster basis for web and app (lib/rosterBasis.ts): position-ordered bench, and the best-ball single roster list.
  const bestBall = myTeam.best_ball === true;
  const { activeBench, irBench, taxiBench } = buildRosterBasis(starters, bench, bestBall);

  const startersTotalValue = sumScore(starters);
  const teamTotalValue = sumScore(starters) + sumScore(bench);

  const showFranchiseConstruction = needs?.show_franchise_construction ?? false;
  // A percentile against a tiny league ("0th percentile of 2 teams") says nothing: show it only with enough teams.
  const valuePercentile = teamRanking && leagueSize >= MIN_TEAMS_FOR_PERCENTILE ? percentileFromRank(teamRanking.power_rank, leagueSize) : null;

  const observations = needs
    ? buildConstructionObservations({
        strengths: needs.strengths,
        weaknesses: needs.weaknesses,
        // GET .../my-team-needs is scoped to the Strength & Pressure/
        // Position Groups fields alone, not health_flag (that's
        // GET .../dashboard's team_snapshot) — the "injury context" health
        // fallback below the weaknesses check simply never fires here
        // rather than pulling in a second fetch for one rarely-hit branch.
        healthFlag: null,
        draftCapitalRank: teamRanking?.draft_capital_rank ?? null,
        draftCapitalRankTied: teamRanking?.draft_capital_rank_tied ?? false,
        showFranchiseConstruction,
        archetypeStrengths: teamRanking?.archetype_strengths,
        archetypeLabel: teamRanking?.archetype_label,
        formatRank,
      })
    : [];

  const positionGroupItems = needs
    ? buildPositionGroupItems({
        positionGroups: needs.position_groups,
        strengths: needs.strengths,
        superflex: needs.superflex,
        tePremium: needs.te_premium,
      })
    : [];

  const analysisRows = buildTeamAnalysisRows(positionGroupItems);

  const tabs: RosterTab[] = bestBall
    ? [{ value: "starters", label: "Roster", players: activeBench }]
    : [
        { value: "starters", label: "Starters", players: starters, showSlot: true },
        { value: "bench", label: "Bench", players: activeBench, muted: true },
      ];
  if (irBench.length > 0) tabs.push({ value: "ir", label: "IR", players: irBench, muted: true });
  if (taxiBench.length > 0) tabs.push({ value: "taxi", label: "Taxi", players: taxiBench, muted: true });
  // IDP leagues only: rostered defenders (model value), else the tab is absent.
  const idpPlayers = myTeam.idp_players ?? [];
  if (idpPlayers.length > 0) tabs.push({ value: "idp", label: "IDP", players: idpPlayers, muted: true });

  const composition = buildRosterComposition(
    bestBall
      ? [
          { key: "roster", label: "Roster", players: activeBench },
          { key: "ir", label: "IR", players: irBench },
          { key: "taxi", label: "Taxi", players: taxiBench },
        ]
      : [
          { key: "starters", label: "Starters", players: starters },
          { key: "bench", label: "Bench", players: activeBench },
          { key: "ir", label: "IR", players: irBench },
          { key: "taxi", label: "Taxi", players: taxiBench },
        ],
  );

  const record = teamRanking
    ? `${teamRanking.wins ?? 0}-${teamRanking.losses ?? 0}${teamRanking.ties ? `-${teamRanking.ties}` : ""}`
    : "—";
  const rank = (value: number | null | undefined, tied: boolean | undefined) => formatRank(value ?? null, tied ?? false);
  const franchiseChips: HeroChip[] =
    showFranchiseConstruction && teamRanking
      ? [
          ...(teamRanking.draft_capital_rank != null ? [{ key: "draft", label: "Draft capital", value: rank(teamRanking.draft_capital_rank, teamRanking.draft_capital_rank_tied), insight: "draft_capital" as const }] : []),
          { key: "long-term", label: TERMS.longTerm, value: rank(teamRanking.franchise_rank, teamRanking.franchise_rank_tied), insight: "franchise" as const },
        ]
      : [{ key: "season", label: TERMS.thisSeason, value: rank(teamRanking?.power_rank, teamRanking?.power_rank_tied), insight: "power" as const }];
  const heroChips: HeroChip[] = [{ key: "record", label: "Record", value: record, insight: "record" as const }, ...franchiseChips].slice(0, 3);
  const rankBars: RankBar[] = [
    { key: "power", label: TERMS.thisSeason, value: rank(teamRanking?.power_rank, teamRanking?.power_rank_tied), fill: rankFill(teamRanking?.power_rank, leagueSize), insight: "power" },
    { key: "starter", label: "Starters", value: rank(teamRanking?.starter_rank, teamRanking?.starter_rank_tied), fill: rankFill(teamRanking?.starter_rank, leagueSize), insight: "starter" },
    { key: "bench", label: "Bench", value: rank(teamRanking?.bench_rank, teamRanking?.bench_rank_tied), fill: rankFill(teamRanking?.bench_rank, leagueSize), insight: "bench" },
  ];

  const openSlots = openSlotsMessage(myTeam.open_slots);
  const lineupHref = `/matchup/${encodeURIComponent(leagueId)}?name=${encodeURIComponent(leagueName)}`;
  const flaggedStarters = bestBall ? 0 : starters.filter((p) => isActionableLineupIssue(p)).length;
  // Only the ring is taken from the shared status model; the hero is drawn compact (lineup health lives in the lineup section).
  const heroModel = buildTeamStatusHeader({
    teamValue: formatScore(teamTotalValue),
    valuePercentile,
    valueRank: teamRanking?.power_rank ?? null,
    leagueSize: leagueSize > 0 ? leagueSize : null,
    context: null,
    openSlots: 0,
    flaggedStarters: 0,
    injuredStarters: 0,
    attention: [],
    hrefs: { lineup: lineupHref },
  });
  const heroContext =
    valuePercentile !== null
      ? `${ordinalRank(teamRanking?.power_rank ?? 0)} of ${leagueSize}${!bestBall && starters.length > 0 ? ` · Starters ${formatScore(startersTotalValue)}` : ""}`
      : !bestBall && starters.length > 0
        ? `Starters ${formatScore(startersTotalValue)}`
        : null;

  const roster: FacePlayer[] = [...starters, ...bench];
  const tiles = buildStrengthTiles(analysisRows, roster);
  const bigNeed = needs?.biggest_need?.value ?? "";
  const needPosition = /^[A-Za-z]{1,3}$/.test(bigNeed) ? bigNeed.toUpperCase() : (needs?.weaknesses[0] ?? null);
  const hasNeed = Boolean(needs && needs.weaknesses.length > 0);
  const needLabel = hasNeed ? needActionLabel(needPosition) ?? "Find a waiver add" : null;
  const tradeHref = leagueId ? nextStepHref("trade-hub", leagueId, leagueName) : null;
  const primaryAction = leagueId && needLabel ? { label: needLabel, href: nextStepHref("waivers", leagueId, leagueName) } : null;

  const faces = buildLineupFaces(starters);
  const health = lineupHealth(bestBall ? 0 : (myTeam.open_slots ?? []).length, flaggedStarters);

  const summaries: GroupSummary[] = tabs.filter((t) => t.value !== "starters" || bestBall).map((t) => summarizeGroup(t.value, t.label, t.players));
  const highlightGroup = tabs.find((tab) => tab.value !== "starters" && highlightPlayerId && tab.players.some((p) => p.player_id === highlightPlayerId))?.value;
  const rowsFor = (key: string): ReactNode => {
    const tab = tabs.find((t) => t.value === key);
    if (!tab) return null;
    if (tab.players.length === 0) return <EmptyState title={bestBall ? "No players on this roster." : "Nobody here yet."} />;
    return (
      <div className="flex flex-col px-1">
        {tab.players.map((player) => (
          <HighlightTarget key={player.player_id} active={player.player_id === highlightPlayerId}>
            <RosterRow player={player} keeper={keepers?.players?.[player.player_id]} muted={tab.muted ?? false} showSlot={tab.showSlot ?? false} open={accordion.isOpen(player.player_id)} onToggle={() => accordion.toggle(player.player_id)} />
          </HighlightTarget>
        ))}
      </div>
    );
  };
  const keeperList = keepers?.is_keeper_league ? (keepers.candidates ?? []) : [];

  const notesNode =
    observations.length > 0 || needs?.biggest_need ? (
      <InfoMark label="roster notes">
        <div className="flex flex-col gap-2">
          {needs?.biggest_need ? (
            <p>
              <strong>{needs.biggest_need.label}: </strong>
              {(() => {
                const cls = positionTextClass(needs.biggest_need.value);
                return cls ? <span className={cls}>{needs.biggest_need.value}</span> : needs.biggest_need.value;
              })()}
              {". "}
              {needs.biggest_need.note}
            </p>
          ) : null}
          {observations.map((observation) => (
            <p key={observation.label + observation.titlePrefix + observation.titleSuffix}>
              <strong>
                {observation.titlePrefix}
                {observation.rooms.length > 0 ? joinRooms(observation.rooms) : null}
                {observation.titleSuffix}
                {": "}
              </strong>
              {observation.body}
            </p>
          ))}
        </div>
      </InfoMark>
    ) : null;

  return (
    <main className="page-shell page-shell-app">
      {/* The page's one tab row. Everything below is one hero plus small modules that read while collapsed. */}
      {leagueId ? <PageTabBar family="team" active="roster" leagueId={leagueId} leagueName={leagueName} /> : null}
      <header className="flex flex-col gap-1">
        <PageTitle page="My Team" leagueName={leagueName} info={pageHelp} />
        {myTeam.sleeper_data_as_of ? <FreshnessLabel datasets={[]} report={null} leagueAsOf={myTeam.sleeper_data_as_of} className="block text-xs" /> : null}
      </header>

      {/* Phone: one column. From 1024: hero beside position strength, a 3-wide lineup beside the bench rail (globals.css .myteam-grid). */}
      <div className="myteam-grid" data-testid="myteam-grid">
      <TeamHeroCompact ring={heroModel.ring} archetype={teamRanking?.archetype_label} value={formatScore(teamTotalValue)} context={heroContext} chips={heroChips} league={leagueId ? { id: leagueId, name: leagueName } : undefined} />

      {tiles.length > 0 ? <PositionStrength tiles={tiles} need={needPosition} primary={primaryAction} tradeHref={tradeHref} notes={notesNode} needsModel={needs?.needs_model ?? null} /> : null}

      {bestBall && myTeam.lineup_advice_message ? (
        <p className="glass-surface text-sm p-3" style={{ color: "var(--color-text-secondary)" }}>
          {myTeam.lineup_advice_message}
        </p>
      ) : null}

      {!bestBall ? (
        <LineupFaces
          faces={faces}
          title={myTeam.week ? `Week ${myTeam.week} lineup` : "Lineup"}
          health={health}
          highlightPlayerId={highlightPlayerId}
          onOpen={(p) => openPlayer({ ...(starters.find((s) => s.player_id === p.player_id) ?? p), sourceLabel: "My Team" } as Parameters<typeof openPlayer>[0])}
          notes={
            <>
              {myTeam.lineup_basis_label && myTeam.lineup_basis && myTeam.lineup_basis !== "season_value" ? (
                <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                  {myTeam.lineup_basis_label}
                </p>
              ) : null}
              {openSlots ? (
                <p className="text-sm font-bold" role="status" style={{ color: "var(--color-warning)" }}>
                  {openSlots}
                </p>
              ) : null}
              {flaggedStarters > 0 && leagueId ? (
                <ButtonLink variant="secondary" size="sm" href={lineupHref}>
                  Fix lineup
                </ButtonLink>
              ) : null}
            </>
          }
        />
      ) : null}

      <RosterGroups
        groups={summaries}
        renderRows={rowsFor}
        highlightGroup={highlightGroup ?? (desktop ? "bench" : undefined)}
        split={composition.length > 1 ? { segments: composition, color: (key) => COMPOSITION_COLOR[key] ?? "var(--color-text-muted)", line: valueSplitLine(composition) } : null}
        extraRows={
          <>
            {keeperList.length > 0 && keepers ? (
              <ExpandRow
                testId="roster-group-keepers"
                label={`Keepers, ${keeperList.length} candidates`}
                icon="awards"
                tone="success"
                title={`Keepers · ${keeperList.length}`}
                value={keepers.keep_count != null ? `Keep ${keepers.keep_count}` : undefined}
              >
                <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                  Keep up to {keepers.keep_count} {KEEPER_BASIS_LABEL[keepers.keep_count_basis ?? ""] ?? ""}. Rounds and surplus are estimates.
                </p>
                {onKeeperRoundPenalty ? (
                  <div className="flex items-center gap-3">
                    <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                      Round penalty
                    </span>
                    <PillRow
                      options={[0, 1, 2, 3].map((n) => ({ label: String(n), value: String(n) }))}
                      active={String(keepers.round_penalty ?? 0)}
                      onSelect={(value) => onKeeperRoundPenalty(Number(value))}
                    />
                  </div>
                ) : null}
                <div>
                  {keeperList.map((c) => (
                    <div key={c.player_id} className="flex items-center gap-3 py-2" style={{ borderBottom: "var(--border-width-default) solid var(--color-border)" }}>
                      <PlayerIdentity
                        identity={{ player_id: c.player_id, name: c.name, position: c.position, sourceLabel: "My Team" }}
                        playerId={c.player_id}
                        name={c.name}
                        position={c.position}
                        className="flex-1 min-w-0"
                      >
                        {c.reason}
                      </PlayerIdentity>
                      {keepers.recommended_ids?.includes(c.player_id) ? <ToneBadge label="Keep" color="var(--color-success)" /> : null}
                    </div>
                  ))}
                </div>
              </ExpandRow>
            ) : null}
            {leagueId && guillotine.data?.ok && guillotine.data.league_type_override !== undefined ? (
              <li className="flex items-center" style={{ minHeight: 44 }} data-testid="league-settings">
                <Link href={`/account?league=${encodeURIComponent(leagueId)}&name=${encodeURIComponent(leagueName)}#league-settings`} className="flex w-full items-center justify-between gap-2 text-sm font-semibold" style={{ color: "var(--color-accent)" }}>
                  League settings
                  <span aria-hidden="true">Account →</span>
                </Link>
              </li>
            ) : null}
          </>
        }
      />

      <RankBarsModule bars={rankBars} league={leagueId ? { id: leagueId, name: leagueName } : undefined} footer={teamRanking && hasArchetypeRead(teamRanking) ? <TeamArchetypeRead team={teamRanking} league={leagueId ? { id: leagueId, name: leagueName } : undefined} /> : undefined} />

      </div>

      <ValuesCredit freshness={["values", "injuries"]} />
    </main>
  );
}
