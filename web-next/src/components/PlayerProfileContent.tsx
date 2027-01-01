"use client";

import type { TabIconName } from "@/lib/tabIcons";
import { ExplorerLeagueProvider } from "@/context/ExplorerLeagueContext";
import { useEffect, useState } from "react";

import { type UsageProfile,
  api,
  type PlayerAward,
  type QuickViewResponse,
  type QuickViewStats,
  type RankedPlayer,
  type ScheduleResponse,
  type RatingHistoryResponse,
} from "@/lib/api";
import { Button, ButtonLink } from "@/components/ui/kit";
import { AwardsStrip, BioGrid, StatGroup, SubRatingRow } from "@/components/PlayerQuickView";
import { PillRow } from "@/components/PillRow";
import { DecisionFitCard } from "@/components/PlayerHeroHeader";
import { PlayerHeroPanel } from "@/components/player/PlayerHeroPanel";
import { PlayerSectionRows } from "@/components/player/PlayerSectionRows";
import { PlayerStatTiles } from "@/components/player/PlayerStatTiles";
import { PlayerTrendLive } from "@/components/player/PlayerTrendLive";
import { TapForWhy } from "@/components/ui/TapForWhy";
import { PlayerBadge } from "@/components/ui/PlayerBadge";
import { byeTile, heroSubline, last4Tile, nextGameTile, peakRatingTile, playerSections, ppgTile, primeWindowLabel, usageTile, valueTile, workloadTile, type PlayerTile } from "@/lib/playerPage";
import { tierTextLabel } from "@/lib/playerTier";
import { PlayerUsageBlock } from "@/components/PlayerUsageBlock";
import { SeasonStatsRows } from "@/components/SeasonStatsRows";
import { HeadlineTiles } from "@/components/StatRows";
import { headlineRows } from "@/lib/statRowsPresentation";
import { PlayerCareerTab } from "@/components/PlayerCareerTab";
import { PlayerNewsTab } from "@/components/PlayerNewsTab";
import { PlayerScheduleTab } from "@/components/PlayerScheduleTab";
import { PlayerLeagueActions } from "@/components/PlayerLeagueActions";
import { PlayerTrendsPanel } from "@/components/PlayerTrendsPanel";
import { waiverInjuryDisplay } from "@/lib/waiversPresentation";
import { opportunityLabelTone, rookieBadge, tierOpportunityMismatchCaption } from "@/lib/playerQuickViewPresentation";
import { ToneBadge } from "@/components/ToneBadge";
import { ValuesCredit } from "@/components/ValuesCredit";
import { BRAND_NAME } from "@/lib/brand";
import { useShareImage } from "@/lib/useShareImage";
import { trackUse } from "@/lib/analytics";
import { SkeletonText } from "@/components/Skeleton";

/**
 * Player Profile — the real, full "Open Profile" destination
 * PlayerQuickView.tsx's own header doc comment flags as never built (the
 * "PQV parity gap" in docs/roadmap.md): coridian_, 2026-10-19, "the pqv on
 * the app has tabs that the site doesnt. Thats a consistency error". Ports
 * mobile's PlayerDetailScreen.tsx's 5-tab layout (Stats/Trends/Schedule/
 * Career/Model, see its own `TABS` constant) to a real page rather than a
 * second modal — reached via the "Open Full Profile" link PlayerQuickView's
 * actions row now carries.
 *
 * Identity (name/team/position/tier/rank/...) is NOT part of GET
 * .../quick-view's response (that endpoint is league-independent — see
 * QuickViewResponse's own docstring in lib/api.ts), so the caller resolves
 * it the same way PlayerCompare's route already does: from this league's
 * own GET .../rankings pool (see players/[leagueId]/[playerId]/page.tsx),
 * not a new identity endpoint.
 *
 * Awards and Bio render tab-agnostically, below the tab content — same
 * "always visible, not worth a sixth tab" treatment mobile's own screen
 * gives them (see PlayerDetailScreen.tsx's own comment on its
 * awards-bio-row).
 */

