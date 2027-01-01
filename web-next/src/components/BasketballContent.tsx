"use client";

import { DeskColumns } from "@/components/ui/DeskColumns";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { LOAD_LOADING, loadFailed, loadRetrying, loadSucceeded, type LoadState } from "@/lib/loadState";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button, ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { InjuryChip } from "@/components/InjuryChip";
import { LoadingScreen } from "@/components/LoadingScreen";
import { PlayerLine } from "@/components/ui/PlayerLine";
import { BasketballFirstRun } from "@/components/BasketballFirstRun";
import { BasketballPickSheet } from "@/components/BasketballPickSheet";
import { ShowExplanationsLink } from "@/components/ShowExplanationsLink";
import { Sheet } from "@/components/ui/Sheet";
import { Surface } from "@/components/ui/kit";
import { useExperienceLevel } from "@/context/ExperienceLevelContext";
import { api } from "@/lib/api";
import { trackUse } from "@/lib/analytics";
import { userGet, userSet } from "@/lib/userStorage";
import { basketballData, isBasketballUnavailable, type BasketballPick, type BasketballWeek } from "@/lib/basketball";
import { BB_RECAP_COPY, BB_RECAP_PATH, bbWeekIsComplete } from "@/lib/basketballRecap";
import {
  BB_COPY,
  BB_FIRST_RUN_KEY,
  bbActionMessage,
  bbCardView,
  bbHeadline,
  bbIntro,
  bbIsAdvanced,
  bbPickOutcome,
  bbReplacePick,
  bbScreen,
  bbWeekLabel,
  bbWeekScore,
  type BbCardView,
} from "@/lib/basketballView";

import "./basketball.css";
import { LargeTitle } from "@/components/ui/TitleKit";

/** `null` data is the "not available" answer; a failed refresh keeps the week on screen (lib/loadState.ts). */
type Load = LoadState<BasketballWeek | null>;

