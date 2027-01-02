"use client";

import { inviteShareNote, shareInvite } from "@/lib/shareInvite";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useLatestGate } from "@/lib/useLatestGate";

import { Button, ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { Input } from "@/components/Input";
import { LeagueCrest } from "@/components/LeagueCrest";
import { SimTeamLogo } from "@/components/SimTeamIdentity";
import { InviteFriendsSheet } from "@/components/friends/InviteFriendsSheet";
import { useFriendsCount } from "@/components/friends/useFriends";
import { FriendOpenSeats } from "@/components/SimFriendSeats";
import { DraftChoiceField, useDraftOptions } from "@/components/SimDraftChoice";
import { LobbyDraftCard } from "@/components/SimDraftCard";
import { SimSectionTitle } from "@/components/SimGameParts";
import { InfoCard, SeatBar } from "@/components/SimSetupParts";
import { SimBirthFields } from "@/components/SimBirthFields";
import { FriendDraftList } from "@/components/SimFriendDraftList";
import { FriendDrafting } from "@/components/SimFriendLeagueParts";
import { FriendChanges, FriendSettingsBlock, FriendSettingsEditor, FriendSettingsSummary, LobbyTeamName } from "@/components/SimFriendSettings";
import { SkeletonCard } from "@/components/Skeleton";
import { ConfirmInPlace } from "@/components/ui/ConfirmInPlace";
import { ActionPills, type ActionPill } from "@/components/ui/ActionPills";
import { FloatingFooter } from "@/components/ui/FloatingFooter";
import { RoundLink } from "@/components/ui/RoundButton";
import { DeskColumns, DeskGrid } from "@/components/ui/DeskColumns";
import { useNow } from "@/components/SimLeagueHooks";
import { ListRow, SegmentedControl, Surface } from "@/components/ui/kit";
import { COMMISSIONER_TITLE, viewerTimeZone } from "@/lib/simFriendCommissioner";
import { JoinWithCode } from "@/components/JoinWithCode";
import { Tag } from "@/components/ui/Tag";
import { useRequireUsername } from "@/context/UsernameGateContext";
import { api } from "@/lib/api";
import { simErrorText } from "@/lib/simErrorText";
import { clearFormDraft, useFormDraft } from "@/lib/formDraft";
import { DRAFT_CHOICE_DEFAULT, draftChoiceBody, draftChoiceEffective, draftChoiceProblem, draftChoiceSummary, draftPlanLine, draftRoomPath, draftStartPrompt, draftSupportsManual, type DraftChoice } from "@/lib/simLeagueDraft";
import { INVITE_BUTTON } from "@/lib/simFriends";
import { EMPTY_BIRTH, birthBody, birthComplete, type BirthPick } from "@/lib/simBirth";
import {
  REAL_AGE_NEEDED,
  REAL_AI_NOTE,
  REAL_CHIP,
  REAL_KIND_REAL,
  REAL_KIND_REAL_NOTE,
  REAL_KIND_SIM,
  REAL_KIND_SIM_NOTE,
  REAL_KIND_TITLE,
  REAL_NEW_TITLE,
  REAL_NO_LIVE,
  REAL_NO_MONEY,
  REAL_RULES_TITLE,
  isRealCode,
  isRealLobby,
  realCreateBlock,
  realCreateCard,
  realFriendOptions,
  realJoinLink,
  realLayoutFor,
  realLobbyPath,
  realOptionsOn,
  realShareMessage,
  realStartLine,
  type RealOptions,
} from "@/lib/simReal";
import { SHARE_SITE_URL } from "@/lib/shareLinks";
import {
  FRIEND_CREATE_NOTE,
  FRIEND_COMMISSIONER,
  FRIEND_LEFT_BODY,
  FRIEND_LEFT_BODY_ENDED,
  FRIEND_LEFT_BODY_READ,
  lobbyDeletePrompt,
  FRIEND_LEFT_READ_ACTION,
  FRIEND_LEFT_TITLE,
  FRIEND_OPENING,
  FRIEND_SETTINGS_EDIT,
  FRIEND_WEEK_NOTE,
  FRIEND_DRAFT_POLL_MS,
  friendChangedValues,
  friendInitialValues,
  friendLeaguePath,
  friendLobbyWeekNote,
  friendOptionsOn,
  friendPoolScoring,
  friendRefusal,
  friendStage,
  friendStatusNote,
  firstGameLine,
  lobbyOpenTarget,
  type FriendOptions,
  type FriendRefusal,
  type FriendValue,
} from "@/lib/simFriendLeague";
import { seatJoinBody, visitorSeatStage } from "@/lib/simFriendRules";
import {
  LOBBY_OPEN_LABEL,
  LOBBY_START_LABEL,
  LOBBY_AI_FILL_NOTE,
  JOIN_LEAGUE_COPY,
  LOBBY_TABS,
  showLobbyTabs,
  LOBBY_WHO,
  lobbyCreateBlock,
  lobbyEmptyCopy,
  lobbyCreateCard,
  lobbyCreateWhy,
  lobbyJoinLink,
  lobbyMembersShown,
  lobbyActionAnswer,
  lobbyOpenSeatsLine,
  lobbyGoneCopy,
  lobbyReasonMessage,
  lobbySeatsFilled,
  lobbySeatsLegend,
  lobbySeatsLine,
  lobbyShareMessage,
  lobbyStatusChip,
  lobbyStatusNote,
  lobbyTabHours,
  lobbyWeekChip,
  lobbyWeekNote,
  lobbyWeekOptions,
  lobbyWhoNote,
  type SimLobby,
  type SimLobbyEnvelope,
  type SimLobbyOptions,
  type SimLobbyTab,
  type SimLobbyVisibility,
} from "@/lib/simLobby";
import { useRouter } from "@/lib/useAppRouter";

/**
 * Fantasy Sim friend lobbies (invite and public), built from the UI kit. Mobile twin: mobile/src/screens/SimLobby*.tsx. Copy and logic:
 * lib/simLobby.ts. Three views: the code box with the leagues open to everyone, the create form, and one lobby (invite code, seats, who is in).
 */
const muted = { color: "var(--color-text-secondary)" } as const;

/** The playoff field the commissioner picked (the layout text follows it), or the default when none was picked. */
function settingsPlayoff(friend: FriendOptions | null, settings: Record<string, FriendValue> | null): number | undefined {
  const v = settings?.playoff_teams ?? friend?.defaults?.playoff_teams;
  return typeof v === "number" ? v : undefined;
}

/** The share link of a lobby: a real league's link opens the same lobby page (its code starts with 0). */
function isRealCodeLink(code: string): string {
  return isRealCode(code) ? realJoinLink(SHARE_SITE_URL, code) : lobbyJoinLink(code);
}

function failureText(error: unknown): string {
  return simErrorText(error, "Could not reach Fantasy Sim. Try again.");
}

/** The end of the page: the destructive choice under its own title, same section style as the rest. */
function LobbyEnd({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2" data-testid="lobby-end">
      <SimSectionTitle glyph="alert" tone="danger" note={note}>{title}</SimSectionTitle>
      {children}
    </section>
  );
}

function LobbyRow({ lobby, onOpen }: { lobby: SimLobby; onOpen: () => void }) {
  return (
    <ListRow
      avatar={<LeagueCrest leagueId={lobby.code} name={lobby.name} size={40} />}
      title={lobby.name}
      subtitle={lobbySeatsLine(lobby)}
      trailing={<Tag label={lobby.started ? lobbyStatusChip(lobby) : lobbyWeekChip(lobby.week_hours)} tone={lobby.started ? "positive" : "accent"} />}
      onPress={onOpen}
      ariaLabel={`${lobby.name}, ${lobbySeatsLine(lobby)}, ${lobbyWeekChip(lobby.week_hours)}`}
    />
  );
}

export function SimLobbyHub() {
  const router = useRouter();
  const [tab, setTab] = useState<SimLobbyTab>("all");
  const [lobbies, setLobbies] = useState<SimLobby[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api
      .listSimLobbies(lobbyTabHours(tab))
      .then((res) => {
        if (cancelled) return;
        if (!res.ok) setError(lobbyReasonMessage(res.reason));
        else {
          setError(null);
          setLobbies(res.lobbies ?? []);
        }
      })
      .catch((e) => !cancelled && setError(failureText(e)));
    return () => {
      cancelled = true;
    };
  }, [tab, attempt]);

  const empty = lobbyEmptyCopy(tab);
  return (
    <main className="page-shell page-shell-desk flex flex-col gap-4">
      <DeskGrid className="gap-4">
      <div className="flex items-center justify-between gap-3 min-[1440px]:self-center">
        <h1 className="text-xl font-extrabold">{JOIN_LEAGUE_COPY.title}</h1>
        <Button size="sm" onClick={() => router.push("/sim-lobby/new")}>Create</Button>
      </div>
      <JoinWithCode onFind={(found) => router.push(`/sim-lobby/${found}`)} />
      <div className="desk-span flex flex-col gap-4">
      <h2 className="text-base font-bold">{JOIN_LEAGUE_COPY.open}</h2>
      {showLobbyTabs(tab, lobbies) ? <SegmentedControl ariaLabel="Week length" options={LOBBY_TABS} active={tab} onChange={(key) => { setError(null); setLobbies(null); setTab(key); }} /> : null}
      {error ? (
        <ErrorState compact message={error} onRetry={() => { setError(null); setLobbies(null); setAttempt((n) => n + 1); }} />
      ) : lobbies === null ? (
        <SkeletonCard lines={4} />
      ) : lobbies.length === 0 ? (
        <EmptyState title={empty.title} subtitle={empty.subtitle} actionLabel="Create a league" onAction={() => router.push("/sim-lobby/new")} />
      ) : (
        <Surface padding="none" className="desk-rows">
          {lobbies.map((lobby) => (
            <LobbyRow key={lobby.code} lobby={lobby} onOpen={() => {
              const target = lobbyOpenTarget(lobby);
              router.push(target.kind === "league" ? friendLeaguePath(target.id) : `/sim-lobby/${target.code}`);
            }} />
          ))}
        </Surface>
      )}
      </div>
      </DeskGrid>
    </main>
  );
}

