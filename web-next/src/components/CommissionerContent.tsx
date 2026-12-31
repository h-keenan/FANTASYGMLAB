"use client";

import { DeskColumns } from "@/components/ui/DeskColumns";
import { toUserErrorMessage } from "@/lib/errorMessages";
import { TeamNameLink } from "@/components/TeamNameLink";
import { PageTitle } from "@/components/PageTitle";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { useRefreshableLoad } from "@/lib/useRefreshableLoad";
import { ModuleErrorBoundary } from "@/components/ModuleErrorBoundary";
import { LoadingScreen } from "@/components/LoadingScreen";
import { PillRow } from "@/components/PillRow";
import { topicVar } from "@/lib/destinationAccent";
import { IconRow, type IconRowIcon } from "@/components/IconRow";
import { PremiumUpsellCard } from "@/components/PremiumUpsellCard";
import { SectionHeading } from "@/components/SectionHeading";
import { SnapshotTile } from "@/components/SnapshotTile";
import { ToneBadge } from "@/components/ToneBadge";
import { TeamAvatar } from "@/components/TeamAvatar";
import { InfoMark } from "@/components/ui/InfoMark";
import { Collapse } from "@/components/ui/Presence";
import { ExpandRow, ExpandRowGroup } from "@/components/ui/ExpandRow";
import { LineupCheck } from "@/components/LineupCheck";
import { VetoCalculator } from "@/components/VetoCalculator";
import { api } from "@/lib/api";
import {
  BAND_LABEL,
  bandTone,
  CONFIDENCE_LABEL,
  DRAFT_ORDER_OPTIONS,
  DRAFT_ORDER_SAVE_FAILED,
  INTERPRETATION_LABEL,
  integrityReasonMessage,
  calendarLines,
  calendarNow,
  integritySummaryLine,
  INTEGRITY_CAVEAT,
  weeksFlaggedLine,
  restSummary,
  splitTeams,
  type CommissionerIntegrityResponse,
  type IntegrityCalendar,
  type DraftOrderRule,
  type IntegrityBand,
  type IntegrityCollusionPair,
  type IntegrityInactiveManager,
  type IntegrityTeam,
} from "@/lib/commissionerIntegrity";

/**
 * Commissioner: league integrity for any Pro user who can open the league
 * (no commissioner check; access and the Pro gate are enforced server-side).
 * Every number comes from modules/league_integrity.py; nothing is computed here. Signals are prompts
 * to look, never verdicts, so each card lists the innocent explanations next
 * to the evidence. Mirrors mobile's CommissionerScreen.
 */

const TONE_COLOR: Record<ReturnType<typeof bandTone>, string> = {
  success: "var(--color-success)",
  warning: "var(--color-warning)",
  danger: "var(--color-danger)",
  muted: "var(--color-text-muted)",
};

function bandColor(band: IntegrityBand): string {
  return TONE_COLOR[bandTone(band)];
}

function EfficiencyBars({ team }: { team: IntegrityTeam }) {
  if (!team.series.length) return null;
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-bold " style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>
        Lineup efficiency by week
      </span>
      <div
        aria-label="Lineup efficiency by week"
        className="flex items-end gap-1 px-2 pt-2"
        style={{ height: 68, background: "var(--color-surface-muted)", borderRadius: "var(--radius-md, 6px)" }}
      >
        {team.series.map((point) => {
          const pct = Math.max(0.05, Math.min(1, point.efficiency ?? 0));
          return (
            <div key={point.week} className="flex flex-col items-center gap-0.5 flex-1" title={`Week ${point.week}: ${Math.round(pct * 100)}% of best possible`}>
              <div
                style={{
                  width: "100%",
                  height: `${Math.round(pct * 40)}px`,
                  background: point.flagged ? "var(--color-warning)" : "var(--color-success)",
                  opacity: point.flagged ? 1 : 0.55,
                  borderRadius: 2,
                }}
              />
              <span className="text-caption" style={{ color: "var(--color-text-muted)" }}>
                {point.week}
              </span>
            </div>
          );
        })}
      </div>
      <span className="flex items-center gap-3 text-caption" style={{ color: "var(--color-text-muted)" }}>
        <span className="flex items-center gap-1">
          <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 2, background: "var(--color-success)", opacity: 0.55 }} />
          Normal week
        </span>
        <span className="flex items-center gap-1">
          <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 2, background: "var(--color-warning)" }} />
          Flagged week
        </span>
      </span>
    </div>
  );
}

