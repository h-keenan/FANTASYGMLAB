"use client";

import { DeskColumns } from "@/components/ui/DeskColumns";
import { PageTabBar } from "@/components/PageTabBar";
import { ProspectsTab } from "@/components/ProspectsTab";
import { useDisplayPreferences } from "@/context/DisplayPreferencesContext";
import { parsePlayersTab, type PlayersTab } from "@/lib/pageTabs";
import { EmptyState } from "@/components/EmptyState";
import { PlayerAccordionRow, usePlayerAccordion } from "@/components/ui/PlayerAccordionRow";
import { usePlayerQuickView } from "@/context/PlayerQuickViewContext";
import type { PlayerFact } from "@/lib/playerAnatomy";
import { badgeFromInjury, type BadgeInput } from "@/lib/playerBadges";
import Link from "next/link";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/Button";

import { MAX_FLIP_ROWS } from "@/lib/motion";
import { useFlipList } from "@/lib/useFlipList";
import { mergeSearchMatches, useLeaguePlayerSearchState } from "@/lib/leaguePlayerSearch";

import type { DraftPickAsset, LeagueIdpValuesResponse, LeagueRankingsResponse, RankedPlayer } from "@/lib/api";
import {
  IDP_CONFIDENCE_LABEL,
  idpMethodNote,
  idpRowSummary,
  idpRowsAsRankedPlayers,
  isIdpPositionFilter,
  playersPositionOptions,
} from "@/lib/idpPresentation";
import { PickRow, draftPickRowProps } from "@/components/PickRow";
import { ViewTabs } from "@/components/ui/ViewTabs";
import { ExpandingSearch } from "@/components/ui/ExpandingSearch";
import { PageControlsRow } from "@/components/ui/PageControls";
import { CompactModule } from "@/components/ui/CompactModule";
import { picksSummaryParts } from "@/lib/playersModules";
import { FilterSheet } from "@/components/ui/FilterSheet";
import { singleValue, valuesFromSingles, type FilterGroup, type FilterValues } from "@/lib/filterSheet";
import { groupPicksBySeason, visibleDraftPicks } from "@/lib/draftCenterPresentation";
import { gamePlanTileHref } from "@/lib/gamePlanPresentation";
import { waiverInjuryDisplay } from "@/lib/waiversPresentation";
import {
  OVERALL_RATING_SORT_KEY,
  PLAYERS_AGE_FILTERS,
  PLAYERS_AVAILABILITY_FILTERS,
  PLAYERS_POSITION_FILTERS,
  PLAYERS_ROSTER_FILTERS,
  PLAYERS_STATUS_FILTERS,
  VALUE_SORT_KEY,
  buildPlayersSortOptions,
  filterPlayers,
  findPlayersStat,
  formatPlayersPercentile,
  formatPlayersStatValue,
  sortPlayers,
  type PlayersAgeFilter,
  type PlayersAvailabilityFilter,
  type PlayersRosterFilter,
  type PlayersSortMode,
  type PlayersSortOption,
  type PlayersStatusFilter,
} from "@/lib/playersPresentation";
import { ValuesCredit } from "@/components/ValuesCredit";
import { PageTitle } from "@/components/PageTitle";

