"use client";

import { Fragment } from "react";

import { ToneBadge } from "@/components/ToneBadge";
import { SimFace } from "@/components/SimHomeParts";
import { SimGlyph } from "@/components/SimGlyph";
import { SimTeamIdentity, SimTeamLogo } from "@/components/SimTeamIdentity";
import { simToneColor } from "@/components/SimGameParts";
import {
  simAwardRows,
  simFormModel,
  simPathModel,
  simPictureRows,
  simRaceChips,
  simRaceModel,
  simRivalryModel,
  simSinceLine,
  simYourPathLine,
  type SimRaceModel,
  type SimRaceSeries,
} from "@/lib/simArcView";
import type { SimArc, SimGamePlayer, SimWeekAward } from "@/lib/simGame";

const EYEBROW = "text-label font-extrabold ";
const EYEBROW_STYLE = { letterSpacing: "var(--letter-spacing-badge)" } as const;

const ROLE_COLOR: Record<SimRaceSeries["role"], string> = {
  you: "var(--color-accent)",
  leader: "var(--color-success)",
  rival: "var(--color-cat-next-week)",
  field: "var(--color-text-muted)",
};

/** The rank-by-week race: rank 1 at the top, one line per team drawn (you thick), the playoff cut dashed. Honest about gaps in the history. */
export function SimRaceChart({ model, height = 150, label }: { model: SimRaceModel; height?: number; label?: string }) {
  const W = 340;
  const padX = 18;
  const padY = 22; // room for the "Peak #1" label above the top line
  const H = height;
  const n = model.weeks.length;
  const x = (week: number) => padX + (n <= 1 ? 0 : (model.weeks.indexOf(week) / (n - 1)) * (W - 2 * padX));
  const y = (rank: number) => padY + ((rank - 1) / Math.max(1, model.teams - 1)) * (H - 2 * padY);
  const cutY = model.cutAfter ? (y(model.cutAfter) + y(model.cutAfter + 1)) / 2 : null;
  // The peak's label sits above its dot, or under it where the playoff cut's own label would be in the way.
  const peakY = model.peak ? y(model.peak.rank) : 0;
  const peakLabelY = model.peak && cutY != null && x(model.peak.week) < W / 2 && Math.abs(peakY - 9 - (cutY - 4)) < 12 ? peakY + 17 : peakY - 9;
  const order = [...model.series].sort((a, b) => (a.role === "you" ? 1 : 0) - (b.role === "you" ? 1 : 0));
  const you = model.series.find((s) => s.role === "you");
  const last = you?.points[you.points.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H + 18}`} role="img" aria-label={label ?? "Rank by week"} className="w-full" data-testid="sim-race-chart" style={{ display: "block" }}>
      {cutY != null ? (
        <>
          <line x1={padX} x2={W - padX} y1={cutY} y2={cutY} stroke="var(--color-success)" strokeWidth={1} strokeDasharray="5 4" opacity={0.7} />
          <text x={padX} y={cutY - 4} fontSize={9} fontWeight={800} fill="var(--color-success)" style={{ letterSpacing: "0.01em" }}>{`PLAYOFF CUT · TOP ${model.cutAfter}`}</text>
        </>
      ) : null}
      {order.map((s) => {
        const color = ROLE_COLOR[s.role];
        const thick = s.role === "you";
        const d = s.points.map((p, i) => `${i ? "L" : "M"}${x(p.week).toFixed(1)} ${y(p.rank).toFixed(1)}`).join(" ");
        return (
          <g key={s.teamId} data-testid={`race-line-${s.role}`}>
            <path d={d} fill="none" stroke={color} strokeWidth={thick ? 3.4 : 1.8} strokeLinecap="round" strokeLinejoin="round" opacity={s.role === "field" ? 0.55 : thick ? 1 : 0.85} />
            {thick ? s.points.map((p) => <circle key={p.week} cx={x(p.week)} cy={y(p.rank)} r={2.6} fill={color} />) : null}
          </g>
        );
      })}
      {model.peak && you ? (
        <g>
          <circle cx={x(model.peak.week)} cy={y(model.peak.rank)} r={5} fill="var(--color-premium)" />
          <text x={Math.min(W - 40, Math.max(40, x(model.peak.week)))} y={peakLabelY} textAnchor="middle" fontSize={9.5} fontWeight={800} fill="var(--color-premium)">{`Peak #${model.peak.rank}`}</text>
        </g>
      ) : null}
      {last && you ? <circle cx={x(last.week)} cy={y(last.rank)} r={6} fill="var(--color-bg)" stroke={ROLE_COLOR.you} strokeWidth={3} /> : null}
      {model.weeks.map((w) => (
        <text key={w} x={x(w)} y={H + 10} textAnchor="middle" fontSize={9.5} fontWeight={700} fill="var(--color-text-muted)">{w}</text>
      ))}
    </svg>
  );
}