/** A titled group of icon rows (evidence / innocent explanations). */
function Bullets({ title, items, icon, color }: { title: string; items: string[]; icon: IconRowIcon; color: string }) {
  if (!items.length) return null;
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-bold " style={{ color, letterSpacing: "var(--letter-spacing-badge)" }}>
        {title}
      </span>
      <div className="flex flex-col gap-1.5">
        {items.map((text) => (
          <IconRow key={text} icon={icon} color={color}>
            {text}
          </IconRow>
        ))}
      </div>
    </div>
  );
}

const INNOCENT_COLOR = topicVar("commissioner");

/** The grouped surface every flagged-item list shares (one glass card, hairline dividers, one row per team or pair). */
function IntegrityRows({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <ExpandRowGroup accent="var(--color-warning)" testId={testId}>
      {children}
    </ExpandRowGroup>
  );
}

/** One team: avatar, name, "n of m weeks flagged", a band badge; tapping opens the evidence, the weekly bars and the innocent explanations. */
export function IntegrityTeamRow({ team, leagueId }: { team: IntegrityTeam; leagueId?: string }) {
  const expandable = team.band === "strong" || team.band === "worth_a_look";
  const interpretation = INTERPRETATION_LABEL[team.interpretation];
  const caption = [team.owner_name, weeksFlaggedLine(team)].filter(Boolean).join(" · ");
  return (
    <ExpandRow
      testId={`integrity-team-${team.roster_id}`}
      label={`${team.team_name}, ${BAND_LABEL[team.band]}`}
      // team-tap-exempt: the whole row is one expand toggle; the team sheet opens from the "Open team" link inside it
      leading={<TeamAvatar avatarUrl={team.avatar_url} name={team.team_name} size={32} />}
      title={team.team_name}
      caption={
        caption || (expandable && interpretation) ? (
          <>
            {caption}
            {expandable && interpretation ? <span className="block">{`${interpretation} · ${CONFIDENCE_LABEL[team.confidence]}`}</span> : null}
          </>
        ) : undefined
      }
      action={<ToneBadge label={BAND_LABEL[team.band]} color={bandColor(team.band)} />}
      defaultOpen={team.band === "strong"}
    >
      {expandable ? (
        <>
          <TeamNameLink leagueId={leagueId} rosterId={team.roster_id} name={team.team_name} ownerName={team.owner_name} avatarUrl={team.avatar_url} className="text-sm font-bold">
            Open team
          </TeamNameLink>
          <Bullets title="Evidence" items={team.evidence.map((e) => e.text)} icon="alert" color={bandColor(team.band)} />
          <EfficiencyBars team={team} />
          <Bullets title="Injured that week, not counted" items={(team.injury_notes ?? []).map((n) => n.text)} icon="info" color={INNOCENT_COLOR} />
          <Bullets title="Could be innocent" items={team.innocent_explanations} icon="info" color={INNOCENT_COLOR} />
        </>
      ) : null}
    </ExpandRow>
  );
}

/** Both teams of a repeated-trade pair, overlapped (a team missing from the list falls back to initials). */
function PairAvatars({ pair, teams }: { pair: IntegrityCollusionPair; teams: IntegrityTeam[] }) {
  const names = [pair.beneficiary_name, pair.giver_name];
  return (
    <span className="flex shrink-0 items-center">
      {pair.roster_ids.slice(0, 2).map((rid, i) => {
        const t = teams.find((x) => x.roster_id === rid);
        return (
          <span key={rid} style={{ marginLeft: i ? -10 : 0 }}>
            {/* team-tap-exempt: decorative mark inside the row's expand toggle */}
            <TeamAvatar avatarUrl={t?.avatar_url} name={t?.team_name ?? names[i]} size={28} />
          </span>
        );
      })}
    </span>
  );
}

function CollusionRow({ pair, teams }: { pair: IntegrityCollusionPair; teams: IntegrityTeam[] }) {
  return (
    <ExpandRow
      testId={`integrity-pair-${pair.roster_ids.join("-")}`}
      label={`${pair.headline}, repeated trades`}
      // team-tap-exempt: the whole row is one expand toggle; the pair's teams open from the Teams tab
      leading={<PairAvatars pair={pair} teams={teams} />}
      title={pair.headline}
      caption={`${pair.summary} · ${CONFIDENCE_LABEL[pair.confidence]}`}
      action={<ToneBadge label={BAND_LABEL[pair.band]} color={bandColor(pair.band)} />}
      defaultOpen
    >
      <Bullets title="Evidence" items={pair.evidence} icon="alert" color={bandColor(pair.band)} />
      <Bullets title="Could be innocent" items={pair.innocent_explanations} icon="info" color={INNOCENT_COLOR} />
    </ExpandRow>
  );
}

