"use client";

import { DeskColumns } from "@/components/ui/DeskColumns";
import { FreshnessLabel } from "@/components/ui/FreshnessLabel";
import { percentColorVar } from "@/lib/verdictToneCss";
import { PageTabBar } from "@/components/PageTabBar";
import { PageTitle } from "@/components/PageTitle";
import { useValuationLens, type ValuationLens } from "@/context/ValuationLensContext";
import { useMemo, useRef, useState } from "react";
import type { GamesTab } from "@/lib/pageTabs";

import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { toUserErrorMessage } from "@/lib/errorMessages";
import { useRefreshableLoad } from "@/lib/useRefreshableLoad";
import { Input } from "@/components/Input";
import { RankingRow } from "@/components/LeagueRankingsContent";
import { ViewTabs } from "@/components/ui/ViewTabs";
import { PageControlsRow } from "@/components/ui/PageControls";
import { CompactModule } from "@/components/ui/CompactModule";
import { PlayerRow } from "@/components/PlayerRow";
import { PremiumUpsellCard } from "@/components/PremiumUpsellCard";
import { SectionHeading } from "@/components/SectionHeading";
import { TeamAvatar } from "@/components/TeamAvatar";
import { ToneBadge } from "@/components/ToneBadge";
import {
  api,
  type GamesPickemMatchup,
  type GamesPickemResponse,
  type GamesRosterPlayer,
  type GamesSeasonSimResponse,
  type GamesWhatIfResponse,
  type RankedPlayer,
} from "@/lib/api";
import {
  formatDelta,
  formatOdds,
  formatTitleOdds,
  gamesReasonAction,
  gamesReasonMessage,
  PICKEM_PHASE_LABEL,
  pickemPhaseColor,
  recordLabel,
  seedChangeLabel,
  titleOddsUnavailableMessage,
  whatIfSummary,
  whatIfTone,
  withPick,
} from "@/lib/gamesPresentation";
import { formatRank, metricToneColor } from "@/lib/leagueRankingsPresentation";
import { PLAYER_SEARCH_MAX_RESULTS, useLeaguePlayerSearch } from "@/lib/leaguePlayerSearch";
import { SkeletonModule, SkeletonRegion } from "@/components/Skeleton";
import { Icon } from "@/components/ui/Icon";
import { TERMS } from "@/lib/terms";
import { useRouter } from "@/lib/useAppRouter";

/**
 * Games: the Season Simulator (the shared playoff-odds Monte Carlo, plus a
 * Premium what-if) and a weekly Pick'em inside the user's own league. All
 * numbers come from modules/games.py and modules/playoff_simulator.py; nothing
 * is computed or invented here. Mirrors mobile's GamesScreen.
 */

const MAX_PLAYERS = 3;

type Tab = GamesTab;

export function GamesContent({ leagueId, leagueName, initialTab }: { leagueId: string; leagueName: string; initialTab?: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab ?? "sim");
  const [seenInitialTab, setSeenInitialTab] = useState(initialTab);
  if (initialTab !== seenInitialTab) {
    setSeenInitialTab(initialTab);
    if (initialTab) setTab(initialTab);
  }
  // A panel mounts the first time its tab is opened and then stays (hidden when not shown), so What-if picks, its result
  // and the Pick'em week survive switching tabs instead of being thrown away and re-read.
  const [opened, setOpened] = useState<Record<Tab, boolean>>({ sim: (initialTab ?? "sim") === "sim", pickem: initialTab === "pickem" });
  if (!opened[tab]) setOpened({ ...opened, [tab]: true });
  return (
    <main className="page-shell page-shell-desk">
      {leagueId ? <PageTabBar family="league" active="games" leagueId={leagueId} leagueName={leagueName} /> : null}
      <PageTitle page="Games" leagueName={leagueName} />
      <PageControlsRow testId="games-controls">
        <ViewTabs
          value={tab}
          options={[
            { value: "sim", label: TERMS.whatIfSimulator },
            { value: "pickem", label: "Pick'em" },
          ]}
          onChange={(value) => setTab(value as Tab)}
        />
      </PageControlsRow>
      {opened.sim ? (
        <div hidden={tab !== "sim"}>
          <SeasonSimPanel leagueId={leagueId} />
        </div>
      ) : null}
      {opened.pickem ? (
        <div hidden={tab !== "pickem"}>
          <PickemPanel leagueId={leagueId} />
        </div>
      ) : null}
    </main>
  );
}