/**
 * Players / Asset Explorer (Revision 16, extended in Revision 17) — ports
 * mobile's PlayersScreen.tsx, the named reference implementation: search by
 * name, filter by position/age/status/health, browse the full ranked
 * player pool for this league's active valuation lens (GET
 * .../leagues/{id}/rankings, the same endpoint Watchlist/Player Compare/
 * Trade Analyzer already read — see RankedPlayer's own docstring in
 * lib/api.ts calling this out as the shape a future Players page should
 * reuse rather than hand-roll a second one).
 *
 * Revision 16 deliberately left out two things modules/
 * player_asset_explorer_ui.py (the desktop Streamlit page this nav
 * destination used to open) has and mobile's screen doesn't: draft-pick
 * browsing and the rostered/available-in-this-league facet. Revision 17
 * adds both, now that the data exists on the web client (GET
 * .../draft-picks, already wired for Draft Center/Trade Analyzer; GET
 * .../rosters, already wired for Trade Analyzer's roster-browse) — no new
 * backend endpoint, just reusing what those pages already read:
 *  - A Players/Picks `PillRow` toggle (same control Draft Center's My
 *    Picks/League toggle and Trade Analyzer's asset-type toggle use).
 *  - Picks view: every draft-pick asset, grouped by season and rendered
 *    with the shared `PickRow` (see PickRow.tsx, extracted from
 *    DraftCenterContent.tsx so this doesn't invent a second row style).
 *    Always shows current owner — there's no "my picks" concept resolved
 *    on this page, and neither reference (desktop's pick_card_html nor
 *    Draft Center's PickRow) surfaces the original owner separately, so
 *    this doesn't either.
 *  - Players view: a roster-status facet (All/Rostered/Available) built
 *    from the union of every roster's `players` array — the same
 *    rostered_player_id_set the desktop module builds from
 *    roster_player_map, computed client-side from the same raw rosters
 *    endpoint Trade Analyzer's roster-browse already reads. Hidden
 *    entirely when that data isn't available, same as the desktop
 *    module's "League roster context unavailable" guard.
 *
 * Preview-capped the same way WaiversContent.tsx's All Free Agents board is
 * (a plain, non-virtualized list; mobile gets this for free from FlatList).
 *
 * Revision 20 (coridian_: "sort players by stats and also sort by
 * percentile of stats... a way when searching for players to quickly add
 * that player to a trade") adds two things:
 *  - Madden-style stat sort — Sort By (Value/OVR plus whatever
 *    position-relevant raw stats GET .../rankings now carries per player,
 *    see RankedPlayer.stats in lib/api.ts and
 *    modules.player_quick_view.rankings_stat_entries_for_row) with a
 *    Raw/Percentile toggle, built in lib/playersPresentation.ts's
 *    sortPlayers/buildPlayersSortOptions so this component stays pure
 *    rendering, same split as the filter predicates above.
 *  - An "Add to Trade" action per row, deep-linking to Trade Analyzer
 *    (the manual builder, not Trade Hub's AI ideas) with ?playerId= — same
 *    convention gamePlanTileHref already establishes for Waivers/Trade Hub,
 *    reused as-is rather than inventing a second deep-link shape.
 */
const PREVIEW_ROWS = 60;


/** The selected sort column's value for this player, Madden-style, as an expanded-tile fact. Hidden for the two
 * baseline sort keys (Value/OVR are already facts) and for a stat this player has no value for. */
function sortedStatFact(player: RankedPlayer, sortOption: PlayersSortOption, sortMode: PlayersSortMode): PlayerFact | null {
  if (sortOption.key === VALUE_SORT_KEY || sortOption.key === OVERALL_RATING_SORT_KEY) return null;
  const stat = findPlayersStat(player, sortOption.key);
  if (!stat) return null;
  const display = sortMode === "percentile" ? (stat.percentile != null ? formatPlayersPercentile(stat.percentile) : "—") : formatPlayersStatValue(stat);
  return { key: `stat-${stat.label}`, label: `${stat.label}${sortMode === "percentile" ? " pct" : ""}`, value: display };
}

