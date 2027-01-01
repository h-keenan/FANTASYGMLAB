"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/Button";
import { SeasonWrapped } from "@/components/SeasonWrapped";
import { TeamNameLink } from "@/components/TeamNameLink";
import { Sheet } from "@/components/ui/Sheet";
import { PhotoRow } from "@/components/ui/PhotoRow";
import { Tag } from "@/components/ui/Tag";
import { api, type TeamStance } from "@/lib/api";
import type { DirectionCheckinAction, DirectionCheckinPrompt } from "@/lib/directionCheckin";
import {
  SEASON_MOMENT_COPY,
  STANCE_CHOICES,
  halfwayEyebrow,
  playoffsStartView,
  regularSeasonEndView,
  seasonMomentKey,
  seasonOverView,
  stanceChoice,
  type SeasonCalendar,
  type SeasonSplashKind,
  type SplashView,
  type StandingsFacts,
  type StanceValue,
} from "@/lib/seasonMomentsView";
import { normalizeWrappedDeck, type WrappedDeck } from "@/lib/wrapped";
import { useRouter } from "@/lib/useAppRouter";
import { useRadioGroup } from "@/lib/useRadioGroup";

/**
 * One season-moment splash (lib/seasonMomentsView.ts decides which one is due): the halfway direction question, the
 * regular-season-complete recap, playoffs start, and season over. A shared Sheet, so it has a close control, closes on
 * Escape / backdrop / swipe, and never blocks the app. Every way out records the answer once per user, league and season
 * (POST .../direction-checkin, user_settings.settings: same store on every device).
 */
