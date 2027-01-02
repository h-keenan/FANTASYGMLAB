"use client";

import { useSearchParams } from "next/navigation";
import { useRouter } from "@/lib/useAppRouter";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

import { ErrorState } from "@/components/ErrorState";
import { SimOpenersProvider, SimNotice, SimRowAccordion, type SimCtx } from "@/components/SimGameParts";
import { SimHomeTab } from "@/components/SimGameHome";
import { SimMyTeamSettings, SimUntouchableToggle } from "@/components/SimMyTeamSettings";
import { SimBlockToggle, SimFinalView, SimLeagueTab, SimLeagueTradesPeople, SimPickSheet, SimPlayerSheet, SimPlayersTab, SimTeamSheet, SimTeamTab, SimTradesTab } from "@/components/simLazy";
import { SimLeagueRecapEntry, leagueRecapShown } from "@/components/SimLeagueRecap";
import { SimLeagueReplaceWithStandings } from "@/components/SimLeagueReplace";
import { SimDraftTrade } from "@/components/SimDraftTrade";
import { SimRealCredit, SimRealWeekNote } from "@/components/SimRealWeek";
import { useNow } from "@/components/SimLeagueHooks";
import { SkeletonCard } from "@/components/Skeleton";
import { Button, ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { Surface } from "@/components/ui/Surface";
import { Tag } from "@/components/ui/Tag";
import { useLeagueCommand } from "@/components/SimLeagueHooks";
import type { PickTapRef } from "@/components/ui/PlayerOpenContext";
import { api } from "@/lib/api";
import { SIM_NEGATIVE_TONE } from "@/lib/simTone";
import {
  simActionFailureMessage,
  simSeasonText,
  simTradeSeedFor,
  type SimTradeSeed,
  type SimGame,
  type SimGameGate,
  type SimGamePlayer,
  type SimGameTone,
} from "@/lib/simGame";
import type { SimTab } from "@/lib/simGameFlow";
import { tradeLinkFrom, tradesPathWith } from "@/lib/simFriendTrades";
import { LEAGUE_HELD_SHORT, LEAGUE_TAKE_BACK, awayTakenShortText, awayWarning, commandsClosed, gameTimeLabel, playsLabel } from "@/lib/simLeagues";
import { MY_SETTINGS_LINK, hasMySettings, seatAwayLine } from "@/lib/simMySettings";
import { SIM_QUEUED_CLAIMS_QUERY, useSimQueuedClaims } from "@/lib/simQueuedClaims";
import { SOLO_CAPS, simCapsFrom, simLeagueGameId, type SimCaps } from "@/lib/simSource";
import { useSimDeltaReload, useSimGameCall } from "@/lib/useSimGameCall";

/**
 * A shared league's Home, Team and Players pages ARE the solo game's screens (SimHomeTab, SimTeamTab, SimPlayersTab and the player, team and
 * pick sheets). This host is the one thing they need from the page: a SimCtx whose game id names the league, so every read and write goes
 * through lib/simSource.ts to the league's own routes (and commands). What a league cannot do arrives as `caps`, never as a branch in a
 * screen. Mobile twin: mobile/src/components/SimLeagueGame.tsx.
 */
export type LeagueScreen = "home" | "team" | "players" | "league" | "trades" | "season" | "draft";

/** The route of each solo tab inside a league. Tabs a league does not have land on Home. */
export function leagueTabPath(id: string, tab: SimTab): string {
  const base = `/sim-leagues/${encodeURIComponent(id)}`;
  return tab === "team" ? `${base}/lineup` : tab === "players" ? `${base}/players` : tab === "trades" ? `${base}/trades` : tab === "league" ? `${base}/league` : base;
}

/** The line that replaces Advance and Sim to: when the next game is, and whether moves are closed until then. */
export function SimLeagueClock({ caps, withNext = true }: { caps: SimCaps; /** Home says when the game plays on its own week card, so it leaves the "Next game" tag out. */ withNext?: boolean }) {
  const now = useNow();
  if (!caps.next_game_at && !caps.paused) return null;
  const closed = commandsClosed(caps.commands_close_at, now);
  const when = withNext ? gameTimeLabel(caps.next_game_at, now).replace(/^Game time /, "") : "";
  if (!caps.paused && !when && !closed) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="league-clock">
      {caps.paused ? <Tag label="Paused by the commissioner" tone="caution" /> : null}
      {when ? <Tag label={`Next game: ${when}`} tone="accent" /> : null}
      {closed ? <Tag label="Moves closed until game time" tone="caution" /> : null}
    </div>
  );
}

