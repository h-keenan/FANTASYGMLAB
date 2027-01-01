"use client";

import { DeskColumns } from "@/components/ui/DeskColumns";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { LOAD_LOADING, loadFailed, loadRetrying, loadSucceeded, type LoadState } from "@/lib/loadState";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button, ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { LoadingScreen } from "@/components/LoadingScreen";
import { PlayerLine } from "@/components/ui/PlayerLine";
import { Surface } from "@/components/ui/kit";
import { trackUse } from "@/lib/analytics";
import { api } from "@/lib/api";
import { basketballData, isBasketballUnavailable, type BasketballWeek } from "@/lib/basketball";
import { BB_PATH } from "@/lib/basketballView";
import { BB_RECAP_COPY, bbBuildRecap, bbRecapShareLines, type BbRecap } from "@/lib/basketballRecap";
import { shortPlayerName } from "@/lib/playerNameDisplay";
import { shareCardCacheKey } from "@/lib/shareCard/cacheKey";
import { useShareImage } from "@/lib/useShareImage";
import { LargeTitle } from "@/components/ui/TitleKit";

/** `null` data is the "not available" answer; a failed refresh keeps the recap on screen (lib/loadState.ts). */
type Load = LoadState<BasketballWeek | null>;

const chip = "text-caption font-bold rounded-full border px-2";

function ShareButton({ recap }: { recap: BbRecap }) {
  const text = useMemo(() => bbRecapShareLines(recap, shortPlayerName).join("\n"), [recap]);
  const share = useShareImage({
    cacheKey: shareCardCacheKey({ basketballRecap: recap }),
    build: async () => {
      const { renderBasketballRecapCardBlob } = await import("@/lib/shareCard/clientRender");
      return renderBasketballRecapCardBlob(recap);
    },
    filename: BB_RECAP_COPY.shareFilename,
    text,
    title: BB_RECAP_COPY.shareTitle,
    itemKind: "basketball_week_recap",
  });
  const onClick = () => {
    trackUse("basketball", "recap_shared");
    share.onClick();
  };
  return (
    <div className="flex items-center gap-2">
      <Button variant="primary" onClick={onClick} disabled={share.busy}>
        {share.label(BB_RECAP_COPY.share)}
      </Button>
      {share.status ? (
        <span role="status" className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          {share.status}
        </span>
      ) : null}
    </div>
  );
}

/** Basketball week recap, built only from settled picks. Mobile twin: screens/BasketballRecapScreen.tsx. */
export function BasketballRecap() {
  const [load, setLoad] = useState<Load>(LOAD_LOADING);
  const viewed = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const body = await api.basketball.getWeek();
      if (isBasketballUnavailable(body)) return setLoad(loadSucceeded(null));
      const week = basketballData(body);
      setLoad((cur) => (week ? loadSucceeded(week) : loadFailed(cur, BB_RECAP_COPY.loadFailed)));
    } catch {
      setLoad((cur) => loadFailed(cur, BB_RECAP_COPY.loadFailed));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one read on mount
    void refresh();
  }, [refresh]);

  const recap = useMemo(() => (load.status === "ready" && load.data ? bbBuildRecap(load.data, shortPlayerName) : null), [load]);

  useEffect(() => {
    if (recap && !viewed.current) {
      viewed.current = true;
      trackUse("basketball", "recap_viewed");
    }
  }, [recap]);

  if (load.status === "loading") return <LoadingScreen label={BB_RECAP_COPY.title} layout="list" wide />;
  if (load.status === "error") {
    return (
      <main className="page-shell page-shell-desk">
        <ErrorState message={BB_RECAP_COPY.loadFailed} onRetry={() => { setLoad(LOAD_LOADING); void refresh(); }} />
      </main>
    );
  }
  if (!load.data) {
    return (
      <main className="page-shell page-shell-desk">
        {load.refreshFailed ? <RefreshFailedStrip onRetry={() => { setLoad((cur) => loadRetrying(cur)); void refresh(); }} /> : null}
        <EmptyState title={BB_RECAP_COPY.unavailableTitle} subtitle={BB_RECAP_COPY.unavailableBody} centered />
      </main>
    );
  }

  return (
    <main className="page-shell page-shell-desk flex flex-col gap-3" data-testid="basketball-recap">
      <div className="flex items-center justify-between gap-2">
        <LargeTitle>{BB_RECAP_COPY.title}</LargeTitle>
        <ButtonLink href={BB_PATH} variant="ghost">
          {BB_RECAP_COPY.back}
        </ButtonLink>
      </div>
      {load.refreshFailed ? <RefreshFailedStrip onRetry={() => { setLoad((cur) => loadRetrying(cur)); void refresh(); }} /> : null}
      {!recap ? (
        <EmptyState title={BB_RECAP_COPY.emptyTitle} subtitle={BB_RECAP_COPY.emptyBody} centered />
      ) : (
        <DeskColumns
          sideSize="half"
          main={
        <>
          <Surface variant="primary" padding="lg">
            <p className="text-label font-bold" style={{ color: "var(--color-text-secondary)" }}>
              {recap.weekLabel || BB_RECAP_COPY.yourWeek}
            </p>
            <p className="flex flex-wrap items-baseline gap-2">
              <span className="text-display font-bold" data-testid="basketball-recap-total">
                {recap.total}
              </span>
              <span className="text-body-sm font-bold" style={{ color: "var(--color-text-secondary)" }}>
                {recap.countLabel}
              </span>
            </p>
            <p className="text-body-sm" style={{ color: "var(--color-text-secondary)" }} data-testid="basketball-recap-average">
              {recap.average}
            </p>
          </Surface>
          <Surface padding="sm" className="flex flex-col">
            {recap.rows.map((row, index) => (
              <div key={row.playerId} className="flex flex-col gap-1 px-1 py-3" style={index < recap.rows.length - 1 ? { borderBottom: "1px solid var(--color-border-subtle, var(--color-border))" } : undefined} data-testid="basketball-recap-row">
                <PlayerLine name={row.name} position={row.pos} team={row.team} detail={row.game} value={row.pointsText} />
                {row.best || row.repicked ? (
                  <div className="flex gap-2">
                    {row.best ? (
                      <span className={chip} style={{ color: "var(--color-premium)", borderColor: "var(--color-premium)" }}>
                        {BB_RECAP_COPY.bestPick}
                      </span>
                    ) : null}
                    {row.repicked ? (
                      <span className={chip} style={{ color: "var(--color-text-secondary)", borderColor: "var(--color-border-strong)" }}>
                        {BB_RECAP_COPY.repicked}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ))}
          </Surface>
        </>
          }
          side={
        <>
          {recap.lesson ? (
            <Surface padding="md" testId="basketball-recap-lesson">
              <h2 className="text-label font-bold" style={{ color: "var(--color-accent)" }}>
                {BB_RECAP_COPY.lessonTitle}
              </h2>
              <p className="text-body">{recap.lesson}</p>
            </Surface>
          ) : null}
          <ShareButton recap={recap} />
        </>
          }
        />
      )}
    </main>
  );
}
