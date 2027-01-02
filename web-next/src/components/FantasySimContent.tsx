"use client";

import { DeskColumns } from "@/components/ui/DeskColumns";
import { TERMS } from "@/lib/terms";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { AccentCard } from "@/components/AccentCard";
import { Button, ButtonLink } from "@/components/Button";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { toUserErrorMessage } from "@/lib/errorMessages";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { PageTitle } from "@/components/PageTitle";
import { PremiumUpsellCard } from "@/components/PremiumUpsellCard";
import { SectionHeading } from "@/components/SectionHeading";
import { SkeletonCard } from "@/components/Skeleton";
import { ToneBadge } from "@/components/ToneBadge";
import { LeagueTeamPicker } from "@/components/LeagueTeamPicker";
import { api } from "@/lib/api";
import { userGet, userRemove, userSet } from "@/lib/userStorage";
import {
  SIM_DISCLAIMER,
  SIM_GAME_CARD,
  SIM_LABEL,
  isSimOffError,
  simFactorImpact,
  simFactorIsGood,
  simFactorKindLabel,
  simFactorsIntro,
  simFormatCurrent,
  simFormatPercent,
  simGate,
  simHeadline,
  simNoteMessages,
  simOddsTone,
  simOrdinal,
  simReasonIsProblem,
  simReasonMessage,
  simReasonNeedsTeamPick,
  simScopeLine,
  simTeamChoiceKey,
  SIM_TEAM_PICK,
  simUnavailableCopy,
  type SimForecastResponse,
  type SimTone,
  type SimUnavailableCause,
  type SimUpsell,
} from "@/lib/simPresentation";

type Phase =
  | { kind: "loading" }
  | { kind: "unavailable"; cause: SimUnavailableCause }
  | { kind: "premium"; upsell: SimUpsell | null }
  | { kind: "notice"; message: string }
  | { kind: "problem"; message: string }
  | { kind: "pick" }
  | { kind: "ready"; data: SimForecastResponse }
  | { kind: "error"; message: string };

const TONE_COLOR: Record<SimTone, string> = {
  success: "var(--color-success)",
  accent: "var(--color-accent)",
  warning: "var(--color-warning)",
  danger: "var(--color-danger)",
};

function errorText(error: unknown, fallback: string): string {
  if (typeof error === "object" && error !== null) {
    const e = error as { status?: number; code?: string; message?: string };
    if (e.status === 503 || e.code === "server_busy") return "The forecast is busy right now. Try again in a few seconds.";
  }
  return toUserErrorMessage(error, fallback);
}

function SimBanner({ scope }: { scope: string }) {
  return (
    <div role="note" className="flex flex-col gap-1 text-xs" style={{ color: "var(--color-text-secondary)" }}>
      <span className="flex items-center gap-2">
        <ToneBadge label={SIM_LABEL} color="var(--color-accent)" size="xs" />
        <span className="font-semibold">{scope}</span>
      </span>
      <span>{SIM_DISCLAIMER}</span>
    </div>
  );
}

function ForecastSkeleton() {
  return (
    <div className="flex flex-col gap-4" role="status" aria-label="Building your forecast">
      <DeskColumns sideSize="half" main={<><SkeletonCard lines={4} /><SkeletonCard lines={3} /></>} side={<SkeletonCard lines={5} />} />
    </div>
  );
}

function Shell({ children, desk = false }: { children: React.ReactNode; desk?: boolean }) {
  return (
    <main className={desk ? "page-shell page-shell-desk" : "page-shell"}>
      <PageTitle page={TERMS.seasonForecast} />
      {children}
    </main>
  );
}