function InactiveRow({ manager, teams, leagueId }: { manager: IntegrityInactiveManager; teams: IntegrityTeam[]; leagueId?: string }) {
  const avatarUrl = manager.avatar_url ?? teams.find((t) => t.roster_id === manager.roster_id)?.avatar_url;
  return (
    <ExpandRow
      testId={`integrity-inactive-${manager.roster_id}`}
      label={`${manager.team_name}, possibly inactive`}
      // team-tap-exempt: the whole row is one expand toggle; the team sheet opens from the "Open team" link inside it
      leading={<TeamAvatar avatarUrl={avatarUrl} name={manager.team_name} size={32} />}
      title={manager.team_name}
      caption={manager.owner_name || undefined}
      action={<ToneBadge label="Possibly inactive" color="var(--color-warning)" />}
      defaultOpen
    >
      <TeamNameLink leagueId={leagueId} rosterId={manager.roster_id} name={manager.team_name} ownerName={manager.owner_name} avatarUrl={avatarUrl} className="text-sm font-bold">
        Open team
      </TeamNameLink>
      <Bullets title="Evidence" items={manager.evidence} icon="clock" color="var(--color-warning)" />
      <Bullets title="Could be innocent" items={manager.innocent_explanations} icon="info" color={INNOCENT_COLOR} />
    </ExpandRow>
  );
}

function CalendarCard({ calendar }: { calendar: IntegrityCalendar | null | undefined }) {
  if (!calendarLines(calendar).length || !calendar) return null;
  const d = calendar.trade_deadline_week;
  const deadlineNote =
    d == null
      ? "No deadline set"
      : calendar.deadline_phase === "passed"
        ? "Passed; reopens after the season"
        : calendar.deadline_phase === "final_week"
          ? "This week: last call"
          : calendar.weeks_to_deadline != null
            ? `${calendar.weeks_to_deadline} week${calendar.weeks_to_deadline === 1 ? "" : "s"} left`
            : undefined;
  const season = calendar.regular_season_weeks;
  const now = calendarNow(calendar);
  const progress =
    now?.regularSeason && calendar.current_week && season
      ? Math.max(0, Math.min(100, Math.round((calendar.current_week / season) * 100)))
      : null;
  return (
    <section className="flex flex-col gap-2" aria-label="League calendar" data-testid="integrity-calendar">
      <SectionHeading icon="schedule" topic="commissioner">League calendar</SectionHeading>
      <div className="grid grid-cols-3 gap-2">
        {now ? (
          <SnapshotTile compact topic="commissioner" glyph="age" label="Now" value={now.value} note={now.note ?? undefined} />
        ) : null}
        <SnapshotTile
          compact
          topic="commissioner"
          glyph="record"
          label="Trade deadline"
          value={d == null ? "None" : `Wk ${d}`}
          note={deadlineNote}
          tone={calendar.deadline_phase === "final_week" ? "risk" : "neutral"}
        />
        {calendar.playoff_week_start ? (
          <SnapshotTile compact topic="commissioner" glyph="power" label="Playoffs" value={`Wk ${calendar.playoff_week_start}`} note="Start" />
        ) : null}
      </div>
      {progress !== null ? (
        <div
          role="progressbar"
          aria-label="Regular season progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
          className="h-1.5 w-full"
          style={{ background: "var(--color-surface-muted)" }}
        >
          <div className="h-full" style={{ width: `${progress}%`, background: "var(--color-accent)" }} />
        </div>
      ) : null}
    </section>
  );
}