function ReasonState({ reason }: { reason: string }) {
  const router = useRouter();
  const goAccount = gamesReasonAction(reason) === "account";
  return (
    <EmptyState
      title={gamesReasonMessage(reason)}
      actionLabel={goAccount ? "Open Account" : "Back to Today"}
      onAction={() => router.push(goAccount ? "/account" : "/")}
    />
  );
}

function Loading({ label }: { label: string }) {
  return (
    <SkeletonRegion label={label} className="flex flex-col gap-3">
      <SkeletonModule />
      <SkeletonModule />
      <SkeletonModule />
    </SkeletonRegion>
  );
}

// ---------------------------------------------------------------------------
// Season Simulator
// ---------------------------------------------------------------------------

function SeasonSimPanel({ leagueId }: { leagueId: string }) {
  const { lens, lensReady } = useValuationLens(leagueId);
  if (!lensReady) return <Loading label="the simulation" />;
  return <SeasonSimLoader leagueId={leagueId} lens={lens} />;
}

function SeasonSimLoader({ leagueId, lens }: { leagueId: string; lens: ValuationLens }) {
  const { state, retry } = useRefreshableLoad<GamesSeasonSimResponse>(
    (signal) => api.getGamesSeasonSim(leagueId, lens, signal),
    `${leagueId}|${lens}`,
    0,
    "Couldn't load the simulator.",
  );
  if (state.status === "error") return <ErrorState message={state.message} onRetry={retry} />;
  if (state.status === "loading") return <Loading label="the simulation" />;
  return <SeasonSimView leagueId={leagueId} lens={lens} data={state.data} />;
}

function SeasonSimView({ leagueId, lens, data }: { leagueId: string; lens: ValuationLens; data: GamesSeasonSimResponse }) {
  if (data.reason || !data.my_team) return <ReasonState reason={data.reason || "unavailable"} />;

  const mine = data.my_team;
  const status = mine.clinched ? "Clinched" : mine.eliminated ? "Eliminated" : null;
  const titleAvailable = data.title_odds?.available === true && mine.title_probability != null;
  return (
    <div className="flex flex-col gap-8">
      {data.sleeper_data_as_of ? <FreshnessLabel datasets={[]} report={null} leagueAsOf={data.sleeper_data_as_of} className="block text-xs" /> : null}
      <DeskColumns
        sideSize="wide"
        main={
          <>
      <section className="flex flex-col gap-3">
        <div className="glass-surface flex items-center justify-between gap-4 p-4">
          <div className="flex flex-col">
            <span className="text-4xl font-extrabold" style={{ color: percentColorVar(mine.playoff_probability) }}>
              {formatOdds(mine.playoff_probability)}
            </span>
            <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
              Playoff odds
            </span>
          </div>
          {titleAvailable ? (
            <div className="flex flex-col" data-testid="title-odds-mine">
              <span className="text-2xl font-extrabold" style={{ color: percentColorVar(mine.title_probability!) }}>
                {formatTitleOdds(mine.title_probability)}
              </span>
              <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                Title odds
              </span>
            </div>
          ) : null}
          <div className="flex flex-col items-end gap-1 text-xs" style={{ color: "var(--color-text-secondary)" }}>
            <span>
              Proj {mine.median_final_wins}-{mine.median_final_losses}
            </span>
            <span>Seed #{mine.median_seed}</span>
            {status ? <ToneBadge label={status} color={mine.clinched ? "var(--color-success)" : "var(--color-warning)"} /> : null}
          </div>
        </div>
        <p className="text-xs" style={{ color: "var(--color-text-muted)" }} data-testid="games-odds-note">
          {data.weeks_remaining === 0
            ? "Rest of season: no games left. These are final results."
            : `Rest of season: ${data.weeks_remaining ?? ""} weeks left, your real schedule and Roster Power.`}
        </p>
        {!titleAvailable ? (
          <p className="text-xs" style={{ color: "var(--color-text-muted)" }} data-testid="title-odds-unavailable">
            {titleOddsUnavailableMessage(data.title_odds?.reason)}
          </p>
        ) : null}
      </section>

      <WhatIfSection leagueId={leagueId} lens={lens} data={data} />

          </>
        }
        side={
      <CompactModule
        id="games.league-odds"
        title="League playoff odds"
        persist={false}
        parts={[
          data.teams[0] ? { key: "top", text: `1. ${data.teams[0].team_name} ${formatOdds(data.teams[0].playoff_probability)}`, strong: true } : null,
          { key: "you", text: `You #${Math.max(1, data.teams.findIndex((t) => t.mine) + 1)} ${formatOdds(mine.playoff_probability)}` },
          { key: "n", text: `${data.teams.length} teams` },
        ]}
      >
        <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          Same simulation for every team.
        </p>
        <div className="glass-surface flex flex-col">
          {data.teams.map((team, index) => (
            <RankingRow
              key={team.roster_id}
              rankLabel={formatRank(index + 1)}
              leagueId={leagueId}
              rosterId={team.roster_id}
              teamName={team.team_name}
              avatarUrl={team.avatar_url}
              ownerName={team.record_label}
              primaryMetric={formatOdds(team.playoff_probability)}
              metricLabel="Playoff odds"
              toneColor={percentColorVar(team.playoff_probability)}
              isCurrent={team.mine}
              firstPlace={index === 0}
              secondary={[
                `Seed #${team.median_seed}`,
                ...(titleAvailable && team.title_probability != null
                  ? [`Title ${formatTitleOdds(team.title_probability)}`]
                  : []),
              ]}
            />
          ))}
        </div>
      </CompactModule>
        }
      />
    </div>
  );
}

