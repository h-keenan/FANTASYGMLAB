"use client";

import { SimAchievementsModule } from "@/components/SimAchievements";
import type { SimAchievementsPayload } from "@/lib/simAchievements";

import { useEffect, useRef, useState } from "react";

import { AccentCard } from "@/components/AccentCard";
import { ListRow, Surface } from "@/components/ui/kit";
import { SimFace } from "@/components/SimHomeParts";
import { simRecapInjuryRowView, simRecapWaiverRowView } from "@/lib/simHomeView";
import { Confetti, CountUp } from "@/components/Motion";
import { BottomDock } from "@/components/ui/BottomDock";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { PositionBadge } from "@/components/PositionBadge";
import { SectionHeading } from "@/components/SectionHeading";
import { SimRecapSubNote } from "@/components/SimAutosubParts";
import { recapAutosubCount } from "@/lib/simAutosub";
import { PillRow } from "@/components/PillRow";
import { SimPlayerChip, SimPlayerLine, SimStat, SimToneBadge, simToneColor, useSimWide, type SimCtx } from "@/components/SimGameParts";
import { SimDynastyResult } from "@/components/SimGameDynasty";
import { SimStandingsList } from "@/components/SimGameLeague";
import { SkeletonCard } from "@/components/Skeleton";
import { SeasonReviewSections, ReviewDeltaText, ReviewGlyphChip } from "@/components/SeasonReviewSections";
import { ReviewGlyphIcon } from "@/components/SimReviewGlyph";
import { SeasonWrappedLauncher } from "@/components/SeasonWrapped";
import { SimDailyFinal } from "@/components/SimDaily";
import { SimReviewShareButton } from "@/components/SimReviewShareButton";
import { api } from "@/lib/api";
import { GRADING_LINE, gradingRetryPause } from "@/lib/gradingRetry";
import { buildReviewShareModel, buildSimReviewSections } from "@/lib/simReview";
import { SIM_REVIEW_COLLAPSED_ON_PHONE, SIM_REVIEW_VIEWS, simReviewViewFor, type SimReviewView } from "@/lib/simLayout";
import {
  simFmtPts,
  normalizeSimResult,
  simGameReasonMessage,
  simSlotRepeatsPosition,
  simGradeTone,
  simIsDynastyResult,
  simPlayoffOutcomeTone,
  simPlayoffResultLabel,
  simPlayoffRoundLabel,
  simResultLabel,
  simResultTone,
  simSlotLabels,
  simTeamNameMap,
  type SimGameResult,
  type SimWeekRecap,
} from "@/lib/simGame";
import { ordinal } from "@/lib/simLeagues";
import { realSeasonNote } from "@/lib/simReal";
import { SIM_LOAD_ERROR } from "@/lib/simErrorCopy";

const ROW_RULE = { borderBottom: "var(--border-width-default) solid var(--color-border)" } as const;

