"use client";

import { useEffect, useMemo, useState } from "react";

import { ButtonLink } from "@/components/Button";
import { ConfidenceMeter } from "@/components/ConfidenceMeter";
import { EmptyState } from "@/components/EmptyState";
import { PlayerQuickView, StatGroup, type SimPqvSections } from "@/components/PlayerQuickView";
import { ProspectReportForm, type ReportDraft, type ReportFlash } from "@/components/ProspectReportForm";
import { SkeletonBlock } from "@/components/Skeleton";
import { ToneBadge } from "@/components/ToneBadge";
import { ValueRing } from "@/components/ValueRing";
import { overallRatingTint } from "@/lib/playerPresentation";
import { WeeklyPointsPanel } from "@/components/WeeklyPointsChartLazy";
import { usePlayerQuickView } from "@/context/PlayerQuickViewContext";
import { api, type CollegeProspect } from "@/lib/api";
import { aggregateText, scoutingConfidenceLabel } from "@/lib/collegeScoutingPresentation";
import { PROSPECT_SHEET_PAUSED } from "@/lib/collegeScoutingCopy";
import {
  ADP_EMPTY_REASON,
  CROWD_EMPTY_REASON,
  NO_STATS_REASON,
  PPA_MEANS,
  PROJECTED_EMPTY_REASON,
  PROSPECT_SOURCE_NAME,
  PROSPECT_SOURCE_URL,
  adpHeroTile,
  advancedTiles,
  classShort,
  classYearLabel,
  gameStatLine,
  handOffPlayerId,
  heightLabel,
  hometownLine,
  lastSeasonHeroTile,
  prospectWeeklySeries,
  recruitingTiles,
  roundHeroTile,
  seasonTables,
  whyScoreNote,
  whyScoreRows,
  type ProspectProfileResponse,
  type ProspectProjectedRating,
} from "@/lib/prospectProfile";
import { confidenceColor } from "@/lib/waiversPresentation";

interface LoadState {
  profile: ProspectProfileResponse | null;
  failed: boolean;
  done: boolean;
}

/**
 * The college prospect detail sheet. It IS the shared player quick view (same sheet chrome, hero header, swipeable tabs and
 * weekly chart as an NFL player or a Fantasy Sim player), fed a prospect's own sections through `customSections`:
 * Overview (crowd grade, round, ADP, your report, watchlist), Stats (CFBD season lines + advanced + weekly chart) and
 * Profile (recruiting + hometown). Basics are free; advanced metrics are Pro (the server withholds them and sets advanced_locked).
 * Once he is drafted the normal NFL player card takes over (`sleeper_player_id`). Mobile twin: components/ProspectSheet.tsx.
 */