type ProfileTab = "stats" | "trends" | "schedule" | "career" | "model" | "news";

const PROFILE_TABS: Array<{ label: string; value: ProfileTab; glyph: TabIconName }> = [
  { label: "Stats", value: "stats", glyph: "stats" },
  { label: "Trends", value: "trends", glyph: "trends" },
  { label: "Schedule", value: "schedule", glyph: "schedule" },
  { label: "Career", value: "career", glyph: "career" },
  { label: "Model", value: "model", glyph: "model" },
  { label: "News", value: "news", glyph: "news" },
];

/** `?tab=news` (Quick View "See all news") opens that tab; anything unknown is Stats. */
const OPPORTUNITY_TONE_COLOR = {
  success: "var(--color-success)",
  warning: "var(--color-warning)",
  muted: "var(--color-text-secondary)",
} as const;

export function profileTabFromParam(param: string | null | undefined): ProfileTab {
  return PROFILE_TABS.some((option) => option.value === param) ? (param as ProfileTab) : "stats";
}

function StatsTab({
  stats,
  playerId,
  usageProfile,
}: {
  stats: QuickViewStats | null;
  playerId: string;
  usageProfile: UsageProfile | null | undefined;
}) {
  if (!stats || (stats.seasons.length === 0 && stats.college.length === 0)) {
    return <p className="pqv-status-text">No stats available for this player yet.</p>;
  }
  return (
    <>
      <HeadlineTiles rows={headlineRows(stats, usageProfile)} playerId={playerId} />
      <PlayerUsageBlock profile={usageProfile} position={stats.position} playerId={playerId} />
      <SeasonStatsRows stats={stats} usageProfile={usageProfile} playerId={playerId} />
      {stats.college.length > 0 ? (
        <section className="pqv-stat-season">
          <h3>College</h3>
          <StatGroup title="College Stats" items={stats.college} hideTitle />
        </section>
      ) : null}
    </>
  );
}

/** Shares the branded player card PNG (app/share-card/player) through the
 * same image -> text -> clipboard flow as Trade Hub's Share button. */