/** One week's recap: the score lands first, then your starters, the league and what changed. */
export function SimWeekRecapView({
  recap,
  index,
  total,
  ctx,
  onNext,
  onClose,
}: {
  recap: SimWeekRecap;
  index: number;
  total: number;
  ctx: SimCtx;
  onNext: () => void;
  onClose: () => void;
}) {
  // Your team plus every team the recap's standings name, so a champion that is not you is named.
  const names = simTeamNameMap([...(ctx.game.you ? [{ team_id: ctx.game.you.team_id, name: ctx.game.you.name }] : []), ...(recap.standings ?? []).map((row) => ({ team_id: row.team_id, name: row.name }))]);
  const game = recap.your_game;
  const youId = ctx.game.you?.team_id;
  const title = recap.kind === "playoff" ? `${simPlayoffRoundLabel(recap.week, ctx.game.settings)} recap` : `Week ${recap.week} recap`;
  const slotLabels = game ? simSlotLabels(game.starters.map((s) => ({ slot: s.slot }))) : [];
  const last = index + 1 >= total;
  const tone = simResultTone(game?.result);
  const mine = (recap.waivers ?? []).filter((w) => w.team_id === youId);
  return (
    <div className="flex flex-col gap-3 md:pb-2" data-testid="week-recap">
      <AccentCard accent={simToneColor(tone)} as="section" glow={game?.result === "win"}>
        <p className="text-xs  font-extrabold" style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>
          {title}
          {total > 1 ? ` · ${index + 1} of ${total}` : ""}
        </p>
        {game ? (
          <div className="flex flex-col gap-2 enter-pop" key={recap.week}>
            <div className="flex items-center justify-between gap-3">
              <SimToneBadge label={simResultLabel(game.result)} tone={tone} size="sm" />
              <span className="text-xs break-words min-w-0 text-right" style={{ color: "var(--color-text-muted)" }}>vs {game.opponent_name}</span>
            </div>
            <div className="flex items-baseline justify-center gap-3" aria-label={`You ${simFmtPts(game.your_pts)}, ${game.opponent_name} ${simFmtPts(game.opp_pts)}`}>
              <span className="text-4xl font-extrabold" style={{ color: simToneColor(tone) }}><CountUp value={game.your_pts} /></span>
              <span className="text-sm" style={{ color: "var(--color-text-muted)" }}>to</span>
              <span className="text-3xl font-bold" style={{ color: "var(--color-text-secondary)" }}>{simFmtPts(game.opp_pts)}</span>
            </div>
            {game.optimal_pts != null ? (
              <p className="text-xs text-center" style={{ color: "var(--color-text-muted)" }}>
                Your best possible lineup scored {simFmtPts(game.optimal_pts)}
                {game.efficiency != null ? ` (${Math.round(game.efficiency * 100)}% efficiency)` : ""}.
              </p>
            ) : null}
          </div>
        ) : (
          <p className="text-base font-bold">You had a bye this week.</p>
        )}
        <Confetti wonTitle={recap.season_complete && recap.champion != null && recap.champion === youId} />
        {recap.season_complete ? (
          <p className="flex items-center gap-2 text-sm font-bold" role="status" style={{ color: "var(--color-success)" }}>
            <ReviewGlyphChip glyph="trophy" tone="success" size={24} />
            The season is over{recap.champion ? ` and ${names[recap.champion] ?? "the champion"} won it all` : ""}.
          </p>
        ) : null}
      </AccentCard>

      <div className="flex flex-col gap-3 xl:grid xl:grid-cols-2 xl:items-start xl:gap-6">
      {game ? (
        <section className="flex flex-col gap-1" aria-label="Your starters">
          <SectionHeading><span className="inline-flex items-center gap-2"><ReviewGlyphChip glyph="lineup" tone="accent" size={24} />Your starters{recapAutosubCount(game.starters) ? <span className="text-xs font-bold" style={{ color: "var(--color-success)" }} data-testid="recap-autosub-count">{recapAutosubCount(game.starters)}</span> : null}</span></SectionHeading>
          {game.starters.map((s, i) => (
            <div key={`${s.slot}-${i}`} className="flex items-center gap-2">
              <span className="w-12 shrink-0">
                <PositionBadge position={s.slot} label={slotLabels[i]} />
              </span>
              <div className="flex-1 min-w-0">
                {s.player ? (
                  <SimPlayerLine
                    player={s.player}
                    hidePosition={simSlotRepeatsPosition(s.slot, s.player.pos)}
                    trailing={
                      <>
                        {s.flag ? <SimToneBadge label={s.flag === "bye" ? "Bye" : "Out"} tone={s.flag === "bye" ? "warning" : "danger"} /> : null}
                        <SimStat label="Pts" value={simFmtPts(s.pts)} tone={s.pts >= s.player.projection ? "success" : "muted"} />
                      </>
                    }
                  />
                ) : (
                  <p className="py-2 text-sm" style={{ color: "var(--color-warning)" }}>Empty slot (0 points)</p>
                )}
                <SimRecapSubNote row={s} />
              </div>
            </div>
          ))}
        </section>
      ) : null}

      <div className="flex flex-col gap-3">
      {recap.mvp || recap.bust ? (
        <div className="grid grid-cols-2 gap-2">
          {recap.mvp ? (
            <AccentCard accent="var(--color-success)" compact as="div">
              <span className="flex items-center gap-1.5 text-xs font-bold" style={{ color: "var(--color-success)" }}><ReviewGlyphChip glyph="boom" tone="success" size={22} />Week MVP</span>
              <SimPlayerChip player={recap.mvp.player} />
              <ReviewDeltaText text={`${simFmtPts(recap.mvp.pts)} pts`} tone="success" size="sm" />
            </AccentCard>
          ) : null}
          {recap.bust ? (
            <AccentCard accent="var(--color-warning)" compact as="div">
              <span className="flex items-center gap-1.5 text-xs font-bold" style={{ color: "var(--color-warning)" }}><ReviewGlyphChip glyph="bust" tone="warning" size={22} />Biggest bust</span>
              <SimPlayerChip player={recap.bust.player} />
              <ReviewDeltaText text={`${simFmtPts(recap.bust.pts)} pts`} tone="warning" size="sm" />
            </AccentCard>
          ) : null}
        </div>
      ) : null}

      {(recap.injuries ?? []).length > 0 ? (
        <section className="flex flex-col gap-1" aria-label="Injuries">
          <SectionHeading><span className="inline-flex items-center gap-2"><ReviewGlyphChip glyph="injury" tone="danger" size={24} />Injuries</span></SectionHeading>
          <Surface padding="none">
            <ul className="flex flex-col" aria-label="Injured players">
              {recap.injuries!.map((inj, i) => {
                const v = simRecapInjuryRowView(inj);
                const player = { ...inj.player, status: "out" as const, out_weeks: inj.weeks, injury: inj.injury };
                return (
                  <li key={i} data-testid="recap-injury-row" style={i < recap.injuries!.length - 1 ? ROW_RULE : undefined}>
                    <ListRow avatar={<SimFace player={inj.player} />} title={v.title} subtitle={v.subtitle} trailing={<SimToneBadge label={v.badge ?? ""} tone="danger" />} onPress={() => ctx.openPlayer(player)} ariaLabel={v.spoken} divider={false} />
                  </li>
                );
              })}
            </ul>
          </Surface>
        </section>
      ) : null}

      {mine.length > 0 ? (
        <section className="flex flex-col gap-1" aria-label="Your waiver claims">
          <SectionHeading><span className="inline-flex items-center gap-2"><ReviewGlyphChip glyph="waiver" tone="success" size={24} />Your waiver claims</span></SectionHeading>
          <Surface padding="none">
            <ul className="flex flex-col" aria-label="Waiver claims">
              {mine.map((w, i) => {
                const v = simRecapWaiverRowView(w);
                return (
                  <li key={i} data-testid="recap-waiver-row" style={i < mine.length - 1 ? ROW_RULE : undefined}>
                    <ListRow avatar={<SimFace player={w.add} />} title={v.title} subtitle={v.subtitle} trailing={<SimToneBadge label={v.badge ?? ""} tone={w.ok ? "success" : "muted"} />} onPress={() => ctx.openPlayer(w.add)} ariaLabel={v.spoken} divider={false} />
                  </li>
                );
              })}
            </ul>
          </Surface>
        </section>
      ) : null}

      {(recap.standings ?? []).length > 0 ? (
        <section className="flex flex-col gap-2" aria-label="Standings after this week">
          <SectionHeading><span className="inline-flex items-center gap-2"><ReviewGlyphChip glyph="rank" tone="accent" size={24} />Standings</span></SectionHeading>
          <SimStandingsList rows={recap.standings!} playoffTeams={ctx.game.settings.playoff_teams} />
        </section>
      ) : null}

      {!recap.season_complete && ctx.game.settings.mode !== "dynasty" ? (
        <SeasonWrappedLauncher label="Season so far" itemId={ctx.gameId} variant="secondary" load={() => api.getSimGameWrapped(ctx.gameId).then((b) => b.wrapped)} />
      ) : null}

      </div>
      </div>

      {/* Phones: the same in-flow sticky bottom stack + glass pill as the Advance bar (no orb here, so nothing overlaps it). */}
      <BottomDock>
      <div className="sim-recap-cta action-pill flex gap-2 p-1 md:sticky md:bottom-4 md:p-2">
        {!last ? (
          <Button fullWidth onClick={onNext}>Next round</Button>
        ) : (
          <Button fullWidth onClick={onClose}>{recap.season_complete ? (ctx.game.status === "offseason" ? "Go to the offseason" : ctx.game.settings.mode === "dynasty" ? "See your dynasty review" : "See your final grade") : "Back to your team"}</Button>
        )}
      </div>
      </BottomDock>
    </div>
  );
}

