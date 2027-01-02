"use client";

import { useCallback, useEffect, useState } from "react";

import { Button, ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { SectionHeading } from "@/components/SectionHeading";
import { SkeletonCard } from "@/components/Skeleton";
import { ReportReasonChips, ReportWhat, muted } from "@/components/SimLeagueParts";
import { useLeagueLoad, useNow } from "@/components/SimLeagueHooks";
import { GradeRing, MoveChip, RankBar, RankShield } from "@/components/SimRankParts";
import { CardNameTag, CardRing, CardSkin, CardStylePicker } from "@/components/SimCardStyles";
import { SimPersonLogo } from "@/components/SimTeamIdentity";
import { DeskColumns } from "@/components/ui/DeskColumns";
import { Icon } from "@/components/ui/Icon";
import { LetterGrade } from "@/components/ui/LetterGrade";
import { ListRow } from "@/components/ui/ListRow";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Sheet } from "@/components/ui/Sheet";
import { Surface } from "@/components/ui/Surface";
import { api } from "@/lib/api";
import { simErrorText } from "@/lib/simErrorText";
import { cardLook, hasAccent, type CardStyleRef } from "@/lib/simCardStyles";
import { useLatestGate } from "@/lib/useLatestGate";
import { LEAGUES_NOT_OPEN, REPORT_DONE, isLeaguesOff, leagueReasonMessage, leaguesUnavailable, type LeagueSummary } from "@/lib/simLeagues";
import type { SimGradeInput } from "@/lib/simGrade";
import { USERNAME_COPY, headedByUsername, subtitleWith, usernameLabel } from "@/lib/simUsername";
import {
  BADGE_PREVIEW,
  BOARD_EMPTY,
  BOARD_LOAD_ERROR,
  BOARD_MORE_ERROR,
  BOARD_PAGE_SIZE,
  BOARD_PEOPLE_ONLY,
  BOARD_SCOPES,
  BOARD_TITLE,
  PROFILE_GONE,
  PROFILE_LOAD_ERROR,
  PROFILE_REPORTED_NOTE,
  PROFILE_REPORT_ERROR,
  PROFILE_REPORT_OPEN,
  RANK_AI_LINE,
  RANK_CARD_TITLE,
  RANK_LOAD_ERROR,
  RANK_MOVED_TITLE,
  RANK_NONE_NOTE,
  RANK_NONE_TITLE,
  RESULT_LOAD_ERROR,
  RESULT_PENDING_NOTE,
  RESULT_PENDING_TITLE,
  asReady,
  badgeCountText,
  badgeDateLine,
  boardIsEmpty,
  boardNote,
  canReportProfile,
  entryAria,
  entrySubtitle,
  mergeBoard,
  moveLine,
  nextBoardPage,
  nextLeagueAction,
  pinnedYou,
  nextTwistLine,
  placeLine,
  pointParts,
  profileDailyStats,
  profileHref,
  profileStats,
  rankFromLabel,
  rankToNextLine,
  thisTwistLine,
  reportedProfile,
  resultRows,
  resultState,
  resultSubtitle,
  sinceText,
  visibleBadges,
  type BoardEntry,
  type BoardScope,
  type LeaderboardResponse,
  type LeagueResult,
  type LeagueResultView,
  type MyRankResponse,
  type ProfileBadge,
  type PublicProfile,
} from "@/lib/simLeagueRanks";
import { useRouter } from "@/lib/useAppRouter";
import { LargeTitle } from "@/components/ui/TitleKit";

/**
 * Ranks for the ranked Fantasy Sim leagues: the season-finished card on a finished league, "My rank" on the lobby page, the
 * leaderboard and the public profile. Mobile twin: mobile/src/components/SimLeagueRankViews.tsx. Words and view helpers:
 * lib/simLeagueRanks.ts. Every read hides itself on a 404 (feature off) and shows "Try again" on a failure, never an empty state.
 */
function Shell({ children }: { children: React.ReactNode }) {
  return <main className="page-shell page-shell-desk flex flex-col gap-4">{children}</main>;
}