export function CommissionerView({
  data,
  draftOrder,
  onDraftOrder,
  leagueId,
  updating = false,
  saveFailed = false,
  after,
}: {
  /** More modules for the end of the right column (the lineup check and veto tools), after Possibly inactive and the team lineups. */
  after?: ReactNode;
  leagueId?: string;
  data: CommissionerIntegrityResponse;
  draftOrder: DraftOrderRule;
  onDraftOrder: (value: DraftOrderRule) => void;
  /** The data shown is the previous rule's read while the new one loads. */
  updating?: boolean;
  /** The last rule change did not save and the control went back. */
  saveFailed?: boolean;
}) {
  const { flagged, rest } = splitTeams(data.teams);
  const [showRest, setShowRest] = useState(false);
  return (
    <div className="flex flex-col" style={{ gap: "var(--page-gap)", opacity: updating ? 0.6 : 1 }} aria-busy={updating} data-testid="commissioner-view">
      <DeskColumns
        sideSize="half"
        main={
      <>
      <div className="flex items-center">
        <p className="text-sm" style={{ color: "var(--color-text-secondary)" }} data-testid="integrity-summary">
          {integritySummaryLine(data)}
        </p>
        <InfoMark label="what this can and can't tell you" lines={[INTEGRITY_CAVEAT, ...(data.limits ?? [])]} />
      </div>
      <CalendarCard calendar={data.calendar} />
      <div className="flex flex-col gap-1">
        <div className="flex items-center">
          <span className="text-xs font-bold " style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>
            How is your draft order set?
          </span>
          <InfoMark
            label="the draft order rule"
            lines={["Worst record means the worst team picks first; Lottery covers any other order. Sleeper does not publish this, so it changes how a flagged team is described, not the lineup math."]}
          />
        </div>
        <PillRow topic="commissioner"
          options={DRAFT_ORDER_OPTIONS.map((o) => ({ label: o.label, value: o.value }))}
          active={draftOrder}
          onSelect={(value) => onDraftOrder(value as DraftOrderRule)}
          variant="fill"
          ariaLabel="Draft order rule"
        />
        {saveFailed ? (
          <p role="alert" className="text-sm" style={{ color: "var(--color-text-secondary)" }} data-testid="draft-order-save-failed">
            {DRAFT_ORDER_SAVE_FAILED}
          </p>
        ) : null}
      </div>

      {flagged.length ? (
        <section className="flex flex-col gap-3">
          <SectionHeading icon="insights" topic="commissioner">Worth a look</SectionHeading>
          <IntegrityRows testId="integrity-flagged">
            {flagged.map((team) => (
              <IntegrityTeamRow key={team.roster_id} team={team} leagueId={leagueId} />
            ))}
          </IntegrityRows>
        </section>
      ) : null}

      {data.collusion.length ? (
        <section className="flex flex-col gap-3">
          <SectionHeading
            icon="trades"
            topic="commissioner"
            help={
              <InfoMark
                label="repeated trades"
                lines={["Same two managers, repeated trades: one-sided on value (picks priced like the Trade Analyzer), assets going back and forth, or several trades in one week. A prompt to look, not a verdict."]}
              />
            }
          >
            Repeated trades worth a look
          </SectionHeading>
          <IntegrityRows testId="integrity-collusion">
            {data.collusion.map((pair) => (
              <CollusionRow key={pair.roster_ids.join("-")} pair={pair} teams={data.teams} />
            ))}
          </IntegrityRows>
        </section>
      ) : null}

      </>
        }
        side={
      <>
      {data.inactive.length ? (
        <section className="flex flex-col gap-3">
          <SectionHeading icon="watching" topic="commissioner">Possibly inactive</SectionHeading>
          <IntegrityRows testId="integrity-inactive">
            {data.inactive.map((m) => (
              <InactiveRow key={m.roster_id} manager={m} teams={data.teams} leagueId={leagueId} />
            ))}
          </IntegrityRows>
        </section>
      ) : null}

      {rest.length ? (
        <section className="flex flex-col gap-3">
          <SectionHeading icon="roster" topic="commissioner">{flagged.length ? "Everyone else" : "Team lineups"}</SectionHeading>
          <div className="glass-surface p-4 flex items-center justify-between gap-3" data-testid="integrity-rest-summary">
            <IconRow icon="check" color="var(--color-success)" textClassName="text-sm font-bold">
              <span style={{ color: "var(--color-success)" }}>{restSummary(data.teams, flagged.length)}</span>
            </IconRow>
            <button
              type="button"
              className="text-xs font-bold shrink-0"
              style={{ color: "var(--color-accent)" }}
              aria-expanded={showRest}
              onClick={() => setShowRest((v) => !v)}
            >
              {showRest ? "Hide teams" : `Show ${rest.length} team${rest.length === 1 ? "" : "s"}`}
            </button>
          </div>
          <Collapse open={showRest}>
            <IntegrityRows testId="integrity-rest">
              {rest.map((team) => (
                <IntegrityTeamRow key={team.roster_id} team={team} leagueId={leagueId} />
              ))}
            </IntegrityRows>
          </Collapse>
        </section>
      ) : null}
      {after}
      </>
        }
      />
    </div>
  );
}

