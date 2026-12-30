"use client";

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";

import { Button, ButtonLink } from "@/components/Button";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { Icon } from "@/components/ui/Icon";
import { StoryCarousel, type StoryPage } from "@/components/ui/StoryCarousel";
import { Surface } from "@/components/ui/Surface";
import { RecapDraftSlide, RecapPersonaSlide, RecapTradesSlide, RecapWaiverSlide } from "@/components/WrappedRecapSlides";
import { shareCardCacheKey } from "@/lib/shareCard/cacheKey";
import { useShareImage } from "@/lib/useShareImage";
import { wrappedShareModel, wrappedMoreLabel, wrappedShareText, wrappedShortName, type WrappedDeck, type WrappedPlayer, type WrappedTone } from "@/lib/wrapped";
import {
  chartX,
  chartYRank,
  chartYValue,
  gaugeFraction,
  smoothPath,
  wrappedPosterKey,
  wrappedCountText,
  wrappedPosterText,
  WRAPPED_COPY,
  type ChartBox,
  type WrappedPoster,
  type WrappedSlide,
  type WrappedSlideBody,
  type WrappedTile,
} from "@/lib/wrappedDeck";

import "./seasonWrappedDeck.css";

type Body<K extends WrappedSlideBody["kind"]> = Extract<WrappedSlideBody, { kind: K }>;