function NotOpen() {
  return (
    <Shell>
      <EmptyState title={LEAGUES_NOT_OPEN.title} subtitle={LEAGUES_NOT_OPEN.subtitle} centered />
    </Shell>
  );
}

const eyebrow = { color: "var(--color-text-secondary)" } as const;

// -------------------------------------------------------------------------------------------------- my rank (lobby)

/** A compact card on the ranked leagues page: shield, rank, points to the next step, place. Opens the leaderboard. Nothing on a 404. */
export function SimRankCard() {
  const router = useRouter();
  const res = useLeagueLoad<MyRankResponse>(useCallback(async () => api.getLeagueRank(), []), () => null, RANK_LOAD_ERROR, "rank");
  if (res.state === "off") return null;
  if (res.state === "loading") return <SkeletonCard lines={2} />;
  if (res.state === "error" || !res.data || !res.data.ok || !res.data.rank) {
    return <ErrorState compact message={res.error || RANK_LOAD_ERROR} onRetry={res.reload} />;
  }
  const d = res.data;
  const rank = d.rank!;
  const place = placeLine(d.place);
  const thisTwist = thisTwistLine(d.twists);
  const nextTwist = nextTwistLine(d.twists);
  return (
    <>
      {res.refreshFailed ? <RefreshFailedStrip text={RANK_LOAD_ERROR} onRetry={res.reload} /> : null}
      <Surface onPress={() => router.push("/sim-leagues/leaderboard")} ariaLabel={d.has_rank ? `Your rank ${rank.label}. Open the leaderboard.` : "No rank yet. Open the leaderboard."}>
        <div className="flex items-center gap-3" data-testid="rank-card">
          <RankShield rank={rank} size={40} decorative />
          <div className="flex min-w-0 flex-1 flex-col gap-1 text-left">
            <span className="text-label font-semibold" style={eyebrow}>{RANK_CARD_TITLE}</span>
            {d.has_rank ? (
              <>
                <span className="text-lg font-extrabold">{rank.label}</span>
                <span className="text-sm" style={muted}>{rankToNextLine(rank)}</span>
              </>
            ) : (
              <>
                <span className="text-lg font-extrabold">{RANK_NONE_TITLE}</span>
                <span className="text-sm" style={muted}>{RANK_NONE_NOTE}</span>
              </>
            )}
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            {d.has_rank && d.last_result ? <MoveChip change={d.last_result.rank.points_change} /> : null}
            {d.has_rank && place ? <span className="text-sm font-bold tabular-nums">{place}</span> : null}
            <Icon name="chevron-right" size="sm" />
          </div>
        </div>
        {d.has_rank && rank.step_ceiling !== null ? <div className="mt-3"><RankBar rank={rank} label="Progress to the next step" /></div> : null}
        {thisTwist || nextTwist ? (
          <div className="mt-3 flex flex-col gap-1" data-testid="rank-twists">
            {thisTwist ? <p className="text-sm" style={muted}>{thisTwist}</p> : null}
            {nextTwist ? <p className="text-sm" style={muted}>{nextTwist}</p> : null}
          </div>
        ) : null}
      </Surface>
    </>
  );
}

// ------------------------------------------------------------------------------------------------ season finished

/** The finished league's result, first on its page. `pending` says the grade is being worked out; nothing is drawn when there is none. */
export function SeasonResult({ result, teamName }: { result: LeagueResult | null | undefined; teamName: string }) {
  const state = resultState(result);
  if (state === "none") return null;
  const ready = asReady(result);
  if (!ready) {
    return (
      <Surface variant="primary">
        <div className="flex flex-col gap-1" data-testid="result-pending" role="status">
          <h2 className="text-lg font-bold">{RESULT_PENDING_TITLE}</h2>
          <p className="text-sm" style={muted}>{RESULT_PENDING_NOTE}</p>
        </div>
      </Surface>
    );
  }
  return (
    <>
      <GradeCard result={ready} teamName={teamName} />
      <RankMoved result={ready} />
      <NextLeague />
    </>
  );
}