export function CommissionerContent({ leagueId, leagueName, lens }: { leagueId: string; leagueName: string; lens: string }) {
  // The saved rule (per user + league, server-side), stored with the league it belongs to: null until it loads for THIS league,
  // so the first integrity request already uses it and a league switch never reuses the last league's rule.
  const [saved, setSaved] = useState<{ leagueId: string; rule: DraftOrderRule } | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const draftOrder: DraftOrderRule | null = saved && saved.leagueId === leagueId ? saved.rule : null;
  useEffect(() => {
    let cancelled = false;
    api
      .getDraftOrderRule(leagueId)
      .then((res) => {
        if (!cancelled) setSaved({ leagueId, rule: res.draft_order ?? "unknown" });
      })
      .catch(() => {
        if (!cancelled) setSaved({ leagueId, rule: "unknown" });
      });
    return () => {
      cancelled = true;
    };
  }, [leagueId]);
  // Changing it saves server-side and re-reads the integrity data for the new rule while the page stays up.
  const latestSave = useRef(0);
  const setDraftOrder = (value: DraftOrderRule) => {
    const previous = saved;
    const mine = ++latestSave.current;
    setSaved({ leagueId, rule: value });
    setSaveFailed(false);
    // A failed save must not leave the screen showing a rule the server never stored, and it says so.
    api.setDraftOrderRule(leagueId, value).catch(() => {
      if (mine !== latestSave.current) return; // a newer choice took over: nothing on screen went back
      setSaved((current) => (current && current.leagueId === leagueId && current.rule === value ? previous : current));
      setSaveFailed(true);
    });
  };

  return (
    <main className="page-shell page-shell-desk">
      <header className="flex flex-col gap-1">
        <PageTitle page="Commissioner" leagueName={leagueName} />
      </header>
      {draftOrder === null ? (
        <LoadingScreen label="league lineups" layout="list" wide />
      ) : (
        <CommissionerBody
          leagueId={leagueId}
          leagueName={leagueName}
          lens={lens}
          draftOrder={draftOrder}
          onDraftOrder={setDraftOrder}
          saveFailed={saveFailed}
        />
      )}
    </main>
  );
}

/**
 * The integrity read for one league. A new rule is a new tick of the same read (lib/loadState.ts): the last good page stays up
 * (dimmed while it is the previous rule's answer), a failed re-read only adds the quiet strip, and the Lineup check and Veto
 * calculator below never unmount.
 */
function CommissionerBody({
  leagueId,
  leagueName,
  lens,
  draftOrder,
  onDraftOrder,
  saveFailed,
}: {
  leagueId: string;
  leagueName: string;
  lens: string;
  draftOrder: DraftOrderRule;
  onDraftOrder: (value: DraftOrderRule) => void;
  saveFailed: boolean;
}) {
  const load = useRefreshableLoad(
    async () => ({ rule: draftOrder, data: await api.getCommissionerIntegrity(leagueId, draftOrder) }),
    leagueId,
    draftOrder,
    (err) => toUserErrorMessage(err, "Could not load League integrity."),
  );
  if (load.state.status === "loading") return <LoadingScreen label="league lineups" layout="list" wide />;
  if (load.state.status === "error") return <ErrorState bare message={load.state.message} onRetry={load.retry} />;
  const { data, rule } = load.state.data;
  // True while `data` is the previous rule's read: it stays visible but dimmed, never passed off as the new rule's.
  const updating = rule !== draftOrder;
  const tools = data.is_premium !== false ? (
    <>
      <LineupCheck leagueId={leagueId} leagueName={leagueName} lens={lens} />
      <VetoCalculator leagueId={leagueId} lens={lens} />
    </>
  ) : null;
  const showsView = data.is_premium !== false && !data.reason;
  // The report view splits itself into two columns (its right column ends with the tools); every other state keeps the tools as the right column.
  const body = (
    <>
      {load.state.refreshFailed ? <RefreshFailedStrip onRetry={load.retry} /> : null}
      {data.is_premium === false ? (
        <PremiumUpsellCard
          kicker="League integrity"
          leagueName={leagueName}
          upsell={data.upsell ?? null}
          fallbackTitle="Spot tanking and lineup problems early"
          fallbackBody="League integrity is a Pro feature: lineup efficiency, tanking signals with the evidence behind them, repeated lopsided trades and inactive managers."
          bare
        />
      ) : data.reason ? (
        <>
          <EmptyState topic="commissioner" title="Nothing to show yet" subtitle={integrityReasonMessage(data.reason)} />
          <CalendarCard calendar={data.calendar} />
        </>
      ) : (
        <ModuleErrorBoundary name="commissioner_integrity" keep={tools}>
          <CommissionerView
            leagueId={leagueId}
            data={data}
            draftOrder={draftOrder}
            onDraftOrder={onDraftOrder}
            updating={updating}
            saveFailed={saveFailed}
            after={tools}
          />
        </ModuleErrorBoundary>
      )}
    </>
  );
  return showsView ? body : <DeskColumns sideSize="half" main={body} side={tools} />;
}