export function FantasySimContent({ leagueId, leagueName }: { leagueId: string; leagueName: string }) {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [picked, setPicked] = useState("");
  // A "Refresh forecast" that failed while a forecast is on screen: the forecast stays and the strip says so.
  const [refreshFailed, setRefreshFailed] = useState(false);
  // A "Refresh forecast" read in flight with the old forecast still on screen: the button spins until the answer lands.
  const [refreshing, setRefreshing] = useState(false);
  // The forecast on screen when "Change team" opened the picker, so Cancel can bring it straight back.
  const resumePhase = useRef<Phase | null>(null);
  const [canCancelPick, setCanCancelPick] = useState(false);
  const phaseRef = useRef(phase);
  const refreshingRef = useRef(false);
  // Layout effects: a tap the instant the forecast is drawn must already see it, or the refresh would drop it for the loading screen.
  useLayoutEffect(() => {
    refreshingRef.current = refreshing;
    phaseRef.current = phase;
  });
  const choiceKey = simTeamChoiceKey(leagueId);

  useEffect(() => {
    let cancelled = false;
    const rosterId = picked || userGet(choiceKey) || "";
    (rosterId ? api.getSimForecast(leagueId, rosterId) : api.getSimForecast(leagueId))
      .then((data) => {
        if (cancelled) return;
        const gate = simGate(data);
        if (gate.kind === "premium") return setPhase({ kind: "premium", upsell: gate.upsell });
        if (gate.kind === "unavailable") return setPhase({ kind: "unavailable", cause: gate.cause });
        if (simReasonNeedsTeamPick(data.reason)) {
          if (rosterId) userRemove(choiceKey); // a saved pick that no longer fits this league
          setPicked("");
          return setPhase({ kind: "pick" });
        }
        if (data.reason || !data.forecast) {
          const message = simReasonMessage(data.reason) || "We could not build your forecast. Try again.";
          return setPhase(simReasonIsProblem(data.reason) || !data.reason ? { kind: "problem", message } : { kind: "notice", message });
        }
        setRefreshFailed(false);
        setPhase({ kind: "ready", data });
      })
      .catch((error) => {
        if (cancelled) return;
        if (isSimOffError(error)) setPhase({ kind: "unavailable", cause: "off" });
        else if (phaseRef.current.kind === "ready") setRefreshFailed(true);
        else setPhase({ kind: "error", message: errorText(error, "Could not build your season forecast.") });
      })
      .finally(() => {
        if (!cancelled) setRefreshing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [leagueId, attempt, picked, choiceKey]);

  const refresh = useCallback(() => {
    // With a forecast on screen, a re-read keeps it (a failure only flags the strip); otherwise start from loading.
    if (refreshingRef.current) return;
    setRefreshFailed(false);
    if (phaseRef.current.kind !== "ready") setPhase({ kind: "loading" });
    else {
      refreshingRef.current = true;
      setRefreshing(true);
    }
    setAttempt((n) => n + 1);
  }, []);

  if (phase.kind === "loading") {
    return (
      <Shell desk>
        <p className="text-sm font-semibold" role="status">
          Playing out the rest of your season…
        </p>
        <ForecastSkeleton />
      </Shell>
    );
  }
  if (phase.kind === "error") return <ErrorState message={phase.message} onRetry={refresh} />;
  if (phase.kind === "premium") {
    return (
      <PremiumUpsellCard
        kicker={TERMS.seasonForecast}
        leagueName={leagueName}
        upsell={phase.upsell}
        fallbackTitle="See your season forecast"
        fallbackBody="Season Forecast is a Pro feature in your GM Plan: one tap shows your playoff odds, projected record and finish, title odds, and the moves and games that swing your season. Go Pro to unlock it."
      />
    );
  }
  if (phase.kind === "unavailable") {
    const copy = simUnavailableCopy();
    return (
      <Shell>
        <EmptyState title={copy.title} subtitle={copy.subtitle} />
      </Shell>
    );
  }
  if (phase.kind === "pick") {
    return (
      <Shell>
        <LeagueTeamPicker
          leagueId={leagueId}
          onPick={(rosterId) => {
            userSet(choiceKey, rosterId);
            resumePhase.current = null;
            setCanCancelPick(false);
            setPhase({ kind: "loading" });
            setPicked(rosterId);
            setAttempt((n) => n + 1); // the same team picked again still reads again
          }}
        />
        {canCancelPick ? (
          <Button
            variant="ghost"
            onClick={() => {
              const back = resumePhase.current;
              resumePhase.current = null;
              setCanCancelPick(false);
              if (back) setPhase(back);
            }}
          >
            Cancel
          </Button>
        ) : null}
      </Shell>
    );
  }
  if (phase.kind === "problem") {
    // A failure or an unresolved team: the shared error state with Try again under the page's own title, no promo under it.
    return (
      <Shell>
        <ErrorState bare message={phase.message} onRetry={refresh} />
      </Shell>
    );
  }
  if (phase.kind === "notice") {
    // Honest "nothing to forecast yet" (season over, odds not ready): the promo belongs here.
    return (
      <Shell>
        <p role="alert" className="text-sm" style={{ color: "var(--color-warning)" }}>
          {phase.message}
        </p>
        <Button variant="secondary" onClick={refresh}>
          Try again
        </Button>
        <GameCard />
      </Shell>
    );
  }

  const { data } = phase;
  const forecast = data.forecast!;
  const tone = TONE_COLOR[simOddsTone(forecast.odds.playoffs)];
  const noteLines = simNoteMessages(data.notes);
  const tiles: Array<[string, string, string?]> = [
    ["Playoff odds", simFormatPercent(forecast.odds.playoffs), `${forecast.odds.playoff_spots} teams make it`],
    ["Championship odds", simFormatPercent(forecast.odds.title), forecast.odds.eliminated ? "Out of reach" : "Win the title"],
    ["Projected record", forecast.record.projected, "Median of the shared playoff-odds simulation"],
    ["Projected finish", simOrdinal(forecast.finish.median), `of ${forecast.finish.teams} teams`],
  ];

  return (
    <Shell desk>
      <DeskColumns
        sideSize="half"
        main={
      <>
      {refreshFailed ? <RefreshFailedStrip onRetry={refresh} /> : null}
      <SimBanner scope={simScopeLine(forecast, data.mode, data.as_of)} />

      <AccentCard accent={tone} glow>
        <div className="flex items-center gap-4">
          <div
            aria-label={`Playoff odds ${simFormatPercent(forecast.odds.playoffs)}`}
            className="flex items-center justify-center font-extrabold shrink-0"
            style={{ width: 88, height: 88, borderRadius: "var(--radius-pill)", color: tone, fontSize: "var(--text-headline)", background: `color-mix(in srgb, ${tone} 15%, transparent)`, boxShadow: `inset 0 0 0 2px ${tone}` }}
          >
            {simFormatPercent(forecast.odds.playoffs)}
          </div>
          <div className="flex flex-col gap-1 min-w-0">
            <span className="text-xs  font-bold" style={{ color: "var(--color-text-muted)" }}>
              {leagueName}
            </span>
            <span className="text-lg font-bold break-words">{forecast.team.name}</span>
            <span className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
              Now {simFormatCurrent(forecast.current)}
            </span>
          </div>
        </div>
        <p className="text-sm font-semibold">{simHeadline(forecast)}</p>
      </AccentCard>

      <div className="grid grid-cols-2 gap-2">
        {tiles.map(([label, value, sub]) => (
          <div key={label} className="glass-surface p-3 flex flex-col gap-1">
            <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
              {label}
            </span>
            <span className="text-lg font-bold">{value}</span>
            {sub ? (
              <span className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
                {sub}
              </span>
            ) : null}
          </div>
        ))}
      </div>
      </>
        }
        side={
      <>
      <section className="flex flex-col gap-3" aria-labelledby="sim-swing">
        <SectionHeading id="sim-swing" note={simFactorsIntro(forecast.swing_factors)}>
          What swings your season
        </SectionHeading>
        {forecast.swing_factors.map((factor, index) => {
          const good = simFactorIsGood(factor);
          return (
            <AccentCard key={`${factor.kind}-${index}`} accent={factor.small ? "var(--color-border-strong)" : good ? "var(--color-success)" : "var(--color-warning)"} compact>
              <div className="flex items-center gap-2 flex-wrap">
                <ToneBadge label={simFactorKindLabel(factor.kind)} color={factor.small ? "var(--color-border-strong)" : good ? "var(--color-success)" : "var(--color-warning)"} size="xs" />
                <span className="text-xs font-bold">{simFactorImpact(factor)}</span>
              </div>
              <p className="text-sm font-bold">{factor.title}</p>
              <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
                {factor.detail}
              </p>
            </AccentCard>
          );
        })}
      </section>

      <GameCard />

      <Button variant="ghost" loading={refreshing} onClick={refresh}>
        Refresh forecast
      </Button>
      {picked || userGet(choiceKey) ? (
        <Button
          variant="ghost"
          onClick={() => {
            // The saved team stays until a new one is chosen (the picker writes it); Cancel keeps it.
            resumePhase.current = phase;
            setCanCancelPick(true);
            setPhase({ kind: "pick" });
          }}
        >
          {SIM_TEAM_PICK.change}
        </Button>
      ) : null}
      {noteLines.length > 0 ? (
        <ul className="text-xs flex flex-col gap-1" style={{ color: "var(--color-text-muted)" }}>
          {noteLines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
      </>
        }
      />
    </Shell>
  );
}

function GameCard() {
  return (
    <AccentCard accent="var(--color-premium)">
      <SectionHeading note={SIM_GAME_CARD.body}>{SIM_GAME_CARD.title}</SectionHeading>
      <ButtonLink href="/gm-game" variant="secondary" fullWidth>
        {SIM_GAME_CARD.action}
      </ButtonLink>
    </AccentCard>
  );
}
