"use client";

import { Delta } from "@/components/ui/Delta";
import { AdpCredit, AdpInline } from "@/components/AdpInline";
import { deltaText } from "@/lib/adpPresentation";
import { EmptyState } from "@/components/EmptyState";
import { PlayerIdentity } from "@/components/PlayerRow";
import { ValueStat } from "@/components/ValueStat";
import { CompactModule } from "@/components/ui/CompactModule";
import { AdpDetailLine, AdpFaceSignals } from "@/components/ui/AdpSignals";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { Collapse } from "@/components/ui/Presence";
import { adpSignals, mySlotLabel, teamValueLine } from "@/lib/dataSurface";
import { abbreviatePlayerName } from "@/lib/formatPlayerName";
import { useMemo, useState } from "react";
import { PillRow } from "@/components/PillRow";
import {
  AUTO_DRAFT_COPY,
  AUTO_DRAFT_DEFAULT_MODE,
  AUTO_DRAFT_MODES,
  livePreviewPick,
  type AutoDraftMode,
} from "@/lib/autoDraft";

import type {
  AdpSource,
  LiveDraftDiscoveryResponse,
  LiveDraftPickRow,
  LiveDraftRankingRow,
  LiveDraftRecommendation,
  LiveDraftStateResponse,
  LiveDraftTeamRow,
} from "@/lib/api";
import { OvrGauge } from "@/components/OvrGauge";
import { PlayerIdentityTrigger } from "@/components/PlayerIdentityTrigger";
import { tierTextLabel } from "@/lib/playerTier";
import { PickPlate } from "@/components/PickRow";
import { PremiumUpsellCard } from "@/components/PremiumUpsellCard";
import { LiveDraftTradeEvaluator } from "@/components/LiveDraftTradeEvaluator";
import {
  filterLiveDraftRankings,
  formatLiveDraftScore,
  liveDraftRankFilterOptions,
  movementGlyph,
  type LiveDraftRankFilter,
} from "@/lib/liveDraftPresentation";
import { ValuesCredit } from "@/components/ValuesCredit";
import { PageTitle } from "@/components/PageTitle";
import { CompactPlayerCard } from "@/components/ui/CompactPlayerCard";
import { SkeletonList } from "@/components/Skeleton";
import { Icon } from "@/components/ui/Icon";

/**
 * Live Draft (Revision 21) — the last page on the original migration punch
 * list. Unlike every earlier revision, there's no mobile reference screen:
 * this is a genuine feature-parity gap (tonight's nav audit flagged Live
 * Draft as "exists only on web, no mobile screen at all"), so this ports
 * modules/live_draft_ui.py's render_live_draft_page directly — the
 * read-only Sleeper draft-room assistant: on-the-clock status, Best
 * Available/Best Fit/Safe/Upside/Position Need recommendations, the full
 * available-player board reranked live, a live roster-strength team board,
 * and recent pick history. Polls GET .../live-draft/{draftId} every 12s
 * (see app/live-draft/[leagueId]/page.tsx) instead of Streamlit's
 * st.fragment(run_every=...) full-page rerun — a cleaner fit for a
 * single-page app than the thing it's replacing.
 *
 * The hypothetical mid-draft Trade Evaluator (modules/
 * live_draft_trade_evaluator.py's pick/player multiselect form) now ports
 * here too, as its own LiveDraftTradeEvaluator component below. The
 * per-player score-breakdown lookup (modules/live_draft_ui.py's "Score
 * breakdown" expander) is ported too, as a tap-to-reveal on each
 * RankingRowView's score — coridian_: "another redirect to the classic
 * website to view the full live draft" was this page's last deep link out
 * to the classic Streamlit page; there's no remaining reason to leave it.
 */

/**
 * AUTO DRAFT in a Sleeper draft room: read-only. We cannot submit a pick to Sleeper, so this only SHOWS who auto draft
 * would take (never "picked"), in the chosen mode. The pick itself is made in Sleeper.
 */