function PlayerRow({
  player,
  leagueId,
  leagueName,
  sortOption,
  sortMode,
  idpConfidence,
  open,
  onToggle,
}: {
  player: RankedPlayer;
  leagueId: string;
  leagueName: string;
  sortOption: PlayersSortOption;
  sortMode: PlayersSortMode;
  /** Set only for IDP rows: they show their projection basis instead of a
   * rank/OVR, and skip Compare / Add to Trade (those engines do not value
   * defenders yet). */
  idpConfidence?: string;
  open: boolean;
  onToggle: () => void;
}) {
  const { openPlayer } = usePlayerQuickView();
  const injury = waiverInjuryDisplay(player.injury_status);
  const extraFacts: PlayerFact[] = [];
  const sorted = sortedStatFact(player, sortOption, sortMode);
  if (sorted) extraFacts.push(sorted);
  if (player.position && player.position_rank) extraFacts.push({ key: "posrank", label: "POS RANK", value: `${player.position}${player.position_rank}` });
  // Defenders: the projected points ride the one meta line ("8.4 ppg"), the points over replacement open with the row, and the
  // rank at his position is the value caption. The same on the app (lib/idpPresentation.ts idpRowSummary).
  const idpSummary = idpConfidence ? idpRowSummary(player) : null;
  if (idpSummary?.pointsOverReplacement) extraFacts.push({ key: "idp_por", label: "PTS VS REPL", value: idpSummary.pointsOverReplacement });
  if (idpConfidence) extraFacts.push({ key: "basis", label: "BASIS", value: IDP_CONFIDENCE_LABEL[idpConfidence] ?? idpConfidence });
  const trade = idpConfidence ? null : gamePlanTileHref("trade-analyzer", leagueId, leagueName, player.player_id);
  // coridian_, 2026-10-20: "a way when searching for players to quickly add that player to a trade" (Trade Analyzer
  // ?playerId= deep link). It is the tile's one primary action; Compare is the secondary link.
  return (
    <PlayerAccordionRow
      player={{ id: player.player_id, name: player.name || `Player ${player.player_id}`, position: player.position, team: player.team, age: player.age, tier: player.tier }}
      mode="desk"
      value={player.score ?? null}
      ovr={idpConfidence ? null : player.overall_rating ?? null}
      positionRank={idpConfidence ? player.position_rank ?? null : undefined}
      ppg={idpSummary?.ppg ?? undefined}
      extraFacts={extraFacts}
      badges={injury.label ? (() => { const kind = badgeFromInjury(injury.label); return kind ? [{ kind, detail: injury.label } as BadgeInput] : []; })() : []}
      open={open}
      onToggle={onToggle}
      onOpenProfile={() => openPlayer({ ...player, name: player.name || `Player ${player.player_id}`, sourceLabel: "Players", leagueId, leagueName })}
      primaryAction={
        trade ? (
          <Link href={trade} className="inline-flex items-center justify-center px-3 text-sm font-extrabold" style={{ minHeight: "var(--touch-target-min)", background: "var(--color-action)", color: "#1a1300", borderRadius: "var(--radius-control)" }}>
            Add to trade
          </Link>
        ) : null
      }
    >
      {idpConfidence ? null : (
        <Link
          href={`/player-compare/${encodeURIComponent(leagueId)}?a=${encodeURIComponent(player.player_id)}&name=${encodeURIComponent(leagueName)}`}
          className="tap-link inline-flex items-center text-xs font-bold"
          style={{ color: "var(--color-accent)", minHeight: "var(--touch-target-min)" }}
        >
          Compare with another player
        </Link>
      )}
    </PlayerAccordionRow>
  );
}

