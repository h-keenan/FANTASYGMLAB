import { TERMS } from "@/lib/terms";
import { PageTabBar } from "@/components/PageTabBar";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { BEGINNER_HELP } from "@/lib/experienceCopy";
import { PlayerIdentity } from "@/components/PlayerRow";
import Link from "next/link";
import { ButtonLink } from "@/components/Button";
import { importedPlatformLabel } from "@/lib/leaguePlatform";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { ExpandRow, ExpandRowGroup } from "@/components/ui/ExpandRow";
import { usePlayerQuickView } from "@/context/PlayerQuickViewContext";
import { PositionStrength, RankBarsModule, RoomStrength, ValueSplit } from "@/components/MyTeamCompact";
import { RosterSection, TeamHero } from "@/components/MyTeamRoster";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { LargeTitle } from "@/components/ui/TitleKit";
import { BENCH_SHOWN, MY_TEAM_COPY, STARTERS_SHOWN, heroPrimaryAction, isOffseasonNeed, tradeIdeasLabel, type MyTeamTab } from "@/lib/myTeamView";
import { buildRoomStrength } from "@/lib/myTeamRooms";
import { buildStrengthTiles, valueSplitLine, type FacePlayer, type RankBar } from "@/lib/myTeamCompact";
import { nextStepHref } from "@/components/NextSteps";
import { ToneBadge } from "@/components/ToneBadge";
import { InfoMark } from "@/components/ui/InfoMark";
import { COMPOSITION_COLOR, type RosterTab } from "@/components/MyTeamSections";
import { useGuillotineState } from "@/components/GuillotineCard";
import { isActionableLineupIssue } from "@/lib/lineupLock";
import { buildRosterComposition, buildTeamAnalysisRows } from "@/lib/myTeamAnalysis";
import { useState, type ReactNode } from "react";
import { PillRow } from "@/components/PillRow";
import type { KeepersResponse, MyTeamNeedsResponse, MyTeamResponse, TeamRanking } from "@/lib/api";
import { RemoveLeagueAction } from "@/components/RemoveLeagueAction";
import { LEAGUE_DELETED_REASON } from "@/lib/notReadyMessages";
import { myTeamNotShownLine } from "@/lib/myTeamNotShown";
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
import { positionTextClass } from "@/lib/playerPresentation";
import { buildRosterBasis } from "@/lib/rosterBasis";
import { ValuesCredit } from "@/components/ValuesCredit";
import { TeamArchetypeRead, hasArchetypeRead } from "@/components/TeamArchetypeRead";
import { PageTitle } from "@/components/PageTitle";
import { FreshnessLabel } from "@/components/ui/FreshnessLabel";
import { Icon } from "@/components/ui/Icon";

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
  keeperPenaltyError = null,
  onRetrySupplements,
  onRetry,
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
  /** The last round-penalty save failed and was reverted: said next to the control. */
  keeperPenaltyError?: string | null;
  /** Set when the needs or league-rankings read failed (Needs tab and hero rank are missing): says so with Retry. */
  onRetrySupplements?: () => void;
  /** Re-reads the roster: offered when the page could not read the league at all (`league_not_found`), never an empty roster. */
  onRetry?: () => void;
}) {
  const guillotine = useGuillotineState(leagueId || undefined);
  const [tab, setTab] = useState<MyTeamTab>("roster");
  const { openPlayer } = usePlayerQuickView();
  const pageHelp = usePageHelp([BEGINNER_HELP.myTeamIntro, BEGINNER_HELP.myTeamValueTiers]);
  const notice = myTeam.reason ? myTeamReasonMessage(myTeam.reason, importedPlatformLabel(leagueId)) : null;
  if (notice && myTeam.reason === "league_not_found" && onRetry) return <ErrorState message={notice} onRetry={onRetry} />;
  if (notice) {
    return (
      <main className="page-shell page-shell-app">
        {leagueId ? <PageTabBar family="team" active="roster" leagueId={leagueId} leagueName={leagueName} /> : null}
        <PageTitle page="My Team" leagueName={leagueName} />
        <p className="py-8 text-center text-sm" style={{ color: "var(--color-text-muted)" }}>
          {notice}
        </p>
        {leagueId && myTeam.reason === LEAGUE_DELETED_REASON ? (
          <div className="flex justify-center">
            <RemoveLeagueAction leagueId={leagueId} />
          </div>
        ) : null}
      </main>
    );
  }

  const starters = myTeam.starters;
  const bench = myTeam.bench;
  const notShownLine = myTeamNotShownLine(myTeam.not_shown_count);
    // One roster basis for web and app (lib/rosterBasis.ts): position-ordered bench, and the best-ball single roster list.
  const bestBall = myTeam.best_ball === true;
  const { activeBench, irBench, taxiBench } = buildRosterBasis(starters, bench, bestBall);

  const startersTotalValue = sumScore(starters);
  const teamTotalValue = sumScore(starters) + sumScore(bench);

  const showFranchiseConstruction = needs?.show_franchise_construction ?? false;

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

  const rank = (value: number | null | undefined, tied: boolean | undefined) => formatRank(value ?? null, tied ?? false);
  const rankBars: RankBar[] = [
    { key: "power", label: TERMS.thisSeason, value: rank(teamRanking?.power_rank, teamRanking?.power_rank_tied), fill: rankFill(teamRanking?.power_rank, leagueSize), insight: "power" },
    { key: "starter", label: "Starters", value: rank(teamRanking?.starter_rank, teamRanking?.starter_rank_tied), fill: rankFill(teamRanking?.starter_rank, leagueSize), insight: "starter" },
    { key: "bench", label: "Bench", value: rank(teamRanking?.bench_rank, teamRanking?.bench_rank_tied), fill: rankFill(teamRanking?.bench_rank, leagueSize), insight: "bench" },
  ];

  const openSlots = openSlotsMessage(myTeam.open_slots);
  const lineupHref = `/matchup/${encodeURIComponent(leagueId)}?name=${encodeURIComponent(leagueName)}`;
  const flaggedStarters = bestBall ? 0 : starters.filter((p) => isActionableLineupIssue(p)).length;
  const roster: FacePlayer[] = [...starters, ...bench];
  const tiles = buildStrengthTiles(analysisRows, roster);
  const bigNeed = needs?.biggest_need?.value ?? "";
  const needPosition = /^[A-Za-z]{1,3}$/.test(bigNeed) ? bigNeed.toUpperCase() : (needs?.weaknesses[0] ?? null);
  const hasNeed = Boolean(needs && needs.weaknesses.length > 0);
  // nextStepHref is null for a page this league cannot open (an imported league has no Waivers or Trade Ideas).
  const tradeHref = leagueId ? nextStepHref("trade-hub", leagueId, leagueName) : null;
  const waiversHref = leagueId ? nextStepHref("waivers", leagueId, leagueName) : null;
  const gradeHref = leagueId ? nextStepHref("trade-analyzer", leagueId, leagueName) : null;
  const heroStep = heroPrimaryAction({ lookAhead: isOffseasonNeed(needs?.biggest_need), needPosition, hasNeed, waiversOpen: Boolean(waiversHref), tradeIdeasOpen: Boolean(tradeHref), gradeOpen: Boolean(gradeHref) });
  const heroPrimary = heroStep ? { label: heroStep.label, href: (heroStep.step === "waivers" ? waiversHref : heroStep.step === "trade-ideas" ? tradeHref : gradeHref) as string } : null;
  const roomBars = buildRoomStrength({ roster: bestBall ? activeBench : [...starters, ...activeBench], starters: bestBall ? [] : starters, needs: needs?.needs_model ?? null });

  const keeperIds = new Set(Object.entries(keepers?.players ?? {}).filter(([, info]) => info?.is_keeper).map(([id]) => id));
  const openRow = (p: { player_id: string }) => {
    const full = roster.find((r) => r.player_id === p.player_id) ?? p;
    openPlayer({ ...full, sourceLabel: "My Team" } as unknown as Parameters<typeof openPlayer>[0]);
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

  const lineupNotes = (
    <>
      {bestBall && myTeam.lineup_advice_message ? (
        <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
          {myTeam.lineup_advice_message}
        </p>
      ) : null}
      {!bestBall && myTeam.lineup_basis_label && myTeam.lineup_basis && myTeam.lineup_basis !== "season_value" ? (
        <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          {myTeam.lineup_basis_label}
        </p>
      ) : null}
      {!bestBall && openSlots ? (
        <p className="text-sm font-bold" role="status" style={{ color: "var(--color-warning)" }}>
          {openSlots}
        </p>
      ) : null}
    </>
  );
  const lineupAction = flaggedStarters > 0 && leagueId ? (
    <ButtonLink variant="primary" fullWidth href={lineupHref}>
      Fix lineup
    </ButtonLink>
  ) : null;

  const highlightedRow = highlightPlayerId ? tabs.find((t) => t.players.some((p) => p.player_id === highlightPlayerId))?.value : undefined;

  return (
    <main className="page-shell page-shell-app">
      {/* The page's one tab row. Everything below is one hero plus small sections that read while collapsed. */}
      {leagueId ? <PageTabBar family="team" active="roster" leagueId={leagueId} leagueName={leagueName} /> : null}
      <PageTitle page="My Team" leagueName={leagueName} info={pageHelp} hideHeading />
      {/* ONE header row: the large title left, the Roster / Needs switch right (route-overflow: the hero is the first module). */}
      <div className="flex items-center justify-between gap-3" data-testid="myteam-title-row">
        <LargeTitle>{MY_TEAM_COPY.title}</LargeTitle>
        <div className="w-44 shrink-0">
          <SegmentedControl<MyTeamTab>
            ariaLabel="My team view"
            options={[
              { key: "roster", label: MY_TEAM_COPY.roster },
              { key: "needs", label: MY_TEAM_COPY.needs },
            ]}
            active={tab}
            onChange={setTab}
          />
        </div>
      </div>
      {myTeam.sleeper_data_as_of ? <FreshnessLabel datasets={[]} report={null} leagueAsOf={myTeam.sleeper_data_as_of} className="block text-xs" /> : null}
      {onRetrySupplements ? <RefreshFailedStrip text="Couldn't load your team's needs and league rank." onRetry={onRetrySupplements} testId="myteam-supplements-failed" /> : null}

      <div className="myteam-grid" data-testid="myteam-grid">
        <TeamHero
          leagueId={leagueId}
          leagueName={leagueName}
          ranking={teamRanking}
          leagueSize={leagueSize}
          roster={[...starters, ...bench]}
          need={hasNeed ? needs?.biggest_need : null}
          needPosition={needPosition}
          primary={heroPrimary}
        />

        {/* Room strength sits under the hero (left column from 1024, so the two columns end together); on a phone the order is unchanged. */}
        {tab === "roster" ? <RoomStrength bars={roomBars} /> : null}

        {tab === "roster" ? (
          <div className="roster-rail flex flex-col gap-[var(--page-gap)]" data-testid="roster-tab">
            {tabs.map((t) => (
              <RosterSection
                key={t.value}
                testId={`roster-group-${t.value}`}
                title={t.value === "starters" && !bestBall ? MY_TEAM_COPY.starters : t.label}
                players={t.players}
                collapsible={t.value === "starters" ? !bestBall : t.value === "bench"}
                shownCount={t.value === "bench" ? BENCH_SHOWN : STARTERS_SHOWN}
                noun={t.value === "bench" ? "bench players" : "starters"}
                showValue={t.value === "idp"}
                keeperIds={keeperIds}
                highlightPlayerId={highlightedRow === t.value ? highlightPlayerId : undefined}
                onOpen={openRow}
                notes={t.value === "starters" ? lineupNotes : undefined}
                after={t.value === "starters" ? lineupAction : undefined}
              />
            ))}
            {notShownLine ? (
              <p className="text-xs" style={{ color: "var(--color-text-muted)" }} data-testid="not-shown-line">
                {notShownLine}
              </p>
            ) : null}
            {keeperList.length > 0 && keepers ? (
              <ExpandRowGroup accent="var(--color-accent)" testId="roster-groups">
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
                      <PillRow topic="team"
                        options={[0, 1, 2, 3].map((n) => ({ label: String(n), value: String(n) }))}
                        active={String(keepers.round_penalty ?? 0)}
                        onSelect={(value) => onKeeperRoundPenalty(Number(value))}
                      />
                    </div>
                  ) : null}
                  {keeperPenaltyError ? (
                    <p role="alert" className="text-xs" style={{ color: "var(--color-warning)" }}>
                      {keeperPenaltyError}
                    </p>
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
              </ExpandRowGroup>
            ) : null}
            {leagueId && guillotine.data?.ok && guillotine.data.league_type_override !== undefined ? (
              <Link href={`/account?league=${encodeURIComponent(leagueId)}&name=${encodeURIComponent(leagueName)}#league-settings`} data-testid="league-settings" className="flex w-full items-center justify-between gap-2 text-sm font-semibold" style={{ color: "var(--color-accent)", minHeight: 44 }}>
                League settings
                <span aria-hidden="true">Account <Icon name="arrow-right" size="sm" /></span>
              </Link>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-[var(--page-gap)]" data-testid="needs-tab">
            {tiles.length > 0 ? <PositionStrength tiles={tiles} need={null} primary={null} notes={notesNode} needsModel={needs?.needs_model ?? null} /> : onRetrySupplements ? null : (
              <EmptyState title="No position needs to show yet." />
            )}
            {needPosition && hasNeed && (tradeHref ?? gradeHref) ? (
              <ButtonLink variant="secondary" size="sm" href={(tradeHref ?? gradeHref) as string}>
                {tradeHref ? tradeIdeasLabel(needPosition) : "Grade a trade"}
              </ButtonLink>
            ) : null}
            <RankBarsModule bars={rankBars} league={leagueId ? { id: leagueId, name: leagueName } : undefined} footer={teamRanking && hasArchetypeRead(teamRanking) ? <TeamArchetypeRead team={teamRanking} league={leagueId ? { id: leagueId, name: leagueName } : undefined} /> : undefined} />
            <p className="px-1 text-sm" style={{ color: "var(--color-text-secondary)" }} data-testid="team-value-line">
              Team value <strong className="tabular-nums" style={{ color: "var(--color-text-primary)" }}>{formatScore(teamTotalValue)}</strong>
              {!bestBall && starters.length > 0 ? ` \u00B7 Starters ${formatScore(startersTotalValue)}` : ""}
            </p>
            {composition.length > 1 ? <ValueSplit split={{ segments: composition, color: (key) => COMPOSITION_COLOR[key] ?? "var(--color-text-muted)", line: valueSplitLine(composition) }} /> : null}
          </div>
        )}
      </div>

      <ValuesCredit freshness={["values", "injuries"]} />
    </main>
  );
}