export function SimLobbyCreate() {
  const router = useRouter();
  const requireUsername = useRequireUsername();
  const [options, setOptions] = useState<SimLobbyOptions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [visibility, setVisibility] = useFormDraft<SimLobbyVisibility>("new-league:who", "invite");
  const [hours, setHours] = useFormDraft<number | null>("new-league:hours", null);
  const [teams, setTeams] = useFormDraft<number | null>("new-league:teams", null);
  const draftOptions = useDraftOptions();
  const [draftChoice, setDraftChoice] = useFormDraft<DraftChoice>("new-league:draft", DRAFT_CHOICE_DEFAULT);
  const [name, setName] = useFormDraft("new-league:name", "");
  const [teamName, setTeamName] = useFormDraft("new-league:team-name", "");
  const [busy, setBusy] = useState(false);
  const [settings, setSettings] = useFormDraft<Record<string, FriendValue> | null>("new-league:settings", null);
  const [refusal, setRefusal] = useState<FriendRefusal>({ byField: {}, general: "" });
  // A real NFL league is a second choice. The choice appears only when the server answers the real options (404 while the flag is off).
  const [realOptions, setRealOptions] = useState<RealOptions | null>(null);
  const [kind, setKind] = useState<"sim" | "real">("sim");
  const [birth, setBirth] = useState<BirthPick>(EMPTY_BIRTH);
  const [askAge, setAskAge] = useState(false); // the server said a birth month and year is needed (age_needed): the age card appears
  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => api.getRealLeagueOptions()).then((res) => !cancelled && setRealOptions(realOptionsOn(res) ? res : null)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .getSimLobbyOptions()
      .then((res) => {
        if (cancelled) return;
        if (res.reason) setError(lobbyReasonMessage(res.reason));
        else setOptions(res);
      })
      .catch((e) => !cancelled && setError(failureText(e)));
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  if (error && !options) return <main className="page-shell page-shell-desk"><ErrorState compact message={error} onRetry={() => { setError(null); setAttempt((n) => n + 1); }} /></main>;
  if (!options) return <LobbyFormSkeleton />;

  const weekOptions = lobbyWeekOptions(options);
  const weekHours = hours ?? options.default_week_hours;
  const seatCount = teams ?? options.default_teams;
  const week = weekOptions.find((w) => w.hours === weekHours) ?? weekOptions[0];
  const real = kind === "real" && realOptionsOn(realOptions) ? realOptions : null;
  const needsBirth = real ? !real.age_known : askAge;
  const ageBlock = needsBirth && !birthComplete(birth) ? REAL_AGE_NEEDED : null;
  const block = real
    ? lobbyCreateBlock(name) ?? realCreateBlock(real) ?? ageBlock
    : lobbyCreateBlock(name) ?? lobbyCreateWhy(options) ?? ageBlock;
  const friend: FriendOptions | null = real ? realFriendOptions(real) : friendOptionsOn(options) ? options.friend_settings : null;
  const layout = real ? realLayoutFor(real, seatCount, settingsPlayoff(friend, settings)) : null;
  const cardCount = real ? 6 : friend ? 5 : 3;
  const settingValues = friend ? (settings ?? friendInitialValues(friend)) : {};

  const createNow = async () => {
    const sent = draftChoiceEffective(draftOptions, draftChoice);
    const choiceProblem = friend && draftOptions ? draftChoiceProblem(sent) : "";
    if (choiceProblem) {
      setRefusal({ byField: { draft: choiceProblem }, general: "" });
      return;
    }
    setBusy(true);
    setError(null);
    setRefusal({ byField: {}, general: "" });
    const chosen = friend ? friendChangedValues(friend, settingValues) : {};
    try {
      const body = {
        name: name.trim(), visibility, week_hours: weekHours, teams: seatCount, team_name: teamName.trim() || undefined,
        ...(Object.keys(chosen).length ? { settings: chosen } : {}),
        // The draft choice travels WITH the create call, so a refused or lost second call can never leave the league with the wrong draft.
        ...(friend && draftOptions ? draftChoiceBody(sent) : {}),
      };
      // Real: no pace or visibility (the NFL calendar and a private link), and the age answer travels with the call, never saved by this page.
      const res: SimLobbyEnvelope = real
        ? await api.createRealLeague({ ...body, visibility: "invite", week_hours: 0, ...(needsBirth ? (birthBody(birth) ?? {}) : {}) })
        : await api.createSimLobby({ ...body, ...(askAge ? (birthBody(birth) ?? {}) : {}) });
      if (res.reason === "age_needed") setAskAge(true);
      if (res.ok && res.lobby) {
        clearFormDraft("new-league:");
        router.replace(real ? realLobbyPath(res.lobby.code) : `/sim-lobby/${res.lobby.code}`);
      } else {
        const refused = friend ? friendRefusal(res, null, friend.fields) : null;
        if (refused && (refused.general || Object.keys(refused.byField).length)) setRefusal(refused);
        else setError(res.message || lobbyReasonMessage(res.reason));
        setBusy(false);
      }
    } catch (e) {
      const refused = friend ? friendRefusal(null, e, friend.fields) : null;
      if (refused && (refused.general || Object.keys(refused.byField).length)) setRefusal(refused);
      else setError(failureText(e));
      setBusy(false);
    }
  };

  const create = () => requireUsername(() => createNow(), "Save and create"); // asks for a username first, only when one is needed
  const createCard = real ? realCreateCard(real) : lobbyCreateCard(options);
  const createCardView = (
    <Surface>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-bold">{createCard.title}</h2>
        {createCard.needsPro ? <Tag label="Pro" tone="caution" /> : null}
      </div>
      <p className="mt-2 text-sm" style={muted}>{createCard.note}</p>
      {createCard.line ? <p className="mt-2 text-sm font-semibold">{createCard.line}</p> : null}
      {createCard.needsPro ? <div className="mt-3"><ButtonLink href="/premium" variant="secondary" fullWidth>See Pro</ButtonLink></div> : null}
    </Surface>
  );
  // Nobody fills in a form they cannot send: without Pro the page says so first, and offers the league they can join for free.
  if (createCard.needsPro) {
    return (
      <main className="page-shell page-shell-desk flex flex-col gap-4">
        <h1 className="text-xl font-extrabold">{real ? REAL_NEW_TITLE : "New sim league"}</h1>
        {createCardView}
        <JoinWithCode onFind={(found) => router.push(`/sim-lobby/${found}`)} />
      </main>
    );
  }
  return (
    <main className="page-shell page-shell-desk flex flex-col gap-4">
      <h1 className="text-xl font-extrabold">{real ? REAL_NEW_TITLE : "New sim league"}</h1>
      <DeskColumns
        sideSize="half"
        main={
      <>
      {realOptions ? (
        <InfoCard glyph="league" title={REAL_KIND_TITLE} summary={real ? REAL_KIND_REAL : REAL_KIND_SIM} index={0} count={cardCount} testId="lobby-card-kind">
          <SegmentedControl ariaLabel={REAL_KIND_TITLE} options={[{ key: "sim", label: REAL_KIND_SIM }, { key: "real", label: REAL_KIND_REAL }]} active={kind} onChange={(key) => setKind(key as "sim" | "real")} />
          <p className="text-sm" style={muted}>{real ? REAL_KIND_REAL_NOTE : REAL_KIND_SIM_NOTE}</p>
        </InfoCard>
      ) : null}
      {real ? null : (
        <InfoCard glyph="people" title="Who can join" summary={LOBBY_WHO.find((w) => w.key === visibility)?.label} index={0} count={cardCount} testId="lobby-card-who">
          <SegmentedControl ariaLabel="Who can join" options={LOBBY_WHO} active={visibility} onChange={setVisibility} />
          <p className="text-sm" style={muted}>{lobbyWhoNote(visibility)}</p>
        </InfoCard>
      )}
      <InfoCard glyph="league" title="Your league" summary={`${name.trim() || "No name yet"}, ${teamName.trim() || "your team"}, ${seatCount} teams`} index={1} count={cardCount} testId="lobby-card-league">
        <label className="flex flex-col gap-2 text-sm font-semibold">
          League name
          <Input value={name} maxLength={options.name_max} placeholder="Sunday Scaries" onChange={(e) => setName(e.target.value)} />
          <span className="self-end text-label" style={muted}>{name.length}/{options.name_max}</span>
        </label>
        <label className="flex flex-col gap-2 text-sm font-semibold">
          Your team name
          <Input value={teamName} maxLength={options.team_name_max} placeholder="Your Team" onChange={(e) => setTeamName(e.target.value)} />
        </label>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-semibold">Teams</span>
          <SegmentedControl ariaLabel="Teams" options={options.team_counts.map((n) => ({ key: String(n), label: String(n) }))} active={String(seatCount)} onChange={(key) => setTeams(Number(key))} />
        </div>
      </InfoCard>
      {real ? (
        <InfoCard glyph="clock" title="The season" summary={layout?.text ?? REAL_CHIP} index={2} count={cardCount} testId="lobby-card-season">
          <p className="text-sm" style={muted}>{REAL_NO_LIVE}</p>
          {layout ? layout.rules.map((r) => <p key={r.key} className="text-sm" style={muted}>{r.text}</p>) : null}
        </InfoCard>
      ) : (
        <InfoCard glyph="clock" title="Pace" summary={`${week?.pace ? `${week.pace}, ` : ""}${weekHours}-hour weeks`} index={2} count={cardCount} testId="lobby-card-pace">
          <SegmentedControl ariaLabel="Week length" options={weekOptions.map((w) => ({ key: w.key, label: w.label }))} active={String(weekHours)} onChange={(key) => setHours(Number(key))} />
          {week ? <p className="text-sm" style={muted}>{friend ? FRIEND_WEEK_NOTE(week.hours) : lobbyWeekNote(week.hours, week.days)}</p> : null}
        </InfoCard>
      )}
      </>
        }
        side={
      <>
      {needsBirth ? (
        <InfoCard glyph="people" title="Your age" summary={birthComplete(birth) ? "Thanks" : "Birth month and year"} index={3} count={cardCount} testId="lobby-card-age">
          <SimBirthFields value={birth} onChange={setBirth} />
        </InfoCard>
      ) : null}
      {friend ? (
        <>
          {draftOptions ? (
            <InfoCard glyph="draft" title="Draft" summary={draftChoiceSummary(draftChoiceEffective(draftOptions, draftChoice), draftSupportsManual(draftOptions))} index={3} count={5} testId="lobby-card-draft">
              <DraftChoiceField bare options={draftOptions} choice={draftChoice} error={refusal.byField.draft} onChange={(next) => { setDraftChoice(next); setRefusal((r) => ({ ...r, byField: { ...r.byField, draft: "" } })); }} />
            </InfoCard>
          ) : null}
          <FriendSettingsBlock options={friend} values={settingValues} teams={seatCount} hours={real ? 0 : weekHours} errors={refusal.byField} general={refusal.general}
            onChange={(key, value) => { setSettings({ ...settingValues, [key]: value }); setRefusal((r) => ({ ...r, byField: { ...r.byField, [key]: "" } })); }} />
          <p className="text-sm" style={muted}>{real ? REAL_NO_MONEY : FRIEND_CREATE_NOTE}</p>
        </>
      ) : null}
      {createCardView}
      {error ? <p className="text-sm" style={muted} role="alert">{error}</p> : null}
      <div>
        <Button fullWidth loading={busy} disabled={Boolean(block)} disabledReason={block ?? undefined} onClick={create}>Create league</Button>
      </div>
      </>
        }
      />
    </main>
  );
}

