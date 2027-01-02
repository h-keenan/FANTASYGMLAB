"use client";

import { Fragment, useCallback, useEffect, useState } from "react";

import { Button, ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { SectionHeading } from "@/components/SectionHeading";
import { SkeletonCard } from "@/components/Skeleton";
import { CutLine, YouWash, muted } from "@/components/SimLeagueParts";
import { SimTeamLogo } from "@/components/SimTeamIdentity";
import { DeskColumns } from "@/components/ui/DeskColumns";
import { ListRow } from "@/components/ui/ListRow";
import { Surface } from "@/components/ui/Surface";
import { api } from "@/lib/api";
import {
  GAUNTLET_BACK,
  GAUNTLET_NIGHT_EMPTY,
  GAUNTLET_NIGHT_ERROR,
  GAUNTLET_NIGHT_MORE_ERROR,
  GAUNTLET_NOT_OPEN,
  GAUNTLET_PATH,
  NIGHT_PAGE_SIZE,
  asNightBoard,
  cutAfter,
  cutLineText,
  gauntletReasonMessage,
  mergeNightRows,
  nextNightPage,
  nightMixLine,
  nightRowAria,
  nightRowKey,
  nightRowSubtitle,
  nightScoreText,
  nightStatusLine,
  pinnedNightMe,
  placeAgainstLine,
  type GauntletNightResponse,
  type GauntletNightRow,
} from "@/lib/simGauntlet";
import { subtitleWith } from "@/lib/simUsername";
import { isLeaguesOff } from "@/lib/simLeagues";
import { simErrorText } from "@/lib/simErrorText";
import { useLatestGate } from "@/lib/useLatestGate";

/**
 * One knockout night across every pool: the board, paged, with the cut line, and your own row always findable (pinned on top until its page
 * has loaded). Mobile twin: SimGauntletViews.tsx. Words and helpers: lib/simGauntlet.ts. AI GMs say so on their row; nothing calls them people.
 */
function Row({ row }: { row: GauntletNightRow }) {
  return (
    <YouWash on={row.is_you}>
      <ListRow
        avatar={<SimTeamLogo name={row.name} seat={row.team_id} size="row" />}
        title={`${row.rank}. ${row.name}`}
        subtitle={subtitleWith(row.username, nightRowSubtitle(row))}
        trailing={<span className="text-sm font-bold tabular-nums">{nightScoreText(row.score)}</span>}
        chevron={false}
        ariaLabel={nightRowAria(row)}
        testId="gauntlet-night-row"
      />
    </YouWash>
  );
}

export function SimGauntletNight({ night }: { night: number }) {
  const gate = useLatestGate();
  const [phase, setPhase] = useState<"loading" | "ready" | "error" | "off" | "waiting">("loading");
  const [error, setError] = useState("");
  const [items, setItems] = useState<GauntletNightRow[]>([]);
  const [meta, setMeta] = useState<GauntletNightResponse | null>(null);
  const [moreFailed, setMoreFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const fetchPage = useCallback(
    async (page: number, reset: boolean) => {
      const current = gate.begin();
      try {
        const res = await api.getGauntletNight(night, page, NIGHT_PAGE_SIZE);
        if (!current()) return;
        if (!res.ok && res.reason === "gauntlet_unavailable") return setPhase("off");
        if (!res.ok && res.reason === "night_not_ready") {
          setError(gauntletReasonMessage(res.reason, res.message));
          return setPhase("waiting");
        }
        const board = asNightBoard(res);
        if (!board) {
          setError(res.ok ? GAUNTLET_NIGHT_ERROR : gauntletReasonMessage(res.reason, res.message, GAUNTLET_NIGHT_ERROR));
          return reset ? setPhase("error") : setMoreFailed(true);
        }
        setItems((have) => (reset ? board.items : mergeNightRows(have, board.items)));
        setMeta(board);
        setMoreFailed(false);
        setPhase("ready");
      } catch (e) {
        if (!current()) return;
        if (isLeaguesOff(e)) return setPhase("off");
        setError(simErrorText(e, GAUNTLET_NIGHT_ERROR));
        if (reset) setPhase("error");
        else setMoreFailed(true);
      } finally {
        if (current()) setLoadingMore(false);
      }
    },
    [night, gate],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a new night starts the list again
    setPhase("loading");
    setItems([]);
    setMeta(null);
    setMoreFailed(false);
    setLoadingMore(false);
    void fetchPage(1, true);
  }, [fetchPage]);

  const more = (page: number) => {
    if (loadingMore) return;
    setLoadingMore(true);
    void fetchPage(page, false);
  };

  const shell = (body: React.ReactNode, title = `Knockout night ${night}`) => (
    <main className="page-shell page-shell-desk flex flex-col gap-4">
      <h1 className="text-xl font-extrabold">{title}</h1>
      {body}
    </main>
  );
  if (phase === "off") return shell(<EmptyState title={GAUNTLET_NOT_OPEN.title} subtitle={GAUNTLET_NOT_OPEN.subtitle} centered />);
  if (phase === "loading") return shell(<SkeletonCard lines={6} />);
  if (phase === "error") {
    return shell(<ErrorState compact message={error || GAUNTLET_NIGHT_ERROR} onRetry={() => { setPhase("loading"); void fetchPage(1, true); }} />);
  }
  if (phase === "waiting") {
    return shell(
      <EmptyState title="Not set yet" subtitle={error} centered>
        <ButtonLink href={GAUNTLET_PATH} variant="secondary">{GAUNTLET_BACK}</ButtonLink>
      </EmptyState>,
    );
  }
  if (!meta) return shell(<ErrorState compact message={GAUNTLET_NIGHT_ERROR} onRetry={() => { setPhase("loading"); void fetchPage(1, true); }} />);

  const nextPage = nextNightPage(meta);
  const pinned = pinnedNightMe(items, meta.me);
  const place = placeAgainstLine(meta.me, meta);
  const mix = nightMixLine(meta);
  return shell(
    <DeskColumns
      solo="full"
      main={
        <>
          <Surface variant="primary">
            <div className="flex flex-col gap-2" data-testid="gauntlet-night-status" data-final={meta.final ? "true" : "false"}>
              {place ? <p className="text-base font-bold" data-testid="gauntlet-place">{place}</p> : null}
              <p className="text-sm font-semibold">{cutLineText(meta)}</p>
              <p className="text-sm" style={muted}>{nightStatusLine(meta)}</p>
              {mix ? <p className="text-sm" style={muted}>{mix}</p> : null}
            </div>
          </Surface>
          {pinned ? (
            <>
              <SectionHeading>Your place</SectionHeading>
              <Surface padding="none"><Row row={pinned} /></Surface>
            </>
          ) : null}
          {items.length === 0 ? (
            <EmptyState title={GAUNTLET_NIGHT_EMPTY.title} subtitle={GAUNTLET_NIGHT_EMPTY.subtitle} centered />
          ) : (
            <Surface padding="none">
              {items.map((r) => (
                <Fragment key={nightRowKey(r)}>
                  <Row row={r} />
                  {cutAfter(r, meta.keep) ? <CutLine label={cutLineText(meta)} /> : null}
                </Fragment>
              ))}
            </Surface>
          )}
          {nextPage === null ? null : moreFailed && !loadingMore ? (
            <ErrorState compact message={error || GAUNTLET_NIGHT_MORE_ERROR} onRetry={() => more(nextPage)} />
          ) : (
            <Button variant="ghost" loading={loadingMore} onClick={() => more(nextPage)}>Show more</Button>
          )}
          <ButtonLink href={GAUNTLET_PATH} variant="ghost" fullWidth>{GAUNTLET_BACK}</ButtonLink>
        </>
      }
    />,
    meta.label,
  );
}