export function SimRaceLegend({ arc, model }: { arc: SimArc; model: SimRaceModel }) {
  const chips = simRaceChips(arc, model);
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Chart legend">
      {chips.map((c) => (
        <li key={c.key}>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-extrabold" style={{ borderRadius: "var(--radius-pill)", border: `1px solid color-mix(in srgb, ${ROLE_COLOR[c.role]} 45%, transparent)`, color: ROLE_COLOR[c.role] }}>
            <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 8, background: ROLE_COLOR[c.role] }} />
            {c.label}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function SimRaceBlock({ arc, height }: { arc: SimArc; height?: number }) {
  const model = simRaceModel(arc);
  if (!model) {
    return (
      <p className="text-sm" style={{ color: "var(--color-text-secondary)" }} data-testid="sim-race-empty">
        The race appears after two weeks have been played. {arc.missing_weeks.length ? "Earlier standings were not stored for this save." : ""}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <SimRaceChart model={model} height={height} />
      <SimRaceLegend arc={arc} model={model} />
      {model.note ? <p className="text-xs" style={{ color: "var(--color-text-muted)" }} data-testid="sim-race-note">{model.note}</p> : null}
    </div>
  );
}

/** The playoff picture: the rows around the cut (or the whole table), a chip per team, the engine's odds estimate and the dashed cut line. */
export function SimPictureList({ arc, window }: { arc: SimArc; window?: number }) {
  const rows = simPictureRows(arc, { window });
  return (
    <ol className="flex flex-col" aria-label="Playoff picture" data-testid="sim-picture">
      {rows.map((r) => (
        <Fragment key={r.team.team_id}>
          <li
            className="grid grid-cols-[1.25rem_auto_1fr_auto_auto] items-center gap-2 px-1 py-1.5"
            style={{ background: r.team.is_you ? "var(--color-accent-soft)" : undefined, borderRadius: "var(--radius-card, 12px)" }}
            data-testid="sim-picture-row"
            data-you={r.team.is_you ? "true" : undefined}
          >
            <span className="text-sm font-extrabold tabular-nums" style={{ color: r.team.rank <= arc.playoff_spots ? "var(--color-success)" : "var(--color-text-muted)" }}>{r.team.rank}</span>
            <SimTeamLogo name={r.team.name} seat={r.team.team_id} size="row" />
            <span className="min-w-0 break-words text-sm font-bold leading-tight">{r.team.is_you ? "You" : r.team.name}</span>
            <span className="text-sm font-bold tabular-nums">{`${r.team.wins}-${r.team.losses}${r.team.ties ? `-${r.team.ties}` : ""}`}</span>
            <span className="flex flex-col items-end gap-0.5">
              <ToneBadge label={r.label} color={simToneColor(r.tone)} size="xs" />
              {r.odds ? <span className="text-caption tabular-nums" style={{ color: "var(--color-text-muted)" }}>{`${r.odds} odds`}</span> : null}
            </span>
          </li>
          {r.cutBelow && arc.picture.length > arc.playoff_spots ? (
            <li aria-hidden="true" className="flex items-center gap-2 px-1" style={{ color: "var(--color-success)" }}>
              <span className="flex-1" style={{ borderTop: "2px dashed var(--color-success)", opacity: 0.7 }} />
              <span className="text-caption font-extrabold " style={{ letterSpacing: "var(--letter-spacing-badge)" }}>Cut line</span>
            </li>
          ) : null}
        </Fragment>
      ))}
    </ol>
  );
}

export function SimPathBlock({ arc }: { arc: SimArc }) {
  const path = simPathModel(arc);
  const line = simYourPathLine(arc);
  if (!path) return <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>The regular season is complete.</p>;
  return (
    <div className="flex flex-col gap-3">
      <ul className="grid grid-cols-4 gap-2" aria-label="Your remaining games" data-testid="sim-path">
        {path.games.slice(0, 4).map((g) => (
          <li key={g.week} className="flex flex-col items-center gap-1.5 px-1 py-2 text-center" style={{ borderRadius: "var(--radius-card, 12px)", border: "var(--border-width-default) solid var(--color-border)", background: "var(--color-surface-secondary)" }}>
            <span className="text-xs font-bold" style={{ color: "var(--color-text-muted)" }}>{`Wk ${g.week}`}</span>
            {g.bye ? null : <SimTeamLogo name={g.name} seat={g.team_id} size="row" />}
            <span className="w-full break-words text-caption font-bold leading-tight">{g.bye ? "Bye" : g.name}</span>
            {g.difficulty ? <ToneBadge label={g.difficulty} color={simToneColor(g.tone)} size="xs" /> : null}
          </li>
        ))}
      </ul>
      <p className="text-sm font-bold">{path.line}{path.games.length > 4 ? ` · ${path.games.length - 4} more after these` : ""}</p>
      {line ? <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>{line}</p> : null}
      <p className="text-caption" style={{ color: "var(--color-text-muted)" }}>Difficulty is the opponent&apos;s rank in the table right now (top third hard, bottom third soft). Odds are the engine&apos;s estimate, not a simulation.</p>
    </div>
  );
}

export function SimFormRow({ arc }: { arc: SimArc }) {
  const form = simFormModel(arc);
  if (!form) return null;
  return (
    <div className="flex flex-col gap-1.5" data-testid="sim-form">
      <ul className="flex gap-1.5" aria-label="Your last results">
        {form.letters.map((l) => (
          <li key={l.week} title={l.title} aria-label={l.title}>
            <span className="inline-flex h-7 w-7 items-center justify-center text-xs font-extrabold" style={{ borderRadius: "var(--radius-pill)", color: simToneColor(l.tone), border: `2px solid color-mix(in srgb, ${simToneColor(l.tone)} 60%, transparent)` }}>{l.letter}</span>
          </li>
        ))}
      </ul>
      {form.runs ? <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>{form.runs}</p> : null}
    </div>
  );
}

/** The week's awards: glyph, a face (player) or crest (team), the award name, who and the fact behind it. */
export function SimAwardsList({ awards, youId, onOpenPlayer }: { awards: readonly SimWeekAward[]; youId?: string | null; onOpenPlayer?: (p: SimGamePlayer) => void }) {
  const rows = simAwardRows(awards, youId);
  if (rows.length === 0) return null;
  return (
    <ul className="flex flex-col gap-2" aria-label="Weekly awards" data-testid="sim-awards">
      {rows.map((r) => (
        <li key={r.key} className="flex items-center gap-3 px-3 py-2.5" style={{ borderRadius: "var(--radius-card, 12px)", border: `var(--border-width-default) solid ${r.isYou ? "color-mix(in srgb, var(--color-premium) 55%, transparent)" : "var(--color-border)"}`, background: "var(--color-surface-secondary)" }} data-testid="sim-award">
          <span className="shrink-0" style={{ color: "var(--color-premium)" }}><SimGlyph name={r.glyph} size={18} /></span>
          {r.award.player ? <SimFace player={r.award.player} size={40} onOpen={onOpenPlayer} /> : <SimTeamLogo name={r.award.team_name} seat={r.award.team_id} size="row" />}
          <span className="flex min-w-0 flex-1 flex-col">
            <span className={EYEBROW} style={{ ...EYEBROW_STYLE, color: "var(--color-premium)" }}>{r.title}</span>
            <span className="break-words text-base font-extrabold leading-tight">{r.who}</span>
            <span className="text-xs" style={{ color: "var(--color-text-secondary)" }}>{r.detail}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The rivalry badge: only after two meetings; says since when the head-to-head has been recorded. */
export function SimRivalryCard({ arc, youName, youId }: { arc: SimArc; youName: string; youId?: string | null }) {
  const rival = simRivalryModel(arc);
  if (!rival) {
    return (
      <p className="text-sm" style={{ color: "var(--color-text-secondary)" }} data-testid="sim-rivalry-none">
        {arc.rivals.length ? "A rivalry starts at a second meeting." : "No head-to-head recorded yet."} {simSinceLine(arc.rivals_since, "Head to head recorded")}.
      </p>
    );
  }
  const color = "var(--color-cat-next-week)";
  return (
    <div className="flex flex-col gap-3 p-3" style={{ borderRadius: "var(--radius-card, 12px)", border: `1px solid color-mix(in srgb, ${color} 50%, transparent)`, background: "var(--color-surface-secondary)" }} data-testid="sim-rivalry">
      <div className="flex items-center justify-between gap-2">
        <span className={EYEBROW} style={{ ...EYEBROW_STYLE, color }}>Rivalry</span>
        <ToneBadge label={rival.series} color={color} size="xs" />
      </div>
      <div className="flex items-center justify-between gap-3">
        <SimTeamIdentity name={youName} seat={youId} size="row" stacked bold={false} />
        <span className="text-title-sm font-extrabold" style={{ color }}>vs</span>
        <SimTeamIdentity name={rival.opponent.name} seat={rival.opponent.team_id} size="row" stacked bold={false} />
      </div>
      <ul className="flex flex-wrap gap-2">
        {rival.chips.map((c) => (
          <li key={c}><span className="inline-flex px-2.5 py-1 text-xs font-bold" style={{ borderRadius: "var(--radius-pill)", border: "1px solid var(--color-border)", color: "var(--color-text-secondary)" }}>{c}</span></li>
        ))}
      </ul>
      <p className="text-caption" style={{ color: "var(--color-text-muted)" }}>{rival.since}</p>
    </div>
  );
}

/** Everything the full arc screen shows, in one scroll: the race, the picture, your path, form, awards history and rivalry. */
export function SimSeasonArcBody({ arc, youName, youId, onOpenPlayer }: { arc: SimArc; youName: string; youId?: string | null; onOpenPlayer?: (p: SimGamePlayer) => void }) {
  const section = "glass-surface flex flex-col gap-3 p-4";
  return (
    <div className="flex flex-col gap-3" data-testid="sim-arc-screen">
      <section className={section} aria-label="The race">
        <div className="flex items-center justify-between gap-2">
          <span className={EYEBROW} style={{ ...EYEBROW_STYLE, color: "var(--color-accent)" }}>The race</span>
          <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>Rank after each week</span>
        </div>
        <SimRaceBlock arc={arc} height={190} />
      </section>
      <section className={section} aria-label="Playoff picture">
        <span className={EYEBROW} style={{ ...EYEBROW_STYLE, color: "var(--color-accent)" }}>Playoff picture</span>
        <SimPictureList arc={arc} />
      </section>
      <section className={section} aria-label="Your path">
        <div className="flex items-center justify-between gap-2">
          <span className={EYEBROW} style={{ ...EYEBROW_STYLE, color: "var(--color-accent)" }}>Your path</span>
        </div>
        <SimFormRow arc={arc} />
        <SimPathBlock arc={arc} />
      </section>
      <section className={section} aria-label="Weekly awards history">
        <div className="flex items-center justify-between gap-2">
          <span className={EYEBROW} style={{ ...EYEBROW_STYLE, color: "var(--color-accent)" }}>Awards</span>
          <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>{simSinceLine(arc.awards_since, "Recorded")}</span>
        </div>
        {arc.awards.length === 0 ? (
          <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>Awards start with the next week you play; earlier weeks were not recorded.</p>
        ) : (
          arc.awards.map((a) => (
            <div key={`${a.season_no}-${a.week}`} className="flex flex-col gap-2">
              <span className="text-xs font-extrabold" style={{ color: "var(--color-text-muted)" }}>{`Week ${a.week}`}</span>
              <SimAwardsList awards={a.items} youId={youId} onOpenPlayer={onOpenPlayer} />
            </div>
          ))
        )}
      </section>
      <section className={section} aria-label="Rivalry">
        <SimRivalryCard arc={arc} youName={youName} youId={youId} />
        {arc.rivals.length > 0 ? (
          <ul className="flex flex-col gap-1.5" aria-label="Head to head">
            {arc.rivals.map((r) => (
              <li key={r.team_id} className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0 break-words font-bold">{r.name}</span>
                <span className="shrink-0 tabular-nums" style={{ color: "var(--color-text-secondary)" }}>{`${r.w}-${r.l}${r.t ? `-${r.t}` : ""}`}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </div>
  );
}
