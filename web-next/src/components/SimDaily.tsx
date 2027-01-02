"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { Button, ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { SectionHeading } from "@/components/SectionHeading";
import { SkeletonCard } from "@/components/Skeleton";
import { useLeagueLoad, useNow } from "@/components/SimLeagueHooks";
import { ReportReasonChips, muted } from "@/components/SimLeagueParts";
import { MoveChip, RankBar, RankShield } from "@/components/SimRankParts";
import { SimPersonLogo } from "@/components/SimTeamIdentity";
import { DeskColumns } from "@/components/ui/DeskColumns";
import { ListRow } from "@/components/ui/ListRow";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Sheet } from "@/components/ui/Sheet";
import { Surface } from "@/components/ui/Surface";
import { Tag } from "@/components/ui/Tag";
import { useRequireUsername } from "@/context/UsernameGateContext";
import { api } from "@/lib/api";
import {
  DAILY_BOARDS,
  DAILY_NOT_OPEN,
  DAILY_BOARD_EMPTY,
  DAILY_BOARD_LOAD_ERROR,
  DAILY_BOARD_MORE_ERROR,
  DAILY_BOARD_PAGE_SIZE,
  DAILY_BOARD_PEOPLE_ONLY,
  DAILY_BOARD_TITLE,
  DAILY_BOARD_BUTTON,
  DAILY_FINISH_YESTERDAY,
  DAILY_LOAD_ERROR,
  DAILY_NEW_DAY,
  DAILY_PICK_USERNAME,
  DAILY_PICK_USERNAME_NOTE,
  DAILY_REPORT_OPEN,
  DAILY_REPORT_PICK,
  DAILY_ABANDONED_NOTE,
  DAILY_ABANDONED_TITLE,
  DAILY_RANK_MOVED_TITLE,
  DAILY_RANK_PENDING_NOTE,
  DAILY_RANK_PENDING_TITLE,
  DAILY_RESULT_TITLE,
  DAILY_TITLE,
  asDaily,
  DAILY_REPORT_ERROR,
  boardClosesLine,
  canReportDailyRow,
  cardTimeLeft,
  dailyAction,
  dailyBoardIsEmpty,
  dailyCardKind,
  dailyDueAt,
  dailyEntryFor,
  dailyMainLabel,
  dailyRankMove,
  dailyStartWords,
  draftPreviewLine,
  dailyReasonMessage,
  dailyResultLine,
  dailyResultState,
  dailyRowAria,
  dailyNeedsUsername,
  dailyRowKey,
  dailyRowName,
  dailyRowSubtitle,
  mergeDailyRows,
  nextDailyPage,
  pinnedDailyYou,
  pointsScoredText,
  startDailySeason,
  streakText,
  yesterdayOpen,
  type DailyBoardResponse,
  type DailyBoardRow,
  type DailyMode,
  type DailyScoring,
  type DailyTodayResponse,
  type DailyWhich,
  type DailyYou,
} from "@/lib/simDaily";
import { moveLine } from "@/lib/simLeagueRanks";
import { REPORT_DONE, isLeaguesOff } from "@/lib/simLeagues";
import { simErrorText } from "@/lib/simErrorText";
import { useLatestGate } from "@/lib/useLatestGate";
import { useRouter } from "@/lib/useAppRouter";
import { LargeTitle } from "@/components/ui/TitleKit";

/**
 * The Daily Season on the web: the card on the Fantasy Sim start page, the finished result (also shown on the finished daily game) and the
 * daily leaderboard. Mobile twin: mobile/src/components/SimDailyViews.tsx. Words and view helpers: lib/simDaily.ts. The card hides on a 404
 * (feature off) and shows "Try again" on a failure, never an empty state. Play happens on the ordinary Sim game pages.
 */
const eyebrow = { color: "var(--color-text-secondary)" } as const;
export const DAILY_BOARD_PATH = "/sim-daily/leaderboard";
export const dailyProfileHref = (publicId: string) => `/sim-daily/profile/${encodeURIComponent(publicId)}`;

// ------------------------------------------------------------------------------------------------------ the result