export function SimLobbyDetail({ code }: { code: string }) {
  const router = useRouter();
  const requireUsername = useRequireUsername();
  const [lobby, setLobby] = useState<SimLobby | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState<"never_found" | "deleted" | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [teamName, setTeamName] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [confirmStart, setConfirmStart] = useState(false);
  const now = useNow(60000); // the first game line is read from now, so it moves on if the page stays open
  const [upsell, setUpsell] = useState<{ title: string; body: string } | null>(null);
  // A real NFL league asks for a birth month and year (only the yes/no answer is kept) when the server says it still needs it.
  const [birth, setBirth] = useState<BirthPick>(EMPTY_BIRTH);
  const [askAge, setAskAge] = useState(false);
  const [editing, setEditing] = useState<"closed" | "loading" | FriendOptions>("closed");
  const [editError, setEditError] = useState<string | null>(null);
  // "Invite friends" shows only while the friends list is on; with it off the lobby keeps its share link and nothing else changes.
  const friendsOn = useFriendsCount().status === "on";
  const [inviteOpen, setInviteOpen] = useState(false);
  const busyRef = useRef(false);
  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);
  // A background refresh that is still on its way when a join / start / leave begins (or a newer refresh starts) is ignored, so an
  // older answer never lands on top of the lobby that action just returned.
  const refreshGate = useLatestGate();
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(copiedTimer.current), []);

  // Fresh when the tab comes back to the front, and while the lobby is still filling up a light refresh that pauses when the tab is hidden.
  const stage = lobby ? friendStage(lobby) : "own_copy";
  const waiting = Boolean(lobby && (!lobby.started || stage === "drafting"));
  const pollMs = stage === "drafting" ? FRIEND_DRAFT_POLL_MS : 15000;
  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      if (busyRef.current || document.visibilityState !== "visible") return;
      const current = refreshGate.begin();
      api
        .getSimLobby(code)
        .then((res) => {
          if (cancelled || !current() || busyRef.current) return;
          if (res.lobby) setLobby(res.lobby);
          // The host deleted it while it was open: say so now, not when the next action fails.
          else if (res.reason === "lobby_not_found") setNotFound("deleted");
        })
        .catch(() => undefined);
    };
    const onVisible = () => refresh();
    document.addEventListener("visibilitychange", onVisible);
    const id = waiting ? window.setInterval(refresh, pollMs) : null;
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      if (id) window.clearInterval(id);
    };
  }, [code, waiting, pollMs, refreshGate]);

  // The shared league is playing: its own pages take over (home, lineup, free agents, standings).
  const leagueId = lobby?.league_id ?? null;
  useEffect(() => {
    if (stage === "open" && leagueId) router.replace(friendLeaguePath(leagueId));
  }, [stage, leagueId, router]);

  useEffect(() => {
    let cancelled = false;
    api
      .getSimLobby(code)
      .then((res) => {
        if (cancelled) return;
        if (res.lobby) setLobby(res.lobby);
        else if (res.reason === "lobby_not_found") setNotFound("never_found");
        else setError(lobbyReasonMessage(res.reason));
      })
      .catch((e) => !cancelled && setError(failureText(e)));
    return () => {
      cancelled = true;
    };
  }, [code, attempt]);

  const act = useCallback(async (run: () => Promise<SimLobbyEnvelope>, done: (res: SimLobbyEnvelope) => void) => {
    setBusy(true);
    setError(null);
    setUpsell(null);
    refreshGate.cancel();
    try {
      // "Already joined" with no lobby in the answer: open the league they already have a seat in.
      const res = await lobbyActionAnswer(await run(), () => api.getSimLobby(code));
      if (res.reason === "lobby_not_found") setNotFound("deleted");
      else if (res.ok || res.reason === "already_joined") done(res);
      else {
        if (res.lobby) setLobby(res.lobby);
        if (res.reason === "premium_required" && res.upsell) setUpsell(res.upsell);
        if (res.reason === "age_needed") setAskAge(true);
        setError(res.message || lobbyReasonMessage(res.reason));
      }
    } catch (e) {
      setError(failureText(e));
    } finally {
      setBusy(false);
    }
  }, [refreshGate, code]);

  // Start (host) or re-open (member) the league: both answer with the lobby carrying the caller's own save, which is the draft.
  const openDraft = (run: () => Promise<SimLobbyEnvelope>) =>
    act(run, (res) => {
      if (res.lobby) setLobby(res.lobby);
      const gameId = res.lobby?.game_id;
      if (gameId) router.push(`/gm-game?game=${encodeURIComponent(gameId)}`);
    });

  const share = async () => {
    if (!lobby) return;
    // Closing the share sheet is not a failure; a plain copy and a failure each say so (the code and link are on screen).
    setError(inviteShareNote(await shareInvite(isRealLobby(lobby) ? realShareMessage(lobby, SHARE_SITE_URL) : lobbyShareMessage(lobby)), "Couldn't share the link. The code is on screen to share by hand."));
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(isRealCodeLink(code));
      setCopied(true);
      clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard permission: say so, the link is selectable on screen.
      setError("Couldn't copy the link. Select it on screen and copy it by hand.");
    }
  };

  if (notFound) {
    return (
      <main className="page-shell page-shell-desk">
        <EmptyState title={lobbyGoneCopy(notFound).title} subtitle={lobbyGoneCopy(notFound).subtitle} actionLabel={JOIN_LEAGUE_COPY.title} onAction={() => router.push("/sim-lobby")} centered />
      </main>
    );
  }
  if (error && !lobby) return <main className="page-shell page-shell-desk"><ErrorState compact message={error} onRetry={() => { setError(null); setAttempt((n) => n + 1); }} /></main>;
  if (!lobby) return <LobbyDetailSkeleton />;

  if (stage === "left") {
    return <main className="page-shell page-shell-desk"><EmptyState title={FRIEND_LEFT_TITLE} subtitle={lobby.result_league_id ? FRIEND_LEFT_BODY_READ : lobby.league_status === "complete" ? FRIEND_LEFT_BODY_ENDED : FRIEND_LEFT_BODY} actionLabel={lobby.result_league_id ? FRIEND_LEFT_READ_ACTION : JOIN_LEAGUE_COPY.title} onAction={() => router.push(lobby.result_league_id ? `${friendLeaguePath(lobby.result_league_id)}/season` : "/sim-lobby")} centered /></main>;
  }
  if (stage === "open") return <main className="page-shell page-shell-desk"><p className="text-sm" role="status" style={muted}>{FRIEND_OPENING}</p></main>;
  const friendLobby = stage === "before" || stage === "drafting";
  const visitor = friendLobby ? visitorSeatStage(lobby) : null;
  const startEdit = async () => {
    setEditError(null);
    setEditing("loading");
    try {
      const res = await api.getSimLobbyOptions();
      if (friendOptionsOn(res)) setEditing(res.friend_settings);
      else {
        setEditing("closed");
        setEditError(lobbyReasonMessage("friend_leagues_unavailable"));
      }
    } catch (e) {
      setEditing("closed");
      setEditError(failureText(e));
    }
  };
  const reloadLobby = () => api.getSimLobby(code).then((res) => res.lobby && setLobby(res.lobby)).catch(() => undefined);
  const { shown, hidden } = lobbyMembersShown(lobby.members, expanded);
  const deleteControl = (
    <ConfirmInPlace variant="button" label="Delete league" mode="sheet" keepLabel="Keep it" prompt={lobbyDeletePrompt(Math.max(0, lobby.seats_filled - 1))} confirmLabel="Delete league" errorText="Could not delete the league."
      onConfirm={async () => {
        const res = await api.deleteSimLobby(lobby.code);
        if (!res.ok) return false;
        router.replace("/sim-lobby");
      }} />
  );
  const drafting = stage === "drafting" && !visitor;
  const startNode = confirmStart ? (
    <div className="mt-3">
      <p className="text-sm" role="alert">{friendLobby ? draftStartPrompt(lobby.rules?.draft, firstGameLine(lobby, now, undefined, viewerTimeZone())) : `Start now? ${lobbyStatusNote(lobby)} Nobody else can join after this.`}</p>
      <div className="mt-3 flex gap-2">
        <Button fullWidth loading={busy} onClick={() => { setConfirmStart(false); openDraft(() => api.startSimLobby(lobby.code)); }}>Start the league</Button>
        <Button fullWidth variant="ghost" onClick={() => setConfirmStart(false)}>Keep waiting</Button>
      </div>
    </div>
  ) : (
    <Button className="mt-3" fullWidth loading={busy} disabled={!lobby.can_start} disabledReason={lobby.can_start ? undefined : lobbyReasonMessage("not_enough_members")}
      onClick={() => setConfirmStart(true)}>{LOBBY_START_LABEL}</Button>
  );
  // Someone who opened an invite came to join: in a friend league that is the first card, and the code to pass on waits until they are in.
  const visiting = friendLobby && !lobby.is_member && !drafting;
  // Who is in comes right after the invite in a real league (the people you are waiting for), and after the seats in any other.
  const whoIsIn = (
    <>
      <SimSectionTitle glyph="people">Who is in</SimSectionTitle>
      <Surface padding="none">
        {shown.map((m, index) => (
          <ListRow
            key={`${index}-${m.team_name}`}
            avatar={<SimTeamLogo name={m.team_name} seat={m.team_id} size="card" />}
            title={m.team_name}
            subtitle={friendLobby ? (m.is_you ? "You" : undefined) : m.is_you ? (m.is_host ? "You, commissioner" : "You") : m.is_host ? "Commissioner" : undefined}
            trailing={m.is_host ? <Tag label={FRIEND_COMMISSIONER} tone="accent" /> : undefined}
          />
        ))}
        {lobby.seats_open > 0 ? <ListRow title={lobbyOpenSeatsLine(lobby.seats_open)} /> : null}
      </Surface>
      {hidden > 0 || expanded ? (
        <Button variant="ghost" onClick={() => setExpanded((v) => !v)}>{expanded ? "Show fewer" : `Show all ${lobby.members.length}`}</Button>
      ) : null}
    </>
  );
  const errorNode = error ? <p role="alert" className="text-sm" style={muted}>{error}</p> : null; // a refused join says why right under its button
  const joinNode = (
    <Surface>
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-2 text-sm font-semibold">
              Your team name
              <Input value={teamName} maxLength={40} placeholder="Your Team" onChange={(e) => setTeamName(e.target.value)} />
            </label>
            {askAge ? <SimBirthFields value={birth} onChange={setBirth} /> : null}
            <Button fullWidth loading={busy} disabled={lobby.started || lobby.seats_open <= 0} disabledReason={lobby.started ? lobbyReasonMessage("lobby_started") : lobby.seats_open <= 0 ? lobbyReasonMessage("lobby_full") : undefined}
              onClick={() => void requireUsername(() => act(() => (askAge ? api.joinSimLobby(lobby.code, teamName.trim(), undefined, birthBody(birth)) : api.joinSimLobby(lobby.code, teamName.trim())), (res) => res.lobby && setLobby(res.lobby)), "Save and join")}>
              Join league
            </Button>
          </div>
        </Surface>
  );
  // Somebody with the code of a started league sees the open teams first, in the join card's place.
  const seatsNode = visitor ? (
    <FriendOpenSeats stage={visitor} seats={lobby.open_seats ?? []} busy={busy} onTake={(teamId) => void requireUsername(() => act(() => api.joinSimLobby(lobby.code, "", seatJoinBody(teamId).seat), (res) => res.lobby && setLobby(res.lobby)), "Save and join")} />
  ) : null;
  const startInSeats = friendLobby && lobby.is_host && lobby.is_member && !lobby.started;
  const inviteFriends = friendsOn && friendLobby && lobby.is_member && !lobby.started;
  // The commissioner page (Settings): the host of a friend league that has not started.
  // Chat is the league's own page: only a member of a friend league that has its league id yet.
  const chatHref = friendLobby && lobby.is_member && lobby.league_id ? `/sim-leagues/${encodeURIComponent(lobby.league_id)}/chat` : null;
  const commissionerOpen = Boolean(lobby.is_host && lobby.is_member && stage === "before" && friendLobby && lobby.settings);
  return (
    <main className="page-shell page-shell-desk flex flex-col gap-4">
      <DeskColumns
        sideSize="half"
        main={
      <>
      {inviteFriends ? <InviteFriendsSheet code={lobby.code} open={inviteOpen} onClose={() => setInviteOpen(false)} onShareLink={() => void share()} /> : null}
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h1 className="min-w-0 text-xl font-extrabold">{lobby.name}</h1>
          <div className="flex flex-wrap items-center gap-2">
            <Tag label={lobbyStatusChip(lobby)} tone={lobby.started ? "positive" : "neutral"} />
            <Tag label={isRealLobby(lobby) ? REAL_CHIP : lobbyWeekChip(lobby.week_hours)} tone="accent" />
          </div>
        </div>
        {commissionerOpen ? <RoundLink icon="settings" label={COMMISSIONER_TITLE} href={`/sim-lobby/${encodeURIComponent(lobby.code)}/commissioner`} testId="commissioner-entry" /> : null}
      </div>
      {isRealLobby(lobby) && lobby.real.status !== "started" ? <p className="text-sm" style={muted} data-testid="real-start-line">{realStartLine(lobby.real)}</p> : null}
      {drafting ? <FriendDrafting room={lobby.rules?.draft?.type === "live" && lobby.league_id ? { href: draftRoomPath(lobby.league_id), when: draftPlanLine(lobby.rules.draft) } : undefined} /> : null}
      {visiting ? (seatsNode ?? joinNode) : null}
      {visiting ? errorNode : null}
      {drafting || visiting ? null : (
        <div className="flex flex-col gap-2" data-testid="lobby-invite-card">
          <ActionPills
            label="League actions"
            pills={[
              { key: "invite", label: "Invite", ariaLabel: inviteFriends ? INVITE_BUTTON : "Share link", icon: "share", onClick: inviteFriends ? () => setInviteOpen(true) : () => void share(), testId: "lobby-pill-invite" },
              { key: "copy", label: copied ? "Copied" : "Copy link", icon: "copy", onClick: () => void copy(), testId: "lobby-pill-copy" },
              ...(chatHref ? [{ key: "chat", label: "Chat", icon: "chat" as const, href: chatHref, testId: "lobby-pill-chat" } satisfies ActionPill] : []),
            ]}
          />
          <p className="text-sm" style={muted}>{lobbyWhoNote(lobby.visibility, isRealLobby(lobby))}</p>
        </div>
      )}
      {isRealLobby(lobby) ? whoIsIn : null}
      {isRealLobby(lobby) ? (
        <InfoCard glyph="clock" title={REAL_RULES_TITLE} summary={lobby.real.layout.text} testId="real-rules-card">
          <p className="text-sm" style={muted}>{REAL_NO_LIVE}</p>
          {lobby.real.layout.rules.map((r) => <p key={r.key} className="text-sm" style={muted}>{r.text}</p>)}
          <p className="text-sm" style={muted}>{REAL_NO_MONEY}</p>
        </InfoCard>
      ) : null}
      <InfoCard glyph="people" title="Seats" summary={`${lobbySeatsFilled(lobby)} spots taken`} testId="lobby-seats-card" action={drafting || visiting ? undefined : <span className="text-sm font-semibold" style={muted}>Code <span className="tabular-nums" data-testid="lobby-code">{lobby.code}</span></span>}>
        <div className="flex flex-col gap-2">
          <SeatBar people={lobby.seats_filled} total={lobby.teams} />
          <p className="text-label" style={muted} data-testid="lobby-seats-legend">{isRealLobby(lobby) ? REAL_AI_NOTE : lobbySeatsLegend(lobby)}</p>
        </div>
        {friendLobby ? (drafting ? null : (
          <>
            <p className="text-sm" style={muted} data-testid="lobby-status-note">{lobby.is_member ? friendStatusNote(lobby) : friendLobbyWeekNote(lobby)}</p>
            {stage === "before" ? <p className="text-sm" style={muted} data-testid="lobby-first-game">{firstGameLine(lobby, now, undefined, viewerTimeZone())}</p> : null}
          </>
        )) : (
          <div className="flex flex-col gap-1">
            <p className="text-sm" style={muted}>{lobbyWeekNote(lobby.week_hours, lobby.season_days)}</p>
            {lobby.is_member ? <p className="text-sm" style={muted} data-testid="lobby-status-note">{lobbyStatusNote(lobby)}</p> : null}
          </div>
        )}
        {startInSeats && confirmStart ? startNode : null}
      </InfoCard>
      {isRealLobby(lobby) ? null : whoIsIn}
      {visiting ? null : errorNode}
      {startInSeats && !confirmStart ? (
        <FloatingFooter below={lobby.can_start && lobby.seats_open > 0 ? LOBBY_AI_FILL_NOTE : null}>
          <Button fullWidth loading={busy} disabled={!lobby.can_start} disabledReason={lobby.can_start ? undefined : lobbyReasonMessage("not_enough_members")} onClick={() => setConfirmStart(true)}>
            {LOBBY_START_LABEL}
          </Button>
        </FloatingFooter>
      ) : null}
      {upsell ? (
        <Surface>
          <h2 className="text-base font-bold">{upsell.title}</h2>
          <p className="mt-1 text-sm" style={muted}>{upsell.body}</p>
          <div className="mt-3"><ButtonLink href="/premium" variant="secondary" fullWidth>See Pro</ButtonLink></div>
        </Surface>
      ) : null}
      </>
        }
        side={
      <>
      {friendLobby && lobby.settings ? (
        <>
          {lobby.is_member && stage === "before" ? <LobbyTeamName code={lobby.code} current={lobby.members.find((m) => m.is_you)?.team_name ?? ""} onSaved={() => void reloadLobby()} /> : null}
          {editing !== "closed" && editing !== "loading" && stage === "before" ? (
            <FriendSettingsEditor options={editing} lobby={lobby} teamCounts={editing.team_counts.filter((n) => n >= lobby.seats_filled)}
              onClose={() => setEditing("closed")}
              onSaved={(next) => { if (next) setLobby(next); else void reloadLobby(); setEditing("closed"); }}
              onStale={(message) => { setEditing("closed"); setEditError(message); void reloadLobby(); }} />
          ) : (
            <FriendSettingsSummary view={lobby.settings} rules={lobby.rules} members={lobby.members} skip={["draft", "draft_order"]}
              action={lobby.is_host && stage === "before" && lobby.settings.editable ? <Button size="sm" variant="secondary" loading={editing === "loading"} onClick={() => void startEdit()}>{FRIEND_SETTINGS_EDIT}</Button> : undefined} />
          )}
          {editError ? <p role="alert" className="text-sm" style={muted}>{editError}</p> : null}
          {stage === "before" ? <LobbyDraftCard lobby={lobby} onSaved={(next) => { if (next) setLobby(next); else void reloadLobby(); }} /> : null}
          {lobby.is_member && stage === "before" ? <FriendDraftList code={lobby.code} scoring={friendPoolScoring(lobby)} locked={false} live={lobby.rules?.draft?.type === "live"} /> : null}
          {lobby.is_member ? <FriendChanges changes={lobby.changes} /> : null}
        </>
      ) : null}
      {drafting ? null : !lobby.is_member ? (
        visiting ? null : joinNode
      ) : lobby.started ? (
        <>
          <Button fullWidth loading={busy} onClick={() => lobby.game_id ? router.push(`/gm-game?game=${encodeURIComponent(lobby.game_id)}`) : openDraft(() => api.enterSimLobby(lobby.code))}>{LOBBY_OPEN_LABEL}</Button>
          {lobby.is_host ? <LobbyEnd title="Delete league" note="This removes it for everyone.">{deleteControl}</LobbyEnd> : null}
        </>
      ) : lobby.is_host ? (
        <>
          {friendLobby ? null : <Surface>{startNode}</Surface>}
          <LobbyEnd title="Delete league" note="This removes it for everyone.">{deleteControl}</LobbyEnd>
        </>
      ) : (
        <LobbyEnd title="Leave league" note="Your team is removed and your seat opens up.">
          <ConfirmInPlace variant="button" label="Leave league" mode="sheet" prompt="Leave this league? Your team is removed and your seat opens up." confirmLabel="Leave" keepLabel="Stay" errorText="Could not leave the league."
            onConfirm={async () => {
              const res = await api.leaveSimLobby(lobby.code);
              if (!res.ok) return false;
              router.replace("/sim-lobby");
            }} />
        </LobbyEnd>
      )}
      </>
        }
      />
    </main>
  );
}

/** What a lobby page shows while it loads: the same two columns the page has from 1440px, one card each. */
function LobbyDetailSkeleton() {
  return (
    <main className="page-shell page-shell-desk">
      <DeskColumns sideSize="half" main={<SkeletonCard lines={6} />} side={<div className="desk-only"><SkeletonCard lines={6} /></div>} />
    </main>
  );
}

/** The create form while it loads: the two-up card grid it becomes from 1440px. */
function LobbyFormSkeleton() {
  return (
    <main className="page-shell page-shell-desk">
      <DeskColumns
        sideSize="half"
        main={<><SkeletonCard lines={6} /><div className="desk-only"><SkeletonCard lines={4} /></div></>}
        side={<div className="desk-only"><SkeletonCard lines={6} /></div>}
      />
    </main>
  );
}