/**
 * Two notes about being away, each with one tap that counts as being here (any move does the same; only looking at the league does not):
 * after a missed week, a calm warning that an AI GM takes the team after one more; once an AI GM runs the seat, what it does and the way back.
 */
function SimLeagueSeatNote({ id, week, caps, onBack }: { id: string; week: number; caps: SimCaps; onBack: () => void }) {
  const cmd = useLeagueCommand(id);
  const taken = caps.seat_mode === "autopilot";
  const warn = taken ? null : awayWarning(caps.away);
  if (!taken && !warn) return null;
  const mine = hasMySettings(caps.my_settings) ? caps.my_settings : null;
  // This person switched the AI off for their own team, so nobody runs it: say that, not that an AI GM does.
  const heldByChoice = mine != null && !mine.ai_cover.on && !mine.ai_cover.by_commissioner;
  const back = async () => { const out = await cmd.run({ kind: "check_in" }, week); if (out && out.kind !== "retry") onBack(); };
  const disabledReason = caps.closed ? "Moves are closed until game time passes." : undefined;
  if (taken) {
    // Already taken: one short line and a quiet way back, so the page's own content (an offer, the lineup) stays on screen.
    return (
      <Surface variant="primary">
        <div className="flex flex-col gap-1" data-testid="ai-seat">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <p className="text-sm" role="status">{heldByChoice ? LEAGUE_HELD_SHORT : awayTakenShortText(caps.away)}</p>
            <Button variant="secondary" size="sm" loading={cmd.busy} disabled={caps.closed} disabledReason={disabledReason} onClick={back}>{LEAGUE_TAKE_BACK}</Button>
          </div>
          {mine ? <ButtonLink href={`${leagueTabPath(id, "team")}#my-team-settings`} variant="ghost" size="sm" data-testid="ai-seat-settings">{MY_SETTINGS_LINK}</ButtonLink> : null}
        </div>
      </Surface>
    );
  }
  return (
    <Surface variant="primary">
      <div className="flex flex-col gap-2" data-testid="away-warning">
        {warn ? <p className="text-base font-semibold">{warn.title}</p> : null}
        <p className="text-sm" role="status">{warn?.line}</p>
        <Button fullWidth loading={cmd.busy} disabled={caps.closed} disabledReason={disabledReason} onClick={back}>{warn?.button}</Button>
      </div>
    </Surface>
  );
}

interface HostProps {
  id: string;
  screen: LeagueScreen;
  /** Drawn when the league is not one the solo screens can show (real NFL players, not started): today's page. */
  fallback: ReactNode;
  /** League-only things that sit beside the solo screen (banners, invite, commissioner tools, chat, reactions). On Home they sit under the week. */
  aside?: ReactNode;
  /** Home: the Trades card of the small row under the week (null or absent when the league has no trades page). */
  tradesCard?: ReactNode;
  /** Draw our own page frame (a whole page); false when the caller already sits inside one. */
  shell?: boolean;
  /** The trades screen: a partner and players a link preselected (as "Trade for" does in the solo game), and the call that says they were used. */
  seed?: SimTradeSeed | null;
  onSeedUsed?: () => void;
  /** The draft room's Trade panel (screen "draft"): whose pick it is, and the words and the way back to the pick the room draws. */
  draftTrade?: { onClock: boolean; clockLine: string | null; onGoToPick: () => void };
}