function AutoDraftPreview({ state }: { state: LiveDraftStateResponse }) {
  const [mode, setMode] = useState<AutoDraftMode>(AUTO_DRAFT_DEFAULT_MODE);
  const pick = livePreviewPick(state.recommendations, state.rankings, mode);
  return (
    <CompactModule
      id="live-draft.auto"
      title={AUTO_DRAFT_COPY.title}
      persist={false}
      parts={[
        { key: "t", text: pick ? `Would take ${abbreviatePlayerName(pick.name)}` : "Nothing to show yet", strong: true },
        { key: "m", text: AUTO_DRAFT_MODES.find((m) => m.value === mode)?.label ?? "", tone: "muted" },
      ]}
    >
      <div className="flex flex-col gap-2" data-testid="live-auto-draft">
        <PillRow ariaLabel="Auto draft mode" options={AUTO_DRAFT_MODES.map((m) => ({ label: m.label, value: m.value }))} active={mode} onSelect={(value) => setMode(value as AutoDraftMode)} />
        {pick ? (
          <CompactPlayerCard
            player={{ id: pick.player_id, name: pick.name || `Player ${pick.player_id}`, position: pick.position, team: pick.team }}
            detail={[pick.position, pick.team].filter(Boolean).join(" · ")}
            testId="live-draft-auto-player"
          />
        ) : null}
        <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          {AUTO_DRAFT_COPY.sleeper} {pick ? AUTO_DRAFT_COPY.sleeperNote : ""}
        </p>
      </div>
    </CompactModule>
  );
}