function WhatIfSection({ leagueId, lens, data }: { leagueId: string; lens: ValuationLens; data: GamesSeasonSimResponse }) {
  const [drops, setDrops] = useState<string[]>([]);
  const [adds, setAdds] = useState<RankedPlayer[]>([]);
  const [search, setSearch] = useState("");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<GamesWhatIfResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const runTicket = useRef(0);

  const rosterIds = useMemo(() => new Set(data.roster.map((p) => p.player_id)), [data.roster]);

  // Server-side search over the whole league pool, not the top-300 rankings window.
  const searchMatches = useLeaguePlayerSearch(leagueId, lens, search);
  const matches = useMemo(() => {
    const taken = new Set(adds.map((p) => p.player_id));
    return searchMatches.filter((p) => !rosterIds.has(p.player_id) && !taken.has(p.player_id)).slice(0, PLAYER_SEARCH_MAX_RESULTS);
  }, [searchMatches, adds, rosterIds]);

  if (!data.is_premium) {
    return (
      <PremiumUpsellCard
        bare
        kicker="What if"
        upsell={data.upsell}
        fallbackTitle="See how a move changes your season"
        fallbackBody="Add or drop players and see the change in your playoff odds before you make the move."
      />
    );
  }

  // A result belongs to the selection it was run for: changing the selection drops it (and any in-flight run's answer).
  const clearResult = () => {
    runTicket.current += 1;
    setResult(null);
    setError(null);
    setRunning(false);
  };
  const toggleDrop = (id: string) => {
    clearResult();
    setDrops((current) =>
      current.includes(id) ? current.filter((x) => x !== id) : current.length < MAX_PLAYERS ? [...current, id] : current,
    );
  };

  const run = () => {
    const ticket = ++runTicket.current;
    setRunning(true);
    setError(null);
    api
      .postGamesWhatIf(leagueId, { add: adds.map((p) => p.player_id), drop: drops }, lens)
      .then((response) => {
        if (ticket === runTicket.current) setResult(response);
      })
      .catch((err) => {
        if (ticket === runTicket.current) setError(toUserErrorMessage(err, "Couldn't run the what-if. Try again."));
      })
      .finally(() => {
        if (ticket === runTicket.current) setRunning(false);
      });
  };

  const ready = adds.length > 0 || drops.length > 0;
  return (
    <CompactModule
      id="games.what-if"
      title="What if (Pro)"
      persist={false}
      defaultOpen={Boolean(result)}
      parts={[
        { key: "a", text: ready ? `${drops.length} drop${drops.length === 1 ? "" : "s"} · ${adds.length} add${adds.length === 1 ? "" : "s"}` : "Add or drop players", strong: ready },
        { key: "b", text: result ? "Odds updated below" : `See your odds change · up to ${MAX_PLAYERS} per side`, tone: "muted" },
      ]}
    >

      <div className="glass-surface flex flex-col gap-1 p-4">
        <span className="text-xs font-bold " style={{ letterSpacing: "var(--letter-spacing-tight)" }}>
          Drop
        </span>
        {data.roster.map((player) => (
          <RosterPickRow key={player.player_id} player={player} selected={drops.includes(player.player_id)} onToggle={toggleDrop} />
        ))}
      </div>

      <div className="glass-surface flex flex-col gap-2 p-4">
        <span className="text-xs font-bold " style={{ letterSpacing: "var(--letter-spacing-tight)" }}>
          Add
        </span>
        {adds.map((player) => (
          <PlayerRow
            key={player.player_id}
            identity={{ player_id: player.player_id, name: player.name ?? "Player", position: player.position, team: player.team, tier: player.tier, sourceLabel: "Games" }}
            playerId={player.player_id}
            name={player.name ?? "Player"}
            position={player.position}
            tier={player.tier}
            injuryStatus={player.injury_status}
            trailing={
              <Button size="sm" variant="secondary" onClick={() => {
                clearResult();
                setAdds((c) => c.filter((p) => p.player_id !== player.player_id));
              }}>
                Remove
              </Button>
            }
          >
            {player.team ?? ""}
          </PlayerRow>
        ))}
        {adds.length < MAX_PLAYERS ? (
          <>
            <Input
              aria-label="Search players to add"
              placeholder="Search players to add"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
              }}
            />
            {matches.map((player) => (
              <PlayerRow
                key={player.player_id}
                identity={{ player_id: player.player_id, name: player.name ?? "Player", position: player.position, team: player.team, tier: player.tier, sourceLabel: "Games" }}
                playerId={player.player_id}
                name={player.name ?? "Player"}
                position={player.position}
                tier={player.tier}
                injuryStatus={player.injury_status}
                trailing={
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      clearResult();
                      setAdds((c) => [...c, player]);
                      setSearch("");
                    }}
                  >
                    Add
                  </Button>
                }
              >
                {player.team ?? ""}
              </PlayerRow>
            ))}
          </>
        ) : null}
      </div>

      <Button onClick={run} disabled={!ready || running} loading={running} className="self-start">
        Run what-if
      </Button>
      {error ? (
        <p role="alert" className="text-xs" style={{ color: "var(--color-warning)" }}>
          {error}
        </p>
      ) : null}
      {result && !result.reason && result.baseline && result.scenario && result.change ? <WhatIfResult result={result} /> : null}
      {result?.reason ? <ReasonState reason={result.reason} /> : null}
    </CompactModule>
  );
}

