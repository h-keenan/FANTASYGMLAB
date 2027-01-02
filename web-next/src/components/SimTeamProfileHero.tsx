"use client";

import { useEffect, useMemo, useState } from "react";

import { SimFaceTile } from "@/components/SimHomeParts";
import { SimTeamLink, simToneColor, type SimCtx } from "@/components/SimGameParts";
import { SimTeamLogo } from "@/components/SimTeamIdentity";
import { ToneBadge } from "@/components/ToneBadge";
import { Delta } from "@/components/ui/Delta";
import { simFetchOnce } from "@/lib/simFetchOnce";
import { api } from "@/lib/api";
import { crestTeamColor } from "@/lib/simCrest";
import { simStreakText, simFaceMeta, simCoreScorers, simHeroModel, simRivals, simTeamIdentityCaption } from "@/lib/simHomeView";
import { simTeamNameMap, type SimGamePlayer, type SimHomeResponse, type SimLeagueResponse } from "@/lib/simGame";

const EYEBROW = { letterSpacing: "var(--letter-spacing-badge)" } as const;

function Stat({ value, label, tone }: { value: string; label: string; tone?: "success" | "accent" | "warning" }) {
  return (
    <div className="flex flex-1 flex-col items-center gap-0.5 px-1 py-3">
      <span className="whitespace-nowrap text-headline min-[360px]:text-display font-extrabold leading-none tabular-nums" style={{ color: tone ? simToneColor(tone) : undefined }}>{value}</span>
      <span className="text-caption font-extrabold " style={{ ...EYEBROW, color: "var(--color-text-muted)" }}>{label}</span>
    </div>
  );
}

/**
 * The Team tab's identity header (sim-1): crest and colours, name, season, streak / rank / points chips, a record - point diff -
 * wins-over-the-cut strip, the rivals around you (next opponent, the spots above and below, who beat you) and your core scorers
 * with faces. All from Home, the league scores and your roster; rows the engine cannot support (head-to-head history across
 * seasons, a rank-by-week line) are not drawn.
 */