function GradeCard({ result, teamName }: { result: LeagueResultView; teamName: string }) {
  const rows = resultRows(result.grade);
  return (
    <Surface variant="primary">
      <div className="flex flex-col gap-2" data-testid="season-grade">
        <div className="flex items-center gap-4">
          <GradeRing letter={result.grade.letter} />
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-label font-semibold" style={eyebrow}>Season grade</span>
            {/* team-tap-exempt: a made-up Fantasy Sim team, it has no team sheet to open */}
            <h2 className="text-lg font-extrabold">{teamName}</h2>
            <p className="text-sm" style={muted}>{resultSubtitle(result)}</p>
          </div>
        </div>
        <div>
          {rows.map((r) => (
            <ListRow
              key={r.key}
              title={r.label}
              subtitle={r.text}
              trailing={r.letter ? <LetterGrade grade={{ grade: r.letter } as SimGradeInput} /> : undefined}
              chevron={false}
              testId={`result-row-${r.key}`}
            />
          ))}
        </div>
      </div>
    </Surface>
  );
}

function RankMoved({ result }: { result: LeagueResultView }) {
  const { rank, points } = result;
  return (
    <Surface>
      <div className="flex flex-col gap-3" data-testid="rank-moved">
        <div className="flex items-center gap-3">
          <RankShield rank={rank.after} size={40} decorative />
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="text-label font-semibold" style={eyebrow}>{RANK_MOVED_TITLE}</span>
            <span className="text-base font-extrabold">{moveLine(rank)}</span>
          </div>
          <MoveChip change={rank.points_change} />
        </div>
        <RankBar rank={rank.after} label="Progress in this step" />
        <div className="grid grid-cols-3 gap-2 text-center">
          {pointParts(points).map((p) => (
            <div key={p.key} className="flex flex-col" data-testid={`part-${p.key}`}>
              <span className="text-lg font-extrabold tabular-nums">{p.text}</span>
              <span className="text-caption" style={muted}>{p.label}</span>
            </div>
          ))}
        </div>
        {points.autopilot ? <p className="text-sm" style={muted} data-testid="rank-ai-line">{RANK_AI_LINE}</p> : null}
      </div>
    </Surface>
  );
}

/** Join the next Monday league while sign-up is open, else the date it opens or starts. */
function NextLeague() {
  const now = useNow(60_000);
  const res = useLeagueLoad(useCallback(() => api.listOpenLeagues(), []), () => null, RESULT_LOAD_ERROR, "next-league");
  if (res.state === "off" || res.state === "loading") return null;
  if (res.state === "error" || !res.data) return <ErrorState compact message={res.error || RESULT_LOAD_ERROR} onRetry={res.reload} />;
  if (!res.data.ok) return <ErrorState compact message={leagueReasonMessage(res.data.reason)} onRetry={res.reload} />;
  const next = nextLeagueAction((res.data.leagues ?? []) as LeagueSummary[], now);
  return next.kind === "join" ? (
    <ButtonLink href={`/sim-leagues/${next.id}`} fullWidth>{`Join ${next.name}`}</ButtonLink>
  ) : (
    <p className="text-center text-sm" style={muted} data-testid="next-league-date">{next.text}</p>
  );
}

// ---------------------------------------------------------------------------------------------------- leaderboard

function BoardRow({ entry, onOpen }: { entry: BoardEntry; onOpen: (e: BoardEntry) => void }) {
  const byUsername = headedByUsername(entry.team_name, entry.username); // nobody named this team: the username says who it is
  return (
    <ListRow
      avatar={<CardRing card={entry.card}><SimPersonLogo name={byUsername ? entry.username! : entry.team_name} username={entry.username} size="row" /></CardRing>}
      title={`${entry.place}. ${byUsername ? usernameLabel(entry.username) : entry.team_name}`}
      subtitle={byUsername ? entrySubtitle(entry) : subtitleWith(entry.username, entrySubtitle(entry))}
      trailing={
        <span className="flex items-center gap-2">
          <RankShield rank={entry.rank} size={22} decorative />
          <span className="text-sm font-bold tabular-nums">{entry.points.toLocaleString("en-US")}</span>
        </span>
      }
      chevron={false}
      onPress={entry.public_id ? () => onOpen(entry) : undefined}
      ariaLabel={entryAria(entry)}
      testId="board-row"
    />
  );
}