export function ProspectSheet({
  prospect,
  draft,
  flash,
  busy,
  canScout,
  scoutPaused = false,
  onDraftChange,
  onSubmit,
  onRemove,
  onToggleWatchlist,
  onClose,
}: {
  prospect: CollegeProspect;
  draft: ReportDraft;
  flash: ReportFlash | null;
  busy: boolean;
  /** Grading and following are Pro; a free viewer sees a Pro note in their place. */
  canScout: boolean;
  /** Pro, but the person's own followed list and grades could not be read: grading and following wait until a re-read works. */
  scoutPaused?: boolean;
  onDraftChange: (next: ReportDraft) => void;
  onSubmit: () => void;
  onRemove: () => Promise<boolean>;
  onToggleWatchlist: () => void;
  onClose: () => void;
}) {
  const { openPlayer } = usePlayerQuickView();
  const [state, setState] = useState<LoadState>({ profile: null, failed: false, done: false });

  useEffect(() => {
    let cancelled = false;
    api.getProspectProfile(prospect.id)
      .then((profile) => {
        if (!cancelled) setState({ profile: profile.ok ? profile : null, failed: !profile.ok && profile.reason !== "not_found", done: true });
      })
      .catch(() => {
        if (!cancelled) setState({ profile: null, failed: true, done: true });
      });
    return () => {
      cancelled = true;
    };
  }, [prospect.id]);

  // Drafted and mapped: the normal NFL player card takes over.
  const handOffId = handOffPlayerId(prospect) ?? (state.profile?.prospect?.drafted ? handOffPlayerId(state.profile.prospect) : null);
  useEffect(() => {
    if (!handOffId) return;
    openPlayer({ player_id: handOffId, name: prospect.name, position: prospect.position, team: state.profile?.prospect?.nfl_team ?? undefined, sourceLabel: "Drafted prospect" });
    onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handOffId]);

  const { profile } = state;
  const sections: SimPqvSections = useMemo(() => {
    const rating: ProspectProjectedRating | null = profile?.projected_rating ?? prospect.projected_rating ?? null;
    const classYear = profile?.bio?.class_year ?? prospect.class_year ?? null;
    const lastSeason = prospect.last_season ?? (profile?.seasons?.[0] ? { ...profile.seasons[0] } : null);
    const lastTile = lastSeasonHeroTile(prospect.position, lastSeason) ?? { label: "Last season", value: "N/A", note: "No stats yet" };
    const metaBits = [classYearLabel(classYear), heightLabel(profile?.bio?.height_in ?? prospect.height_in), (profile?.bio?.weight_lb ?? prospect.weight_lb) ? `${profile?.bio?.weight_lb ?? prospect.weight_lb} lb` : null].filter((b): b is string => Boolean(b));
    return {
      overview: (
        <ProspectOverview
          prospect={prospect}
          rating={rating}
          adpNote={state.done ? (profile?.adp?.source?.source ?? null) : null}
          adp={state.done ? profile?.adp ?? null : null}
          canScout={canScout}
          scoutPaused={scoutPaused}
          draft={draft}
          flash={flash}
          busy={busy}
          onDraftChange={onDraftChange}
          onSubmit={onSubmit}
          onRemove={onRemove}
          onToggleWatchlist={onToggleWatchlist}
        />
      ),
      heroGrade: (
        <div className="pqv-grade-ring" data-testid="prospect-projected-tile" title={rating ? "Projected score" : PROJECTED_EMPTY_REASON}>
          <ValueRing percent={rating ? Math.max(0, Math.min(99, Math.round(rating.value))) : null} tint={rating ? overallRatingTint(rating.value) : undefined} display={rating ? String(rating.value) : "—"} ariaLabel={rating ? `Projected score ${rating.value}` : "Projected score, none yet"} size="md" />
          <span className="sr-only">{rating ? "Projected score, projected" : `Projected score N/A. ${PROJECTED_EMPTY_REASON}`}</span>
        </div>
      ),
      heroTiles: [lastTile, { label: "Class", value: classShort(classYear) ?? "N/A", note: prospect.draft_year ? `Eligible ${prospect.draft_year}` : "" }],
      headerMeta: { line: metaBits.join(" · ") || `${prospect.draft_year ?? ""} class`, logo: profile?.bio?.school_logo_url ?? prospect.school_logo_url ?? null },
      stats: <ProspectStats prospect={prospect} state={state} />,
      profile: <ProspectProfile prospect={prospect} state={state} />,
    };
    // The form props change on every keystroke; the sheet re-renders with them.
  }, [prospect, profile, state, canScout, scoutPaused, draft, flash, busy, onDraftChange, onSubmit, onRemove, onToggleWatchlist]);

  if (handOffId) return null;
  return (
    <PlayerQuickView
      identity={{ player_id: `prospect-${prospect.id}`, name: prospect.name, position: prospect.position, team: prospect.school, sourceLabel: "College prospect" }}
      onClose={onClose}
      remote={false}
      customSections={sections}
    />
  );
}