function RosterPickRow({
  player,
  selected,
  onToggle,
}: {
  player: GamesRosterPlayer;
  selected: boolean;
  onToggle: (id: string) => void;
}) {
  return (
    <PlayerRow
      bordered
      identity={{ player_id: player.player_id, name: player.name ?? "Player", position: player.position, team: player.team, tier: player.tier, sourceLabel: "Games" }}
      playerId={player.player_id}
      name={player.name ?? "Player"}
      position={player.position}
      tier={player.tier}
      injuryStatus={player.injury_status}
      muted={!selected}
      trailing={
        <Button size="sm" variant={selected ? "primary" : "secondary"} aria-pressed={selected} onClick={() => onToggle(player.player_id)}>
          {selected ? "Dropping" : "Drop"}
        </Button>
      }
    >
      {player.team ?? ""}
    </PlayerRow>
  );
}

function WhatIfResult({ result }: { result: GamesWhatIfResponse }) {
  const change = result.change!;
  const tone = whatIfTone(change);
  const color = tone === "positive" ? "var(--color-success)" : tone === "negative" ? "var(--color-warning)" : "var(--color-text-muted)";
  return (
    <div className="glass-surface flex flex-col gap-3 p-4" data-testid="what-if-result">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-baseline gap-2">
          <span className="text-sm" style={{ color: "var(--color-text-muted)" }}>
            {formatOdds(result.baseline!.playoff_probability)}
          </span>
          <span aria-hidden><Icon name="arrow-right" size="md" /></span>
          <span className="text-2xl font-extrabold" style={{ color }}>
            {formatOdds(result.scenario!.playoff_probability)}
          </span>
        </div>
        <ToneBadge label={`${formatDelta(change.playoff_probability)} pts`} color={color} />
      </div>
      <p className="text-sm">{whatIfSummary(change)}</p>
      <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
        Proj {result.scenario!.median_final_wins}-{result.scenario!.median_final_losses} · {seedChangeLabel(change.median_seed)}
      </p>
      {result.factors && result.factors.length > 0 ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
          {result.factors.map((factor) => (
            <div key={factor.label} className="contents">
              <dt style={{ color: "var(--color-text-muted)" }}>{factor.label}</dt>
              <dd>{factor.detail}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pick'em
// ---------------------------------------------------------------------------

function PickemPanel({ leagueId }: { leagueId: string }) {
  const router = useRouter();
  // The week being asked for and a re-sync counter are the "read again" signal: a failed week change or re-sync never
  // replaces the board on screen (it shows the shared strip with Retry), and only the newest request's answer lands.
  const [requestedWeek, setRequestedWeek] = useState<number | undefined>(undefined);
  const [sync, setSync] = useState(0);
  const { state, retry } = useRefreshableLoad<GamesPickemResponse>(
    (signal) => api.getGamesPickem(leagueId, requestedWeek, signal),
    leagueId,
    `${requestedWeek ?? "current"}:${sync}`,
    "Couldn't load Pick'em.",
  );
  // A pick shows at once on top of the loaded week; the overlay belongs to that one answer and falls away when a newer one lands.
  const [overlay, setOverlay] = useState<{ base: GamesPickemResponse; picks: [string, string][] } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  if (state.status === "error") return <ErrorState message={state.message} onRetry={retry} />;
  if (state.status === "loading") return <Loading label="Pick'em" />;
  const loaded = state.data;
  const data =
    overlay && overlay.base === loaded && loaded.matchups
      ? { ...loaded, matchups: overlay.picks.reduce((matchups, [matchupId, rosterId]) => withPick(matchups, matchupId, rosterId), loaded.matchups) }
      : loaded;
  if (!data.available) {
    return (
      <EmptyState
        title="Pick'em is not open yet"
        subtitle="Check back soon."
        actionLabel="Back to Today"
        onAction={() => router.push("/")}
      />
    );
  }
  if (data.reason || !data.matchups || data.week == null) return <ReasonState reason={data.reason || "unavailable"} />;

  const week = data.week;
  const phase = data.phase;
  // Moving to another week is in flight until its answer lands: the buttons wait, so two taps never race.
  // Asking again for the week that just failed is still a new ask, so the button always does something.
  const goToWeek = (next: number) => {
    setRequestedWeek(next);
    if (next === requestedWeek) retry();
  };
  const navigating = requestedWeek !== undefined && requestedWeek !== week && !state.refreshFailed;
  const pick = (matchup: GamesPickemMatchup, rosterId: string) => {
    if (phase !== "open") return;
    setSaveError(null);
    setOverlay((current) => ({ base: loaded, picks: [...(current?.base === loaded ? current.picks : []), [matchup.matchup_id, rosterId]] }));
    api
      .postGamesPick(leagueId, { week, matchup_id: matchup.matchup_id, roster_id: rosterId })
      .then((response) => {
        if (!response.ok) {
          setSaveError(response.reason === "locked" ? "This week just locked." : "Could not save that pick.");
          setSync((n) => n + 1);
        }
      })
      .catch(() => {
        setSaveError("Could not save that pick.");
        setSync((n) => n + 1);
      });
  };

  const weeks = data.weeks ?? [];
  const index = weeks.indexOf(week);
  return (
    <div className="flex flex-col gap-8">
      {state.refreshFailed ? <RefreshFailedStrip onRetry={retry} /> : null}
      {data.sleeper_data_as_of ? <FreshnessLabel datasets={[]} report={null} leagueAsOf={data.sleeper_data_as_of} className="block text-xs" /> : null}
      <DeskColumns sideSize="wide" main={
      <section className="flex flex-col gap-3">
        <SectionHeading kicker={`Season ${data.season ?? ""}`} note="Pick winners before the week starts. No money, just bragging rights.">
          Week {week}
        </SectionHeading>
        <div className="flex items-center justify-between gap-3">
          <Button size="sm" variant="secondary" disabled={index <= 0 || navigating} onClick={() => goToWeek(weeks[index - 1])}>
            Prev
          </Button>
          <div className="flex items-center gap-2">
            <ToneBadge label={PICKEM_PHASE_LABEL[phase ?? "final"]} color={pickemPhaseColor(phase)} />
            <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
              Your picks {recordLabel(data.season_record)}
            </span>
          </div>
          <Button size="sm" variant="secondary" disabled={index < 0 || index >= weeks.length - 1 || navigating} onClick={() => goToWeek(weeks[index + 1])}>
            Next
          </Button>
        </div>
        {saveError ? (
          <p role="alert" className="text-xs" style={{ color: "var(--color-warning)" }}>
            {saveError}
          </p>
        ) : null}
        {data.matchups.length === 0 ? (
          <EmptyState title="No matchups this week" />
        ) : (
          <div className="flex flex-col gap-3">
            {data.matchups.map((matchup) => (
              <MatchupPick key={matchup.matchup_id} matchup={matchup} phase={phase ?? "final"} onPick={pick} />
            ))}
          </div>
        )}
      </section>
      } side={
      <CompactModule
        id="games.leaderboard"
        title="Pick'em leaderboard"
        persist={false}
        parts={
          data.leaderboard && data.leaderboard.length > 0
            ? [
                { key: "lead", text: `1. ${data.leaderboard[0].team_name} ${data.leaderboard[0].correct}/${data.leaderboard[0].graded}`, strong: true },
                data.leaderboard.find((row) => row.mine) ? { key: "you", text: `You #${data.leaderboard.find((row) => row.mine)!.rank} · ${data.leaderboard.find((row) => row.mine)!.correct}/${data.leaderboard.find((row) => row.mine)!.graded}` } : null,
                { key: "scope", text: data.leaderboard_scope === "you" ? "Your picks only" : "League members who made picks", tone: "muted" },
              ]
            : [{ key: "none", text: "No graded picks yet. Standings start once a week you picked is final." }]
        }
      >
        {data.leaderboard && data.leaderboard.length > 0 ? (
          <div className="glass-surface flex flex-col">
            {data.leaderboard.map((row) => (
              <RankingRow
                key={row.roster_id}
                rankLabel={formatRank(row.rank)}
                leagueId={leagueId}
                rosterId={row.roster_id}
                teamName={row.team_name}
                avatarUrl={row.avatar_url}
                ownerName={row.owner_name}
                primaryMetric={`${row.correct}/${row.graded}`}
                metricLabel="Correct"
                toneColor={metricToneColor(row.accuracy)}
                isCurrent={row.mine}
                firstPlace={row.rank === 1}
                secondary={[`${row.accuracy}%`]}
              />
            ))}
          </div>
        ) : (
          <EmptyState title="No graded picks yet" subtitle="Standings start once a week you picked is final." />
        )}
      </CompactModule>
      } />
    </div>
  );
}

function MatchupPick({
  matchup,
  phase,
  onPick,
}: {
  matchup: GamesPickemMatchup;
  phase: string;
  onPick: (matchup: GamesPickemMatchup, rosterId: string) => void;
}) {
  const showPoints = phase !== "open";
  return (
    <article className="glass-surface flex flex-col gap-1 p-1" data-testid="pickem-matchup">
      {/* One card, both teams on ONE row (the shared matchup-row style): no inner bordered boxes; the picked team is a tint. */}
      <div className="flex items-stretch gap-1">
        {matchup.teams.map((team) => {
          const picked = matchup.my_pick === team.roster_id;
          const won = matchup.winner_roster_id === team.roster_id;
          return (
            <button
              key={team.roster_id}
              type="button"
              disabled={phase !== "open"}
              aria-pressed={picked}
              onClick={() => onPick(matchup, team.roster_id)}
              className="flex min-w-0 flex-1 items-center gap-2 px-2 text-left min-h-[var(--touch-target-min)]"
              style={{
                background: picked ? "var(--color-accent-soft)" : "transparent",
                borderRadius: "var(--radius-control)",
                opacity: phase !== "open" && !picked && !won ? 0.8 : 1,
              }}
            >
              {/* team-tap-exempt: a pick'em choice, tapping selects the winner (picker rule), not a profile link */}
              <TeamAvatar avatarUrl={team.avatar_url} name={team.team_name} size={28} />
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-bold">{team.team_name}</span>
                {showPoints ? (
                  <span className="text-xs" style={{ color: won ? "var(--color-success)" : "var(--color-text-muted)" }}>
                    {team.points.toFixed(1)}
                  </span>
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
      {matchup.correct != null ? (
        <div className="px-2 pb-1">
          <ToneBadge label={matchup.correct ? "Correct" : "Missed"} color={matchup.correct ? "var(--color-success)" : "var(--color-text-secondary)"} />
        </div>
      ) : null}
    </article>
  );
}