/** The finished season: how far it got, the record, the rank move (or that it is being worked out, or why it is not ranked). */
export function DailyResultBlock({ you, scoring, compact = false }: { you: DailyYou; scoring: DailyScoring; compact?: boolean }) {
  const result = you.result;
  if (!result) return null;
  const state = dailyResultState(you, scoring);
  const move = dailyRankMove(result);
  return (
    <div className="flex flex-col gap-3" data-testid="daily-result" data-state={state}>
      <div className="flex items-center gap-3">
        {move ? <RankShield rank={move.after} size={compact ? 32 : 40} decorative /> : null}
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-label font-semibold" style={eyebrow}>{compact ? "Your result" : DAILY_RESULT_TITLE}</span>
          <span className="text-base font-extrabold" data-testid="daily-result-line">{dailyResultLine(result)}</span>
          <span className="text-sm tabular-nums" style={muted}>{`${pointsScoredText(result.points)} points scored`}</span>
        </div>
        {move ? <MoveChip change={move.change} /> : null}
      </div>
      {move ? (
        <>
          <div className="flex flex-col gap-1" data-testid="daily-rank-moved">
            <span className="text-label font-semibold" style={eyebrow}>{DAILY_RANK_MOVED_TITLE}</span>
            <span className="text-sm font-bold">{moveLine(move)}</span>
          </div>
          {compact ? null : <RankBar rank={move.after} label="Progress in this step" />}
        </>
      ) : null}
      {state === "pending" ? (
        <div className="flex flex-col gap-1" role="status" data-testid="daily-rank-pending">
          <span className="text-sm font-bold">{DAILY_RANK_PENDING_TITLE}</span>
          <span className="text-sm" style={muted}>{DAILY_RANK_PENDING_NOTE}</span>
        </div>
      ) : null}
      {state === "unranked" ? <p className="text-sm" style={muted} data-testid="daily-unranked">{scoring.message}</p> : null}
    </div>
  );
}

/** The result on a finished daily game: first on its page. Looks up which day the game was (today or yesterday), reads again on return. */
export function SimDailyFinal({ gameId }: { gameId: string }) {
  const res = useLeagueLoad<DailyTodayResponse>(useCallback(async () => api.getDaily(), []), dailyDueAt, DAILY_LOAD_ERROR, `daily-final-${gameId}`);
  if (res.state === "off" || res.state === "loading") return null;
  const today = asDaily(res.data);
  if (res.state === "error" || !today) return <ErrorState compact message={res.error || dailyReasonMessage(res.data?.reason, res.data?.message)} onRetry={res.reload} />;
  const entry = dailyEntryFor(today, gameId);
  const streak = streakText(today.streak.days);
  return (
    <>
      {res.refreshFailed ? <RefreshFailedStrip text={DAILY_LOAD_ERROR} onRetry={res.reload} /> : null}
      <Surface variant="primary">
        <div className="flex flex-col gap-3" data-testid="daily-final">
          <div className="flex items-center justify-between gap-2">
            <span className="text-label font-semibold" style={eyebrow}>{DAILY_TITLE}</span>
            {streak ? <Tag label={streak} tone="positive" testId="daily-streak" /> : null}
          </div>
          {entry && entry.you.result ? <DailyResultBlock you={entry.you} scoring={entry.scoring} /> : null}
          <ButtonLink href={DAILY_BOARD_PATH} fullWidth>{DAILY_BOARD_BUTTON}</ButtonLink>
        </div>
      </Surface>
    </>
  );
}

// -------------------------------------------------------------------------------------------------- the start sheet