function SharePlayerButton({ player, leagueId, lens }: { player: RankedPlayer; leagueId: string; lens: string }) {
  const [copied, setCopied] = useState(false);
  const name = player.name || `Player ${player.player_id}`;
  const facts = [
    player.position && player.position_rank ? `${player.position}${player.position_rank}` : player.position,
    player.overall_rank ? `#${player.overall_rank} overall` : null,
    player.score != null ? `${Math.round(player.score).toLocaleString("en-US")} value` : null,
  ].filter(Boolean);

  const { observe, onClick, busy, label, status } = useShareImage({
    cacheKey: `player:${leagueId}:${player.player_id}:${lens}`,
    build: () => api.getPlayerShareCardBlob(leagueId, player.player_id, lens),
    filename: `fantasydesk-player-${player.player_id}.png`,
    text: `${name}${facts.length ? ` · ${facts.join(" · ")}` : ""} on ${BRAND_NAME}`,
    title: `${name} on ${BRAND_NAME}`,
    itemKind: "player",
    leagueId,
    lazy: true,
    onOutcome: (outcome) => {
      trackUse("share_card", "shared", { leagueId, props: { item_kind: "player", result: String(outcome ?? "") } });
      if (outcome === "copied" || outcome === "copied-image" || outcome === "saved-image") {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    },
  });

  return (
    <>
      <Button ref={observe} variant="secondary" onClick={onClick} disabled={busy} aria-label="Share card">
        {copied ? "Copied" : label("Share")}
      </Button>
      {status ? <span role="status" className="text-xs">{status}</span> : null}
    </>
  );
}

export function PlayerProfileContent({
  player,
  leagueId,
  leagueName,
  lens = "Dynasty",
  initialTab = "stats",
}: {
  /** Tab to open on (from the `?tab=` URL param). */
  initialTab?: ProfileTab;
  player: RankedPlayer;
  leagueId: string;
  leagueName: string;
  /** The valuation lens the page's rankings were loaded under, so the
   * share card shows the same value. */
  lens?: string;
}) {
  const [detail, setDetail] = useState<QuickViewResponse | null>(null);
  const [awards, setAwards] = useState<PlayerAward[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [schedule, setSchedule] = useState<{ id: string; data: ScheduleResponse | null } | null>(null);
  const [tab, setTab] = useState<ProfileTab>(initialTab);
  const [trendHistory, setTrendHistory] = useState<RatingHistoryResponse | null>(null);
  // Which player `detail`/`awards` actually belong to — compared against
  // player.player_id below to derive "still loading" without a second
  // setState call synchronously at the top of the effect (same
  // derive-instead-of-reset pattern as PlayerCompareContent.tsx's own
  // modelsLoadedFor).
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    // Awards are best-effort: a failed request is an empty strip, never the profile's error state.
    api
      .getPlayerAwards(player.player_id)
      .then((awardsResponse) => {
        if (!cancelled) setAwards(awardsResponse.ok ? awardsResponse.awards : []);
      })
      .catch(() => {});
    // The next game tile reads the same schedule the Schedule tab does; best-effort (the tile falls back to the bye week).
    api
      .getPlayerSchedule(player.player_id, leagueId)
      .then((data) => {
        if (!cancelled) setSchedule({ id: player.player_id, data });
      })
      .catch(() => {
        if (!cancelled) setSchedule({ id: player.player_id, data: null });
      });
    api
      .getPlayerQuickView(player.player_id, leagueId)
      .then((quickView) => {
        if (cancelled) return;
        setDetail(quickView);
        setLoadError(false);
      })
      .catch(() => {
        if (cancelled) return;
        setLoadError(true);
      })
      .finally(() => {
        if (!cancelled) setLoadedFor(player.player_id);
      });

    return () => {
      cancelled = true;
    };
  }, [player.player_id, leagueId, attempt]);

  const loading = loadedFor !== player.player_id;
  const stats = detail?.stats ?? null;
  const bio = detail?.bio ?? null;
  const model = detail?.model ?? null;
  const injury = waiverInjuryDisplay(player.injury_status);
  const overallRating = player.overall_rating ?? stats?.overall_rating ?? null;
  const name = player.name || `Player ${player.player_id}`;

  const identity = detail?.identity ?? null;
  const position = player.position || identity?.position || null;
  const headline = headlineRows(stats, model?.usage_profile, detail?.league_ppg);
  const ppgRow = headline.find((row) => row.key === "ppg");
  const usageRow = headline.find((row) => row.key !== "ppg");
  const season = stats?.seasons[0] ?? null;
  const weeks = schedule?.id === player.player_id ? (schedule.data?.weeks ?? null) : null;
  // The strip under the hero: value, workload, peak (this view has no trade price; the public page does). The season row follows.
  const usageTrend = model?.usage_trend ?? null;
  const strip: PlayerTile[] = [
    valueTile(player.score ?? identity?.value_score ?? null),
    workloadTile(usageTrend ? (usageTrend.direction === "up" ? "Rising" : "Easing") : player.opportunity_label),
    peakRatingTile(trendHistory?.points ?? []),
  ].filter((tile): tile is PlayerTile => tile !== null);
  const tiles: PlayerTile[] = [
    ppgTile({ label: ppgRow?.label, value: ppgRow?.value, percentile: ppgRow?.percentile, position: stats?.position ?? position, season: season?.season ?? null }),
    usageTile(usageRow ? { label: usageRow.label, value: usageRow.value, percentile: usageRow.percentile, position: stats?.position ?? position } : null),
    last4Tile(model?.usage_trend ?? null),
    nextGameTile(weeks, identity?.bye_week ?? null) ?? byeTile(identity?.bye_week ?? null),
  ].filter((tile): tile is PlayerTile => tile !== null);
  const rookie = rookieBadge(bio);
  const primeLabel = primeWindowLabel(stats?.prime_window as { start_age?: unknown; end_age?: unknown; status?: unknown } | null | undefined);
  const mismatch = tierOpportunityMismatchCaption(player.tier, player.opportunity_label);
  const sections = playerSections({
    tier: player.tier,
    opportunityLabel: player.opportunity_label,
    decisionFit: model?.decision_fit_narrative,
    availabilityLabel: injury.label || null,
    age: player.age ?? identity?.age ?? null,
    primeLabel,
    contract: bio?.contract_status || null,
    score: player.score ?? identity?.value_score ?? null,
  });

  return (
    <main className="page-shell pp-wide">
      <div className="pp-layout">
        <div className="pp-main">
          <PlayerHeroPanel
            playerId={player.player_id}
            name={name}
            nameId="profile-name"
            headingLevel={1}
            kicker={leagueName}
            position={position}
            team={player.team || identity?.team || (loading ? "—" : "FA")}
            age={player.age ?? identity?.age ?? null}
            tier={player.tier}
            sub={heroSubline({ tierLabel: tierTextLabel(player.tier), overallRank: player.overall_rank })}
            rating={overallRating}
            positionRank={player.position_rank}
            wrapRing={(ring) => (
              <TapForWhy metric="ovr" variant="tile" spoken={`Player score ${overallRating}`}>
                {ring}
              </TapForWhy>
            )}
          >
            <div className="pqv-signal-row" data-testid="player-signals">
              {rookie ? (
                <span data-testid="pqv-rookie-badge" title={rookie.detail ?? undefined}>
                  <PlayerBadge kind="rookie" detail={rookie.detail} />
                </span>
              ) : null}
              {identity?.on_bye_this_week && !identity?.availability?.unavailable ? <ToneBadge label="On bye this week" color="var(--color-warning)" /> : null}
              {player.opportunity_label ? <ToneBadge label={player.opportunity_label} color={OPPORTUNITY_TONE_COLOR[opportunityLabelTone(player.opportunity_label)]} size="xs" /> : null}
              {injury.label ? <span className={`pqv-chip pqv-chip--${injury.tone}`}>Health: {injury.label}</span> : null}
            </div>
          </PlayerHeroPanel>
          {/* What to do, one tidy row right under the hero: the first action, Compare, Share, and the rest behind More. */}
          <div className="pp-order-1 flex flex-col gap-2" data-testid="player-action-block">
            <PlayerLeagueActions
              leagueId={leagueId}
              leagueName={leagueName}
              playerId={player.player_id}
              sourceSurface="player_profile"
              showUntouchable
              rowTrailing={
                <>
                  <ButtonLink
                    variant="secondary"
                    aria-label="Compare this player"
                    href={`/player-compare/${encodeURIComponent(leagueId)}?a=${encodeURIComponent(player.player_id)}&name=${encodeURIComponent(leagueName)}`}
                  >
                    Compare
                  </ButtonLink>
                  <SharePlayerButton player={player} leagueId={leagueId} lens={lens} />
                </>
              }
            />
          </div>
          <PlayerTrendLive playerId={player.player_id} name={name} currentRating={overallRating} onHistory={setTrendHistory} />
        </div>

        <div className="pp-rail">
          {/* ONE compact strip: value, workload, peak, this season's PPG and usage, last four weeks, next game. */}
          <PlayerStatTiles
            tiles={[...strip, ...tiles]}
            compact
            label="Player summary"
            wrapTile={(key, node) =>
              key === "value" ? (
                <TapForWhy metric="value" variant="tile" spoken="Value">
                  {node}
                </TapForWhy>
              ) : (
                node
              )
            }
          />
        </div>

        <div className="pp-rows pp-order-4">
          <div className="pqv-body">
            {loading ? (
              <SkeletonText label="player profile" lines={5} />
            ) : loadError ? (
              <div className="flex flex-col items-start gap-2">
                <p className="pqv-status-text" role="alert">
                  Couldn&apos;t load this player&apos;s profile right now.
                </p>
                <Button size="sm" variant="secondary" onClick={() => { setLoadError(false); setLoadedFor(null); setAttempt((n) => n + 1); }}>
                  Try again
                </Button>
              </div>
            ) : (
              <>
                <PlayerSectionRows
                  idPrefix="profile"
                  sections={sections}
                  bodies={{
                    scouting: (
                      <div className="flex flex-col gap-3">
                        {model?.decision_fit_narrative ? <DecisionFitCard narrative={model.decision_fit_narrative} /> : null}
                        {model?.depth_chart_note ? <p className="pqv-tier-mismatch-note">{model.depth_chart_note}</p> : null}
                        {mismatch ? <p className="pqv-tier-mismatch-note">{mismatch}</p> : null}
                        {!model?.decision_fit_narrative && !model?.depth_chart_note && !mismatch ? (
                          <p className="pqv-status-text">No scouting read for this player yet.</p>
                        ) : null}
                      </div>
                    ),
                    news: <PlayerNewsTab playerId={player.player_id} availability={identity?.availability ?? null} />,
                    contract: (
                      <ul className="flex flex-col gap-1 text-body-sm" style={{ color: "var(--color-text-secondary)" }}>
                        {(player.age ?? identity?.age) != null ? <li>Age {player.age ?? identity?.age}</li> : null}
                        {primeLabel ? <li>{primeLabel}</li> : null}
                        {bio?.years_in_league ? <li>Experience: {bio.years_in_league}</li> : null}
                        {bio?.draft_capital ? <li>Draft capital: {bio.draft_capital}</li> : null}
                        {bio?.contract_status ? <li>Contract: {bio.contract_status}</li> : null}
                        {(player.age ?? identity?.age) == null && !primeLabel && !bio?.years_in_league && !bio?.contract_status ? <li>No contract or age details for this player yet.</li> : null}
                      </ul>
                    ),
                    trade: model ? <SubRatingRow model={model} /> : <p className="pqv-status-text">No model breakdown available for this player yet.</p>,
                  }}
                />

                <PillRow
                  options={PROFILE_TABS.map((option) => ({ label: option.label, value: option.value, glyph: option.glyph }))}
                  active={tab}
                  onSelect={(value) => setTab(value as ProfileTab)}
                  variant="scroll"
                />

                <div className="flex flex-col gap-4">
                  {tab === "stats" ? (
                    <ExplorerLeagueProvider leagueId={leagueId}>
                      <StatsTab stats={stats} playerId={player.player_id} usageProfile={model?.usage_profile} />
                    </ExplorerLeagueProvider>
                  ) : null}
                  {tab === "trends" ? <PlayerTrendsPanel playerId={player.player_id} name={name} gradientId="profile-weekly-fill" /> : null}
                  {tab === "schedule" ? <PlayerScheduleTab playerId={player.player_id} leagueId={leagueId} /> : null}
                  {tab === "career" ? <PlayerCareerTab playerId={player.player_id} /> : null}
                  {tab === "news" ? <PlayerNewsTab playerId={player.player_id} availability={identity?.availability ?? null} /> : null}
                  {tab === "model" ? (
                    model ? <SubRatingRow model={model} /> : <p className="pqv-status-text">No model breakdown available for this player yet.</p>
                  ) : null}
                </div>

                {awards.length > 0 ? <AwardsStrip awards={awards} /> : null}
                {bio ? <BioGrid bio={bio} /> : null}
              </>
            )}
          </div>
        </div>
      </div>
      <ValuesCredit freshness={["values", "injuries"]} />
    </main>
  );
}
