"use client";

import { useCallback, useRef, useState } from "react";

import { Button, ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { Input } from "@/components/Input";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { SectionHeading } from "@/components/SectionHeading";
import { SkeletonCard } from "@/components/Skeleton";
import { useLeagueLoad, useNow } from "@/components/SimLeagueHooks";
import { LeagueStandings, muted } from "@/components/SimLeagueParts";
import { SimTeamLogo } from "@/components/SimTeamIdentity";
import { ConfirmInPlace } from "@/components/ui/ConfirmInPlace";
import { DeskColumns } from "@/components/ui/DeskColumns";
import { ListRow } from "@/components/ui/ListRow";
import { Surface } from "@/components/ui/Surface";
import { Tag } from "@/components/ui/Tag";
import { useRequireUsername } from "@/context/UsernameGateContext";
import { api } from "@/lib/api";
import {
  GAUNTLET_ENTER,
  GAUNTLET_LEAVE,
  GAUNTLET_LEAVE_CONFIRM,
  GAUNTLET_LEAVE_ERROR,
  GAUNTLET_LEAVE_KEEP,
  GAUNTLET_LOAD_ERROR,
  GAUNTLET_NAME_HINT,
  GAUNTLET_NAME_LABEL,
  GAUNTLET_NAME_MAX,
  GAUNTLET_NIGHT_BOARD,
  GAUNTLET_NIGHT_ERROR,
  GAUNTLET_NONE,
  GAUNTLET_NOT_OPEN,
  GAUNTLET_PAST_EMPTY,
  GAUNTLET_PAST_ERROR,
  GAUNTLET_PATH,
  GAUNTLET_POOL_ERROR,
  GAUNTLET_RANKED_BACK,
  GAUNTLET_REVIEW_LINEUP,
  GAUNTLET_TITLE,
  GAUNTLET_VIEW_POOL,
  asGauntlet,
  asNightBoard,
  asPast,
  canLeave,
  championText,
  cutLineText,
  enterGauntlet,
  finishDetail,
  finishTitle,
  firstNightLine,
  gauntletCardView,
  gauntletDueAt,
  gauntletEyebrow,
  gauntletHeadline,
  gauntletMain,
  gauntletNightPath,
  gauntletReasonMessage,
  headerCount,
  lastCutLine,
  ladderPills,
  leaveGauntlet,
  leavePrompt,
  needsMoreLine,
  nextNightLine,
  nightMixLine,
  nightStatusLine,
  pastAria,
  pastDate,
  pastFieldLine,
  pastYouLine,
  placeAgainstLine,
  putOffText,
  signupTimeLines,
  tonightNumber,
  waitingKind,
  youLine,
  type Gauntlet,
  type GauntletNightResponse,
  type GauntletStateResponse,
} from "@/lib/simGauntlet";
import { asDay, leagueReasonMessage, type LeagueHomeResponse } from "@/lib/simLeagues";
import { useRouter } from "@/lib/useAppRouter";
import { LargeTitle } from "@/components/ui/TitleKit";

/**
 * The Gauntlet on the web: the entry card (Sim home and ranked leagues), and the page for every stage. Mobile twin:
 * mobile/src/components/SimGauntletViews.tsx. Words and view helpers: lib/simGauntlet.ts. The card hides on a 404 or `gauntlet_unavailable`
 * and shows "Try again" on a failure, never an empty state. AI GMs are always counted apart from people. The night board is in SimGauntletNight.tsx.
 */
const eyebrow = { color: "var(--color-text-secondary)" } as const;

function useGauntlet(key: string) {
  const load = useCallback(() => api.getGauntlet(), []);
  const due = useCallback((d: GauntletStateResponse) => gauntletDueAt(d, Date.now()), []);
  return useLeagueLoad<GauntletStateResponse>(load, due, GAUNTLET_LOAD_ERROR, key);
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="page-shell page-shell-desk flex flex-col gap-4">{children}</main>;
}

// ---------------------------------------------------------------------------------------------------------- the card

/** The Gauntlet card where ranked leagues and the Daily Season are offered. One quiet button; it opens the page. Nothing on a 404. */
export function SimGauntletCard() {
  const router = useRouter();
  const now = useNow(60_000);
  const res = useGauntlet("gauntlet-card");
  if (res.state === "off" || res.quiet) return null;
  if (res.state === "loading") return <SkeletonCard lines={3} />;
  if (res.state === "error" || !res.data) return <ErrorState compact message={res.error || GAUNTLET_LOAD_ERROR} onRetry={res.reload} />;
  const g = asGauntlet(res.data);
  if (!g) return <ErrorState compact message={gauntletReasonMessage(res.data.reason, res.data.message)} onRetry={res.reload} />;
  const view = gauntletCardView(g, now);
  return (
    <>
      {res.refreshFailed ? <RefreshFailedStrip text={GAUNTLET_LOAD_ERROR} onRetry={res.reload} /> : null}
      <Surface>
        <div className="flex flex-col gap-3" data-testid="gauntlet-card" data-stage={g.stage}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-label font-semibold" style={eyebrow}>{GAUNTLET_TITLE}</span>
            <Tag label={view.tag} tone="accent" testId="gauntlet-tag" />
          </div>
          <h3 className="text-lg font-extrabold" data-testid="gauntlet-headline">{view.headline}</h3>
          {view.lines.map((line) => <p key={line} className="text-sm" style={muted}>{line}</p>)}
          <Button variant="secondary" fullWidth onClick={() => router.push(GAUNTLET_PATH)}>{view.button}</Button>
        </div>
      </Surface>
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------- the header

/** The picture's card: eyebrow, headline, pool tag, the ladder, the rule. */
function Header({ g }: { g: Gauntlet }) {
  const pills = ladderPills(g.ladder);
  const line = headerCount(g);
  const count = line === gauntletHeadline(g) ? "" : line;
  const pool = g.you?.pool && !g.you.left ? `Pool ${g.you.pool.pool_no}` : "";
  return (
    <Surface variant="primary">
      <div className="flex flex-col gap-3" data-testid="gauntlet-header" data-stage={g.stage}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-label font-semibold" style={eyebrow} data-testid="gauntlet-eyebrow">{gauntletEyebrow(g)}</span>
            <h2 className="text-title font-extrabold" data-testid="gauntlet-headline">{gauntletHeadline(g)}</h2>
          </div>
          {pool ? <Tag label={pool} tone="accent" testId="gauntlet-pool-tag" /> : null}
        </div>
        {pills.length ? (
          <ol className="flex items-start justify-between gap-2" aria-label="The ladder" data-testid="gauntlet-ladder">
            {pills.map((p) => (
              <li key={p.key} className="flex min-w-0 flex-1 flex-col items-center gap-1" aria-label={p.aria} data-status={p.status}>
                <Tag label={p.count} tone={p.status === "current" ? "accent" : p.status === "done" ? "positive" : "neutral"} style={{ alignSelf: "center" }} />
                <span className="text-caption" style={eyebrow}>{p.label}</span>
              </li>
            ))}
          </ol>
        ) : null}
        {count ? <p className="text-sm" style={muted} data-testid="gauntlet-field">{count}</p> : null}
        <p className="text-sm" style={muted}>{g.rules.summary}</p>
      </div>
    </Surface>
  );
}

// ---------------------------------------------------------------------------------------------------------- doing things

function EnterForm({ g, reload }: { g: Gauntlet; reload: () => void }) {
  const requireUsername = useRequireUsername();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const flying = useRef(false);
  const runNow = async () => {
    if (flying.current) return; // a second tap while one is out does nothing
    flying.current = true;
    setBusy(true);
    setError("");
    const out = await enterGauntlet({ teamName: name, enter: (n) => api.enterGauntlet(n) });
    flying.current = false;
    setBusy(false);
    if (out.kind === "entered" || out.kind === "off") reload();
    else {
      setError(out.message);
      if (out.reload) reload();
    }
  };
  const run = () => requireUsername(() => runNow(), "Save and join");
  return (
    <Surface>
      <div className="flex flex-col gap-3" data-testid="gauntlet-enter">
        <label className="flex flex-col gap-2 text-sm font-semibold">
          {GAUNTLET_NAME_LABEL}
          <Input value={name} maxLength={g.rules.team_name_max || GAUNTLET_NAME_MAX} placeholder={GAUNTLET_NAME_HINT} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        </label>
        {error ? <p role="alert" className="text-sm" style={muted}>{error}</p> : null}
        <Button fullWidth loading={busy} onClick={() => void run()}>{GAUNTLET_ENTER}</Button>
      </div>
    </Surface>
  );
}

/** Leaving is done here, with a confirm that says what happens: before the draw the entry goes, after it an AI GM takes the seat. */
function LeaveControl({ g, reload }: { g: Gauntlet; reload: () => void }) {
  const [error, setError] = useState("");
  return (
    <ConfirmInPlace
      variant="button"
      label={GAUNTLET_LEAVE}
      mode="sheet"
      prompt={leavePrompt(g)}
      confirmLabel={GAUNTLET_LEAVE_CONFIRM}
      keepLabel={GAUNTLET_LEAVE_KEEP}
      errorText={error || GAUNTLET_LEAVE_ERROR}
      testId="gauntlet-leave"
      onConfirm={async () => {
        setError("");
        const out = await leaveGauntlet({ leave: () => api.leaveGauntlet() });
        if (out.kind === "error") {
          setError(out.message);
          return false;
        }
        reload();
        return true;
      }}
    />
  );
}

// ---------------------------------------------------------------------------------------------------------- the pool table

/** The pool's table from the existing league page answer, with the "Top 2 advance" line. A failed read says so; it never looks empty. */
function PoolTable({ g, leagueId, poolNo }: { g: Gauntlet; leagueId: string; poolNo: number }) {
  const load = useCallback(() => api.getLeagueHome(leagueId), [leagueId]);
  const res = useLeagueLoad<LeagueHomeResponse>(load, (d) => (d.league as { next_due_at?: string | null } | undefined)?.next_due_at ?? null, GAUNTLET_POOL_ERROR, `gauntlet-pool-${leagueId}`);
  if (res.state === "off") return null;
  if (res.state === "loading") return <SkeletonCard lines={6} />;
  if (res.state === "error" || !res.data) return <ErrorState compact message={res.error || GAUNTLET_POOL_ERROR} onRetry={res.reload} />;
  const day = res.data.ok ? asDay(res.data) : null;
  if (!day) return <ErrorState compact message={!res.data.ok && res.data.reason ? leagueReasonMessage(res.data.reason, res.data.message) : GAUNTLET_POOL_ERROR} onRetry={res.reload} />;
  const advance = g.rules.advance_per_pool;
  return (
    <div className="flex flex-col gap-2" data-testid="gauntlet-pool-table">
      <SectionHeading>{`Pool ${poolNo} standings`}</SectionHeading>
      <LeagueStandings rows={day.standings} advanceAfter={advance} advanceLabel={`Top ${advance} advance`} highlightYou />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------- knockout tonight

/** Tonight's board in brief: your place against the cut line, the status, and a link to the whole board. */
function TonightGlance({ night }: { night: number }) {
  const load = useCallback(() => api.getGauntletNight(night, 1, 1), [night]);
  const res = useLeagueLoad<GauntletNightResponse>(load, (d) => d.at ?? null, GAUNTLET_NIGHT_ERROR, `gauntlet-glance-${night}`);
  if (res.state === "off") return null;
  if (res.state === "loading") return <SkeletonCard lines={3} />;
  if (res.state === "error" || !res.data) return <ErrorState compact message={res.error || GAUNTLET_NIGHT_ERROR} onRetry={res.reload} />;
  if (!res.data.ok && res.data.reason === "night_not_ready") return <p className="text-sm" style={muted}>{gauntletReasonMessage(res.data.reason, res.data.message)}</p>;
  const board = asNightBoard(res.data);
  if (!board) return <ErrorState compact message={GAUNTLET_NIGHT_ERROR} onRetry={res.reload} />;
  const place = placeAgainstLine(board.me, board);
  const mix = nightMixLine(board);
  return (
    <div className="flex flex-col gap-2" data-testid="gauntlet-tonight">
      {place ? <p className="text-base font-bold" data-testid="gauntlet-place">{place}</p> : null}
      <p className="text-sm font-semibold" data-testid="gauntlet-cut">{cutLineText(board)}</p>
      <p className="text-sm" style={muted}>{nightStatusLine(board)}</p>
      {mix ? <p className="text-sm" style={muted}>{mix}</p> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------- past Gauntlets

function PastGauntlets({ skipSeason }: { skipSeason?: number }) {
  const load = useCallback(() => api.getGauntletResults(), []);
  const res = useLeagueLoad(load, () => null, GAUNTLET_PAST_ERROR, "gauntlet-past");
  if (res.state === "off") return null;
  const body = () => {
    if (res.state === "loading") return <SkeletonCard lines={3} />;
    if (res.state === "error" || !res.data) return <ErrorState compact message={res.error || GAUNTLET_PAST_ERROR} onRetry={res.reload} />;
    const past = asPast(res.data);
    if (!past) return <ErrorState compact message={GAUNTLET_PAST_ERROR} onRetry={res.reload} />;
    const shown = past.filter((p) => p.season !== skipSeason);
    if (shown.length === 0) return <p className="text-sm" style={muted} data-testid="gauntlet-past-empty">{GAUNTLET_PAST_EMPTY}</p>;
    return (
      <Surface padding="none">
        {shown.map((p) => (
          <ListRow
            key={`${p.season}-${p.finished_at}`}
            avatar={p.champion ? <SimTeamLogo name={p.champion.name} seat={p.champion.team_id} size="row" /> : undefined}
            title={pastYouLine(p)}
            subtitle={[pastDate(p.finished_at), pastFieldLine(p), p.champion ? `Champion: ${championText(p.champion)}` : ""].filter(Boolean).join(" · ")}
            chevron={false}
            ariaLabel={pastAria(p)}
            testId="gauntlet-past-row"
          />
        ))}
      </Surface>
    );
  };
  return (
    <div className="flex flex-col gap-2" data-testid="gauntlet-past">
      <SectionHeading>Past Gauntlets</SectionHeading>
      {body()}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------- the page

function Lines({ lines }: { lines: string[] }) {
  return (
    <>
      {lines.filter(Boolean).map((l) => <p key={l} className="text-sm" style={muted}>{l}</p>)}
    </>
  );
}

function PageBody({ g, reload, now }: { g: Gauntlet; reload: () => void; now: number }) {
  const main = gauntletMain(g);
  const you = g.you;
  const pool = you?.pool && !you.left ? you.pool : null;
  const leave = canLeave(g) ? <LeaveControl g={g} reload={reload} /> : null;
  const past = <PastGauntlets skipSeason={g.stage === "finished" ? g.season : undefined} />;

  if (g.stage === "put_off" && g.putOff) {
    const t = putOffText(g.putOff);
    return (
      <DeskColumns
        main={
          <Surface variant="primary">
            <div className="flex flex-col gap-3" data-testid="gauntlet-put-off">
              <span className="text-label font-semibold" style={eyebrow}>{GAUNTLET_TITLE}</span>
              <h2 className="text-title font-extrabold">{t.title}</h2>
              <p className="text-sm" style={muted}>{t.body}</p>
              <ButtonLink href="/sim-leagues" variant="secondary" fullWidth>{GAUNTLET_RANKED_BACK}</ButtonLink>
            </div>
          </Surface>
        }
        side={past}
      />
    );
  }

  if (g.stage === "signup") {
    const entered = !!you && you.entered && !you.left;
    return (
      <DeskColumns
        main={
          <>
            <Header g={g} />
            <Surface>
              <div className="flex flex-col gap-2" data-testid="gauntlet-signup">
                <Lines lines={[...signupTimeLines(g.times!, now), needsMoreLine(g)]} />
                {entered ? <p className="text-base font-bold" data-testid="gauntlet-you">{youLine(g)}</p> : null}
              </div>
            </Surface>
            {entered ? null : <EnterForm g={g} reload={reload} />}
            {leave}
          </>
        }
        side={past}
      />
    );
  }

  if (g.stage === "waiting") {
    const kind = waitingKind(g);
    return (
      <DeskColumns
        main={
          <>
            <Header g={g} />
            <Surface>
              <div className="flex flex-col gap-2" data-testid="gauntlet-waiting" data-kind={kind ?? ""}>
                <Lines
                  lines={[
                    kind === "draw" ? "The pools are drawn when sign-up closes. You will see your pool here." : "",
                    youLine(g),
                    ...signupTimeLines(g.times!, now).slice(1),
                    firstNightLine(g.times!),
                    "Your lineup sets itself if you are away.",
                  ]}
                />
              </div>
            </Surface>
            {main === "pool" && pool ? <ButtonLink href={`/sim-leagues/${pool.league_id}`} fullWidth>{GAUNTLET_VIEW_POOL}</ButtonLink> : null}
            {leave}
          </>
        }
        side={past}
      />
    );
  }

  if (g.stage === "pool_stage") {
    return (
      <DeskColumns
        main={
          <>
            <Header g={g} />
            {pool ? <PoolTable g={g} leagueId={pool.league_id} poolNo={pool.pool_no} /> : <Surface><p className="text-sm" style={muted} data-testid="gauntlet-you">{youLine(g)}</p></Surface>}
            {nextNightLine(g.next) ? <p className="text-sm" style={muted}>{nextNightLine(g.next)}</p> : null}
            {main === "lineup" && pool ? <ButtonLink href={`/sim-leagues/${pool.league_id}/lineup`} fullWidth>{GAUNTLET_REVIEW_LINEUP}</ButtonLink> : null}
            {pool ? <ButtonLink href={`/sim-leagues/${pool.league_id}`} variant="ghost" fullWidth>{GAUNTLET_VIEW_POOL}</ButtonLink> : null}
            {leave}
          </>
        }
        side={past}
      />
    );
  }

  if (g.stage === "knockout") {
    const night = tonightNumber(g);
    const cut = lastCutLine(g);
    const finish = you?.finish ?? null;
    return (
      <DeskColumns
        main={
          <>
            <Header g={g} />
            <Surface>
              <div className="flex flex-col gap-3" data-testid="gauntlet-knockout">
                <span className="text-label font-semibold" style={eyebrow}>{g.next?.label ?? "Tonight"}</span>
                {night ? <TonightGlance night={night} /> : null}
                <Lines lines={[nextNightLine(g.next), cut ?? "", youLine(g)]} />
                {finish ? (
                  <div className="flex flex-col gap-1" data-testid="gauntlet-finish">
                    <span className="text-base font-bold">{finishTitle(finish)}</span>
                    {finishDetail(finish) ? <span className="text-sm" style={muted}>{finishDetail(finish)}</span> : null}
                  </div>
                ) : null}
                {night ? <ButtonLink href={gauntletNightPath(night)} variant="ghost" fullWidth>{GAUNTLET_NIGHT_BOARD}</ButtonLink> : null}
              </div>
            </Surface>
            {main === "lineup" && pool ? <ButtonLink href={`/sim-leagues/${pool.league_id}/lineup`} fullWidth>{GAUNTLET_REVIEW_LINEUP}</ButtonLink> : null}
            {pool && main === "lineup" ? <ButtonLink href={`/sim-leagues/${pool.league_id}`} variant="ghost" fullWidth>{GAUNTLET_VIEW_POOL}</ButtonLink> : null}
            {leave}
          </>
        }
        side={past}
      />
    );
  }

  // finished
  const finish = you?.finish ?? null;
  return (
    <DeskColumns
      main={
        <>
          <Header g={g} />
          <Surface>
            <div className="flex flex-col gap-2" data-testid="gauntlet-finished">
              {finish ? (
                <div className="flex flex-col gap-1" data-testid="gauntlet-finish">
                  <span className="text-label font-semibold" style={eyebrow}>Your finish</span>
                  <span className="text-lg font-extrabold">{finishTitle(finish)}</span>
                  {finishDetail(finish) ? <span className="text-sm" style={muted}>{finishDetail(finish)}</span> : null}
                </div>
              ) : (
                <p className="text-sm" style={muted}>You did not play this one.</p>
              )}
              {g.champion ? <p className="text-sm font-semibold" data-testid="gauntlet-champion">{`Champion: ${championText({ name: g.champion.name, is_you: finish?.finish === "champion" })}`}</p> : null}
            </div>
          </Surface>
        </>
      }
      side={past}
    />
  );
}

export function SimGauntletPage() {
  const now = useNow(60_000);
  const res = useGauntlet("gauntlet-page");
  if (res.state === "off") {
    return <Shell><EmptyState title={GAUNTLET_NOT_OPEN.title} subtitle={GAUNTLET_NOT_OPEN.subtitle} centered /></Shell>;
  }
  if (res.state === "loading") return <Shell><SkeletonCard lines={4} /><SkeletonCard lines={6} /></Shell>;
  if (res.state === "error" || !res.data) return <Shell><ErrorState compact message={res.error || GAUNTLET_LOAD_ERROR} onRetry={res.reload} /></Shell>;
  const g = asGauntlet(res.data);
  if (!g) return <Shell><ErrorState compact message={gauntletReasonMessage(res.data.reason, res.data.message)} onRetry={res.reload} /></Shell>;
  return (
    <Shell>
      <LargeTitle>{GAUNTLET_TITLE}</LargeTitle>
      {res.data.prize ? <p className="text-sm" style={muted} data-testid="gauntlet-prize">{res.data.prize}</p> : null}
      {res.refreshFailed ? <RefreshFailedStrip text={GAUNTLET_LOAD_ERROR} onRetry={res.reload} /> : null}
      {g.stage === "none" ? (
        <DeskColumns main={<EmptyState title={GAUNTLET_NONE.title} subtitle={GAUNTLET_NONE.subtitle} centered />} side={<PastGauntlets />} />
      ) : (
        <PageBody g={g} reload={res.reload} now={now} />
      )}
    </Shell>
  );
}