function StartSheet({ open, busy, error, mode, onClose, onStart }: { open: boolean; busy: boolean; error: string; mode: DailyMode | undefined; onClose: () => void; onStart: () => void }) {
  const words = dailyStartWords(mode);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={words.title}
      description={words.free}
      size="sm"
      footer={<Button fullWidth loading={busy} onClick={onStart}>{words.button}</Button>}
    >
      <div className="flex flex-col gap-3" data-testid="daily-start-sheet">
        <p className="text-sm" style={muted}>{words.note}</p>
        {error ? <p role="alert" className="text-sm" style={muted}>{error}</p> : null}
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------------------------------------- the card

/** The Daily Season card on the Fantasy Sim start page. `onOpenGame` opens the daily game on the ordinary game page. Nothing on a 404. */
export function SimDailyCard({ onOpenGame }: { onOpenGame: (gameId: string) => void }) {
  const router = useRouter();
  const now = useNow(60_000);
  const res = useLeagueLoad<DailyTodayResponse>(useCallback(async () => api.getDaily(), []), dailyDueAt, DAILY_LOAD_ERROR, "daily");
  const [sheet, setSheet] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const flying = useRef(false);
  const { reload } = res;

  const today = asDaily(res.data);
  const shownDay = today?.day;
  const run = async () => {
    if (flying.current || !shownDay) return; // a second tap while one is out does nothing
    flying.current = true;
    setBusy(true);
    setError("");
    setNote("");
    const out = await startDailySeason({ shown: shownDay, start: () => api.startDaily(), read: () => api.getDaily() });
    flying.current = false;
    setBusy(false);
    if (out.kind === "open") {
      setSheet(false);
      onOpenGame(out.gameId);
      reload();
    } else if (out.kind === "moved") {
      setSheet(false);
      setNote(DAILY_NEW_DAY);
      reload();
    } else if (out.kind === "off") {
      setSheet(false);
      reload();
    } else setError(out.message);
  };

  if (res.state === "off" || res.quiet) return null;
  if (res.state === "loading") return <SkeletonCard lines={3} />;
  if (res.state === "error" || !res.data) return <ErrorState compact message={res.error || DAILY_LOAD_ERROR} onRetry={res.reload} />;
  if (!today) return <ErrorState compact message={dailyReasonMessage(res.data.reason, res.data.message)} onRetry={res.reload} />;

  const kind = dailyCardKind(today.you);
  const action = dailyAction(kind);
  const label = dailyMainLabel(kind, today.mode);
  const seatLine = draftPreviewLine(today.theme);
  const streak = streakText(today.streak.days);
  const left = cardTimeLeft(today, now);
  const yesterday = yesterdayOpen(today, now);
  const press = () => {
    if (action === "sheet") setSheet(true);
    else if (action === "board") router.push(DAILY_BOARD_PATH);
    else if (action === "open" && today.you.game_id) {
      if (today.you.status === "starting") void run();
      else onOpenGame(today.you.game_id);
    }
  };
  return (
    <>
      {res.refreshFailed ? <RefreshFailedStrip text={DAILY_LOAD_ERROR} onRetry={res.reload} /> : null}
      <Surface variant="primary">
        <div className="flex flex-col gap-3" data-testid="daily-card" data-kind={kind}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-label font-semibold" style={eyebrow}>{DAILY_TITLE}</span>
              <Tag label={today.mode.label} tone="accent" testId="daily-mode" />
            </div>
            {streak ? <Tag label={streak} tone="positive" testId="daily-streak" /> : null}
          </div>
          <div className="flex flex-col gap-1">
            <h3 className="text-lg font-extrabold" data-testid="daily-title">{today.theme.title}</h3>
            <p className="text-sm" style={muted} data-testid="daily-theme">{today.theme.description}</p>
            {seatLine ? <p className="text-sm font-semibold" data-testid="daily-seat">{seatLine}</p> : null}
          </div>
          {left ? <p className="text-sm font-semibold tabular-nums" data-testid="daily-left">{left}</p> : null}
          {kind === "finished" ? <DailyResultBlock you={today.you} scoring={today.scoring} compact /> : null}
          {kind === "used" ? (
            <div className="flex flex-col gap-1" data-testid="daily-used">
              <span className="text-sm font-bold">{DAILY_ABANDONED_TITLE}</span>
              <span className="text-sm" style={muted}>{DAILY_ABANDONED_NOTE}</span>
            </div>
          ) : null}
          {note ? <p className="text-sm" style={muted} role="status">{note}</p> : null}
          {label ? <Button fullWidth loading={busy && !sheet} onClick={press}>{label}</Button> : null}
          {!sheet && error ? <p role="alert" className="text-sm" style={muted}>{error}</p> : null}
          {kind === "finished" && today.you.game_id ? (
            <Button variant="ghost" size="sm" onClick={() => onOpenGame(today.you.game_id!)}>View your season</Button>
          ) : null}
          {yesterday ? (
            <div style={{ borderTop: "1px solid var(--color-border)" }}>
              <ListRow title={DAILY_FINISH_YESTERDAY} subtitle={yesterday.left} onPress={() => onOpenGame(yesterday.gameId)} testId="daily-yesterday" />
            </div>
          ) : null}
        </div>
      </Surface>
      <StartSheet open={sheet} busy={busy} error={error} mode={today.mode} onClose={() => setSheet(false)} onStart={() => void run()} />
    </>
  );
}

// ---------------------------------------------------------------------------------------------------- the leaderboard

function DailyRow({ row, onOpen }: { row: DailyBoardRow; onOpen: (publicId: string) => void }) {
  return (
    <ListRow
      avatar={<SimPersonLogo name={row.username ?? dailyRowName(row)} username={row.username} size="row" />}
      title={`${row.place}. ${dailyRowName(row)}`}
      subtitle={dailyRowSubtitle(row)}
      trailing={<span className="text-sm font-bold tabular-nums">{pointsScoredText(row.points)}</span>}
      chevron={false}
      onPress={row.public_id ? () => onOpen(row.public_id!) : undefined}
      ariaLabel={dailyRowAria(row)}
      testId="daily-row"
    />
  );
}

/** Report another person's username on the board: pick it, then a reason. The reporter stops seeing it at once. */
function DailyReportSheet({ rows, open, onClose, onSent }: { rows: DailyBoardRow[]; open: boolean; onClose: () => void; onSent: () => void }) {
  const [row, setRow] = useState<DailyBoardRow | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const close = () => {
    setRow(null);
    setReason("");
    setError("");
    setDone(false);
    onClose();
  };
  const send = async () => {
    if (!row?.public_id || !reason || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await api.reportUsername({ public_id: row.public_id }, reason);
      if (res.ok) {
        setDone(true);
        onSent();
      } else setError(dailyReasonMessage(res.reason, res.message));
    } catch (e) {
      setError(simErrorText(e, DAILY_REPORT_ERROR));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      open={open}
      onClose={close}
      title={DAILY_REPORT_OPEN}
      description={row ? `Why is ${dailyRowName(row)} a problem?` : DAILY_REPORT_PICK}
      size="sm"
      footer={
        done ? (
          <Button fullWidth onClick={close}>Done</Button>
        ) : !row ? undefined : (
          <Button fullWidth loading={busy} disabled={!reason} disabledReason="Pick a reason first." onClick={send}>Send report</Button>
        )
      }
    >
      {done ? (
        <p className="text-sm" role="status">{REPORT_DONE}</p>
      ) : !row ? (
        <Surface padding="none">
          {rows.filter(canReportDailyRow).map((r) => (
            <ListRow key={r.public_id} avatar={<SimPersonLogo name={r.username ?? ""} username={r.username} size="row" />} title={dailyRowName(r)} onPress={() => setRow(r)} />
          ))}
        </Surface>
      ) : (
        <div className="flex flex-col gap-3">
          <ReportReasonChips reason={reason} onPick={setReason} />
          {error ? <p role="alert" className="text-sm" style={muted}>{error}</p> : null}
        </div>
      )}
    </Sheet>
  );
}

export function SimDailyLeaderboard() {
  const router = useRouter();
  const gate = useLatestGate();
  const requireUsername = useRequireUsername();
  const now = useNow(60_000);
  const [which, setWhich] = useState<DailyWhich>("today");
  const [phase, setPhase] = useState<"loading" | "ready" | "error" | "off">("loading");
  const [error, setError] = useState("");
  const [items, setItems] = useState<DailyBoardRow[]>([]);
  const [meta, setMeta] = useState<DailyBoardResponse | null>(null);
  const [moreFailed, setMoreFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [reporting, setReporting] = useState(false);

  const fetchPage = useCallback(
    async (page: number, reset: boolean) => {
      const current = gate.begin();
      try {
        const res = await api.getDailyBoard(which, page);
        if (!current()) return;
        if (!res.ok && res.reason === "sim_storage_unavailable") return setPhase("off");
        if (!res.ok) {
          setError(dailyReasonMessage(res.reason, res.message));
          return reset ? setPhase("error") : setMoreFailed(true);
        }
        setItems((have) => (reset ? (res.rows ?? []) : mergeDailyRows(have, res.rows ?? [])));
        setMeta(res);
        setMoreFailed(false);
        setPhase("ready");
      } catch (e) {
        if (!current()) return;
        if (isLeaguesOff(e)) return setPhase("off");
        setError(simErrorText(e, DAILY_BOARD_LOAD_ERROR));
        if (reset) setPhase("error");
        else setMoreFailed(true);
      } finally {
        if (current()) setLoadingMore(false);
      }
    },
    [which, gate],
  );

  // A new tab starts over: the old rows go at once so an answer for the other tab never sits under this one (the gate drops a late reply).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a new tab starts the list again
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

  if (phase === "off") {
    return (
      <main className="page-shell page-shell-desk flex flex-col gap-4">
        <EmptyState title={DAILY_NOT_OPEN.title} subtitle={DAILY_NOT_OPEN.subtitle} centered />
      </main>
    );
  }
  const nextPage = meta ? nextDailyPage(meta) : null;
  // Your own place comes first unless you are on the first page, so it never jumps while more rows load.
  const pinned = pinnedDailyYou(items.slice(0, DAILY_BOARD_PAGE_SIZE), meta?.you);
  const open = (publicId: string) => router.push(dailyProfileHref(publicId));
  const closes = meta ? boardClosesLine(meta.closes_at, now) : "";

  return (
    <main className="page-shell page-shell-desk flex flex-col gap-4">
      <LargeTitle>{DAILY_BOARD_TITLE}</LargeTitle>
      <SegmentedControl options={DAILY_BOARDS} active={which} onChange={setWhich} ariaLabel="Which day" />
      {phase === "loading" ? (
        <SkeletonCard lines={6} />
      ) : phase === "error" ? (
        <ErrorState compact message={error || DAILY_BOARD_LOAD_ERROR} onRetry={() => { setPhase("loading"); void fetchPage(1, true); }} />
      ) : meta && dailyBoardIsEmpty({ rows: items, you: meta.you }) ? (
        <>
          {meta.note || closes ? <BoardNote note={meta.note} closes={closes} /> : null}
          <EmptyState title={DAILY_BOARD_EMPTY.title} subtitle={DAILY_BOARD_EMPTY.subtitle} centered />
        </>
      ) : (
        <DeskColumns
          solo="full"
          main={
            <>
              {meta ? <BoardNote note={meta.note} closes={closes} /> : null}
              {meta && dailyNeedsUsername({ rows: items, you: meta.you }) ? (
                <Surface>
                  <div className="flex flex-col gap-3" data-testid="daily-pick-username">
                    <p className="text-sm" style={muted}>{DAILY_PICK_USERNAME_NOTE}</p>
                    <Button size="sm" onClick={() => void requireUsername(async () => { await fetchPage(1, true); }, "Save")}>{DAILY_PICK_USERNAME}</Button>
                  </div>
                </Surface>
              ) : null}
              {pinned ? (
                <>
                  <SectionHeading>Your place</SectionHeading>
                  <Surface padding="none"><DailyRow row={pinned} onOpen={open} /></Surface>
                </>
              ) : null}
              <Surface padding="none">
                {items.map((r) => <DailyRow key={dailyRowKey(r)} row={r} onOpen={open} />)}
              </Surface>
              {nextPage === null ? null : moreFailed && !loadingMore ? (
                <ErrorState compact message={error || DAILY_BOARD_MORE_ERROR} onRetry={() => more(nextPage)} />
              ) : (
                <Button variant="ghost" loading={loadingMore} onClick={() => more(nextPage)}>Show more</Button>
              )}
              {meta?.day && items.some(canReportDailyRow) ? <Button variant="ghost" size="sm" onClick={() => setReporting(true)}>{DAILY_REPORT_OPEN}</Button> : null}
              <p className="text-center text-sm" style={muted}>{DAILY_BOARD_PEOPLE_ONLY}</p>
            </>
          }
        />
      )}
      {meta?.day ? <DailyReportSheet rows={items} open={reporting} onClose={() => setReporting(false)} onSent={() => void fetchPage(1, true)} /> : null}
    </main>
  );
}

function BoardNote({ note, closes }: { note?: string; closes: string }) {
  return (
    <div className="flex flex-col gap-1" data-testid="daily-board-note">
      {note ? <p className="text-sm" style={muted}>{note}</p> : null}
      {closes ? <p className="text-sm font-semibold">{closes}</p> : null}
    </div>
  );
}