function PlayerCard({ card, pick, onOpen }: { card: BbCardView; pick: BasketballPick; onOpen: (p: BasketballPick) => void }) {
  return (
    <div className={`bb-card glass-nested${card.status?.tone === "warn" ? " bb-card-warn" : ""}`} data-testid="basketball-card">
      <div className="bb-card-top">
        <div className="min-w-0 flex-1">
          <PlayerLine name={card.name} position={pick.pos} team={pick.team_id} />
        </div>
        {card.chip ? <InjuryChip chip={card.chip} /> : null}
      </div>
      {card.status ? (
        <p className={`bb-status bb-status-${card.status.tone} text-label font-bold`} data-testid="basketball-status">
          {card.status.text}
        </p>
      ) : null}
      {card.notice ? (
        <div className="bb-notice glass-nested" data-testid="basketball-notice">
          <p className="text-body-sm font-bold">{card.notice.title}</p>
          <p className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>
            {card.notice.body}
          </p>
        </div>
      ) : null}
      <div className="bb-card-pick">
        <div className="bb-card-main">
          <p className="text-body-sm font-bold">
            {card.headline}
            {card.sourceTag ? (
              <span className="text-caption font-bold" style={{ color: "var(--color-text-secondary)", marginLeft: 8 }}>
                {card.sourceTag}
              </span>
            ) : null}
          </p>
          {card.choices ? (
            <p className="text-caption" style={{ color: "var(--color-text-secondary)" }}>
              {card.choices}
            </p>
          ) : null}
          {card.reason ? (
            <p className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>
              {card.reason}
            </p>
          ) : null}
          {card.points ? (
            <p className="text-body-sm font-bold" style={{ color: card.pointsIsZero ? "var(--color-text-secondary)" : "var(--color-money)" }}>
              {card.points} points
            </p>
          ) : null}
          {card.note ? (
            <p className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>
              {card.note}
            </p>
          ) : null}
          {card.countdown ? <p className="bb-lock text-caption">{card.countdown}</p> : null}
        </div>
        {card.canAct ? (
          <Button variant="secondary" size="sm" aria-label={`${card.action}, ${card.name}`} onClick={() => onOpen(pick)}>
            {card.action}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** Basketball "My week": the per-player pick cards and the pick sheet. Mobile twin: screens/BasketballScreen.tsx. */
export function BasketballContent() {
  const { level } = useExperienceLevel();
  const [load, setLoad] = useState<Load>(LOAD_LOADING);
  const [open, setOpen] = useState<string | null>(null);
  const [info, setInfo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [firstRun, setFirstRun] = useState(false);
  const viewed = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const body = await api.basketball.getWeek();
      if (isBasketballUnavailable(body)) return setLoad(loadSucceeded(null));
      const week = basketballData(body);
      setLoad((cur) => (week ? loadSucceeded(week) : loadFailed(cur, BB_COPY.loadFailed)));
    } catch (e) {
      setLoad((cur) => loadFailed(cur, bbActionMessage(e) === BB_COPY.actionFailed ? BB_COPY.loadFailed : bbActionMessage(e)));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one read on mount
    void refresh();
  }, [refresh]);

  // An open tab re-reads when it comes back to the front, like the app does on every focus: lock countdowns and pick states
  // are the server's, so a pick that locked while the tab was in the background is not shown as changeable.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  useEffect(() => {
    if (load.status === "ready" && !viewed.current) {
      viewed.current = true;
      trackUse("basketball", "week_viewed");
      // First time here (never finished or skipped the cards): show them once the week is on screen.
      // eslint-disable-next-line react-hooks/set-state-in-effect -- storage only exists in the browser
      if (userGet(BB_FIRST_RUN_KEY) !== "1") setFirstRun(true);
    }
  }, [load.status]);

  const finishFirstRun = useCallback(() => {
    userSet(BB_FIRST_RUN_KEY, "1");
    setFirstRun(false);
  }, []);

  const run = useCallback(
    async (call: () => Promise<Parameters<typeof bbPickOutcome>[0]>, event: string) => {
      setBusy(true);
      setActionError("");
      try {
        const out = bbPickOutcome(await call());
        if ("pick" in out) {
          const next = out.pick;
          setLoad((cur) => (cur.status === "ready" && cur.data ? loadSucceeded(bbReplacePick(cur.data, next)) : cur));
          trackUse("basketball", event);
          setOpen(null);
        } else {
          setActionError(out.message);
          void refresh();
        }
      } catch (e) {
        setActionError(bbActionMessage(e));
        void refresh();
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );

  if (load.status === "loading") return <LoadingScreen label="My week" layout="list" wide />;
  if (load.status === "error") {
    return (
      <main className="page-shell page-shell-desk bb-scope">
        <ErrorState message={load.message} onRetry={() => { setLoad(LOAD_LOADING); void refresh(); }} />
      </main>
    );
  }
  if (!load.data) {
    return (
      <main className="page-shell page-shell-desk bb-scope">
        {load.refreshFailed ? <RefreshFailedStrip onRetry={() => { setLoad((cur) => loadRetrying(cur)); void refresh(); }} /> : null}
        <EmptyState title={BB_COPY.unavailableTitle} subtitle={BB_COPY.unavailableBody} centered />
      </main>
    );
  }

  const week = load.data;
  const screen = bbScreen(week);
  const openPick = open ? week.picks.find((p) => p.player_id === open) ?? null : null;
  const empty =
    screen === "no_season"
      ? { title: BB_COPY.noSeasonTitle, body: BB_COPY.noSeasonBody }
      : screen === "skip"
        ? { title: BB_COPY.skipTitle, body: BB_COPY.skipBody }
        : screen === "empty"
          ? { title: BB_COPY.emptyTitle, body: BB_COPY.emptyBody }
          : null;

  return (
    <main className="page-shell page-shell-desk bb-scope flex flex-col gap-3" data-testid="basketball-week">
      <div className="flex items-center justify-between gap-2">
        <LargeTitle>{BB_COPY.title}</LargeTitle>
        <Button variant="ghost" aria-label={BB_COPY.infoTitle} onClick={() => setInfo(true)}>
          How it works
        </Button>
      </div>
      {load.refreshFailed ? <RefreshFailedStrip onRetry={() => { setLoad((cur) => loadRetrying(cur)); void refresh(); }} /> : null}
      {empty ? (
        <EmptyState title={empty.title} subtitle={empty.body} centered />
      ) : (
        <DeskColumns
          sideSize="half"
          main={
        <>
          <Surface variant="primary" padding="lg">
            <p className="text-label font-bold" style={{ color: "var(--color-text-secondary)" }}>
              {bbWeekLabel(week.period)}
            </p>
            <p className="text-title font-bold">{bbHeadline(week.picks)}</p>
            <p className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>
              {bbIntro(level)}
            </p>
            {bbWeekScore(week, level) ? (
              <p className="text-body-sm font-bold" style={{ color: "var(--color-money)" }} data-testid="basketball-week-score">
                {bbWeekScore(week, level)}
              </p>
            ) : null}
          </Surface>
          {bbWeekIsComplete(week) && week.picks.some((p) => p.state === "settled") ? (
            <ButtonLink href={BB_RECAP_PATH} variant="secondary" fullWidth data-testid="basketball-recap-link">
              {BB_RECAP_COPY.entry}
            </ButtonLink>
          ) : null}
          <Surface padding="sm" className="flex flex-col gap-2">
            {week.picks.map((pick) => (
              <PlayerCard
                key={pick.player_id}
                pick={pick}
                card={bbCardView(pick, level)}
                onOpen={(p) => {
                  setActionError("");
                  setOpen(p.player_id);
                }}
              />
            ))}
          </Surface>
        </>
          }
          side={
        <>
          <Surface padding="md" className="flex flex-col gap-2" testId="basketball-rules">
            <h2 className="text-label font-bold" style={{ color: "var(--color-text-secondary)" }}>
              {BB_COPY.rulesTitle}
            </h2>
            {BB_COPY.rules.map((rule) => (
              <div key={rule.title} className="bb-notice glass-nested">
                <p className="text-body-sm font-bold">{rule.title}</p>
                <p className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>
                  {rule.body}
                </p>
              </div>
            ))}
          </Surface>
          {bbIsAdvanced(level) ? <ShowExplanationsLink /> : null}
        </>
          }
        />
      )}
      {firstRun && screen === "list" ? <BasketballFirstRun onDone={finishFirstRun} /> : null}
      {openPick ? (
        <BasketballPickSheet
          key={openPick.player_id}
          pick={openPick}
          busy={busy}
          error={actionError}
          onClose={() => setOpen(null)}
          onKeep={(id) => void run(() => api.basketball.keepPick(id), "pick_kept")}
          onChoose={(id, game) => void run(() => api.basketball.changePick(id, game), "pick_changed")}
        />
      ) : null}
      <Sheet open={info} onClose={() => setInfo(false)} title={BB_COPY.infoTitle} size="sm" className="bb-scope">
        <ul className="flex flex-col gap-2 text-body">
          {BB_COPY.infoLines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </Sheet>
    </main>
  );
}