export function SimTeamProfileHero({ ctx, roster, weekLine }: { ctx: SimCtx; roster: SimGamePlayer[]; weekLine?: string }) {
  const { gameId, game } = ctx;
  const [home, setHome] = useState<SimHomeResponse | null>(null);
  const [league, setLeague] = useState<SimLeagueResponse | null>(null);
  useEffect(() => {
    let cancelled = false;
    simFetchOnce(`home:${gameId}:${ctx.tick}`, () => Promise.resolve(api.getSimHome(gameId))).then((b) => { if (!cancelled && b && !b.reason) setHome(b); }).catch(() => undefined);
    simFetchOnce(`league:${gameId}:${ctx.tick}`, () => Promise.resolve(api.getSimLeague(gameId))).then((b) => { if (!cancelled && b && !b.reason) setLeague(b); }).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [gameId, ctx.tick]);

  const name = game.you?.name ?? "Your team";
  const hero = simHeroModel({ name, teamId: game.you?.team_id, home, week: game.week, regularWeeks: game.settings.regular_weeks, fallbackRecord: game.you });
  const names = useMemo(() => ({ ...simTeamNameMap(league?.teams), ...Object.fromEntries((home?.standings?.rows ?? []).map((r) => [r.team_id, r.name])) }), [league?.teams, home?.standings?.rows]);
  const rivals = simRivals({ standings: home?.standings?.rows ?? league?.standings, schedule: league?.schedule, youId: game.you?.team_id, nextOpponentId: home?.matchup?.opponent?.team_id ?? null, names });
  const core = simCoreScorers(roster);
  const tint = crestTeamColor(name, hero.team_id);
  const diff = hero.pointDiff;
  return (
    <section className="flex flex-col gap-3" aria-label="Team identity" data-testid="sim-team-identity">
      <div className="glass-surface flex flex-col overflow-hidden enter-rise" style={{ background: `linear-gradient(160deg, color-mix(in srgb, ${tint} 24%, var(--color-surface)) 0%, var(--color-surface) 70%)`, boxShadow: `0 0 28px -10px color-mix(in srgb, ${tint} 55%, transparent)` }}>
        <div className="flex flex-col items-center gap-2 px-4 pt-5 text-center">
          <SimTeamLogo name={name} seat={hero.team_id} size="sheet" label />
          <span className="text-label font-extrabold " style={{ ...EYEBROW, color: "color-mix(in srgb, var(--color-accent) 70%, var(--color-text-primary))" }}>{simTeamIdentityCaption(hero)}</span>
          <h2 className="break-words text-headline font-extrabold leading-tight" style={{ textWrap: "balance" }}>{name}</h2>
          <div className="flex flex-wrap items-center justify-center gap-1.5 pb-3">
            {hero.streak ? <span data-testid="sim-team-streak"><ToneBadge label={simStreakText(hero.streak.signed)} color={hero.streak.signed > 0 ? "var(--color-success)" : "var(--color-warning)"} size="sm" /></span> : null}
            {hero.rankLabel ? <ToneBadge label={hero.rankLabel} color="var(--color-accent)" size="sm" /> : null}
            {hero.pointsLine ? <ToneBadge label={hero.pointsLine} color="var(--color-premium)" size="sm" /> : null}
          </div>
          {weekLine ? <p className="pb-3 text-xs" style={{ color: "var(--color-text-secondary)" }} data-testid="sim-team-weekline">{weekLine}</p> : null}
        </div>
        <div className="flex" style={{ borderTop: "var(--border-width-default) solid var(--color-border)" }}>
          <Stat value={hero.record ?? "-"} label="Record" />
          <div className="flex flex-1 flex-col items-center gap-0.5 px-1 py-3" style={{ borderLeft: "var(--border-width-default) solid var(--color-border)" }}>
            {typeof diff === "number" && diff !== 0 ? <Delta value={diff} decimals={0} className="whitespace-nowrap text-headline min-[360px]:text-display leading-none" testId="sim-team-diff" /> : <span className="text-headline min-[360px]:text-display font-extrabold leading-none">{typeof diff === "number" ? "0" : "-"}</span>}
            <span className="text-caption font-extrabold " style={{ ...EYEBROW, color: "var(--color-text-muted)" }}>Point diff</span>
          </div>
          <div className="flex flex-1 flex-col items-center gap-0.5 px-1 py-3" style={{ borderLeft: "var(--border-width-default) solid var(--color-border)" }}>
            {hero.playoff ? <span className="text-headline min-[360px]:text-display font-extrabold leading-none whitespace-nowrap" style={{ color: simToneColor(hero.playoff.tone) }}>{hero.playoff.label}</span> : <span className="text-headline min-[360px]:text-display font-extrabold leading-none">-</span>}
            <span className="text-caption font-extrabold " style={{ ...EYEBROW, color: "var(--color-text-muted)" }}>Playoff cut</span>
          </div>
        </div>
      </div>

      {rivals.length > 0 ? (
        <section className="glass-surface flex flex-col gap-2 p-4" aria-label="Rivals" data-testid="sim-team-rivals">
          <span className="text-label font-extrabold " style={{ ...EYEBROW, color: "var(--color-premium)" }}>Rivals</span>
          <ul className="flex flex-col gap-2">
            {rivals.map((r) => (
              <li key={r.teamId} className="flex items-center gap-3">
                <SimTeamLink teamId={r.teamId} name={r.name} size="card" hideName />
                <span className="flex min-w-0 flex-1 flex-col leading-tight">
                  <span className="break-words text-sm font-extrabold">{r.name}</span>
                  <span className="text-xs" style={{ color: "var(--color-text-secondary)" }}>{r.line}</span>
                </span>
                <ToneBadge label={r.tag} color={simToneColor(r.tag === "Chasing" ? "warning" : r.tag === "Revenge" ? "warning" : "accent")} size="sm" />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {core.length > 0 ? (
        <section className="glass-surface flex flex-col gap-2 p-4" aria-label="Your core" data-testid="sim-team-core">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-label font-extrabold " style={{ ...EYEBROW, color: "var(--color-accent)" }}>Your core</span>
            <span className="text-caption" style={{ color: "var(--color-text-muted)" }}>Top scorers this season</span>
          </div>
          <ul className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-2 gap-y-2">
            {core.map((p) => (
              <li key={p.id} className="flex min-w-0">
                <SimFaceTile player={p} size={44} onOpen={ctx.openPlayer} meta={simFaceMeta(p)} row />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </section>
  );
}