export function SimLeagueScreens({ id, screen, fallback, aside, tradesCard = null, shell = false, seed = null, onSeedUsed, draftTrade }: HostProps) {
  const frame = (node: ReactNode) => (shell ? <main className="page-shell page-shell-desk flex flex-col gap-4">{node}</main> : node);
  const router = useRouter();
  const now = useNow();
  const gameId = useMemo(() => simLeagueGameId(id), [id]);
  const [phase, setPhase] = useState<"loading" | "unsupported" | "error" | "ready">("loading");
  const [game, setGame] = useState<SimGame | null>(null);
  const [caps, setCaps] = useState<SimCaps>(SOLO_CAPS);
  const [notice, setNotice] = useState<{ message: string; tone: SimGameTone } | null>(null);
  const [tick, setTick] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [sheetPlayer, setSheetPlayer] = useState<SimGamePlayer | null>(null);
  const [sheetTeam, setSheetTeam] = useState<string | null>(null);
  const [sheetPick, setSheetPick] = useState<PickTapRef | null>(null);

  const notify = useCallback((message: string, tone: SimGameTone = "warning") => setNotice(message ? { message, tone } : null), []);
  const fetchGame = useCallback(async () => {
    try {
      const body = await api.getSimGame(gameId);
      if (body.game) {
        setGame(body.game);
        setCaps(simCapsFrom(body.capabilities));
        setPhase("ready");
      } else if (body.reason === "wrong_phase" || body.reason === "not_available" || body.reason === "league_not_playing" || body.reason === "league_not_found" || body.reason === "not_member") {
        setPhase("unsupported");
      } else {
        setPhase("error");
      }
    } catch {
      setPhase((p) => (p === "ready" ? p : "error"));
      notify("Couldn't refresh your league. What you see may be out of date.", SIM_NEGATIVE_TONE);
    }
  }, [gameId, notify]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the one read of this league's game on open (and on Try again)
    void fetchGame();
  }, [fetchGame, attempt]);

  const onGate = useCallback(
    (gate: SimGameGate) => {
      if (gate.kind === "blocked") notify(gate.message, "warning");
      else if (gate.kind === "unavailable") notify(simActionFailureMessage(null, gate), "warning");
      else if (gate.kind === "conflict") notify("The league changed somewhere else. We reloaded it. Try again.", "warning");
    },
    [notify],
  );
  const { onDelta, reloadGame } = useSimDeltaReload(fetchGame, setGame);
  const call = useSimGameCall(
    onGate,
    (message) => notify(message, SIM_NEGATIVE_TONE),
    () => {
      void fetchGame();
      setTick((n) => n + 1);
    },
    onDelta,
  );

  // The draft room reads the same game while the league is still drafting (a new random league whose draft lets people trade).
  const playing = game !== null && (game.status === "in_season" || game.status === "playoffs" || (screen === "draft" && game.status === "drafting"));
  const claimsId = playing ? gameId : "";
  const [claims, setClaims] = useSimQueuedClaims(useCallback((signal: AbortSignal) => api.getSimGamePlayers(claimsId, SIM_QUEUED_CLAIMS_QUERY, signal), [claimsId]), claimsId, tick);

  const ctx: SimCtx | null = useMemo(
    () =>
      game
        ? { gameId, game, caps, preview: null, call, setGame, reloadGame, notify, tick, bump: () => setTick((n) => n + 1), openPlayer: setSheetPlayer, openTeam: setSheetTeam, openPick: setSheetPick }
        : null,
    [game, gameId, caps, call, reloadGame, notify, tick],
  );

  if (phase === "unsupported") return <>{fallback}</>;
  if (phase === "error") return frame(<ErrorState compact message="Your league didn't load. Try again." onRetry={() => { setPhase("loading"); setAttempt((n) => n + 1); }} />);
  if (phase === "loading" || !game || !ctx) return frame(<SkeletonCard lines={6} />);
  // The season in review is the one screen that opens when the season is over; every other screen needs a season in play.
  const over = game.status === "complete" && caps.can_review;
  if (screen === "draft") {
    return frame(
      <SimRowAccordion>
        <SimOpenersProvider ctx={ctx}>
          <SimNotice message={notice?.message ?? ""} tone={notice?.tone} onDismiss={() => setNotice(null)} />
          {draftTrade ? <SimDraftTrade ctx={ctx} onClock={draftTrade.onClock} clockLine={draftTrade.clockLine} onGoToPick={draftTrade.onGoToPick} /> : null}
          {sheetPlayer ? <SimPlayerSheet gameId={gameId} startYear={game.settings.start_year} seasonLabel={null} player={sheetPlayer} caps={caps} onClose={() => setSheetPlayer(null)} /> : null}
          {sheetPick ? <SimPickSheet pick={sheetPick} onClose={() => setSheetPick(null)} /> : null}
          {sheetTeam ? <SimTeamSheet ctx={ctx} teamId={sheetTeam} onClose={() => setSheetTeam(null)} onTrade={() => setSheetTeam(null)} /> : null}
        </SimOpenersProvider>
      </SimRowAccordion>,
    );
  }
  // A finished real league keeps its League page: the final standings, never a dead end.
  if (screen === "season" ? !over : screen === "league" && game.status === "complete" && caps.real ? false : !playing) return <>{fallback}</>;

  const onTab = (tab: SimTab) => router.push(leagueTabPath(id, tab));
  // Home: the team and its week come first; Trades and last week's recap are one row of two small cards (only those that exist); the rest follows.
  const recapCard = screen === "home" && leagueRecapShown(ctx) ? <SimLeagueRecapEntry ctx={ctx} onFixLineup={() => onTab("team")} /> : null;
  const homeAfter = (
    <>
      {tradesCard || recapCard ? (
        // From 1440px the Trades card keeps its place in the side column (one copy at a time), so the row is the recap alone there.
        <div className={`grid gap-3 ${tradesCard && recapCard ? "grid-cols-2 min-[1440px]:grid-cols-1" : "grid-cols-1"} ${recapCard ? "" : "min-[1440px]:hidden"}`} data-testid="league-quick-row">
          {tradesCard ? <div className="min-w-0 min-[1440px]:hidden">{tradesCard}</div> : null}
          {recapCard ? <div className="min-w-0">{recapCard}</div> : null}
        </div>
      ) : null}
      {aside}
    </>
  );
  const homeLeague = { playsAt: playsLabel(caps.next_game_at, now), note: seatAwayLine(hasMySettings(caps.my_settings) ? caps.my_settings : null, commandsClosed(caps.commands_close_at, now), caps.seat_mode === "autopilot"), after: homeAfter };
  // Trading with one player or team in mind: the trades screen opens with the partner (and the player) already chosen, as in the solo game.
  const onTradeWith = (link: { partner?: string; get?: string }) => router.push(tradesPathWith(id, link));
  return frame(
    <SimRowAccordion>
      <SimOpenersProvider ctx={ctx}>
        <div className="flex flex-col gap-3" data-testid="league-game">
          <SimLeagueClock caps={caps} withNext={screen !== "home"} />
          <SimRealWeekNote caps={caps} screen={screen === "home" ? "home" : screen === "players" ? "players" : "other"} />
          {screen === "season" ? null : <SimLeagueSeatNote id={id} week={game.week} caps={caps} onBack={() => { void fetchGame(); setTick((n) => n + 1); }} />}
          <SimNotice message={notice?.message ?? ""} tone={notice?.tone} onDismiss={() => setNotice(null)} />
          {screen === "home" ? null : aside}
          {screen === "league" && shell ? <h1 className="text-xl font-extrabold">League</h1> : null}
          {screen === "home" ? <SimHomeTab ctx={ctx} setClaims={setClaims} onTab={onTab} leagueHome={homeLeague} /> : null}
          {screen === "season" ? <SimFinalView ctx={ctx} onNewGame={() => router.push(`/sim-leagues/${encodeURIComponent(id)}`)} onHub={() => router.push(`/sim-leagues/${encodeURIComponent(id)}`)} /> : null}
          {screen === "league" ? <SimLeagueTab ctx={ctx} /> : null}
          {screen === "team" ? <SimTeamTab ctx={ctx} onTrade={() => onTab("trades")} /> : null}
          {screen === "team" && hasMySettings(caps.my_settings) ? (
            <SimMyTeamSettings id={id} week={game.week} settings={caps.my_settings} closed={caps.closed} aiTrades={caps.ai_trades} onChanged={fetchGame} onFail={(message) => notify(message, "warning")} />
          ) : null}
          {screen === "players" ? (
            <SimPlayersTab ctx={ctx} claims={claims} setClaims={setClaims} onTradeFor={(player) => onTradeWith({ partner: player.owner?.team_id ?? undefined, get: player.id })} />
          ) : null}
          {screen === "trades" ? (caps.real ? <SimLeagueTradesPeople id={id} /> : <SimTradesTab ctx={ctx} seed={seed} onSeedUsed={onSeedUsed ?? (() => undefined)} />) : null}
          {screen === "season" ? null : <SimRealCredit caps={caps} />}
        </div>
        {sheetPlayer ? (
          <SimPlayerSheet
            gameId={gameId}
            startYear={game.settings.start_year}
            seasonLabel={game.dynasty ? simSeasonText(game.dynasty) : null}
            player={sheetPlayer}
            caps={caps}
            onClose={() => setSheetPlayer(null)}
            actions={
              <>
                {game.can_trade && simTradeSeedFor(sheetPlayer, game.settings) ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={`Add ${sheetPlayer.name} to trade`}
                    onClick={() => {
                      const link = simTradeSeedFor(sheetPlayer, game.settings);
                      setSheetPlayer(null);
                      if (link) router.push(tradesPathWith(id, { partner: link.partner || undefined, get: link.get, give: link.give }));
                    }}
                  >
                    Add to trade
                  </Button>
                ) : null}
                {caps.block && !sheetPlayer.untouchable ? <SimBlockToggle ctx={ctx} player={sheetPlayer} /> : null}
                {caps.my_settings && sheetPlayer.owner?.type === "you" ? (
                  <SimUntouchableToggle
                    id={id}
                    week={game.week}
                    player={sheetPlayer}
                    on={Boolean(sheetPlayer.untouchable)}
                    onChanged={async (on) => { setSheetPlayer((p) => (p ? { ...p, untouchable: on } : p)); await fetchGame(); setTick((n) => n + 1); }}
                    onFail={(message) => notify(message, "warning")}
                  />
                ) : null}
              </>
            }
          />
        ) : null}
        {sheetPick ? <SimPickSheet pick={sheetPick} onClose={() => setSheetPick(null)} /> : null}
        {sheetTeam ? <SimTeamSheet ctx={ctx} teamId={sheetTeam} onClose={() => setSheetTeam(null)} onTrade={(partner) => { setSheetTeam(null); onTradeWith({ partner }); }} /> : null}
      </SimOpenersProvider>
    </SimRowAccordion>,
  );
}