function WhyThisScore({ rating }: { rating: ProspectProjectedRating }) {
  const rows = whyScoreRows(rating);
  if (rows.length === 0) return null;
  return (
    <section className="pqv-stat-season" data-testid="prospect-why-score">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3>Why this score</h3>
        <ToneBadge label={`${rating.confidence} confidence`} color="var(--color-information)" size="xs" />
      </div>
      <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }}>{whyScoreNote(rating)}</p>
      <ul className="m-0 flex list-none flex-col gap-3 p-0 pt-1">
        {rows.map((row) => (
          <li key={row.key} className="flex flex-col gap-1" data-testid={`why-${row.key}`}>
            <span className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-bold" style={{ color: "var(--color-text-primary)" }}>
                {row.label} <span className="text-xs font-normal" style={{ color: "var(--color-text-muted)" }}>weight {row.weight}%</span>
              </span>
              <span className="text-base font-extrabold tabular-nums" style={{ color: row.value == null ? "var(--color-text-muted)" : "var(--color-accent)" }}>{row.value ?? "N/A"}</span>
            </span>
            <span className="block h-1.5 w-full overflow-hidden rounded-full" style={{ background: "var(--color-border)" }} aria-hidden="true">
              <span className="block h-full rounded-full" style={{ width: `${row.value ?? 0}%`, background: "var(--color-accent)" }} />
            </span>
            <span className="text-xs" style={{ color: "var(--color-text-secondary)" }}>{row.value == null ? "No data for him yet, so this input is left out." : row.line}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ProspectOverview({
  prospect,
  rating,
  adp,
  adpNote,
  canScout,
  scoutPaused,
  draft,
  flash,
  busy,
  onDraftChange,
  onSubmit,
  onRemove,
  onToggleWatchlist,
}: {
  prospect: CollegeProspect;
  rating: ProspectProjectedRating | null;
  adp: ProspectProfileResponse["adp"] | null;
  adpNote: string | null;
  canScout: boolean;
  scoutPaused: boolean;
  draft: ReportDraft;
  flash: ReportFlash | null;
  busy: boolean;
  onDraftChange: (next: ReportDraft) => void;
  onSubmit: () => void;
  onRemove: () => Promise<boolean>;
  onToggleWatchlist: () => void;
}) {
  const aggregate = prospect.aggregate;
  const hasReport = prospect.my_report != null;
  const crowdGrade = aggregate.avg_grade != null && aggregate.scout_count > 0;
  const round = roundHeroTile(aggregate.avg_round_projection, aggregate.scout_count);
  const adpTile = adpHeroTile(adp);
  const tiles = [
    { label: "Crowd grade", value: crowdGrade ? aggregate.avg_grade!.toFixed(1) : "N/A", note: crowdGrade ? `${aggregate.scout_count} ${aggregate.scout_count === 1 ? "scout" : "scouts"}` : CROWD_EMPTY_REASON, percentile: null },
    { label: "Avg round", value: round.value === "—" ? "N/A" : round.value, note: round.value === "—" ? CROWD_EMPTY_REASON : round.note, percentile: null },
    { label: "Rookie ADP", value: adp ? adpTile.value : "N/A", note: adp ? adpTile.note : ADP_EMPTY_REASON, percentile: null },
  ];
  return (
    <div className="flex flex-col gap-3 pt-2" data-testid="prospect-overview">
      {rating ? (
        <WhyThisScore rating={rating} />
      ) : (
        <section className="pqv-stat-season" data-testid="prospect-no-rating">
          <h3>Why this score</h3>
          <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>No projected score yet. It needs a season of college stats; we will add it as soon as his are in.</p>
        </section>
      )}
      <section className="pqv-stat-season">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3>Crowd scouting</h3>
          {aggregate.scout_count > 0 ? (
            <ConfidenceMeter label="Signal" value={scoutingConfidenceLabel(aggregate.scout_count)} color={confidenceColor(scoutingConfidenceLabel(aggregate.scout_count))} />
          ) : null}
        </div>
        <div className="grid grid-cols-3 gap-2" data-testid="prospect-crowd-tiles">
          {tiles.map((tile) => (
            <div key={tile.label} className="pqv-stat-tile">
              <span className={`pqv-stat-tile-value${tile.value === "N/A" ? " pqv-stat-tile-value--empty" : ""}`}>{tile.value}</span>
              <span className="pqv-stat-tile-caption">{tile.label}</span>
              <span className="pqv-stat-tile-note">{tile.note}</span>
            </div>
          ))}
        </div>
        <p className="m-0 text-sm font-bold" style={{ color: "var(--color-text-secondary)" }}>
          {aggregateText(aggregate)}
        </p>
        {prospect.my_report?.grade != null ? (
          <p className="m-0 text-xs font-bold" style={{ color: "var(--color-accent)" }}>
            Your grade: {prospect.my_report.grade}/5
          </p>
        ) : null}
        {adpNote ? (
          <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }} data-testid="prospect-adp-source">
            Rookie ADP from {adpNote}.
          </p>
        ) : null}
        {canScout && !scoutPaused ? (
          <div className="pt-1">
            <button
              type="button"
              onClick={onToggleWatchlist}
              className="px-2 py-1 text-xs font-bold"
              style={{ color: "var(--color-text-secondary)", border: "var(--border-width-default) solid var(--color-border)" }}
            >
              {prospect.on_watchlist ? "Unfollow" : "Follow"}
            </button>
          </div>
        ) : null}
      </section>
      {canScout && scoutPaused ? (
        <section className="pqv-stat-season" data-testid="prospect-scout-paused">
          <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>{PROSPECT_SHEET_PAUSED}</p>
        </section>
      ) : canScout ? (
        <section className="pqv-stat-season">
          <h3>{hasReport ? "Your report" : `Scout ${prospect.name}`}</h3>
          <ProspectReportForm hasReport={hasReport} draft={draft} flash={flash} busy={busy} onDraftChange={onDraftChange} onSubmit={onSubmit} onRemove={onRemove} />
        </section>
      ) : (
        <section className="pqv-stat-season" data-testid="prospect-scout-lock">
          <div className="flex flex-wrap items-center gap-2">
            <ToneBadge label="Pro" color="var(--color-premium)" />
            <span className="min-w-0 flex-1 text-sm" style={{ color: "var(--color-text-secondary)" }}>
              Grading prospects and following them is part of Pro.
            </span>
            <ButtonLink href="/premium" variant="primary" size="sm">
              See Pro
            </ButtonLink>
          </div>
        </section>
      )}
    </div>
  );
}

function SourceLine({ profile }: { profile: ProspectProfileResponse | null }) {
  const source = profile?.source;
  return (
    <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }} data-testid="prospect-source">
      Source:{" "}
      <a href={source?.url ?? PROSPECT_SOURCE_URL} target="_blank" rel="noopener noreferrer" style={{ color: "var(--color-accent)" }}>
        {source?.name ?? PROSPECT_SOURCE_NAME}
      </a>
      {source?.as_of ? ` · updated ${source.as_of}` : ""}
    </p>
  );
}