function RecommendationCard({ rec, primary }: { rec: LiveDraftRecommendation; primary: boolean }) {
  return (
    <div
      className="flex flex-col gap-2 p-3"
      style={{
        background: primary ? "var(--color-surface-secondary)" : "var(--color-surface-primary)",
        border: `var(--border-width-default) solid ${primary ? "var(--color-accent)" : "var(--color-border)"}`,
      }}
    >
      <div className="flex items-center justify-between gap-3">
        <PlayerIdentityTrigger identity={{ ...rec, sourceLabel: "Live Draft" }} className="flex items-center gap-3 min-w-0">
          <div className="min-w-0 flex-1">
            <CompactPlayerCard
              player={{ id: rec.player_id, name: rec.name || `Player ${rec.player_id}`, position: rec.position, team: rec.team, tier: rec.tier }}
              detail={`${rec.team || "—"} · ${tierTextLabel(rec.tier) ?? (rec.tier || "Board Value")}`}
              testId="live-draft-rec-player"
            />
          </div>
        </PlayerIdentityTrigger>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-sm font-extrabold" style={{ color: "var(--color-accent)" }}>
            {formatLiveDraftScore(rec.league_adjusted_draft_score)}
          </span>
          <OvrGauge rating={rec.overall_rating} size="sm" />
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <span
          className="px-1.5 py-0.5 text-xs font-bold"
          style={{ background: "var(--color-information-soft)", color: "var(--color-text-secondary)" }}
        >
          {rec.recommendation_role}
        </span>
        {!primary ? (
          <span
            className="px-1.5 py-0.5 text-xs font-bold"
            style={{ background: "var(--color-surface-muted)", color: "var(--color-text-secondary)" }}
          >
            {rec.confidence} confidence
          </span>
        ) : null}
        {rec.position_need_impact ? (
          <span
            className="px-1.5 py-0.5 text-xs font-bold"
            style={{ background: "var(--color-success-soft)", color: "var(--color-success)" }}
          >
            {rec.position_need_impact}
          </span>
        ) : null}
        {primary ? <AdpFaceSignals signals={adpSignals(rec)} /> : null}
      </div>
      {primary ? (
        <div className="flex flex-col gap-1 text-xs" style={{ color: "var(--color-text-secondary)" }}>
          <p>{rec.recommendation_reason}</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1" style={{ color: "var(--color-text-muted)" }}>
            <span>Roster impact: {rec.immediate_roster_impact}</span>
            <span>
              Value vs ADP: {rec.adp_delta != null ? `${rec.adp_delta > 0 ? "+" : ""}${rec.adp_delta}` : "unavailable"}
              {rec.adp != null ? (
                <>
                  {" ("}
                  <AdpInline adp={{ adp: rec.adp, adp_label: rec.adp_label, adp_est_sf: rec.adp_est_sf, adp_est_sf_label: rec.adp_est_sf_label }} />
                  {")"}
                </>
              ) : null}
            </span>
            {rec.adp_read ? <span>{rec.adp_read}</span> : null}
            <AdpDetailLine signals={adpSignals(rec)} />
            <span>Confidence: {rec.confidence}</span>
          </div>
          {rec.context_notes && rec.context_notes.length > 0 ? (
            <ul className="list-disc pl-4" data-testid="rec-context-notes">
              {rec.context_notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

// Label/column order mirrors modules/live_draft_ui.py's own "Score
// breakdown" expander exactly (Base/Format/Scarcity/Fit/Age-Strategy/
// Availability), so this reads as the same feature, not a new one.
const SCORE_BREAKDOWN_FIELDS: { key: keyof LiveDraftRankingRow; label: string }[] = [
  { key: "base_value", label: "Base" },
  { key: "format_adjustment", label: "Format" },
  { key: "scarcity_score", label: "Scarcity" },
  { key: "roster_fit_score", label: "Fit" },
  { key: "age_strategy_adjustment", label: "Age/Strategy" },
  { key: "availability_adjustment", label: "Availability" },
];

function RankingRowView({ row, leagueId, leagueName }: { row: LiveDraftRankingRow; leagueId: string; leagueName: string }) {
  const movement = movementGlyph(row.movement);
  const [showBreakdown, setShowBreakdown] = useState(false);
  const signals = adpSignals(row);
  return (
    <div className="py-2" style={{ borderBottom: "var(--border-width-default) solid var(--color-border)" }}>
      <div className="flex items-center justify-between gap-x-3 gap-y-1 max-sm:flex-wrap">
        <PlayerIdentity
          identity={{ ...row, leagueId, leagueName, sourceLabel: "Live Draft" }}
          playerId={row.player_id}
          name={row.name || `Player ${row.player_id}`}
          position={row.position}
          tier={row.tier}
          leading={
            <span className="text-xs font-bold w-8 shrink-0" style={{ color: "var(--color-text-muted)" }}>
              #{row.overall_rank ?? "—"}
            </span>
          }
        >
          {row.team || "—"}
          {row.position && row.position_rank ? ` · ${row.position}${row.position_rank}` : ""}
          {row.recommendation_label ? ` · ${row.recommendation_label}` : ""}
          {row.adp != null ? (
            <>
              {" · "}
              <AdpInline adp={{ adp: row.adp, adp_label: row.adp_label, adp_est_sf: row.adp_est_sf, adp_est_sf_label: row.adp_est_sf_label }} />
              {row.adp_delta != null ? ` (${deltaText(row.adp_delta)})` : ""}
            </>
          ) : null}
        </PlayerIdentity>
        <div className="flex items-center gap-2 shrink-0 max-sm:w-full max-sm:justify-end">
          <span className="text-xs font-bold w-10 text-right" style={{ color: "var(--color-text-muted)" }}>
            {Math.abs(row.movement ?? 0) >= 2 ? <Delta value={row.movement} testId="draft-movement" /> : movement}
          </span>
          {/* coridian_: "another redirect to the classic website to view
              the full live draft" — this tap-to-reveal breakdown is what
              that link used to send people to a separate page for. */}
          <ValueStat value="">
            <button
              type="button"
              onClick={() => setShowBreakdown((value) => !value)}
              aria-expanded={showBreakdown}
              aria-label="Score breakdown"
              className="text-sm font-extrabold underline decoration-dotted"
              style={{ color: "var(--color-accent)" }}
            >
              {formatLiveDraftScore(row.league_adjusted_draft_score)}
            </button>
          </ValueStat>
          <OvrGauge rating={row.overall_rating} size="sm" />
          <a
            href={`/player-compare/${encodeURIComponent(leagueId)}?a=${encodeURIComponent(row.player_id)}&name=${encodeURIComponent(leagueName)}`}
            className="px-2 py-1 text-xs font-bold max-sm:hidden"
            style={{ color: "var(--color-text-secondary)", border: "var(--border-width-default) solid var(--color-border)" }}
          >
            Compare
          </a>
        </div>
      </div>
      {signals && (signals.verdict || signals.riser !== null) ? (
        <div className="mt-1 pl-11">
          <AdpFaceSignals signals={signals} />
        </div>
      ) : null}
      <Collapse open={showBreakdown}>
        <div className="mt-2 flex flex-col gap-1.5 pl-11">
          <AdpDetailLine signals={signals} />
          <a
            href={`/player-compare/${encodeURIComponent(leagueId)}?a=${encodeURIComponent(row.player_id)}&name=${encodeURIComponent(leagueName)}`}
            className="self-start px-2 py-1 text-xs font-bold sm:hidden"
            style={{ color: "var(--color-text-secondary)", border: "var(--border-width-default) solid var(--color-border)" }}
          >
            Compare
          </a>
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2 pl-11 text-xs" style={{ color: "var(--color-text-secondary)" }}>
          {SCORE_BREAKDOWN_FIELDS.map(({ key, label }) => (
            <span key={key}>
              {label} {formatLiveDraftScore(row[key] as number | null)}
            </span>
          ))}
        </div>
      </Collapse>
    </div>
  );
}

function TeamRankingRowView({ row }: { row: LiveDraftTeamRow }) {
  const movement = movementGlyph(row.movement);
  const [open, setOpen] = useState(false);
  const valueLine = teamValueLine(row);
  const hasTop = Boolean(row.top_player_id && row.top_player && row.top_player !== "No players yet");
  const expandable = hasTop || valueLine !== null;
  const face = (
    <div className="flex items-center justify-between gap-3 py-2 w-full">
      <div className="flex items-center gap-3 min-w-0">
        <span className="text-xs font-bold w-8 shrink-0" style={{ color: "var(--color-text-muted)" }}>
          #{row.team_rank}
        </span>
        <div className="flex flex-col min-w-0">
          <span className="text-sm font-bold break-words" style={{ color: row.is_mine ? "var(--color-accent)" : "var(--color-text-primary)" }}>
            {row.team_name}
            {row.is_mine ? " (You)" : ""}
          </span>
          <span className="text-xs break-words" style={{ color: "var(--color-text-muted)" }}>
            {row.trend_label ? `${row.trend_label} · ` : ""}
            {row.positions || "No players yet"}
          </span>
        </div>
      </div>
      <div className="flex items-center gap-3 shrink-0 text-right">
        <span className="text-xs font-bold w-10" style={{ color: "var(--color-text-muted)" }}>
          {Math.abs(row.movement ?? 0) >= 2 ? <Delta value={row.movement} testId="draft-movement" /> : movement}
        </span>
        <div className="flex flex-col">
          <span className="text-sm font-extrabold" style={{ color: "var(--color-accent)" }}>
            {Math.round(row.live_team_score)}
          </span>
          <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
            {row.pick_count} picks
          </span>
        </div>
        {expandable ? (
          <span aria-hidden="true" className="text-caption" style={{ color: "var(--color-text-muted)" }}>
            <Icon name={open ? "chevron-up" : "chevron-down"} size="sm" />
          </span>
        ) : null}
      </div>
    </div>
  );
  return (
    <div style={{ borderBottom: "var(--border-width-default) solid var(--color-border)" }} data-testid="team-ranking-row">
      {expandable ? (
        <button type="button" aria-expanded={open} aria-label={`${row.team_name}: ${open ? "hide" : "show"} roster value`} onClick={() => setOpen((v) => !v)} className="block w-full text-left" style={{ background: "none", border: "none", padding: 0, color: "inherit", cursor: "pointer" }}>
          {face}
        </button>
      ) : (
        face
      )}
      <Collapse open={open}>
        <div className="flex items-center gap-2 pb-2 pl-11 text-xs" style={{ color: "var(--color-text-secondary)" }} data-testid="team-row-detail">
          {hasTop ? <PlayerAvatarSlot player={{ id: row.top_player_id, name: row.top_player }} tier="dense" nonInteractive="the team row opens the roster value" /> : null}
          {hasTop ? <span className="font-bold" data-testid="team-top-player">{row.top_player}</span> : null}
          {valueLine ? <span data-testid="team-value-line">{valueLine}</span> : null}
        </div>
      </Collapse>
    </div>
  );
}

function PickRowView({ row }: { row: LiveDraftPickRow }) {
  return (
    <div
      className="flex items-center justify-between gap-3 py-1.5"
      style={{
        borderBottom: "var(--border-width-default) solid var(--color-border)",
        background: row.is_mine ? "var(--color-accent-soft)" : "transparent",
      }}
    >
      <PlayerIdentityTrigger
        identity={{ player_id: row.player_id, name: row.player_name, position: row.position, team: row.team, sourceLabel: "Live Draft" }}
        className="flex items-center gap-2 min-w-0"
      >
        <PickPlate round={row.round} pickNo={row.pick_no} />
        <div className="min-w-0 flex-1">
          <CompactPlayerCard
            player={{ id: row.player_id, name: row.player_name, position: row.position, team: row.team }}
            detail={row.team}
            testId="live-draft-pick-player"
          />
        </div>
      </PlayerIdentityTrigger>
      <span className="text-xs shrink-0" style={{ color: "var(--color-text-muted)" }}>
        {row.fantasy_team}
      </span>
    </div>
  );
}

function RankingsBoard({
  rows,
  leagueId,
  leagueName,
  adpSource,
  estNote,
}: {
  rows: LiveDraftRankingRow[];
  leagueId: string;
  leagueName: string;
  adpSource?: AdpSource | null;
  estNote?: string | null;
}) {
  const [filter, setFilter] = useState<LiveDraftRankFilter>("Overall");
  const options = useMemo(() => liveDraftRankFilterOptions(rows), [rows]);
  const filtered = useMemo(() => filterLiveDraftRankings(rows, filter), [rows, filter]);
  const visible = filtered.slice(0, 60);

  return (
    <CompactModule
      id="live-draft.rankings"
      title="Available Player Rankings"
      persist={false}
      parts={[
        { key: "n", text: `${rows.length} available`, strong: true },
        rows[0] ? { key: "top", text: `Top: ${abbreviatePlayerName(rows[0].name)}${rows[0].position ? ` (${rows[0].position})` : ""}` } : null,
        { key: "f", text: `${filter} view`, tone: "muted" },
      ]}
    >
      <div className="flex items-center justify-end gap-3">
        {/* view-select-ok: Overall + 5+ position filters; pre-existing, candidate for chips */}
        <select aria-label="Position filter"
          value={options.includes(filter) ? filter : "Overall"}
          onChange={(event) => setFilter(event.target.value as LiveDraftRankFilter)}
          className="filter-select px-3 py-2 text-sm"
        >
          {options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </div>
      <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
        Every undrafted player, reranked for this league and your roster. Tap Compare for the full breakdown.
      </p>
      {visible.length === 0 ? (
        <EmptyState title="No available players are loaded yet." />
      ) : (
        <div className="flex flex-col">
          {visible.map((row) => (
            <RankingRowView key={row.player_id} row={row} leagueId={leagueId} leagueName={leagueName} />
          ))}
        </div>
      )}
      {adpSource ? <AdpCredit asOf={adpSource.as_of} /> : null}
      {estNote ? (
        <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          Est. SF is modeled, not real ADP. {estNote}
        </p>
      ) : null}
      {filtered.length > visible.length ? (
        <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          Showing the top {visible.length} of {filtered.length} ranked players.
        </p>
      ) : null}
    </CompactModule>
  );
}

export function LiveDraftContent({
  leagueId,
  leagueName,
  discovery,
  selectedDraftId,
  onSelectDraft,
  state,
  stateError,
  onRefresh,
  lens = "Dynasty",
  embedded = false,
}: {
  leagueId: string;
  leagueName: string;
  discovery: LiveDraftDiscoveryResponse;
  selectedDraftId: string;
  onSelectDraft: (draftId: string) => void;
  state: LiveDraftStateResponse | null;
  stateError: string | null;
  onRefresh: () => void;
  lens?: string;
  /** Hosted inside the Draft page's "Live room" tab: no page shell or title of its own. */
  embedded?: boolean;
}) {
  const liveOrPaused = discovery.drafts.filter((draft) => draft.status === "drafting" || draft.status === "paused");
  const hasCompleted = discovery.drafts.some((draft) => draft.status === "complete");

  // coridian_, 2026-10-18: "Live draft needs to be locked." A real
  // top-level return, not nested inside this component's own <main> below
  // — PremiumUpsellCard renders its own full <main>, and nesting one
  // inside another is invalid HTML (and would double up the page padding/
  // width constraints). Takes priority over the "no live draft found"
  // messaging further down — a Free caller sees the upgrade prompt
  // regardless of whether a draft actually exists right now.
  if (!discovery.is_premium) {
    return (
      <PremiumUpsellCard
        kicker="Live Draft"
        leagueName={leagueName}
        upsell={discovery.upsell}
        fallbackTitle="Draft with real-time recommendations"
        fallbackBody="Live Draft is a Pro feature. Best Available/Best Fit picks, a live roster-strength board, and positional-run alerts while your draft is actually happening. Upgrade to Pro to unlock it."
      />
    );
  }

  const Shell: "main" | "div" = embedded ? "div" : "main";
  return (
    <Shell className={embedded ? "flex flex-col gap-3" : "page-shell"}>
      {embedded ? null : (
        <header className="flex flex-col gap-1">
          <PageTitle page="Live Draft" leagueName={leagueName} />
        </header>
      )}

      {/* coridian_, 2026-10-19: "at least put a coming soon tag on the live
          draft section for now" — this page is real and functional, but
          completely untested end-to-end against a live draft (see
          docs/roadmap.md's open-initiatives entry). Not gated/disabled,
          just honestly labeled while that testing pass is still pending. */}
      <div
        className="glass-input flex items-center gap-2 px-3 py-2 text-xs"
        style={{ borderLeft: "var(--border-width-semantic) solid var(--color-warning)", color: "var(--color-text-secondary)" }}
      >
        <span className="font-bold uppercase" style={{ color: "var(--color-warning)", letterSpacing: "var(--letter-spacing-badge)" }}>
          Coming soon
        </span>
        <span>This page is still being tested end-to-end against a real live draft. Treat recommendations as a preview.</span>
      </div>

      {liveOrPaused.length === 0 ? (
        <EmptyState
          title="No live draft right now"
          subtitle={
            discovery.drafts.length === 0
              ? "No Sleeper drafts were found for this league yet."
              : hasCompleted
                ? "The latest Sleeper draft has ended. Live Draft activates again when a draft is in progress or paused."
                : "No live Sleeper draft is active. This workspace appears only while a draft is in progress or paused."
          }
        />
      ) : (
        <>
          {liveOrPaused.length > 1 ? (
            // view-select-ok: picker over a variable list of live drafts (computed, can exceed 4)
            <select aria-label="Draft"
              value={selectedDraftId}
              onChange={(event) => onSelectDraft(event.target.value)}
              className="filter-select px-3 py-2 text-sm self-start"
            >
              {liveOrPaused.map((draft) => (
                <option key={draft.draft_id} value={draft.draft_id}>
                  {draft.name || `Draft ${draft.draft_id}`} · {draft.season} · {draft.status}
                </option>
              ))}
            </select>
          ) : null}

          {stateError ? (
            <p role="alert" style={{ color: "var(--color-danger)" }}>
              {stateError}
            </p>
          ) : null}

          {!state ? (
            <SkeletonList label="the live draft board" count={6} />
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {[
                  state.status,
                  `${state.picks_made} picks logged`,
                  `${state.rounds} rounds`,
                  `${state.teams} teams`,
                  state.league_settings.scoring_format,
                  state.league_settings.qb_format,
                  state.league_settings.league_format,
                  state.score_label,
                  mySlotLabel(state.my_slot),
                ].filter((chip): chip is string => Boolean(chip)).map((chip, index) => (
                  <span
                    key={index}
                    className="px-2 py-1 text-xs font-bold uppercase"
                    style={{
                      background: "var(--color-surface-muted)",
                      color: "var(--color-text-secondary)",
                      letterSpacing: "0.03em",
                    }}
                  >
                    {chip}
                  </span>
                ))}
              </div>

              {state.pick_data_stale ? (
                <p className="text-xs" style={{ color: "var(--color-warning)" }}>
                  Sleeper pick data is temporarily unavailable. Showing the last valid read-only board.
                </p>
              ) : null}
              {state.status === "complete" ? (
                <p className="text-sm font-bold" style={{ color: "var(--color-success)" }}>
                  Draft complete. Live polling is paused.
                </p>
              ) : null}

              <CompactModule
                id="live-draft.clock"
                title="On the clock"
                persist={false}
                defaultOpen
                tone={state.is_my_pick ? "action" : "accent"}
                parts={[
                  { key: "pick", text: `Pick ${state.current_pick} · Round ${state.current_round}`, strong: true },
                  { key: "mgr", text: state.current_team_name || state.current_manager_name },
                  { key: "away", text: state.is_my_pick ? "You are on the clock" : state.picks_until_mine !== null ? `${state.picks_until_mine} picks away` : "Slot unavailable", tone: state.is_my_pick ? "action" : "muted" },
                ]}
              >
                <div className="flex flex-col gap-2">
                <span className="text-xs font-bold uppercase" style={{ color: "var(--color-text-muted)" }}>
                  On The Clock
                </span>
                <span style={{ font: "var(--type-app-section-title)" }}>
                  Pick {state.current_pick} · Round {state.current_round}
                </span>
                <span className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
                  {state.current_manager_name} · {state.current_team_name}
                </span>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs" style={{ color: "var(--color-text-muted)" }}>
                  <span>{state.is_my_pick ? "On the clock" : state.picks_until_mine !== null ? `${state.picks_until_mine} picks away` : "Slot unavailable"}</span>
                  <span>
                    Your next picks: {state.my_upcoming_picks.length > 0 ? state.my_upcoming_picks.map((p) => `#${p}`).join(", ") : "Unavailable"}
                  </span>
                  <span>Recent run: {state.positional_run}</span>
                </div>
                </div>
              </CompactModule>

              {state.status !== "complete" ? <AutoDraftPreview state={state} /> : null}

              {state.draft_context ? (
                <CompactModule
                  id="live-draft.context"
                  title="Your draft context"
                  persist={false}
                  parts={state.draft_context.parts.map((text, i) => ({ key: `c${i}`, text, strong: i === 0 }))}
                >
                  <ul className="list-disc pl-4 text-xs" style={{ color: "var(--color-text-secondary)" }}>
                    {state.draft_context.lines.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </CompactModule>
              ) : null}

              <CompactModule
                id="live-draft.recs"
                title="Who should I draft next?"
                persist={false}
                defaultOpen
                parts={
                  state.recommendations.length > 0
                    ? [
                        { key: "top", text: `Draft ${abbreviatePlayerName(state.recommendations[0].name)}`, strong: true },
                        { key: "pos", text: [state.recommendations[0].position, state.recommendations[0].team].filter(Boolean).join(" · ") },
                        state.recommendations.length > 1 ? { key: "alt", text: `${state.recommendations.length - 1} also consider`, tone: "muted" } : null,
                      ]
                    : [{ key: "none", text: "No recommendations are available yet.", tone: "muted" }]
                }
              >
                {state.recommendations.length === 0 ? (
                  <EmptyState title="No recommendations are available yet." />
                ) : (
                  <div className="flex flex-col gap-3">
                    <RecommendationCard rec={state.recommendations[0]} primary />
                    {state.recommendations.length > 1 ? (
                      <div className="flex flex-col gap-2">
                        <span className="text-xs font-bold uppercase" style={{ color: "var(--color-text-muted)" }}>
                          Also consider
                        </span>
                        <div className="grid sm:grid-cols-2 gap-2">
                          {state.recommendations.slice(1).map((rec) => (
                            <RecommendationCard key={rec.player_id} rec={rec} primary={false} />
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                )}
              </CompactModule>

              <RankingsBoard rows={state.rankings} leagueId={leagueId} leagueName={leagueName} adpSource={state.adp_source} estNote={state.adp_est_sf_note} />

              <CompactModule
                id="live-draft.teams"
                title="Live Team Rankings"
                persist={false}
                parts={
                  state.team_rankings.length > 0
                    ? [
                        { key: "n", text: `${state.team_rankings.length} teams`, strong: true },
                        { key: "lead", text: `Leader: ${state.team_rankings[0].team_name}` },
                        state.team_rankings.find((row) => row.is_mine) ? { key: "you", text: `You #${state.team_rankings.find((row) => row.is_mine)!.team_rank}`, tone: "accent" } : { key: "how", text: "reranked on every pick", tone: "muted" },
                      ]
                    : [{ key: "none", text: "Team rankings will appear when draft rosters are available.", tone: "muted" }]
                }
              >
                <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                  Every fantasy roster reranked as Sleeper reports each pick: 60% starter strength, 30% total roster
                  value, 7% usable depth, 3% lineup coverage.
                </p>
                {state.team_rankings.length === 0 ? (
                  <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>
                    Team rankings will appear when draft rosters are available.
                  </p>
                ) : (
                  <div className="flex flex-col">
                    {state.team_rankings.map((row) => (
                      <TeamRankingRowView key={row.roster_id} row={row} />
                    ))}
                  </div>
                )}
              </CompactModule>

              <CompactModule
                id="live-draft.board"
                title="Draft Board"
                persist={false}
                parts={
                  state.pick_rows.length > 0
                    ? [
                        { key: "n", text: `${state.pick_rows.length} picks logged`, strong: true },
                        { key: "last", text: `Latest: ${state.pick_rows[state.pick_rows.length - 1].round_pick} ${abbreviatePlayerName(state.pick_rows[state.pick_rows.length - 1].player_name)}` },
                        state.pick_rows.some((row) => row.is_mine) ? { key: "mine", text: `${state.pick_rows.filter((row) => row.is_mine).length} yours`, tone: "accent" } : null,
                      ]
                    : [{ key: "none", text: "No picks have been logged yet.", tone: "muted" }]
                }
              >
                <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                  Latest pick and your picks are highlighted.
                </p>
                {state.pick_rows.length === 0 ? (
                  <EmptyState title="No picks have been logged yet." subtitle="This board will fill as Sleeper reports selections." />
                ) : (
                  <div className="flex flex-col">
                    {[...state.pick_rows].reverse().map((row) => (
                      <PickRowView key={row.pick_no} row={row} />
                    ))}
                  </div>
                )}
              </CompactModule>

              {state.status === "drafting" || state.status === "paused" ? (
                <LiveDraftTradeEvaluator
                  leagueId={leagueId}
                  draftId={selectedDraftId}
                  draftedRows={state.pick_rows}
                  lens={lens}
                />
              ) : null}

              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={onRefresh}
                  className="px-3 py-2 text-sm font-bold"
                  style={{ color: "var(--color-text-secondary)", border: "var(--border-width-default) solid var(--color-border)" }}
                >
                  Refresh Draft
                </button>
                <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                  Last updated: {state.last_updated} · Polls every 12s
                </span>
              </div>
            </>
          )}
        </>
      )}
      <ValuesCredit />
    </Shell>
  );
}
