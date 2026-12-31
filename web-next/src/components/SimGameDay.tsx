"use client";

import { useMemo } from "react";

import { Button } from "@/components/Button";
import { SimFace, SimFaceTile } from "@/components/SimHomeParts";
import { SimProgressBar, simToneColor, type SimCtx } from "@/components/SimGameParts";
import { Delta } from "@/components/ui/Delta";
import { shareCardCacheKey } from "@/lib/shareCard/cacheKey";
import { simGameDayModel, simWeekShareModel } from "@/lib/simArcView";
import { simShowsProjections } from "@/lib/simSource";
import { simFmtPts, type SimWeekRecap } from "@/lib/simGame";
import { useShareImage } from "@/lib/useShareImage";
import { bandSimNoRedTone, percentBand } from "@/lib/verdictTone";

const EYEBROW = "text-label font-extrabold ";
const EYEBROW_STYLE = { letterSpacing: "var(--letter-spacing-badge)" } as const;

/** Share the week's result: the Season-in-Review card filled with the week (rendered in the browser ahead of the tap). */
export function SimWeekShareButton({ recap, youName, youId, gameId }: { recap: SimWeekRecap; youName: string; youId?: string | null; gameId: string }) {
  const model = useMemo(() => simWeekShareModel(recap, youName, youId), [recap, youName, youId]);
  const share = useShareImage({
    cacheKey: shareCardCacheKey({ weekResult: model }),
    build: async () => {
      const { renderSeasonReviewCardBlob } = await import("@/lib/shareCard/clientRender");
      return renderSeasonReviewCardBlob(model!);
    },
    filename: `fantasydesk-week-${recap.week}-result.png`,
    text: model ? `${model.headline}: ${model.subline}. Play Fantasy Sim on FantasyDesk.` : "",
    title: `Week ${recap.week} result`,
    itemKind: "sim_week_result",
    leagueId: gameId,
  });
  if (!model) return null;
  return (
    <div className="flex flex-col items-center gap-1">
      <Button variant="secondary" fullWidth onClick={share.onClick} disabled={share.busy} data-testid="week-share">{share.label("Share result")}</Button>
      {share.status ? <span role="status" className="text-xs" style={{ color: "var(--color-text-muted)" }}>{share.status}</span> : null}
    </div>
  );
}

/**
 * The game-day detail under the result hero: the win chance going in, the top three performers with faces (points and points
 * against projection), the best single performance of the week (the engine stores no play-by-play, so it says so), and Share.
 */
export function SimGameDayRows({ recap, ctx, youName, inHero = false }: { recap: SimWeekRecap; ctx: SimCtx; youName: string; /** On the recap result page the hero already shows the win chance, the standings move and the top scorer: show only the performers. */ inHero?: boolean }) {
  const day = simGameDayModel(recap, ctx.game.you?.team_id);
  if (!day) return null;
  const winTone = day.winPct != null ? simToneColor(bandSimNoRedTone(percentBand(day.winPct))) : "var(--color-accent)";
  return (
    <div className="flex w-full flex-col gap-3" data-testid="sim-gameday">
      {!inHero && day.winPct != null ? (
        <section className="flex flex-col gap-1.5" aria-label="Win probability going in" data-testid="gameday-winprob">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-sm font-semibold" style={{ color: "var(--color-text-secondary)" }}>Win probability going in</span>
            <span className="text-lg font-extrabold tabular-nums" style={{ color: winTone }}>{`${day.winPct}%`}</span>
          </div>
          <SimProgressBar done={day.winPct} total={100} tone={bandSimNoRedTone(percentBand(day.winPct))} label={`${day.winPct}% win probability before the game`} />
        </section>
      ) : null}
      <section className="flex flex-col gap-2" aria-label="Top performers" data-testid="gameday-performers">
        <div className="flex items-center justify-between gap-2">
          <span className={EYEBROW} style={{ ...EYEBROW_STYLE, color: "var(--color-accent)" }}>Top performers</span>
          <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>{simShowsProjections(ctx.caps) ? "Points vs projection" : "Points"}</span>
        </div>
        {day.performers.map((p) => {
          const player = p.starter.player!;
          return (
            <div key={player.id} className="flex items-center gap-3 px-3 py-2" style={{ borderRadius: "var(--radius-card, 12px)", border: "var(--border-width-default) solid var(--color-border)", background: "var(--color-surface-secondary)" }} data-testid="gameday-performer">
              <span className="min-w-0 flex-1">
                <SimFaceTile player={player} size={44} row meta={[player.pos, player.team].filter(Boolean).join(" · ")} onOpen={ctx.openPlayer} />
              </span>
              <span className="flex flex-col items-end leading-tight">
                <span className="text-xl font-extrabold tabular-nums" style={{ color: "var(--color-text-primary)" }}>{simFmtPts(p.pts)}</span>
                {p.delta != null ? <Delta value={p.delta} decimals={1} epsilon={0.05} /> : null}
              </span>
            </div>
          );
        })}
      </section>
      {!inHero && day.top ? (
        <section className="flex items-center gap-3 p-3" style={{ borderRadius: "var(--radius-card, 12px)", border: "1px solid color-mix(in srgb, var(--color-premium) 50%, transparent)", background: "var(--color-surface-secondary)" }} aria-label="Top performance of the week" data-testid="gameday-top">
          <SimFace player={day.top.performer.starter.player!} size={52} onOpen={ctx.openPlayer} />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className={EYEBROW} style={{ ...EYEBROW_STYLE, color: "var(--color-premium)" }}>Top performance of the week</span>
            <span className="break-words text-base font-extrabold leading-tight">{`${day.top.performer.starter.player!.name} · ${simFmtPts(day.top.performer.pts)} pts`}</span>
            {day.top.line ? <span className="text-xs" style={{ color: "var(--color-text-secondary)" }}>{day.top.line}</span> : null}
            <span className="text-caption" style={{ color: "var(--color-text-muted)" }}>The game keeps each player&apos;s weekly line, not play by play, so this is the best performance rather than a single play.</span>
          </span>
        </section>
      ) : null}
      {!inHero && day.chips.length ? (
        <ul className="flex flex-wrap justify-center gap-2" aria-label="Week highlights">
          {day.chips.map((c) => (
            <li key={c}><span className="inline-flex px-3 py-1 text-xs font-extrabold" style={{ borderRadius: "var(--radius-pill)", border: "1px solid color-mix(in srgb, var(--color-accent) 45%, transparent)", color: "var(--color-accent)" }}>{c}</span></li>
          ))}
        </ul>
      ) : null}
      <SimWeekShareButton recap={recap} youName={youName} youId={ctx.game.you?.team_id} gameId={ctx.gameId} />
    </div>
  );
}