export function SeasonMomentSplash({
  leagueId,
  leagueName,
  kind,
  calendar,
  prompt,
  standings,
  onFinished,
}: {
  leagueId: string;
  leagueName: string;
  kind: SeasonSplashKind;
  calendar: SeasonCalendar;
  /** The server's midseason prompt (halfway only). */
  prompt: DirectionCheckinPrompt | null;
  /** Standings read for the playoff splashes. */
  standings: StandingsFacts | null;
  onFinished: () => void;
}) {
  const router = useRouter();
  const season = calendar.season ?? 0;
  const key = seasonMomentKey(season, kind);
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [wrapped, setWrapped] = useState<WrappedDeck | null>(null);
  const [rawWrapped, setRawWrapped] = useState<unknown>(undefined);
  const [selected, setSelected] = useState<StanceValue | null>(() => (stanceChoice(prompt?.stance)?.value as StanceValue | undefined) ?? null);
  const changed = useRef(false);
  const q = `?name=${encodeURIComponent(leagueName)}`;
  const base = encodeURIComponent(leagueId);

  useEffect(() => {
    if (kind !== "season_over") return;
    let cancelled = false;
    api
      .getLeagueWrapped(leagueId)
      .then((b) => {
        if (!cancelled) setRawWrapped(b.wrapped ?? null);
      })
      .catch(() => {
        if (!cancelled) setRawWrapped(null);
      });
    return () => {
      cancelled = true;
    };
  }, [kind, leagueId]);

  async function record(action: DirectionCheckinAction) {
    try {
      await api.answerDirectionCheckin(leagueId, key, action);
    } catch {
      // Only used to avoid asking again; the answer itself already took effect.
    }
  }

  function finish(action: DirectionCheckinAction, then?: () => void) {
    setOpen(false);
    void record(action);
    then?.();
    onFinished();
  }

  const dismiss = () => finish(changed.current ? "changed" : "dismissed");
  const radios = useRadioGroup(STANCE_CHOICES.findIndex((c) => c.value === selected), { selectOnMove: false });

  if (kind === "halfway") {
    const choice = stanceChoice(selected);
    const pick = async (value: StanceValue) => {
      if (value === selected || busy) return;
      const previous = selected;
      setSelected(value);
      setBusy(true);
      setError("");
      try {
        await api.setTeamStance(leagueId, value as TeamStance);
        changed.current = true;
      } catch {
        setSelected(previous);
        setError(SEASON_MOMENT_COPY.halfwaySaveError);
      } finally {
        setBusy(false);
      }
    };
    return (
      <Sheet
        open={open}
        onClose={dismiss}
        glass
        eyebrow={halfwayEyebrow(calendar.week, calendar.playoff_week_start)}
        title={SEASON_MOMENT_COPY.halfwayTitle}
        description={SEASON_MOMENT_COPY.halfwaySub}
        testId="season-moment-halfway"
        footer={
          <SplashFooter
            primary={SEASON_MOMENT_COPY.halfwayPrimary}
            onPrimary={() => finish(changed.current ? "changed" : "kept", () => router.push(`/gm-plan/${base}${q}`))}
            onNotNow={dismiss}
            foot={SEASON_MOMENT_COPY.halfwayFoot}
          />
        }
      >
        <div className="flex flex-col gap-3">
          <div {...radios.group} aria-label="Team stance" className="flex flex-col gap-2">
            {STANCE_CHOICES.map((c, stanceIndex) => {
              const active = c.value === selected;
              return (
                <button
                  key={c.value}
                  type="button"
                  {...radios.item(stanceIndex)}
                  disabled={busy}
                  onClick={() => void pick(c.value)}
                  className="flex min-h-[var(--touch-target-min)] items-center gap-3 px-3 py-2 text-left"
                  style={{
                    borderRadius: "var(--radius-card)",
                    border: `var(--border-width-default) solid ${active ? "var(--color-success)" : "var(--color-border)"}`,
                    background: active ? "color-mix(in srgb, var(--color-success) 14%, transparent)" : "var(--color-surface-primary)",
                  }}
                >
                  <span
                    aria-hidden
                    className="flex h-6 w-6 shrink-0 items-center justify-center"
                    style={{ borderRadius: "50%", border: `2px solid ${active ? "var(--color-success)" : "var(--color-border-strong)"}`, background: active ? "var(--color-success)" : "transparent", color: "var(--color-on-accent)" }}
                  >
                    {active ? <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5L20 7" /></svg> : null}
                  </span>
                  <span className="flex flex-col">
                    <span className="text-base font-bold">{c.label}</span>
                    <span className="text-sm" style={{ color: "var(--color-text-secondary)" }}>{c.tagline}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <Note label={SEASON_MOMENT_COPY.changesLabel} text={choice ? choice.changes : SEASON_MOMENT_COPY.halfwayPickFirst} />
          {error ? <p className="m-0 text-xs" role="alert" style={{ color: "var(--color-warning)" }}>{error}</p> : null}
        </div>
      </Sheet>
    );
  }

  let view: SplashView | null = null;
  if (kind === "regular_season_end" && standings) view = regularSeasonEndView(calendar, standings);
  else if (kind === "playoffs_start" && standings) view = playoffsStartView(calendar, standings);
  else if (kind === "season_over" && rawWrapped !== undefined) view = seasonOverView(calendar, rawWrapped);

  async function primary() {
    if (!view) return;
    if (kind === "season_over") {
      const deck = normalizeWrappedDeck(rawWrapped);
      setOpen(false);
      void record("kept");
      if (deck) setWrapped(deck);
      else onFinished();
      return;
    }
    const dest = kind === "playoffs_start" ? `/matchup/${base}${q}` : `/league-rankings/${base}${q}`;
    finish("kept", () => router.push(dest));
  }

  if (wrapped) return <SeasonWrapped deck={wrapped} itemId={leagueId} onClose={() => { setWrapped(null); onFinished(); }} />;
  if (!view) return null;

  return (
    <Sheet
      open={open}
      onClose={dismiss}
      glass
      eyebrow={view.eyebrow}
      title={view.title}
      description={view.sub || undefined}
      testId={`season-moment-${kind}`}
      footer={<SplashFooter primary={view.primary} onPrimary={() => void primary()} onNotNow={dismiss} foot={view.foot} />}
    >
      <div className="flex flex-col gap-3">
        {view.tiles.length > 0 ? (
          <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.min(view.tiles.length, 3)}, minmax(0, 1fr))` }}>
            {view.tiles.map((t) => (
              <div key={t.label} className="flex flex-col gap-1 p-3" style={{ borderRadius: "var(--radius-card)", border: "var(--border-width-default) solid var(--color-border)", background: "var(--color-surface-primary)" }}>
                <span className="text-xl font-extrabold" style={t.tone === "positive" ? { color: "var(--color-success)" } : undefined}>{t.value}</span>
                <span className="text-sm" style={{ color: "var(--color-text-secondary)" }}>{t.label}</span>
              </div>
            ))}
          </div>
        ) : null}
        {view.teams.length > 0 ? (
          <div className="flex flex-col" style={{ borderRadius: "var(--radius-card)", border: "var(--border-width-default) solid var(--color-border)", background: "var(--color-surface-primary)" }}>
            {view.teams.map((t, i) => (
              <div key={`${t.name}-${i}`} className="flex items-center gap-3 p-3" style={i > 0 ? { borderTop: "var(--border-width-default) solid var(--color-border)" } : undefined}>
                <span className="flex min-w-0 flex-1 flex-col">
                  <TeamNameLink leagueId={leagueId} leagueName={leagueName} rosterId={t.rosterId} name={t.name} avatarUrl={t.avatarId} showAvatar avatarSize={44} className="text-base font-bold" />
                  <span className="text-sm" style={{ color: "var(--color-text-secondary)" }}>{t.sub}</span>
                </span>
                <Tag label={t.tag} tone={t.tagTone} />
              </div>
            ))}
          </div>
        ) : null}
        {view.player ? (
          <div className="px-3" style={{ borderRadius: "var(--radius-card)", border: "var(--border-width-default) solid var(--color-border)", background: "var(--color-surface-primary)" }}>
            <PhotoRow
              title={view.player.name}
              sub={SEASON_MOMENT_COPY.seasonOverMvpLabel}
              photo={{ playerId: view.player.playerId, name: view.player.name, position: view.player.position, team: view.player.team }}
              tags={view.player.position ? [{ label: view.player.position, tone: "neutral" }] : undefined}
              last
            />
          </div>
        ) : null}
        {view.note ? <Note label={view.noteLabel ?? ""} text={view.note} /> : null}
      </div>
    </Sheet>
  );
}

function Note({ label, text }: { label: string; text: string }) {
  return (
    <div className="flex flex-col gap-1 p-3" style={{ borderRadius: "var(--radius-card)", border: "var(--border-width-default) solid var(--color-border)", background: "var(--color-surface-primary)" }}>
      {label ? <span className="text-label font-semibold" style={{ color: "var(--color-text-muted)" }}>{label}</span> : null}
      <span className="text-base font-semibold">{text}</span>
    </div>
  );
}

function SplashFooter({ primary, onPrimary, onNotNow, foot }: { primary: string; onPrimary: () => void; onNotNow: () => void; foot?: string | null }): ReactNode {
  return (
    <div className="flex flex-col gap-2">
      <Button fullWidth onClick={onPrimary}>{primary}</Button>
      <Button fullWidth variant="ghost" onClick={onNotNow}>{SEASON_MOMENT_COPY.notNow}</Button>
      {foot ? <p className="m-0 text-center text-sm" style={{ color: "var(--color-text-secondary)" }}>{foot}</p> : null}
    </div>
  );
}