export function PlayersContent({
  leagueId,
  leagueName,
  data,
  picks = [],
  rosters = [],
  idp = null,
  lens = "Dynasty",
  initialTab = "players",
  onTabChange,
  refreshNotice,
}: {
  /** The "could not refresh" strip the page shows while the last good read stays on screen. */
  refreshNotice?: ReactNode;
  leagueId: string;
  leagueName: string;
  initialTab?: PlayersTab;
  onTabChange?: (tab: PlayersTab) => void;
  data: LeagueRankingsResponse;
  picks?: DraftPickAsset[];
  rosters?: Array<Record<string, unknown>>;
  /** IDP leagues only (see lib/idpPresentation.ts); null/`idp: false` leaves
   * this page exactly as it is for every other league. */
  idp?: LeagueIdpValuesResponse | null;
  /** Valuation lens the `data` rankings were fetched under; used for name search. */
  lens?: string;
}) {
  const accordion = usePlayerAccordion();
  const [selectedTab, setTab] = useState<PlayersTab>(initialTab);
  // The GM orb can pick the other tab while this page is mounted.
  const [seenInitialTab, setSeenInitialTab] = useState(initialTab);
  if (initialTab !== seenInitialTab) {
    setSeenInitialTab(initialTab);
    setTab(initialTab);
  }
  const { collegeInterest } = useDisplayPreferences();
  const showProspectsTab = collegeInterest !== "off" || initialTab === "prospects";
  const tab: PlayersTab = selectedTab === "prospects" && showProspectsTab ? "prospects" : "players";
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [position, setPosition] = useState("ALL");
  const [ageFilter, setAgeFilter] = useState<PlayersAgeFilter>("ALL");
  const [statusFilter, setStatusFilter] = useState<PlayersStatusFilter>("ALL");
  const [availabilityFilter, setAvailabilityFilter] = useState<PlayersAvailabilityFilter>("ALL");
  const [rosterFilter, setRosterFilter] = useState<PlayersRosterFilter>("ALL");
  const [sortKey, setSortKey] = useState<string>(VALUE_SORT_KEY);
  const [sortMode, setSortMode] = useState<PlayersSortMode>("raw");

  // League-wide rostered player ids — the union of every roster's `players`
  // array (GET .../rosters, raw Sleeper passthrough). Same extraction
  // TradeAnalyzerContent.tsx's `otherTeams`/`myRosterIds` already do; empty
  // (never thrown) when the league has no roster data yet, which also hides
  // the facet below rather than showing a filter that can't do anything.
  const rosteredPlayerIds = useMemo(() => {
    const ids = new Set<string>();
    for (const roster of rosters) {
      const rosterPlayers = Array.isArray(roster.players) ? (roster.players as unknown[]) : [];
      for (const playerId of rosterPlayers) ids.add(String(playerId));
    }
    return ids;
  }, [rosters]);
  const rosterOwnershipKnown = rosters.length > 0;

  // Defender rows, adapted to RankedPlayer so the shared filter/sort/row code
  // applies. They are only the pool when a DL/LB/DB chip is selected, so the
  // offensive board (and its ranks) never mixes with a different scale.
  const idpPlayers = useMemo(() => idpRowsAsRankedPlayers(idp), [idp]);
  const idpConfidenceById = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of idp?.players ?? []) map.set(row.player_id, row.confidence);
    return map;
  }, [idp]);
  const positionOptions = useMemo(() => playersPositionOptions(PLAYERS_POSITION_FILTERS, idp), [idp]);
  const idpSelected = idpPlayers.length > 0 && isIdpPositionFilter(position);
  // The rankings window is the top 300; search also asks the server so a lower-ranked
  // player (e.g. a rookie backup) is still found rather than silently absent.
  const searchState = useLeaguePlayerSearchState(leagueId, lens, search);
  const searchMatches = searchState.players;
  const windowPool = data.players;
  const offensePool = useMemo(() => mergeSearchMatches(windowPool, searchMatches), [windowPool, searchMatches]);
  const pool = idpSelected ? idpPlayers : offensePool;

  const filtered = useMemo(
    () =>
      filterPlayers(pool, {
        search,
        position,
        ageFilter,
        statusFilter,
        availabilityFilter,
        rosterFilter,
        rosteredPlayerIds,
      }),
    [pool, search, position, ageFilter, statusFilter, availabilityFilter, rosterFilter, rosteredPlayerIds],
  );
  // Sort-by options reflect whatever stats the currently-filtered pool
  // actually carries (e.g. a position filter narrows this to that
  // position's curated stat set) — see buildPlayersSortOptions. If the
  // user's chosen sortKey isn't among them (stale after changing the
  // position filter, or just the initial "value" default), fall back to
  // Value rather than erroring or silently sorting by nothing.
  const sortOptions = useMemo(() => buildPlayersSortOptions(filtered), [filtered]);
  const activeSortOption =
    sortOptions.find((option) => option.key === sortKey) ?? sortOptions[0];
  const sorted = useMemo(
    () => sortPlayers(filtered, activeSortOption.key, sortMode),
    [filtered, activeSortOption.key, sortMode],
  );
  // "Show more" belongs to the list it was pressed on: a new search, filter or sort starts again at the first rows.
  const listKey = [tab, search, position, ageFilter, statusFilter, availabilityFilter, rosterFilter, activeSortOption.key, sortMode, idpSelected].join("|");
  const [grown, setGrown] = useState<{ key: string; limit: number }>({ key: listKey, limit: PREVIEW_ROWS });
  const rowLimit = grown.key === listKey ? grown.limit : PREVIEW_ROWS;
  const visible = sorted.slice(0, rowLimit);
  // Re-sorting / filtering glides the top rows to their new places (only the first MAX_FLIP_ROWS are marked).
  const listRef = useRef<HTMLDivElement>(null);
  useFlipList(listRef, visible.slice(0, MAX_FLIP_ROWS).map((player) => player.player_id).join(","));

  // One Filters button instead of five selects (FilterSheet): the same five
  // facets, committed together with Apply.
  const filterGroups = useMemo<FilterGroup[]>(
    () => [
      { id: "position", label: "Position", anyValue: "ALL", options: positionOptions.map((pos) => ({ value: pos, label: pos === "ALL" ? "Any" : pos })) },
      { id: "age", label: "Age", anyValue: "ALL", options: PLAYERS_AGE_FILTERS.map((option) => ({ value: option, label: option === "ALL" ? "Any age" : option })) },
      { id: "status", label: "Status", anyValue: "ALL", options: PLAYERS_STATUS_FILTERS.map((option) => ({ value: option, label: option === "ALL" ? "Any status" : option })) },
      { id: "health", label: "Health", anyValue: "ALL", options: PLAYERS_AVAILABILITY_FILTERS.map((option) => ({ value: option, label: option === "ALL" ? "Any health" : option })) },
      { id: "roster", label: "Roster", anyValue: "ALL", hidden: !rosterOwnershipKnown, options: PLAYERS_ROSTER_FILTERS.map((option) => ({ value: option, label: option === "ALL" ? "Any roster status" : option })) },
      { id: "sort", label: "Sort by", anyValue: VALUE_SORT_KEY, options: sortOptions.map((option) => ({ value: option.key, label: option.label })) },
      { id: "sortMode", label: "Stat view", anyValue: "raw", hidden: !activeSortOption.supportsPercentile, options: [{ value: "raw", label: "Raw" }, { value: "percentile", label: "Percentile" }] },
    ],
    [positionOptions, rosterOwnershipKnown, sortOptions, activeSortOption.supportsPercentile],
  );
  const filterValues = useMemo(
    () => valuesFromSingles(filterGroups, { position, age: ageFilter, status: statusFilter, health: availabilityFilter, roster: rosterFilter, sort: activeSortOption.key, sortMode }),
    [filterGroups, position, ageFilter, statusFilter, availabilityFilter, rosterFilter, activeSortOption.key, sortMode],
  );
  // How many players a draft selection would show, so Apply can say "Show 24 results".
  const filterResultCount = (draft: FilterValues) => {
    const draftPosition = singleValue(filterGroups[0], draft);
    return filterPlayers(idpPlayers.length > 0 && isIdpPositionFilter(draftPosition) ? idpPlayers : offensePool, {
      search,
      position: draftPosition,
      ageFilter: singleValue(filterGroups[1], draft) as PlayersAgeFilter,
      statusFilter: singleValue(filterGroups[2], draft) as PlayersStatusFilter,
      availabilityFilter: singleValue(filterGroups[3], draft) as PlayersAvailabilityFilter,
      rosterFilter: singleValue(filterGroups[4], draft) as PlayersRosterFilter,
      rosteredPlayerIds,
    }).length;
  };

  const pickSeasons = useMemo(() => groupPicksBySeason(visibleDraftPicks(picks, "league", "")), [picks]);

  return (
    <main className="page-shell page-shell-wide">
      {leagueId ? <PageTabBar family="team" active="players" leagueId={leagueId} leagueName={leagueName} /> : null}
      <DeskColumns
        main={
      <>
      <PageTitle page="Players" leagueName={leagueName} />
      {refreshNotice}

      {/* One control row (UI audit batch H): the Players / Prospects switch (College Scouting moved here in the 2026-11-16 nav
          consolidation; hidden when the college-football preference is off, unless a link opened it) plus, on Players, search and
          the one Filters button (position, age, status, health, roster, sort). The first player row starts <= 110px under the nav. */}
      <PageControlsRow testId="players-controls">
        {showProspectsTab && !(tab === "players" && searchOpen) ? (
          <ViewTabs
            label="Players section"
            className="shrink-0"
            value={tab}
            options={[
              { value: "players", label: "Players" },
              { value: "prospects", label: "Prospects" },
            ]}
            onChange={(value) => {
              const next = parsePlayersTab(value);
              setTab(next);
              onTabChange?.(next);
            }}
          />
        ) : null}
        {tab === "players" ? (
          <>
            <ExpandingSearch value={search} onChange={setSearch} open={searchOpen} onOpenChange={setSearchOpen} label="Search players" placeholder="Search players" />
            {searchOpen ? null : <FilterSheet
              groups={filterGroups}
              values={filterValues}
              resultCount={filterResultCount}
              showChips={false}
              testId="players-filters"
              onApply={(next) => {
                setPosition(singleValue(filterGroups[0], next));
                setAgeFilter(singleValue(filterGroups[1], next) as PlayersAgeFilter);
                setStatusFilter(singleValue(filterGroups[2], next) as PlayersStatusFilter);
                setAvailabilityFilter(singleValue(filterGroups[3], next) as PlayersAvailabilityFilter);
                setRosterFilter(singleValue(filterGroups[4], next) as PlayersRosterFilter);
                // Madden-style stat sort (Revision 20): Value/OVR always, plus the position-relevant raw stats of the current pool.
                setSortKey(singleValue(filterGroups[5], next));
                setSortMode(singleValue(filterGroups[6], next) as PlayersSortMode);
              }}
            />}
          </>
        ) : null}
      </PageControlsRow>

      {tab === "prospects" ? (
        <ProspectsTab leagueId={leagueId} lens={lens} />
      ) : (
      <>
          {visible.length === 0 && search.trim() && searchState.pending ? (
            <p role="status" className="text-sm" style={{ color: "var(--color-text-muted)" }}>Searching...</p>
          ) : visible.length === 0 && search.trim() && searchState.failed ? (
            <p role="alert" className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
              Couldn&apos;t search every player. Check your connection and try again.
            </p>
          ) : visible.length === 0 ? (
            <EmptyState
              title="No players match"
              subtitle="Try a different search or filter."
              actionLabel="Clear filters"
              onAction={() => {
                setSearch("");
                setPosition("ALL");
                setAgeFilter("ALL");
                setStatusFilter("ALL");
                setAvailabilityFilter("ALL");
                setRosterFilter("ALL");
              }}
            />
          ) : (
            <div ref={listRef} className="flex flex-col">
              {visible.map((player, index) => (
                <div key={player.player_id} data-flip-key={index < MAX_FLIP_ROWS ? player.player_id : undefined}>
                <PlayerRow
                  open={accordion.isOpen(player.player_id)}
                  onToggle={() => accordion.toggle(player.player_id)}
                  player={player}
                  leagueId={leagueId}
                  leagueName={leagueName}
                  sortOption={activeSortOption}
                  sortMode={sortMode}
                  idpConfidence={idpSelected ? idpConfidenceById.get(player.player_id) ?? "low" : undefined}
                />
                </div>
              ))}
            </div>
          )}
          {idpSelected ? (
            <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
              {idpMethodNote(idp)}
            </p>
          ) : null}
          {filtered.length > visible.length ? (
            <div className="flex flex-col items-start gap-2">
              <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                Showing the top {visible.length} of {filtered.length} matching players, sorted by {activeSortOption.label}
                {activeSortOption.supportsPercentile && sortMode === "percentile" ? " percentile" : ""}.
              </p>
              <Button variant="secondary" size="sm" onClick={() => setGrown({ key: listKey, limit: rowLimit + PREVIEW_ROWS })}>
                Show more
              </Button>
            </div>
          ) : (
            <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
              {filtered.length} matching player{filtered.length === 1 ? "" : "s"}.
            </p>
          )}
      </>
      )}
      </>
        }
        side={
      picks.length > 0 ? (
        <CompactModule
          id="players.picks"
          title="Draft picks"
          testId="players-picks"
          parts={picksSummaryParts(picks.map((pick) => ({ label: pick.label, season: pick.season ?? null, score: pick.score ?? null })))}
        >
          {pickSeasons.length === 0 ? (
            <EmptyState title="No draft-pick assets are available for this league yet." />
          ) : (
            <div className="flex flex-col gap-4">
              {pickSeasons.map(([season, seasonPicks]) => (
                <div key={season} className="flex flex-col gap-2">
                  <span className="text-xs font-bold " style={{ color: "var(--color-text-secondary)", letterSpacing: "0.04em" }}>
                    {season || "Future"}
                  </span>
                  <div className="glass-surface">
                    {seasonPicks.map((pick, index) => (
                      <PickRow key={pick.pick_id} {...draftPickRowProps(pick, true)} showDivider={index < seasonPicks.length - 1} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CompactModule>
      ) : null
        }
        foot={<ValuesCredit freshness={["values", "injuries"]} />}
      />
    </main>
  );
}