const toneClass = (tone: WrappedTone) => `wrapped-tone-${tone}`;
const rise = (i: number): CSSProperties => ({ ["--i" as string]: i });
const delay = (ms: number): CSSProperties => ({ ["--delay" as string]: `${ms}ms` });

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Counts every number in `final` up from zero (320ms, the repo's motion ceiling), keeping its shape ("10-4", "1,684", "+38.5"). Reduced motion: the final text at once. */
export function useCountedText(final: string, ms = 320): string {
  const [text, setText] = useState(() => (prefersReducedMotion() ? final : wrappedCountText(final, 0)));
  const settled = prefersReducedMotion();
  useEffect(() => {
    if (prefersReducedMotion() || typeof requestAnimationFrame !== "function") return;
    let raf = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      setText(wrappedCountText(final, 1 - Math.pow(1 - t, 3)));
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [final, ms]);
  return settled ? final : text;
}

function Counted({ value, className }: { value: string; className?: string }) {
  const text = useCountedText(value);
  return (
    <span className={className} aria-label={value}>
      <span aria-hidden>{text}</span>
    </span>
  );
}

function Tiles({ tiles }: { tiles: WrappedTile[] }) {
  if (!tiles.length) return null;
  return (
    <div className="wrapped-tiles" data-count={tiles.length}>
      {tiles.map((t, i) => (
        <div key={t.label} className="wrapped-rise" style={rise(i + 1)}>
          <Surface padding="sm" className="wrapped-tile" style={{ height: "100%" }}>
            <span className={`wrapped-tile-value ${toneClass(t.tone)}`}>{t.value}</span>
            <span className="wrapped-tile-label">{t.label}</span>
          </Surface>
        </div>
      ))}
    </div>
  );
}

function Face({ player, size }: { player: WrappedPlayer; size: number }) {
  return <PlayerAvatar playerId={player.headshot_id} name={player.name} position={player.pos} team={player.team} size={size} eager />;
}

function IntroSlide({ body }: { body: Body<"intro"> }) {
  const r = 100;
  return (
    <div className="wrapped-slide" data-testid="wrapped-intro">
      <div className="wrapped-ring">
        <svg viewBox="0 0 240 240" aria-hidden>
          <defs>
            <linearGradient id="wrapped-ring-grad" x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stopColor="var(--color-accent-strong)" />
              <stop offset="100%" stopColor="var(--color-accent)" />
            </linearGradient>
          </defs>
          <circle className="wrapped-track" cx="120" cy="120" r={r} strokeWidth="14" />
          <circle className="wrapped-arc wrapped-draw" cx="120" cy="120" r={r} strokeWidth="14" pathLength={1} transform="rotate(-90 120 120)" style={{ stroke: "url(#wrapped-ring-grad)", ["--arc" as string]: body.fraction }} />
        </svg>
        <div className="wrapped-ring-center">
          <span className="wrapped-monogram" aria-hidden>{body.initials}</span>
          <Counted value={body.record} className="wrapped-ring-record" />
          {body.outcome ? <span className="wrapped-chip wrapped-fade" style={delay(120)}>{body.outcome}</span> : null}
        </div>
      </div>
      <Tiles tiles={body.tiles} />
      <p className="wrapped-foot">{body.foot}</p>
    </div>
  );
}

function MvpSlide({ body }: { body: Body<"mvp"> }) {
  return (
    <div className="wrapped-slide" data-testid="wrapped-mvp">
      <div className="wrapped-mvp-photo wrapped-photo">
        <Face player={body.player} size={132} />
      </div>
      <div className="wrapped-mvp-line">
        <span className="wrapped-chip" data-tone="good">{body.chip}</span>
        <span className="text-title-sm font-bold">{wrappedShortName(body.player.name)}</span>
        <span className="text-caption" style={{ color: "var(--color-text-muted)" }}>{[body.player.pos, body.player.team].filter(Boolean).join(" · ")}</span>
      </div>
      <p className="wrapped-mvp-line">
        <Counted value={body.pts} className="wrapped-big wrapped-tone-good" />
        <span className="text-body" style={{ color: "var(--color-text-secondary)" }}>pts</span>
      </p>
      {body.vsProjection ? <p className="wrapped-foot">{body.vsProjection}</p> : null}
      <Tiles tiles={body.tiles} />
    </div>
  );
}

const WEEKS_BOX: ChartBox = { width: 360, height: 180, left: 12, right: 18, top: 22, bottom: 14 };

function WeeksSlide({ body }: { body: Body<"weeks"> }) {
  const series = body.series;
  const values = series.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pts = series.map((p, i) => ({ x: chartX(WEEKS_BOX, i, series.length), y: chartYValue(WEEKS_BOX, p.value, min, max) }));
  const peakIdx = series.findIndex((p) => p.week === body.peak.week);
  const valleyIdx = series.findIndex((p) => p.week === body.valley.week);
  const line = smoothPath(pts);
  const baseline = WEEKS_BOX.height - WEEKS_BOX.bottom;
  return (
    <div className="wrapped-slide" data-testid="wrapped-weeks">
      {series.length ? (
        <svg className="wrapped-chart" viewBox={`0 0 ${WEEKS_BOX.width} ${WEEKS_BOX.height}`} role="img" aria-label={WRAPPED_COPY.chartCaption}>
          <path className="wrapped-area wrapped-fade" style={delay(240)} d={`${line} L${pts[pts.length - 1].x.toFixed(1)} ${baseline} L${pts[0].x.toFixed(1)} ${baseline} Z`} />
          {peakIdx >= 0 ? <line className="wrapped-grid" x1={pts[peakIdx].x} x2={pts[peakIdx].x} y1={pts[peakIdx].y} y2={baseline} /> : null}
          <path className="wrapped-line wrapped-draw" pathLength={1} d={line} />
          {peakIdx >= 0 ? <circle className="wrapped-dot-peak wrapped-pop" style={delay(240)} cx={pts[peakIdx].x} cy={pts[peakIdx].y} r="7" /> : null}
          {valleyIdx >= 0 ? <circle className="wrapped-dot-valley wrapped-pop" style={delay(320)} cx={pts[valleyIdx].x} cy={pts[valleyIdx].y} r="7" /> : null}
        </svg>
      ) : null}
      <div className="wrapped-split">
        <Surface padding="md" className="wrapped-split-cell wrapped-rise" style={rise(1)}>
          <span className="wrapped-eyebrow wrapped-tone-good">{WRAPPED_COPY.best}</span>
          <Counted value={body.best.value} className="wrapped-split-value wrapped-tone-good" />
          <span className="wrapped-split-note">{body.best.note}</span>
        </Surface>
        <Surface padding="md" className="wrapped-split-cell wrapped-rise" style={rise(2)}>
          <span className="wrapped-eyebrow">{WRAPPED_COPY.worst}</span>
          <Counted value={body.worst.value} className="wrapped-split-value" />
          <span className="wrapped-split-note">{body.worst.note}</span>
        </Surface>
      </div>
    </div>
  );
}

function RivalSlide({ body }: { body: Body<"rival"> }) {
  return (
    <div className="wrapped-slide" data-testid="wrapped-rival">
      <div className="wrapped-vs">
        <div className="wrapped-vs-half wrapped-from-left" data-side="mine">
          <span className="wrapped-monogram" style={{ width: 88, height: 88, fontSize: "var(--text-title)" }} aria-hidden>{body.mine.initials}</span>
          <span className="wrapped-vs-name">{body.mine.name}</span>
          <Counted value={body.mine.pts} className="wrapped-vs-score" />
        </div>
        <div className="wrapped-vs-half wrapped-from-right" data-side="theirs">
          <span className="wrapped-monogram" style={{ width: 88, height: 88, fontSize: "var(--text-title)", order: -1, marginTop: "auto" }} aria-hidden>{body.theirs.initials}</span>
          <span className="wrapped-vs-name">{body.theirs.name}</span>
          <Counted value={body.theirs.pts} className="wrapped-vs-score" />
        </div>
        <span className="wrapped-vs-badge wrapped-pop" style={delay(120)} aria-hidden>VS</span>
      </div>
      <Tiles tiles={body.tiles} />
    </div>
  );
}

function MovesSlide({ body }: { body: Body<"moves"> }) {
  return (
    <div className="wrapped-slide" data-testid="wrapped-moves">
      {body.trade ? (
        <Surface padding="md" variant="primary" className="wrapped-rise" style={rise(0)}>
          <div className="flex items-center justify-between gap-2">
            <span className="wrapped-eyebrow wrapped-tone-good">{`${WRAPPED_COPY.movesTrade} · Wk ${body.trade.week}`}</span>
            <span className="wrapped-chip" data-tone="good">{body.trade.grade}</span>
          </div>
          <div className="wrapped-swap" style={{ marginTop: "var(--space-sm)" }}>
            <div className="wrapped-from-left flex flex-col items-center gap-1">
              {body.trade.got.slice(0, 2).map((p) => (
                <div key={p.id} className="flex flex-col items-center gap-1">
                  <span className="wrapped-ringed" data-tone="good"><Face player={p} size={64} /></span>
                  <span className="text-label font-bold">{wrappedShortName(p.name)}</span>
                </div>
              ))}
              {wrappedMoreLabel(body.trade.got.length, 2) ? <span className="text-label font-bold" style={{ color: "var(--color-text-secondary)" }} data-testid="wrapped-trade-more-got">{wrappedMoreLabel(body.trade.got.length, 2)}</span> : null}
              <span className="wrapped-chip" data-tone="good">{WRAPPED_COPY.got}</span>
            </div>
            <span className="wrapped-swap-mid" aria-hidden><Icon name="swap" size="md" /></span>
            <div className="wrapped-from-right flex flex-col items-center gap-1">
              {body.trade.sent.slice(0, 2).map((p) => (
                <div key={p.id} className="flex flex-col items-center gap-1">
                  <span className="wrapped-ringed"><Face player={p} size={64} /></span>
                  <span className="text-label font-bold">{wrappedShortName(p.name)}</span>
                </div>
              ))}
              {wrappedMoreLabel(body.trade.sent.length, 2) ? <span className="text-label font-bold" style={{ color: "var(--color-text-secondary)" }} data-testid="wrapped-trade-more-sent">{wrappedMoreLabel(body.trade.sent.length, 2)}</span> : null}
              <span className="wrapped-chip">{WRAPPED_COPY.gave}</span>
            </div>
          </div>
          {body.tradeNet ? (
            <p className="flex flex-col items-center" style={{ marginTop: "var(--space-md)" }}>
              <Counted value={body.tradeNet} className="wrapped-big wrapped-tone-good" />
              <span className="text-caption" style={{ color: "var(--color-text-secondary)" }}>{WRAPPED_COPY.pointsNet}</span>
            </p>
          ) : null}
        </Surface>
      ) : body.tradeLocked ? (
        <Surface padding="md" className="wrapped-rise" style={rise(0)} testId="wrapped-locked">
          <p className="text-body-sm font-semibold">{WRAPPED_COPY.tradeLocked}</p>
          <ButtonLink href="/premium" variant="primary" fullWidth aria-label="Unlock your best trade with Pro">{WRAPPED_COPY.unlock}</ButtonLink>
        </Surface>
      ) : null}
      {body.pickup ? (
        <Surface padding="md" className="wrapped-rise" style={rise(1)}>
          <div className="wrapped-pickup">
            <span className="wrapped-ringed" data-tone="good"><Face player={body.pickup.player} size={56} /></span>
            <div className="min-w-0 flex-1">
              <p className="wrapped-eyebrow">{`${WRAPPED_COPY.movesPickup}${body.pickup.week !== null ? ` · Wk ${body.pickup.week}` : ""}`}</p>
              <p className="text-body font-bold">{wrappedShortName(body.pickup.player.name)}</p>
              {body.pickup.dropped ? <p className="text-caption" style={{ color: "var(--color-text-muted)" }}>{`Dropped ${wrappedShortName(body.pickup.dropped.name)}`}</p> : null}
            </div>
            <Counted value={body.pickup.net} className="wrapped-big wrapped-tone-good" />
          </div>
        </Surface>
      ) : null}
    </div>
  );
}

function BenchSlide({ body }: { body: Body<"bench"> }) {
  return (
    <div className="wrapped-slide" data-testid="wrapped-bench">
      <Surface padding="lg" variant="primary" className="wrapped-rise">
        <p className="flex items-baseline justify-center gap-2">
          <Counted value={body.left} className="wrapped-big wrapped-tone-good" />
          <span className="text-body" style={{ color: "var(--color-text-secondary)" }}>pts</span>
        </p>
        <div className="wrapped-meter" role="img" aria-label={`${Math.round(body.fraction * 100)}% of your best lineup`}>
          <i style={{ width: `${Math.round(body.fraction * 100)}%` }} />
        </div>
      </Surface>
      <Tiles tiles={body.tiles} />
      {body.miss ? (
        <Surface padding="md" className="wrapped-rise" style={rise(4)}>
          <div className="wrapped-pickup">
            <span className="wrapped-ringed"><Face player={body.miss.player} size={56} /></span>
            <div className="min-w-0 flex-1">
              <p className="text-body font-bold">{wrappedShortName(body.miss.player.name)}</p>
              <p className="text-caption" style={{ color: "var(--color-text-muted)" }}>{[body.miss.player.pos, body.miss.player.team].filter(Boolean).join(" · ")}</p>
              <p className="text-caption" style={{ color: "var(--color-text-secondary)" }}>{body.miss.line}</p>
            </div>
          </div>
        </Surface>
      ) : null}
    </div>
  );
}

function PlayoffsSlide({ body }: { body: Body<"playoffs"> }) {
  return (
    <div className="wrapped-slide" data-testid="wrapped-playoffs">
      <Surface padding="md" variant="primary" className="wrapped-rise">
        <div className="wrapped-path">
          {body.steps.map((st, i) => (
            <div key={`${st.label}-${i}`} className="wrapped-step">
              <span className={`wrapped-step-mark ${toneClass(st.tone)}`} data-tone={st.tone}>{st.mark}</span>
              <span className="wrapped-tile-label">{st.label}</span>
            </div>
          ))}
        </div>
        <p className="flex justify-center" style={{ marginTop: "var(--space-md)" }}><span className="wrapped-chip">{body.outcome}</span></p>
      </Surface>
      {body.rounds.map((r, i) => (
        <Surface key={r.title} padding="md" className="wrapped-rise" style={rise(i + 1)}>
          <span className="wrapped-eyebrow">{r.title}</span>
          {r.result === "bye" ? (
            <p className="text-body font-bold">{WRAPPED_COPY.playoffsBye}</p>
          ) : (
            <>
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 text-body font-bold">{r.opponent ? `vs ${r.opponent}` : ""}</span>
                <span className="flex items-baseline gap-2 tabular-nums">
                  <span className={`wrapped-tile-value ${r.result === "win" ? "wrapped-tone-good" : ""}`}>{r.mine}</span>
                  <span className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{r.theirs}</span>
                </span>
              </div>
              {r.lead ? (
                <div className="flex items-center gap-3" style={{ marginTop: "var(--space-sm)" }}>
                  <Face player={r.lead.player} size={36} />
                  <p className="text-body-sm"><span className="font-bold">{wrappedShortName(r.lead.player.name)}</span> {r.lead.line}</p>
                </div>
              ) : null}
              {r.note ? <p className="text-caption" style={{ color: "var(--color-text-muted)", marginTop: "var(--space-xs)" }}>{r.note}</p> : null}
            </>
          )}
        </Surface>
      ))}
    </div>
  );
}

function BestMoveSlide({ body }: { body: Body<"bestmove"> }) {
  const m = body.move;
  return (
    <div className="wrapped-slide" data-testid="wrapped-bestmove">
      <Surface padding="md" variant="primary" className="wrapped-rise" style={rise(0)}>
        <div className="flex items-center justify-between gap-2">
          <span className="wrapped-eyebrow wrapped-tone-good">{m.label}</span>
          {m.grade ? <span className="wrapped-chip" data-tone="good">{m.grade}</span> : null}
        </div>
        <p className="flex flex-col items-center" style={{ marginTop: "var(--space-sm)" }}>
          <Counted value={m.net} className="wrapped-big wrapped-tone-good" />
          <span className="text-caption" style={{ color: "var(--color-text-secondary)" }}>{m.unit}</span>
        </p>
        <div className="flex flex-col gap-2" style={{ marginTop: "var(--space-md)" }}>
          {m.player ? (
            <div className="wrapped-pickup">
              <span className="wrapped-ringed" data-tone="good"><Face player={m.player} size={56} /></span>
              <div className="min-w-0">
                <p className="text-body font-bold">{wrappedShortName(m.player.name)}</p>
                <p className="text-caption" style={{ color: "var(--color-text-muted)" }}>{[m.player.pos, m.player.team].filter(Boolean).join(" · ")}</p>
                {m.dropped ? <p className="text-caption" style={{ color: "var(--color-text-muted)" }}>{`Dropped ${wrappedShortName(m.dropped.name)}`}</p> : null}
              </div>
            </div>
          ) : null}
          {m.got.map((p) => (
            <div key={`g${p.id}`} className="wrapped-pickup">
              <Face player={p} size={40} />
              <p className="text-body-sm"><span className="font-bold">{wrappedShortName(p.name)}</span> <span style={{ color: "var(--color-text-muted)" }}>{`${WRAPPED_COPY.got} · ${[p.pos, p.team].filter(Boolean).join(" · ")}`}</span></p>
            </div>
          ))}
          {m.sent.map((p) => (
            <div key={`s${p.id}`} className="wrapped-pickup">
              <Face player={p} size={40} />
              <p className="text-body-sm"><span className="font-bold">{wrappedShortName(p.name)}</span> <span style={{ color: "var(--color-text-muted)" }}>{`${WRAPPED_COPY.gave} · ${[p.pos, p.team].filter(Boolean).join(" · ")}`}</span></p>
            </div>
          ))}
        </div>
      </Surface>
      {body.runnerUp ? (
        <Surface padding="md" className="wrapped-rise" style={rise(1)}>
          <div className="wrapped-pickup">
            {body.runnerUp.player ? <Face player={body.runnerUp.player} size={40} /> : null}
            <div className="min-w-0 flex-1">
              <p className="wrapped-eyebrow">{`${WRAPPED_COPY.moveRunnerUp} · ${body.runnerUp.label}`}</p>
              {body.runnerUp.player ? <p className="text-body-sm font-bold">{wrappedShortName(body.runnerUp.player.name)}</p> : null}
            </div>
            <span className="text-body font-bold wrapped-tone-good tabular-nums">{body.runnerUp.net}</span>
          </div>
        </Surface>
      ) : null}
      <p className="wrapped-foot">{body.foot}</p>
    </div>
  );
}

const GAUGE = { cx: 150, cy: 150, outer: 128, inner: 92 };

function arc(radius: number): string {
  return `M${GAUGE.cx - radius} ${GAUGE.cy} A${radius} ${radius} 0 0 1 ${GAUGE.cx + radius} ${GAUGE.cy}`;
}

function LuckSlide({ body }: { body: Body<"luck"> }) {
  const outer = gaugeFraction(body.expected, body.max);
  const inner = gaugeFraction(body.actual, body.max);
  const diff = useCountedText(body.diff);
  return (
    <div className="wrapped-slide" data-testid="wrapped-luck">
      <div className="wrapped-gauge">
        <svg viewBox="0 0 300 160" aria-hidden>
          <path className="wrapped-track" d={arc(GAUGE.outer)} strokeWidth="18" strokeLinecap="round" pathLength={1} />
          <path className="wrapped-gauge-outer wrapped-draw" d={arc(GAUGE.outer)} strokeWidth="18" pathLength={1} style={{ ["--arc" as string]: outer }} />
          <path className="wrapped-track" d={arc(GAUGE.inner)} strokeWidth="10" strokeLinecap="round" pathLength={1} />
          <path className="wrapped-arc-soft wrapped-draw" style={{ ...delay(120), ["--arc" as string]: inner }} d={arc(GAUGE.inner)} strokeWidth="10" pathLength={1} />
        </svg>
        <div className="wrapped-gauge-center">
          <span className={`wrapped-gauge-num ${toneClass(body.diffTone)}`} aria-label={`${body.diff} ${WRAPPED_COPY.luckUnit}`}>{diff}</span>
          <span className="wrapped-gauge-unit">{WRAPPED_COPY.luckUnit}</span>
        </div>
      </div>
      <div className="wrapped-split">
        <Surface padding="md" className="wrapped-split-cell wrapped-rise" style={rise(1)}>
          <span className="wrapped-eyebrow">{WRAPPED_COPY.luckActual}</span>
          <span className="wrapped-split-value">{body.actualText}</span>
        </Surface>
        <Surface padding="md" className="wrapped-split-cell wrapped-rise" style={rise(2)}>
          <span className="wrapped-eyebrow">{WRAPPED_COPY.luckExpected}</span>
          <span className="wrapped-split-value" style={{ color: "var(--color-accent)" }}>{body.expectedText}</span>
        </Surface>
      </div>
      <p className="wrapped-foot">{WRAPPED_COPY.luckNote}</p>
    </div>
  );
}

const JOURNEY_BOX: ChartBox = { width: 360, height: 200, left: 56, right: 26, top: 22, bottom: 22 };

function JourneySlide({ body }: { body: Body<"journey"> }) {
  const n = body.ranks.length;
  const pts = body.ranks.map((r, i) => ({ x: chartX(JOURNEY_BOX, i, n), y: chartYRank(JOURNEY_BOX, r - body.lo + 1, body.hi - body.lo + 1) }));
  const best = body.ranks.indexOf(Math.min(...body.ranks));
  const ordinal = (r: number) => (r === 1 ? "1st" : r === 2 ? "2nd" : r === 3 ? "3rd" : `${r}th`);
  return (
    <div className="wrapped-slide" data-testid="wrapped-journey">
      <svg className="wrapped-chart" viewBox={`0 0 ${JOURNEY_BOX.width} ${JOURNEY_BOX.height}`} role="img" aria-label="League rank after each week">
        {body.ticks.map((t) => (
          <g key={t}>
            <line className="wrapped-grid" x1={JOURNEY_BOX.left - 8} x2={JOURNEY_BOX.width - JOURNEY_BOX.right + 8} y1={chartYRank(JOURNEY_BOX, t - body.lo + 1, body.hi - body.lo + 1)} y2={chartYRank(JOURNEY_BOX, t - body.lo + 1, body.hi - body.lo + 1)} />
            <text x="4" y={chartYRank(JOURNEY_BOX, t - body.lo + 1, body.hi - body.lo + 1) + 4}>{ordinal(t)}</text>
          </g>
        ))}
        <path className="wrapped-line wrapped-draw" pathLength={1} d={smoothPath(pts)} />
        <circle className="wrapped-dot-start wrapped-pop" cx={pts[0].x} cy={pts[0].y} r="7" />
        {best > 0 && best < n - 1 ? <circle className="wrapped-dot-peak wrapped-pop" style={delay(120)} cx={pts[best].x} cy={pts[best].y} r="7" /> : null}
        <circle className="wrapped-dot-end wrapped-pop" style={delay(240)} cx={pts[n - 1].x} cy={pts[n - 1].y} r="7" />
      </svg>
      <Tiles tiles={body.tiles} />
    </div>
  );
}

function Ring({ fraction, letter }: { fraction: number; letter: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden>
      <circle className="wrapped-track" cx="32" cy="32" r="26" strokeWidth="6" />
      <circle className="wrapped-arc wrapped-draw" style={{ stroke: "var(--color-success)", ["--arc" as string]: fraction }} cx="32" cy="32" r="26" strokeWidth="6" pathLength={1} transform="rotate(-90 32 32)" />
      <text className="wrapped-sub-letter" x="32" y="37" textAnchor="middle">{letter}</text>
    </svg>
  );
}

function GradeSlide({ body }: { body: Body<"grade"> }) {
  return (
    <div className="wrapped-slide" data-testid="wrapped-grade">
      <div className="wrapped-medal wrapped-photo">
        <span className="wrapped-medal-letter wrapped-fade" style={delay(60)}>{body.overall}</span>
        {body.persona ? <span className="wrapped-eyebrow" style={{ color: "var(--color-text-primary)" }}>{body.persona}</span> : <span className="wrapped-eyebrow">{WRAPPED_COPY.gradeOverall}</span>}
      </div>
      {body.subs.length ? (
        <div className="wrapped-subs">
          {body.subs.map((s, i) => (
            <Surface key={s.label} padding="sm" className="wrapped-sub wrapped-rise" style={rise(i + 1)}>
              <Ring fraction={s.fraction} letter={s.letter} />
              <span className="wrapped-tile-label">{s.label}</span>
            </Surface>
          ))}
        </div>
      ) : null}
      {body.lines.length ? (
        <Surface padding="md" className="wrapped-rise" style={rise(5)}>
          <ul className="flex flex-col gap-1 text-body-sm">
            {body.lines.map((l) => <li key={l}>{l}</li>)}
          </ul>
        </Surface>
      ) : null}
    </div>
  );
}

function PosterSlide({ poster }: { poster: WrappedPoster }) {
  return (
    <div className="wrapped-slide" data-testid="wrapped-share">
      <Surface padding="lg" variant="primary" className="wrapped-poster wrapped-rise">
        <div className="flex items-baseline justify-between gap-2">
          <span className="wrapped-eyebrow" style={{ color: "var(--color-accent)" }}>{poster.eyebrow}</span>
          <span className="wrapped-eyebrow">FantasyDesk</span>
        </div>
        <p className="text-title-sm font-bold">{poster.teamName}</p>
        <Counted value={poster.record} className="wrapped-poster-record" />
        {poster.outcomeLine ? <p className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{poster.outcomeLine}</p> : null}
        {poster.mvp ? (
          <div className="flex items-center gap-3">
            <span className="wrapped-mvp-photo" style={{ padding: 4, borderWidth: 2 }}><Face player={poster.mvp.player} size={72} /></span>
            <div className="min-w-0">
              <span className="wrapped-chip" data-tone="good">{WRAPPED_COPY.posterMvp}</span>
              <p className="text-body font-bold">{wrappedShortName(poster.mvp.player.name)}</p>
              <p className="text-caption wrapped-tone-good">{`${poster.mvp.pts} pts`}</p>
            </div>
          </div>
        ) : null}
        <Tiles tiles={poster.tiles} />
        <p className="wrapped-foot">{poster.foot}</p>
      </Surface>
    </div>
  );
}

function SlideBody({ slide }: { slide: WrappedSlide }) {
  const b = slide.body;
  switch (b.kind) {
    case "intro": return <IntroSlide body={b} />;
    case "mvp": return <MvpSlide body={b} />;
    case "weeks": return <WeeksSlide body={b} />;
    case "rival": return <RivalSlide body={b} />;
    case "moves": return <MovesSlide body={b} />;
    case "bench": return <BenchSlide body={b} />;
    case "playoffs": return <PlayoffsSlide body={b} />;
    case "bestmove": return <BestMoveSlide body={b} />;
    case "luck": return <LuckSlide body={b} />;
    case "journey": return <JourneySlide body={b} />;
    case "grade": return <GradeSlide body={b} />;
    case "share": return <PosterSlide poster={b.poster} />;
    case "recapTrades": return <RecapTradesSlide body={b} Counted={Counted} />;
    case "recapWaiver": return <RecapWaiverSlide body={b} />;
    case "recapDraft": return <RecapDraftSlide body={b} />;
    case "recapPersona": return <RecapPersonaSlide body={b} />;
  }
}

function SeasonShareButton({ poster, itemId }: { poster: WrappedPoster; itemId: string }) {
  const share = useShareImage({
    cacheKey: shareCardCacheKey({ wrappedSeason: wrappedPosterKey(poster) }),
    build: async () => {
      const { renderWrappedPosterBlob } = await import("@/lib/shareCard/clientRender");
      return renderWrappedPosterBlob(poster);
    },
    filename: "fantasydesk-season-wrapped.png",
    text: wrappedPosterText(poster),
    title: WRAPPED_COPY.posterTitle,
    itemKind: "season_wrapped_season",
    leagueId: itemId,
  });
  return (
    <div className="flex flex-col gap-1">
      <Button variant="primary" fullWidth onClick={share.onClick} disabled={share.busy}>{share.label(WRAPPED_COPY.shareSeason)}</Button>
      {share.status ? <span role="status" className="text-center text-caption" style={{ color: "var(--color-text-muted)" }}>{share.status}</span> : null}
    </div>
  );
}

function CardShareButton({ deck, cardId, itemId }: { deck: WrappedDeck; cardId: string; itemId: string }) {
  const card = deck.cards.find((c) => c.id === cardId)!;
  const model = useMemo(() => wrappedShareModel(card, deck), [card, deck]);
  const share = useShareImage({
    cacheKey: shareCardCacheKey({ wrapped: model }),
    build: async () => {
      const { renderWrappedCardBlob } = await import("@/lib/shareCard/clientRender");
      return renderWrappedCardBlob(model);
    },
    filename: `fantasydesk-wrapped-${card.id}.png`,
    text: wrappedShareText(model),
    title: card.title,
    itemKind: "season_wrapped_card",
    leagueId: itemId,
  });
  return (
    <div className="flex flex-col gap-1">
      <Button variant="secondary" fullWidth onClick={share.onClick} disabled={share.busy}>{share.label(WRAPPED_COPY.shareCard)}</Button>
      {share.status ? <span role="status" className="text-center text-caption" style={{ color: "var(--color-text-muted)" }}>{share.status}</span> : null}
    </div>
  );
}

/**
 * The Season Wrapped story: swipeable cards in the shared StoryCarousel (tap, swipe, arrow keys, progress segments, swipe down to leave).
 * Every card offers "Share my season" (one image of the whole season, the poster on the last card) and "Share this card".
 * Slides come from lib/wrappedDeck.ts (shared with the app); a card whose data the server could not supply is not in the deck.
 */
export function SeasonWrappedDeck({ deck, slides, itemId, onClose, startIndex = 0 }: { deck: WrappedDeck; slides: WrappedSlide[]; itemId: string; onClose: () => void; startIndex?: number }) {
  const poster = useMemo(() => {
    const share = slides.find((s) => s.body.kind === "share");
    return share && share.body.kind === "share" ? share.body.poster : null;
  }, [slides]);
  const pages: StoryPage[] = slides.map((slide): StoryPage => {
    let footer: ReactNode = null;
    if (poster) {
      footer =
        slide.body.kind === "share" ? (
          <SeasonShareButton poster={poster} itemId={itemId} />
        ) : (
          <>
            <SeasonShareButton poster={poster} itemId={itemId} />
            {slide.cardId && deck.cards.some((c) => c.id === slide.cardId && !c.locked && c.data) ? <CardShareButton deck={deck} cardId={slide.cardId} itemId={itemId} /> : null}
          </>
        );
    }
    return { key: slide.key, label: slide.label, header: { eyebrow: slide.header.eyebrow, title: slide.header.title, subtitle: slide.header.subtitle }, content: <SlideBody slide={slide} />, footer, tint: slide.tint ?? undefined };
  });
  return <StoryCarousel title={deck.partial ? "Season so far" : "Season wrapped"} pages={pages} onClose={onClose} initialIndex={startIndex} testId="season-wrapped" />;
}