/** Final screen: champion, record, grade and the decisions that mattered. */
export function SimFinalView({ ctx, onNewGame, onHub }: { ctx: SimCtx; onNewGame: () => void; onHub: () => void }) {
  const { gameId, game } = ctx;
  const league = ctx.caps?.kind === "league"; // a shared league: no Play again, and the hub is the league's own results page
  const [result, setResult] = useState<SimGameResult | null>(null);
  const [achievements, setAchievements] = useState<SimAchievementsPayload | null>(null);
  const [failed, setFailed] = useState(false);
  const [failMessage, setFailMessage] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [grading, setGrading] = useState(false);
  const autoAsks = useRef(0);
  const wide = useSimWide();
  const [tab, setTab] = useState<SimReviewView>("overview");

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    api
      .getSimGameResult(gameId)
      .then((body) => {
        if (cancelled) return;
        setGrading(false);
        if (body.result) {
          setResult(body.result);
          setAchievements(body.achievements ?? null);
        } else {
          setFailMessage(simGameReasonMessage(body.reason, body));
          setFailed(true);
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        // Only slow or busy: the server finishes and saves the grade, so keep loading and ask again with a growing pause.
        const pause = gradingRetryPause(error, autoAsks.current);
        if (pause === null) {
          setGrading(false);
          setFailed(true);
          return;
        }
        autoAsks.current += 1;
        setGrading(true);
        timer = setTimeout(() => setAttempt((n) => n + 1), pause);
      });
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [gameId, attempt]);

  if (failed) {
    return <EmptyState title={SIM_LOAD_ERROR.finalResult} subtitle={failMessage || "Your season is saved. Try again in a moment."} actionLabel="Try again" onAction={() => { autoAsks.current = 0; setFailed(false); setFailMessage(""); setAttempt((n) => n + 1); }} />;
  }
  if (!result) {
    return (
      <div className="flex flex-col gap-3" aria-busy="true">
        {grading ? <p role="status" className="text-sm" style={{ color: "var(--color-text-secondary)" }}>{GRADING_LINE}</p> : null}
        <SkeletonCard lines={4} />
        <SkeletonCard lines={6} />
      </div>
    );
  }

  const view = normalizeSimResult(result);
  // A dynasty result has no grade and no review (both null): the summary stands in their place.
  const dynasty = simIsDynastyResult(result);
  const sections = dynasty ? [] : buildSimReviewSections({ decisions: view.decisions, review: result.review, components: result.grade?.components });
  const tone = simGradeTone(view.letter);
  const mine = view.mine;
  const finalPlace = ctx.caps?.real && mine?.rank ? ordinal(mine.rank) : "";
  const youWon = Boolean(view.championId && view.championId === mine?.team_id);
  const record = mine ? `${mine.wins}-${mine.losses}${mine.ties ? `-${mine.ties}` : ""}` : "";
  const outcomeTone = simPlayoffOutcomeTone(mine?.playoff_result);
  const shareModel = buildReviewShareModel({
    letter: view.letter,
    gradeTone: tone,
    teamName: mine?.name ?? "",
    teamId: mine?.team_id ?? null,
    playoffResult: mine?.playoff_result,
    isChampion: youWon,
    record,
    finish: mine ? view.standings.findIndex((row) => row.team_id === mine.team_id) + 1 || null : null,
    summary: result.grade?.summary,
    championName: view.championName,
    sections: sections,
  });
  const standingsSection = (
    <section className="flex flex-col gap-2" aria-label="Final standings">
      <SectionHeading>
        <span className="inline-flex items-center gap-2"><ReviewGlyphChip glyph="rank" tone="accent" size={24} />Final standings</span>
      </SectionHeading>
      <AccentCard accent="var(--color-accent)" compact as="div">
        <ol className="flex flex-col">
          {view.standings.map((row, i) => (
            <li key={row.team_id} className="py-2" style={i < view.standings.length - 1 ? { borderBottom: "1px solid var(--color-border-subtle, var(--color-border))" } : undefined}>
              {wide ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-sm break-words min-w-0 ${row.is_you ? "font-bold" : "font-semibold"}`}>{i + 1}. {row.name}{row.is_you ? " (you)" : ""}</span>
                    <span className="text-sm font-bold shrink-0 tabular-nums">{row.wins}-{row.losses}{row.ties ? `-${row.ties}` : ""}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <SimToneBadge label={simPlayoffResultLabel(row.playoff_result)} tone={simPlayoffOutcomeTone(row.playoff_result)} />
                    <span className="text-xs tabular-nums" style={{ color: "var(--color-text-secondary)" }}>{simFmtPts(row.pf)} PF</span>
                  </div>
                </>
              ) : (
                <div className="flex items-center gap-2">
                  <span className={`min-w-0 flex-1 break-words text-sm ${row.is_you ? "font-bold" : "font-semibold"}`}>{i + 1}. {row.name}{row.is_you ? " (you)" : ""}</span>
                  <SimToneBadge label={simPlayoffResultLabel(row.playoff_result)} tone={simPlayoffOutcomeTone(row.playoff_result)} />
                  <span className="w-10 shrink-0 text-right text-sm font-bold tabular-nums">{row.wins}-{row.losses}{row.ties ? `-${row.ties}` : ""}</span>
                </div>
              )}
            </li>
          ))}
        </ol>
      </AccentCard>
    </section>
  );
  return (
    <div className="flex flex-col gap-3" data-testid="final-result">
      {game.daily ? <SimDailyFinal gameId={gameId} /> : null}
      {dynasty ? <SimDynastyResult summary={result.dynasty} onNewGame={onNewGame} onHub={onHub} /> : (
      <AccentCard accent={simToneColor(tone)} as="section" glow>
        <p className="text-xs  font-extrabold" style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>Season in review</p>
        <div className="flex items-center gap-4 enter-pop">
          {/* A real league has no letter grade: its big mark is the final place; with neither there is no box at all. */}
          {view.letter || (ctx.caps?.real && finalPlace) ? (
            <span className="text-5xl font-extrabold leading-none sm:text-6xl" style={{ color: simToneColor(tone) }} aria-label={view.letter ? `Grade ${view.letter}` : `Finished ${finalPlace}`}>
              {view.letter || finalPlace}
            </span>
          ) : null}
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              {record ? <span className="text-lg font-extrabold tabular-nums">{record}</span> : null}
              {mine ? <SimToneBadge label={simPlayoffResultLabel(mine.playoff_result)} tone={outcomeTone} size="sm" /> : null}
            </div>
            {view.championName ? (
              <p className="flex items-center gap-1 text-xs" style={{ color: youWon ? "var(--color-success)" : "var(--color-text-muted)" }}>
                <ReviewGlyphIcon glyph="trophy" size={14} />
                Champion: {view.championName}{youWon ? " (you)" : ""}
              </p>
            ) : null}
          </div>
        </div>
        {view.summaryText ? <p className="text-sm">{view.summaryText}</p> : null}
        <div className="flex flex-wrap items-center gap-2">
          {/* One primary action: Play again, on its own row. Everything else is secondary and sits below it. */}
          {game.daily || league ? null : <Button fullWidth onClick={onNewGame}>Play again</Button>}
          <Button fullWidth={league || !wide} variant={league ? "primary" : "secondary"} onClick={onHub}>{league ? "League results" : "All games"}</Button>
          <SimReviewShareButton model={shareModel} sections={sections} gameId={gameId} fullWidth={!wide} />
          <SeasonWrappedLauncher label="Season Wrapped" itemId={gameId} variant="secondary" fullWidth={!wide} load={() => api.getSimGameWrapped(gameId).then((b) => b.wrapped)} />
        </div>
      </AccentCard>
      )}

      {league ? null : <SimAchievementsModule payload={achievements} seasonNo={game.dynasty?.season_no ?? 1} id="final.achievements" openOnPhone />}

      {dynasty ? standingsSection : wide ? (
        <>
          <SeasonReviewSections sections={sections} />
          {standingsSection}
        </>
      ) : (
        <>
          <PillRow
            ariaLabel="Season in review sections"
            variant="fill"
            options={SIM_REVIEW_VIEWS.map((v) => ({ label: v.label, value: v.value, glyph: v.glyph }))}
            active={tab}
            onSelect={(value) => setTab(value as SimReviewView)}
          />
          {tab === "standings" ? (
            standingsSection
          ) : (
            <SeasonReviewSections sections={sections} only={sections.filter((sec) => simReviewViewFor(sec.id) === tab).map((sec) => sec.id)} closed={SIM_REVIEW_COLLAPSED_ON_PHONE} />
          )}
        </>
      )}
      <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
        {ctx.caps?.real
          ? realSeasonNote(game.settings.regular_weeks)
          : league
          ? `A game, not a forecast. Season ${game.settings.regular_weeks} weeks plus playoffs with your league; nothing here touches your real leagues.`
          : `A game, not a forecast. Season ${game.settings.regular_weeks} weeks plus playoffs against AI managers; nothing here touches your real leagues.`}
      </p>
    </div>
  );
}