/**
 * The trades page of a shared league: the solo trades screen (the builder with the AI's verdict preview, the inbox, the trade block, the market)
 * on the league's own routes, for AI teams and for people alike. A link may preselect a partner and players (`?partner=&get=&give=`). A league
 * the solo screens cannot show keeps the people-only page.
 */
export function SimLeagueTradesPage({ id }: { id: string }) {
  const params = useSearchParams();
  const key = params?.toString() ?? "";
  const [used, setUsed] = useState<string | null>(null);
  const seed = useMemo<SimTradeSeed | null>(() => {
    const link = tradeLinkFrom((k) => new URLSearchParams(key).get(k));
    return link && used !== key ? { partner: link.partner ?? "", get: link.get, give: link.give } : null;
  }, [key, used]);
  return <SimLeagueScreens id={id} screen="trades" shell fallback={<SimLeagueTradesPeople id={id} />} seed={seed} onSeedUsed={() => setUsed(key)} />;
}

/** The league page of a shared league (standings, scores, feed, teams, players): the solo league tab on the league's own reads. */
export function SimLeagueFeedPage({ id }: { id: string }) {
  return (
    <SimLeagueScreens
      id={id}
      screen="league"
      shell
      fallback={
        <main className="page-shell page-shell-desk flex flex-col gap-4">
          <EmptyState title="No league page here" subtitle="This league keeps its standings on the league home." />
          <ButtonLink href={`/sim-leagues/${encodeURIComponent(id)}`} variant="secondary" fullWidth>Back to the league</ButtonLink>
        </main>
      }
    />
  );
}

/** Your season in review for a finished league: the solo final page (grade, decisions that mattered, review, Wrapped) for this seat. The league's own results page keeps the final table and trophy. Before the season is over it opens the league's standings. */
export function SimLeagueSeasonPage({ id }: { id: string }) {
  return <SimLeagueScreens id={id} screen="season" shell fallback={<SimLeagueReplaceWithStandings id={id} />} />;
}