function ProspectStats({ prospect, state }: { prospect: CollegeProspect; state: LoadState }) {
  const { profile } = state;
  const seasons = profile?.seasons ?? [];
  if (!state.done) return <SkeletonBlock height="10rem" />;
  if (state.failed) return <EmptyState title="Stats didn't load" subtitle="Close the sheet and open him again." />;
  const series = prospectWeeklySeries(profile?.weekly ?? null);
  if (seasons.length === 0 && !series) {
    return (
      <div className="flex flex-col gap-2">
        <EmptyState title="No college stats yet" subtitle={NO_STATS_REASON} />
        <SourceLine profile={profile} />
      </div>
    );
  }
  const advanced = advancedTiles(profile?.advanced, prospect.position);
  const games = (profile?.weekly?.games ?? []).filter((g) => g.fantasy_points != null).slice(-5).reverse();
  const tables = seasonTables(seasons, prospect.position);
  const newest = seasons[0];
  return (
    <div className="flex flex-col gap-3 pt-2" data-testid="prospect-stats">
      {tables.length > 0 ? (
        <section className="pqv-stat-season" data-testid="prospect-season-stats">
          <h3>Season by season</h3>
          {tables.map((table) => (
            <div key={table.title} className="flex flex-col gap-1">
              <h4 className="m-0 text-sm font-bold" style={{ color: "var(--color-text-secondary)" }}>{table.title}</h4>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm tabular-nums" data-testid={`season-table-${table.title.toLowerCase()}`}>
                  <thead>
                    <tr>
                      {table.columns.map((col, i) => (
                        <th key={col} scope="col" className="px-1 py-1 text-xs font-bold" style={{ textAlign: i === 0 ? "left" : "right", color: "var(--color-text-muted)", borderBottom: "var(--border-width-default) solid var(--color-border)" }}>{col}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {table.rows.map((row) => (
                      <tr key={row.season}>
                        <th scope="row" className="px-1 py-1.5 text-left font-bold" style={{ color: "var(--color-text-primary)" }}>{row.season}</th>
                        {row.cells.map((c, i) => (
                          <td key={i} className="px-1 py-1.5 text-right" style={{ color: c === "N/A" ? "var(--color-text-muted)" : "var(--color-text-primary)" }}>{c}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
          {newest?.fantasy_points != null ? (
            <p className="m-0 pt-1 text-xs" style={{ color: "var(--color-text-muted)" }}>
              College fantasy points, {newest.season} (derived): <strong>{newest.fantasy_points.toFixed(1)}</strong>
            </p>
          ) : null}
        </section>
      ) : null}

      {advanced.length > 0 ? (
        <section className="pqv-stat-season" data-testid="prospect-advanced">
          <h3>How efficient is he</h3>
          <StatGroup title="Advanced" items={advanced} hideTitle />
          <p className="m-0 rounded-xl p-3 text-sm" style={{ background: "color-mix(in srgb, var(--color-information) 12%, transparent)", color: "var(--color-text-secondary)" }} data-testid="prospect-what-this-means">
            <strong>What this means:</strong> {PPA_MEANS}
          </p>
        </section>
      ) : profile?.advanced_locked ? (
        <section className="pqv-stat-season" data-testid="prospect-advanced-lock">
          <div className="flex flex-wrap items-center gap-2">
            <ToneBadge label="Pro" color="var(--color-premium)" />
            <span className="min-w-0 flex-1 text-sm" style={{ color: "var(--color-text-secondary)" }}>
              Advanced metrics: PPA and usage
            </span>
            <ButtonLink href="/premium" variant="primary" size="sm">
              See Pro
            </ButtonLink>
          </div>
        </section>
      ) : null}

      {series ? (
        <section className="pqv-stat-season" data-testid="prospect-weekly">
          <h3>Points by week · {series.season}</h3>
          <WeeklyPointsPanel name={prospect.name} weeks={series.weeks} season={series.season} pointsLabel="college pts" />
          <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }}>
            Derived from {PROSPECT_SOURCE_NAME} stat lines (PPR, no fumbles).
          </p>
          {games.length > 0 ? (
            <ul className="m-0 flex list-none flex-col gap-1 p-0 pt-1" data-testid="prospect-game-log">
              {games.map((g) => (
                <li key={g.week} className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
                  <span className="font-bold" style={{ color: "var(--color-text-primary)" }}>
                    Wk {g.week}{g.opponent ? ` vs ${g.opponent}` : ""}
                  </span>{" "}
                  · {gameStatLine(g, prospect.position)}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
      <SourceLine profile={profile} />
    </div>
  );
}

function ProspectProfile({ prospect, state }: { prospect: CollegeProspect; state: LoadState }) {
  if (!state.done) return <SkeletonBlock height="6rem" />;
  const { profile } = state;
  const recruiting = recruitingTiles(profile?.recruiting);
  const hometown = hometownLine(profile?.recruiting, profile?.bio?.hometown);
  const classYear = classYearLabel(profile?.bio?.class_year);
  const bits = [classYear, prospect.school, hometown ? `From ${hometown}` : null].filter((b): b is string => Boolean(b));
  if (recruiting.length === 0 && bits.length <= 1) {
    return (
      <div className="flex flex-col gap-2">
        <EmptyState title="No profile yet" subtitle="Recruiting and hometown fill in weekly." />
        <SourceLine profile={profile} />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3 pt-2" data-testid="prospect-profile">
      <section className="pqv-stat-season">
        <h3>Recruiting</h3>
        {recruiting.length > 0 ? <StatGroup title="Recruiting" items={recruiting} hideTitle /> : <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>No recruiting rank on file.</p>}
        {bits.length > 0 ? (
          <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>
            {bits.join(" · ")}
          </p>
        ) : null}
      </section>
      <SourceLine profile={profile} />
    </div>
  );
}