export function SimLeagueLeaderboard() {
  const router = useRouter();
  const gate = useLatestGate();
  const [scope, setScope] = useState<BoardScope>("season");
  const [phase, setPhase] = useState<"loading" | "ready" | "error" | "off">("loading");
  const [error, setError] = useState("");
  const [items, setItems] = useState<BoardEntry[]>([]);
  const [meta, setMeta] = useState<LeaderboardResponse | null>(null);
  const [moreFailed, setMoreFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const fetchPage = useCallback(
    async (page: number, reset: boolean) => {
      const current = gate.begin();
      try {
        const res = await api.getLeagueLeaderboard(scope, page, BOARD_PAGE_SIZE);
        if (!current()) return;
        if (leaguesUnavailable(res)) return setPhase("off");
        if (!res.ok) {
          setError(leagueReasonMessage(res.reason, res.message));
          return reset ? setPhase("error") : setMoreFailed(true);
        }
        setItems((have) => (reset ? (res.entries ?? []) : mergeBoard(have, res.entries ?? [])));
        setMeta(res);
        setMoreFailed(false);
        setPhase("ready");
      } catch (e) {
        if (!current()) return;
        if (isLeaguesOff(e)) return setPhase("off");
        setError(simErrorText(e, BOARD_LOAD_ERROR));
        if (reset) setPhase("error");
        else setMoreFailed(true);
      } finally {
        if (current()) setLoadingMore(false);
      }
    },
    [scope, gate],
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

  if (phase === "off") return <NotOpen />;
  const nextPage = meta ? nextBoardPage(meta) : null;
  // Your own place stays at the top unless you are on the first page, so it never jumps while more rows load.
  const pinned = pinnedYou(items.slice(0, BOARD_PAGE_SIZE), meta?.you);
  const open = (e: BoardEntry) => e.public_id && router.push(profileHref(e.public_id));

  return (
    <Shell>
      <LargeTitle>{BOARD_TITLE}</LargeTitle>
      <SegmentedControl options={BOARD_SCOPES} active={scope} onChange={setScope} ariaLabel="Leaderboard period" />
      {phase === "loading" ? (
        <SkeletonCard lines={6} />
      ) : phase === "error" ? (
        <ErrorState compact message={error || BOARD_LOAD_ERROR} onRetry={() => { setPhase("loading"); void fetchPage(1, true); }} />
      ) : meta && boardIsEmpty({ entries: items, you: meta.you }) ? (
        <EmptyState title={BOARD_EMPTY.title} subtitle={BOARD_EMPTY.subtitle} centered />
      ) : (
        <DeskColumns
          solo="full"
          main={
            <>
              {pinned ? (
                <>
                  <SectionHeading>Your place</SectionHeading>
                  <Surface padding="none"><BoardRow entry={pinned} onOpen={open} /></Surface>
                </>
              ) : null}
              {meta ? <SectionHeading>{boardNote(meta)}</SectionHeading> : null}
              <Surface padding="none">
                {items.map((e) => <BoardRow key={e.public_id ?? `place-${e.place}`} entry={e} onOpen={open} />)}
              </Surface>
              {nextPage === null ? null : moreFailed && !loadingMore ? (
                <ErrorState compact message={error || BOARD_MORE_ERROR} onRetry={() => more(nextPage)} />
              ) : (
                <Button variant="ghost" loading={loadingMore} onClick={() => more(nextPage)}>Show more</Button>
              )}
              <p className="text-center text-sm" style={muted}>{BOARD_PEOPLE_ONLY}</p>
            </>
          }
        />
      )}
    </Shell>
  );
}

// ------------------------------------------------------------------------------------------------------ the profile

const BADGE_ICON: Record<string, "star-filled" | "check" | "star"> = { champion: "star-filled", best_draft: "check", gauntlet_champion: "star-filled" };

function BadgeMark({ badge }: { badge: ProfileBadge }) {
  const rank = rankFromLabel(badge.rank);
  return (
    <span aria-hidden="true" className="inline-flex shrink-0 items-center justify-center" style={{ width: 40, height: 40, borderRadius: "var(--radius-pill)", border: "2px solid var(--color-border-strong)" }}>
      {rank ? <RankShield rank={rank} size={20} decorative /> : <Icon name={BADGE_ICON[badge.kind] ?? "star"} size="md" />}
    </span>
  );
}

function ReportProfileSheet({ publicId, username, open, onClose, onSent }: { publicId: string; username?: string; open: boolean; onClose: () => void; onSent: () => void }) {
  const [what, setWhat] = useState<"team" | "username">("team");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const close = () => {
    setWhat("team");
    setReason("");
    setError("");
    setDone(false);
    onClose();
  };
  const send = async () => {
    if (!reason || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = what === "username" && username ? await api.reportUsername({ public_id: publicId }, reason) : await api.reportLeagueProfileName(publicId, reason);
      if (res.ok) {
        setDone(true);
        onSent();
      } else setError(leagueReasonMessage(res.reason, res.message));
    } catch (e) {
      setError(simErrorText(e, PROFILE_REPORT_ERROR));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      open={open}
      onClose={close}
      title={what === "username" && username ? USERNAME_COPY.reportAction : PROFILE_REPORT_OPEN}
      description={what === "username" && username ? "Why is this username a problem?" : "Why is this name a problem?"}
      size="sm"
      footer={done ? <Button fullWidth onClick={close}>Done</Button> : <Button fullWidth loading={busy} disabled={!reason} disabledReason="Pick a reason first." onClick={send}>Send report</Button>}
    >
      {done ? (
        <p className="text-sm" role="status">{REPORT_DONE}</p>
      ) : (
        <div className="flex flex-col gap-3">
          {username ? <ReportWhat what={what} onPick={setWhat} /> : null}
          <ReportReasonChips reason={reason} onPick={setReason} />
          {error ? <p role="alert" className="text-sm" style={muted}>{error}</p> : null}
        </div>
      )}
    </Sheet>
  );
}

function ProfileBody({ profile, reload }: { profile: PublicProfile; reload: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const [reporting, setReporting] = useState(false);
  // A style picked below shows on the card at once. It is tied to this profile answer, so a newer one from the server wins.
  const [picked, setPicked] = useState<{ from: PublicProfile; card: CardStyleRef } | null>(null);
  const card = picked?.from === profile ? picked.card : profile.card;
  const shown = visibleBadges(profile.badges, expanded);
  const stats = profileStats(profile);
  const dailyStats = profileDailyStats(profile);
  return (
    <>
    <DeskColumns
      sideSize="wide"
      main={
        <>
          <Surface variant="primary" style={{ position: "relative" }}>
            {hasAccent(card) ? <CardSkin look={cardLook(card!.id)} radius="var(--radius-panel)" /> : null}
            <div className="relative flex flex-col gap-4" data-testid="profile-card" data-card-style={card?.id}>
              <div className="flex items-center gap-3">
                <SimPersonLogo name={headedByUsername(profile.team_name, profile.username) ? profile.username! : profile.team_name} username={profile.username} size="hero" />
                <div className="flex min-w-0 flex-1 flex-col">
                  {/* team-tap-exempt: a made-up Fantasy Sim team, it has no team sheet to open */}
                  <h2 className="text-lg font-extrabold">{headedByUsername(profile.team_name, profile.username) ? usernameLabel(profile.username) : profile.team_name}</h2>
                  {profile.username && !headedByUsername(profile.team_name, profile.username) ? <p className="truncate text-sm font-semibold" style={muted} data-testid="profile-username">{usernameLabel(profile.username)}</p> : null}
                  <p className="text-sm" style={muted}>{[profile.rank.label, sinceText(profile.member_since)].filter(Boolean).join(" · ")}</p>
                  <CardNameTag card={card} />
                </div>
                <RankShield rank={profile.rank} size={44} />
              </div>
              <div className="grid grid-cols-4 gap-2 text-center" style={{ borderTop: "1px solid var(--color-border)", paddingTop: 12 }}>
                {stats.map((s) => (
                  <div key={s.key} className="flex flex-col items-center gap-1" data-testid={`stat-${s.key}`}>
                    {s.grade ? <LetterGrade grade={{ grade: s.grade } as SimGradeInput} size="md" /> : <span className="text-base font-extrabold tabular-nums">{s.value}</span>}
                    <span className="text-caption" style={muted}>{s.label}</span>
                  </div>
                ))}
              </div>
              {dailyStats.length > 0 ? (
                <div className="grid grid-cols-2 gap-2 text-center" style={{ borderTop: "1px solid var(--color-border)", paddingTop: 12 }}>
                  {dailyStats.map((s) => (
                    <div key={s.key} className="flex flex-col items-center gap-1" data-testid={`stat-${s.key}`}>
                      <span className="text-base font-extrabold tabular-nums">{s.value}</span>
                      <span className="text-caption" style={muted}>{s.label}</span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </Surface>
          {canReportProfile(profile) ? <Button variant="ghost" size="sm" onClick={() => setReporting(true)}>{PROFILE_REPORT_OPEN}</Button> : null}
          {reportedProfile(profile) ? <p className="text-sm" style={muted} role="status">{PROFILE_REPORTED_NOTE}</p> : null}
        </>
      }
      side={
        <>
          <SectionHeading note={badgeCountText(profile.badges.length)}>Badges</SectionHeading>
          {profile.badges.length === 0 ? (
            <p className="text-sm" style={muted}>No badges yet.</p>
          ) : (
            <Surface padding="none">
              {shown.map((b, i) => (
                <ListRow key={`${b.kind}-${b.date}-${i}`} avatar={<BadgeMark badge={b} />} title={b.label} subtitle={badgeDateLine(b)} chevron={false} testId="badge-row" />
              ))}
            </Surface>
          )}
          {profile.badges.length > BADGE_PREVIEW ? (
            <Button variant="ghost" size="sm" onClick={() => setExpanded((v) => !v)}>{expanded ? "Show fewer" : `Show all ${profile.badges.length}`}</Button>
          ) : null}
          {profile.is_you && profile.card ? <CardStylePicker teamName={profile.team_name} username={profile.username} onWorn={(worn) => setPicked({ from: profile, card: worn })} /> : null}
        </>
      }
    />
    <ReportProfileSheet publicId={profile.public_id} username={profile.username && profile.username !== "Player" ? profile.username : undefined} open={reporting} onClose={() => setReporting(false)} onSent={reload} />
    </>
  );
}

export function SimLeagueProfile({ publicId, boardHref = "/sim-leagues/leaderboard" }: { publicId: string; boardHref?: string }) {
  const res = useLeagueLoad(useCallback(() => api.getLeagueProfile(publicId), [publicId]), () => null, PROFILE_LOAD_ERROR, publicId);
  if (res.state === "off") return <NotOpen />;
  if (res.state === "loading") return <Shell><SkeletonCard lines={4} /><SkeletonCard lines={4} /></Shell>;
  if (res.state === "error" || !res.data) return <Shell><ErrorState compact message={res.error || PROFILE_LOAD_ERROR} onRetry={res.reload} /></Shell>;
  if (res.data.reason === "profile_not_found") {
    return (
      <Shell>
        <EmptyState title={PROFILE_GONE.title} subtitle={PROFILE_GONE.subtitle} centered>
          <ButtonLink href={boardHref} variant="secondary">{BOARD_TITLE}</ButtonLink>
        </EmptyState>
      </Shell>
    );
  }
  if (!res.data.ok || !res.data.profile) return <Shell><ErrorState compact message={leagueReasonMessage(res.data.reason)} onRetry={res.reload} /></Shell>;
  return (
    <Shell>
      <h1 className="text-xl font-extrabold">Profile</h1>
      {res.refreshFailed ? <RefreshFailedStrip text={PROFILE_LOAD_ERROR} onRetry={res.reload} /> : null}
      <ProfileBody profile={res.data.profile} reload={res.reload} />
    </Shell>
  );
}
