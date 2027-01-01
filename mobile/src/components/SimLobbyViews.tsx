import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import KeyboardAvoid from './KeyboardAvoid';
import { ScrollView, Share, StyleSheet, View } from 'react-native';
import { useHeaderHeight } from '@react-navigation/elements';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import AppText from './AppText';
import Button from './Button';
import ConfirmInPlace from './ConfirmInPlace';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import GridBackground from './GridBackground';
import Input from './Input';
import JoinWithCode from './JoinWithCode';
import LeagueCrest from './LeagueCrest';
import RefreshFailedStrip from './RefreshFailedStrip';
import { InviteFriendsSheet } from './friends/InviteFriendsSheet';
import { useFriendsCount } from './friends/useFriends';
import { FriendOpenSeats } from './SimFriendSeats';
import { DraftChoiceField, useDraftOptions } from './SimDraftChoice';
import { LobbyDraftCard } from './SimDraftCard';
import { useNow } from './SimLeagueHooks';
import { SimSectionTitle } from './SimGameParts';
import { InfoCard, SeatBar } from './SimSetupParts';
import { SimBirthFields } from './SimBirthFields';
import { FriendDraftList } from './SimFriendDraftList';
import { FriendDrafting } from './SimFriendLeagueParts';
import { COMMISSIONER_TITLE, viewerTimeZone } from '../lib/simFriendCommissioner';
import { FriendChanges, FriendSettingsBlock, FriendSettingsEditor, FriendSettingsSummary, LobbyTeamName } from './SimFriendSettings';
import { SkeletonCard } from './Skeleton';
import Tag from './Tag';
import ActionPills from './ActionPills';
import FloatingFooter from './FloatingFooter';
import RoundButton from './RoundButton';
import { ListRow, SegmentedControl, Surface } from './kit';
import { useThemeMode } from '../context/ThemeModeContext';
import { closeOverlaysThen } from '../lib/afterOverlays';
import { api } from '../lib/api';
import { clearFormDraft, useFormDraft } from '../lib/formDraft';
import { DRAFT_CHOICE_DEFAULT, draftChoiceBody, draftChoiceEffective, draftChoiceProblem, draftChoiceSummary, draftPlanLine, draftStartPrompt, draftSupportsManual, type DraftChoice } from '../lib/simLeagueDraft';
import { FOOTER_SCROLL } from '../lib/footerScroll';
import { usePlanVersion } from '../lib/planChange';
import { useOrbClearance } from '../lib/orbLayout';
import {
  JOIN_LEAGUE_COPY,
  LOBBY_TABS,
  showLobbyTabs,
  LOBBY_WHO,
  LOBBY_OPEN_LABEL,
  LOBBY_START_LABEL,
  LOBBY_AI_FILL_NOTE,
  lobbyCodeReady,
  lobbyCreateBlock,
  lobbyEmptyCopy,
  lobbyCreateCard,
  lobbyCreateWhy,
  lobbyJoinLink,
  lobbyMembersShown,
  lobbyNormalizeCode,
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
  type LobbyGone,
  type SimLobby,
  type SimLobbyEnvelope,
  type SimLobbyOptions,
  type SimLobbyTab,
  type SimLobbyVisibility,
} from '../lib/simLobby';
import { simErrorText } from '../lib/simErrorText';
import { INVITE_BUTTON } from '../lib/simFriends';
import { useLatestGate } from '../lib/useLatestGate';
import {
  FRIEND_CREATE_NOTE,
  FRIEND_DRAFT_POLL_MS,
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
  friendChangedValues,
  friendInitialValues,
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
} from '../lib/simFriendLeague';
import { seatJoinBody, visitorSeatStage } from '../lib/simFriendRules';
import { EMPTY_BIRTH, birthBody, birthComplete, type BirthPick } from '../lib/simBirth';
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
  isRealLobby,
  realCreateBlock,
  realCreateCard,
  realFriendOptions,
  realJoinLink,
  realLayoutFor,
  realOptionsOn,
  realShareMessage,
  realStartLine,
  type RealOptions,
} from '../lib/simReal';
import { SHARE_SITE_URL } from '../lib/shareLinks';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { spacing, type ThemeColors, FS } from '../theme';
import { useRequireUsername } from '../context/UsernameGateContext';

/**
 * Fantasy Sim friend lobbies (invite and public), built from the UI kit. Web twin: web-next/src/components/SimLobbyContent.tsx.
 * Copy and logic: lib/simLobby.ts. Platform difference: no Copy button (the app ships no clipboard module), the share sheet offers Copy.
 */
/** The end of the page: the destructive choice under its own title, same section style as the rest. */
function LobbyEnd({ title, note, children }: { title: string; note: string; children: React.ReactNode }) {
  const styles = useLobbyStyles();
  return (
    <View style={styles.tight} testID="lobby-end">
      <SimSectionTitle glyph="alert" tone="danger" title={title} caption={note} />
      {children}
    </View>
  );
}

function failureText(error: unknown): string {
  return simErrorText(error, 'Could not reach Fantasy Sim. Try again.');
}

function useLobbyStyles() {
  const { colors } = useThemeMode();
  return useMemo(() => createStyles(colors), [colors]);
}

function LobbyScroll({ children, footer }: { children: React.ReactNode; footer?: (lift: number, onHeight: (h: number) => void) => React.ReactNode }) {
  const styles = useLobbyStyles();
  const orbClearance = useOrbClearance();
  const [footerHeight, setFooterHeight] = useState(0);
  const headerHeight = useHeaderHeight();
  return (
    <View style={styles.root}>
      <GridBackground />
      <KeyboardAvoid style={{ flex: 1 }}>
        <ScrollView {...FOOTER_SCROLL} style={styles.container} contentContainerStyle={[styles.content, { paddingBottom: orbClearance + (footer ? footerHeight : 0), paddingTop: headerHeight + spacing.md }]} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      </KeyboardAvoid>
      {footer ? footer(orbClearance, setFooterHeight) : null}
    </View>
  );
}

/** The playoff field the commissioner picked (the layout text follows it), or the default when none was picked. */
function settingsPlayoff(friend: FriendOptions | null, settings: Record<string, FriendValue> | null): number | undefined {
  const v = settings?.playoff_teams ?? friend?.defaults?.playoff_teams;
  return typeof v === 'number' ? v : undefined;
}

export function SimLobbyHubView({ onOpen, onCreate, onOpenLeague }: { onOpen: (code: string) => void; onCreate: () => void; onOpenLeague?: (id: string) => void }) {
  const styles = useLobbyStyles();
  const [tab, setTab] = useState<SimLobbyTab>('all');
  const [lobbies, setLobbies] = useState<SimLobby[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [attempt, setAttempt] = useState(0);
  // The list is read again every time the page comes back into view (after Back from a league that was left or deleted, or a new one
  // was created), keeping what is on screen until the new answer lands.
  const focused = useIsFocused();

  useEffect(() => {
    if (!focused) return undefined;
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
  }, [tab, attempt, focused]);

  const empty = lobbyEmptyCopy(tab);
  return (
    <LobbyScroll>
      <View style={styles.titleRow}>
        <AppText style={styles.pageTitle} accessibilityRole="header">{JOIN_LEAGUE_COPY.title}</AppText>
        <Button label="Create" size="sm" onPress={onCreate} />
      </View>
      <JoinWithCode onFind={onOpen} />
      <AppText style={styles.cardTitle} accessibilityRole="header">{JOIN_LEAGUE_COPY.open}</AppText>
      {showLobbyTabs(tab, lobbies) ? <SegmentedControl options={LOBBY_TABS} active={tab} onChange={(key) => { setLobbies(null); setError(null); setTab(key); }} /> : null}
      {error && lobbies !== null ? <RefreshFailedStrip onRetry={() => setAttempt((n) => n + 1)} /> : null}
      {error && lobbies === null ? (
        <ErrorState compact message={error} onRetry={() => { setError(null); setLobbies(null); setAttempt((n) => n + 1); }} />
      ) : lobbies === null ? (
        <SkeletonCard />
      ) : lobbies.length === 0 ? (
        <EmptyState icon="people-outline" topic="sim" title={empty.title} subtitle={empty.subtitle} actionLabel="Create a league" onPressAction={onCreate} />
      ) : (
        <Surface open padding="none">
          {lobbies.map((lobby) => (
            <ListRow
              key={lobby.code}
              avatar={<LeagueCrest leagueId={lobby.code} name={lobby.name} size={40} />}
              title={lobby.name}
              subtitle={lobbySeatsLine(lobby)}
              trailing={<Tag label={lobby.started ? lobbyStatusChip(lobby) : lobbyWeekChip(lobby.week_hours)} tone={lobby.started ? 'positive' : 'accent'} />}
              onPress={() => {
                const target = lobbyOpenTarget(lobby);
                if (target.kind === 'league' && onOpenLeague) onOpenLeague(target.id);
                else onOpen(lobby.code);
              }}
              accessibilityLabel={`${lobby.name}, ${lobbySeatsLine(lobby)}, ${lobbyWeekChip(lobby.week_hours)}`}
            />
          ))}
        </Surface>
      )}
    </LobbyScroll>
  );
}

export function SimLobbyCreateView({ onCreated }: { onCreated: (code: string) => void }) {
  const styles = useLobbyStyles();
  const requireUsername = useRequireUsername();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [options, setOptions] = useState<SimLobbyOptions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const planVersion = usePlanVersion(); // a purchase made anywhere reloads whether this person can create
  const [visibility, setVisibility] = useFormDraft<SimLobbyVisibility>('new-league:who', 'invite');
  const [hours, setHours] = useFormDraft<number | null>('new-league:hours', null);
  const [teams, setTeams] = useFormDraft<number | null>('new-league:teams', null);
  const draftOptions = useDraftOptions();
  const [draftChoice, setDraftChoice] = useFormDraft<DraftChoice>('new-league:draft', DRAFT_CHOICE_DEFAULT);
  const [name, setName] = useFormDraft('new-league:name', '');
  const [teamName, setTeamName] = useFormDraft('new-league:team-name', '');
  const [busy, setBusy] = useState(false);
  const [settings, setSettings] = useFormDraft<Record<string, FriendValue> | null>('new-league:settings', null);
  const [refusal, setRefusal] = useState<FriendRefusal>({ byField: {}, general: '' });
  // A real NFL league is a second choice. The choice appears only when the server answers the real options (404 while the flag is off).
  const [realOptions, setRealOptions] = useState<RealOptions | null>(null);
  const [kind, setKind] = useState<'sim' | 'real'>('sim');
  const [birth, setBirth] = useState<BirthPick>(EMPTY_BIRTH);
  const [askAge, setAskAge] = useState(false); // the server said a birth month and year is needed (age_needed): the age card appears

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => api.getRealLeagueOptions()).then((res) => !cancelled && setRealOptions(realOptionsOn(res) ? res : null)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [planVersion]);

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
  }, [attempt, planVersion]);

  if (error && !options) return <LobbyScroll><ErrorState compact message={error} onRetry={() => { setError(null); setAttempt((n) => n + 1); }} /></LobbyScroll>;
  if (!options) return <LobbyScroll><SkeletonCard /></LobbyScroll>;

  const weekOptions = lobbyWeekOptions(options);
  const weekHours = hours ?? options.default_week_hours;
  const seatCount = teams ?? options.default_teams;
  const week = weekOptions.find((w) => w.hours === weekHours) ?? weekOptions[0];
  const real = kind === 'real' && realOptionsOn(realOptions) ? realOptions : null;
  const needsBirth = real ? !real.age_known : askAge;
  const ageBlock = needsBirth && !birthComplete(birth) ? REAL_AGE_NEEDED : null;
  const block = real
    ? lobbyCreateBlock(name) ?? realCreateBlock(real) ?? ageBlock
    : lobbyCreateBlock(name) ?? lobbyCreateWhy(options) ?? ageBlock;

  const friend: FriendOptions | null = real ? realFriendOptions(real) : friendOptionsOn(options) ? options.friend_settings : null;
  const layout = real ? realLayoutFor(real, seatCount, settingsPlayoff(friend, settings)) : null;
  const cardCount = real ? 6 : friend ? 5 : 3;
  const settingValues = friend ? (settings ?? friendInitialValues(friend)) : {};

  const create = async () => {
    const sent = draftChoiceEffective(draftOptions, draftChoice);
    const choiceProblem = friend && draftOptions ? draftChoiceProblem(sent) : '';
    if (choiceProblem) {
      setRefusal({ byField: { draft: choiceProblem }, general: '' });
      return;
    }
    setBusy(true);
    setError(null);
    setRefusal({ byField: {}, general: '' });
    const chosen = friend ? friendChangedValues(friend, settingValues) : {};
    try {
      const body = {
        name: name.trim(), visibility, week_hours: weekHours, teams: seatCount, team_name: teamName.trim() || undefined,
        ...(Object.keys(chosen).length ? { settings: chosen } : {}),
        // The draft choice travels WITH the create call, so a refused or lost second call can never leave the league with the wrong draft.
        ...(friend && draftOptions ? draftChoiceBody(sent) : {}),
      };
      // Real: no pace or visibility (the NFL calendar and a private link), and the age answer travels with the call, never saved by this screen.
      const res: SimLobbyEnvelope = real
        ? await api.createRealLeague({ ...body, visibility: 'invite', week_hours: 0, ...(needsBirth ? (birthBody(birth) ?? {}) : {}) })
        : await api.createSimLobby({ ...body, ...(askAge ? (birthBody(birth) ?? {}) : {}) });
      if (res.reason === 'age_needed') setAskAge(true);
      if (res.ok && res.lobby) {
        clearFormDraft('new-league:');
        onCreated(res.lobby.code);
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

  const card = real ? realCreateCard(real) : lobbyCreateCard(options);
  const cardView = (
    <Surface open>
        <View style={styles.titleRow}>
          <AppText style={styles.cardTitle}>{card.title}</AppText>
          {card.needsPro ? <Tag label="Pro" tone="caution" /> : null}
        </View>
        <AppText style={styles.body}>{card.note}</AppText>
        {card.line ? <AppText style={styles.strong}>{card.line}</AppText> : null}
        {card.needsPro ? <Button label="See Pro" variant="secondary" onPress={() => closeOverlaysThen(() => navigation.navigate('Paywall'))} /> : null}
      </Surface>
  );
  // Nobody fills in a form they cannot send: without Pro the page says so first, and offers the league they can join for free.
  if (card.needsPro) {
    return (
      <LobbyScroll>
        <AppText style={styles.pageTitle} accessibilityRole="header">{real ? REAL_NEW_TITLE : 'New sim league'}</AppText>
        {cardView}
        <JoinWithCode onFind={(found) => navigation.navigate('SimLobbyDetail', { code: found })} />
      </LobbyScroll>
    );
  }
  return (
    <LobbyScroll>
      <AppText style={styles.pageTitle} accessibilityRole="header">{real ? REAL_NEW_TITLE : 'New sim league'}</AppText>
      {realOptions ? (
        <InfoCard glyph="league" title={REAL_KIND_TITLE} summary={real ? REAL_KIND_REAL : REAL_KIND_SIM} index={0} count={cardCount} testID="lobby-card-kind">
          <SegmentedControl options={[{ key: 'sim', label: REAL_KIND_SIM }, { key: 'real', label: REAL_KIND_REAL }]} active={kind} onChange={(key) => setKind(key as 'sim' | 'real')} />
          <AppText style={styles.body}>{real ? REAL_KIND_REAL_NOTE : REAL_KIND_SIM_NOTE}</AppText>
        </InfoCard>
      ) : null}
      {real ? null : (
        <InfoCard glyph="people" title="Who can join" summary={LOBBY_WHO.find((w) => w.key === visibility)?.label} index={0} count={cardCount} testID="lobby-card-who">
          <SegmentedControl options={LOBBY_WHO} active={visibility} onChange={setVisibility} />
          <AppText style={styles.body}>{lobbyWhoNote(visibility)}</AppText>
        </InfoCard>
      )}
      <InfoCard glyph="league" title="Your league" summary={`${name.trim() || 'No name yet'}, ${teamName.trim() || 'your team'}, ${seatCount} teams`} index={1} count={cardCount} testID="lobby-card-league">
        <View style={styles.tight}>
          <AppText style={styles.label}>League name</AppText>
          <Input value={name} maxLength={options.name_max} placeholder="Sunday Scaries" accessibilityLabel="League name" onChangeText={setName} />
          <AppText style={styles.counter}>{name.length}/{options.name_max}</AppText>
        </View>
        <View style={styles.tight}>
          <AppText style={styles.label}>Your team name</AppText>
          <Input value={teamName} maxLength={options.team_name_max} placeholder="Your Team" accessibilityLabel="Your team name" onChangeText={setTeamName} />
        </View>
        <View style={styles.tight}>
          <AppText style={styles.label}>Teams</AppText>
          <SegmentedControl options={options.team_counts.map((n) => ({ key: String(n), label: String(n) }))} active={String(seatCount)} onChange={(key) => setTeams(Number(key))} />
        </View>
      </InfoCard>
      {real ? (
        <InfoCard glyph="clock" title="The season" summary={layout?.text ?? REAL_CHIP} index={2} count={cardCount} testID="lobby-card-season">
          <AppText style={styles.body}>{REAL_NO_LIVE}</AppText>
          {layout ? layout.rules.map((r) => <AppText key={r.key} style={styles.body}>{r.text}</AppText>) : null}
        </InfoCard>
      ) : (
        <InfoCard glyph="clock" title="Pace" summary={`${week?.pace ? `${week.pace}, ` : ''}${weekHours}-hour weeks`} index={2} count={cardCount} testID="lobby-card-pace">
          <SegmentedControl options={weekOptions.map((w) => ({ key: w.key, label: w.label }))} active={String(weekHours)} onChange={(key) => setHours(Number(key))} />
          {week ? <AppText style={styles.body}>{friend ? FRIEND_WEEK_NOTE(week.hours) : lobbyWeekNote(week.hours, week.days)}</AppText> : null}
        </InfoCard>
      )}
      {needsBirth ? (
        <InfoCard glyph="people" title="Your age" summary={birthComplete(birth) ? 'Thanks' : 'Birth month and year'} index={3} count={cardCount} testID="lobby-card-age">
          <SimBirthFields value={birth} onChange={setBirth} />
        </InfoCard>
      ) : null}
      {friend ? (
        <>
          {draftOptions ? (
            <InfoCard glyph="draft" title="Draft" summary={draftChoiceSummary(draftChoiceEffective(draftOptions, draftChoice), draftSupportsManual(draftOptions))} index={3} count={5} testID="lobby-card-draft">
              <DraftChoiceField bare options={draftOptions} choice={draftChoice} error={refusal.byField.draft} onChange={(next) => { setDraftChoice(next); setRefusal((r) => ({ ...r, byField: { ...r.byField, draft: '' } })); }} />
            </InfoCard>
          ) : null}
          <FriendSettingsBlock options={friend} values={settingValues} teams={seatCount} hours={real ? 0 : weekHours} errors={refusal.byField} general={refusal.general}
            onChange={(key, value) => { setSettings({ ...settingValues, [key]: value }); setRefusal((r) => ({ ...r, byField: { ...r.byField, [key]: '' } })); }} />
          <AppText style={styles.body}>{real ? REAL_NO_MONEY : FRIEND_CREATE_NOTE}</AppText>
        </>
      ) : null}
      {cardView}
      {error ? <AppText style={styles.body} accessibilityLiveRegion="polite">{error}</AppText> : null}
      <Button label="Create league" loading={busy} disabled={Boolean(block)} disabledReason={block ?? undefined} onPress={() => void requireUsername(() => create(), 'Save and create')} />
    </LobbyScroll>
  );
}

export function SimLobbyDetailView({ code, onGone, onOpenHub, onOpenDraft, onOpenLeague, onOpenSeason }: { code: string; onGone: () => void; onOpenHub: () => void; onOpenDraft: (gameId: string) => void; onOpenLeague?: (leagueId: string) => void; onOpenSeason?: (leagueId: string) => void }) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const styles = useLobbyStyles();
  const requireUsername = useRequireUsername();
  const [lobby, setLobby] = useState<SimLobby | null>(null);
  // A real NFL league asks for a birth month and year (only the yes/no answer is kept) when the server says it still needs it.
  const [birth, setBirth] = useState<BirthPick>(EMPTY_BIRTH);
  const [askAge, setAskAge] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState<LobbyGone | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [teamName, setTeamName] = useState('');
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [confirmStart, setConfirmStart] = useState(false);
  const now = useNow(60000); // the first game line is read from now, so it moves on if the page stays open
  const [upsell, setUpsell] = useState<{ title: string; body: string } | null>(null);
  const [editing, setEditing] = useState<'closed' | 'loading' | FriendOptions>('closed');
  const [editError, setEditError] = useState<string | null>(null);
  // "Invite friends" shows only while the friends list is on; with it off the lobby keeps its share link and nothing else changes.
  const friendsOn = useFriendsCount().status === 'on';
  const [inviteOpen, setInviteOpen] = useState(false);
  const focused = useIsFocused();
  const busyRef = useRef(false);
  busyRef.current = busy;
  // A refresh still on its way when a join / start / leave begins (or a newer refresh starts) is ignored, so an older answer
  // never lands on top of the lobby that action just returned.
  const refreshGate = useLatestGate();

  // Fresh on every return to this page, and while the lobby is still filling up, a light refresh that stops when the page is not in front.
  const stage = lobby ? friendStage(lobby) : 'own_copy';
  const waiting = Boolean(lobby && (!lobby.started || stage === 'drafting'));
  const pollMs = stage === 'drafting' ? FRIEND_DRAFT_POLL_MS : 15000;
  useEffect(() => {
    if (!focused) return undefined;
    let cancelled = false;
    const refresh = () => {
      if (busyRef.current) return;
      const current = refreshGate.begin();
      api
        .getSimLobby(code)
        .then((res) => {
          if (cancelled || !current() || busyRef.current) return;
          if (res.lobby) setLobby(res.lobby);
          // The host deleted it while it was open: say so now, not when the next action fails.
          else if (res.reason === 'lobby_not_found') setNotFound('deleted');
        })
        .catch(() => undefined);
    };
    refresh();
    const id = waiting ? setInterval(refresh, pollMs) : null;
    return () => {
      cancelled = true;
      if (id) clearInterval(id);
    };
  }, [code, focused, waiting, pollMs, refreshGate]);

  // The shared league is playing: its own pages take over (home, lineup, free agents, standings).
  const leagueId = lobby?.league_id ?? null;
  const openedRef = useRef(false);
  const openLeagueRef = useRef(onOpenLeague);
  openLeagueRef.current = onOpenLeague;
  useEffect(() => {
    if (stage === 'open' && leagueId && !openedRef.current && openLeagueRef.current) {
      openedRef.current = true;
      openLeagueRef.current(leagueId);
    }
  }, [stage, leagueId]);

  useEffect(() => {
    let cancelled = false;
    api
      .getSimLobby(code)
      .then((res) => {
        if (cancelled) return;
        if (res.lobby) setLobby(res.lobby);
        else if (res.reason === 'lobby_not_found') setNotFound('never_found');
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
    refreshGate.cancel();
    setUpsell(null);
    try {
      const res = await lobbyActionAnswer(await run(), () => api.getSimLobby(code));
      if (res.reason === 'lobby_not_found') setNotFound('deleted');
      else if (res.ok || res.reason === 'already_joined') done(res);
      else {
        if (res.lobby) setLobby(res.lobby);
        if (res.reason === 'premium_required' && res.upsell) setUpsell(res.upsell);
        if (res.reason === 'age_needed') setAskAge(true);
        setError(res.message || lobbyReasonMessage(res.reason));
      }
    } catch (e) {
      setError(failureText(e));
    }
    setBusy(false);
  }, [refreshGate, code]);

  // Start (host) or re-open (member): both answer with the lobby carrying the caller's own save, which is the draft.
  const openDraft = (run: () => Promise<SimLobbyEnvelope>) =>
    act(run, (res) => {
      if (res.lobby) setLobby(res.lobby);
      if (res.lobby?.game_id) onOpenDraft(res.lobby.game_id);
    });

  const share = useCallback(async () => {
    if (!lobby) return;
    try {
      await Share.share(isRealLobby(lobby)
        ? { message: realShareMessage(lobby, SHARE_SITE_URL), url: realJoinLink(SHARE_SITE_URL, lobby.code) }
        : { message: lobbyShareMessage(lobby), url: lobbyJoinLink(lobby.code) });
    } catch {
      // Dismissed or unavailable: the code and link are on screen.
    }
  }, [lobby]);

  if (notFound) {
    return (
      <LobbyScroll>
        <EmptyState icon="people-outline" title={lobbyGoneCopy(notFound).title} subtitle={lobbyGoneCopy(notFound).subtitle} actionLabel={JOIN_LEAGUE_COPY.title} onPressAction={onOpenHub} />
      </LobbyScroll>
    );
  }
  if (error && !lobby) return <LobbyScroll><ErrorState compact message={error} onRetry={() => { setError(null); setAttempt((n) => n + 1); }} /></LobbyScroll>;
  if (!lobby) return <LobbyScroll><SkeletonCard /></LobbyScroll>;

  if (stage === 'left') {
    return <LobbyScroll><EmptyState icon="people-outline" title={FRIEND_LEFT_TITLE} subtitle={lobby.result_league_id && onOpenSeason ? FRIEND_LEFT_BODY_READ : lobby.league_status === 'complete' ? FRIEND_LEFT_BODY_ENDED : FRIEND_LEFT_BODY} actionLabel={lobby.result_league_id && onOpenSeason ? FRIEND_LEFT_READ_ACTION : JOIN_LEAGUE_COPY.title} onPressAction={lobby.result_league_id && onOpenSeason ? () => onOpenSeason(lobby.result_league_id as string) : onOpenHub} /></LobbyScroll>;
  }
  if (stage === 'open') return <LobbyScroll><AppText style={styles.body} accessibilityLiveRegion="polite">{FRIEND_OPENING}</AppText></LobbyScroll>;
  const friendLobby = stage === 'before' || stage === 'drafting';
  const visitor = friendLobby ? visitorSeatStage(lobby) : null;
  const startEdit = async () => {
    setEditError(null);
    setEditing('loading');
    try {
      const res = await api.getSimLobbyOptions();
      if (friendOptionsOn(res)) setEditing(res.friend_settings);
      else {
        setEditing('closed');
        setEditError(lobbyReasonMessage('friend_leagues_unavailable'));
      }
    } catch (e) {
      setEditing('closed');
      setEditError(failureText(e));
    }
  };
  const reloadLobby = () => api.getSimLobby(code).then((res) => res.lobby && setLobby(res.lobby)).catch(() => undefined);
  const { shown, hidden } = lobbyMembersShown(lobby.members, expanded);
  const deleteControl = (
    <ConfirmInPlace label="Delete league" mode="sheet" keepLabel="Keep it" prompt={lobbyDeletePrompt(Math.max(0, lobby.seats_filled - 1))} confirmLabel="Delete league" errorText="Could not delete the league."
      onConfirm={async () => {
        const res = await api.deleteSimLobby(lobby.code);
        if (!res.ok) return false;
        onGone();
      }} />
  );
  const drafting = stage === 'drafting' && !visitor;
  const startNode = confirmStart ? (
    <View style={styles.stack}>
      <AppText style={styles.body} accessibilityRole="alert">{friendLobby ? draftStartPrompt(lobby.rules?.draft, firstGameLine(lobby, now, undefined, viewerTimeZone())) : `Start now? ${lobbyStatusNote(lobby)} Nobody else can join after this.`}</AppText>
      <Button label="Start the league" loading={busy} onPress={() => { setConfirmStart(false); void openDraft(() => api.startSimLobby(lobby.code)); }} />
      <Button label="Keep waiting" variant="ghost" onPress={() => setConfirmStart(false)} />
    </View>
  ) : (
    <Button label={LOBBY_START_LABEL} loading={busy} disabled={!lobby.can_start} disabledReason={lobby.can_start ? undefined : lobbyReasonMessage('not_enough_members')}
      onPress={() => setConfirmStart(true)} />
  );
  // Someone who opened an invite came to join: in a friend league that is the first card, and the code to pass on waits until they are in.
  const visiting = friendLobby && !lobby.is_member && !drafting;
  // Who is in comes right after the invite in a real league (the people you are waiting for), and after the seats in any other.
  const whoIsIn = (
    <>
      <SimSectionTitle glyph="people" title="Who is in" />
      <Surface open padding="none">
        {shown.map((m, i) => (
          <ListRow
            key={`${i}-${m.team_name}`}
            avatar={<LeagueCrest leagueId={m.team_name} name={m.team_name} size={40} />}
            title={m.team_name}
            subtitle={friendLobby ? (m.is_you ? 'You' : undefined) : m.is_you ? (m.is_host ? 'You, commissioner' : 'You') : m.is_host ? 'Commissioner' : undefined}
            trailing={m.is_host ? <Tag label={FRIEND_COMMISSIONER} tone="accent" /> : undefined}
          />
        ))}
        {lobby.seats_open > 0 ? <ListRow title={lobbyOpenSeatsLine(lobby.seats_open)} /> : null}
      </Surface>
      {hidden > 0 || expanded ? (
        <Button label={expanded ? 'Show fewer' : `Show all ${lobby.members.length}`} variant="ghost" expanded={expanded} onPress={() => setExpanded((v) => !v)} />
      ) : null}
    </>
  );
  const errorNode = error ? <AppText style={styles.body} accessibilityLiveRegion="polite">{error}</AppText> : null; // a refused join says why right under its button
  const joinNode = (
    <Surface open>
          <View style={styles.stack}>
            <View style={styles.tight}>
              <AppText style={styles.label}>Your team name</AppText>
              <Input value={teamName} maxLength={40} placeholder="Your Team" accessibilityLabel="Your team name" onChangeText={setTeamName} />
            </View>
            {askAge ? <SimBirthFields value={birth} onChange={setBirth} /> : null}
            <Button label="Join league" loading={busy} disabled={lobby.started || lobby.seats_open <= 0} disabledReason={lobby.started ? lobbyReasonMessage('lobby_started') : lobby.seats_open <= 0 ? lobbyReasonMessage('lobby_full') : undefined}
              onPress={() => void requireUsername(() => act(() => (askAge ? api.joinSimLobby(lobby.code, teamName.trim(), undefined, birthBody(birth)) : api.joinSimLobby(lobby.code, teamName.trim())), (res) => res.lobby && setLobby(res.lobby)), 'Save and join')} />
          </View>
        </Surface>
  );
  // Somebody with the code of a started league sees the open teams first, in the join card's place.
  const seatsNode = visitor ? (
    <FriendOpenSeats stage={visitor} seats={lobby.open_seats ?? []} busy={busy} onTake={(teamId) => void requireUsername(() => act(() => api.joinSimLobby(lobby.code, '', seatJoinBody(teamId).seat), (res) => res.lobby && setLobby(res.lobby)), 'Save and join')} />
  ) : null;
  const startInSeats = friendLobby && lobby.is_host && lobby.is_member && !lobby.started;
  const inviteFriends = friendsOn && friendLobby && lobby.is_member && !lobby.started;
  // Chat is the league's own page: only a member of a friend league that has its league id yet.
  const chatId = friendLobby && lobby.is_member && lobby.league_id ? lobby.league_id : null;
  // The commissioner page (Settings): the host of a friend league that has not started.
  const commissionerOpen = Boolean(lobby.is_host && lobby.is_member && stage === 'before' && friendLobby && lobby.settings);
  const startFooter = startInSeats && !confirmStart;
  return (
    <LobbyScroll
      footer={
        startFooter
          ? (lift, onHeight) => (
              <FloatingFooter lift={lift} below={lobby.can_start && lobby.seats_open > 0 ? LOBBY_AI_FILL_NOTE : null} onHeight={onHeight}>
                {startNode}
              </FloatingFooter>
            )
          : undefined
      }
    >
      {inviteFriends ? <InviteFriendsSheet code={lobby.code} open={inviteOpen} onClose={() => setInviteOpen(false)} onShareLink={() => closeOverlaysThen(() => void share())} onFindFriends={() => closeOverlaysThen(() => navigation.navigate('Friends'))} /> : null}
      <View style={styles.titleRow}>
        <View style={styles.titleText}>
          <AppText style={styles.pageTitle} accessibilityRole="header">{lobby.name}</AppText>
          <View style={styles.chips}>
            <Tag label={lobbyStatusChip(lobby)} tone={lobby.started ? 'positive' : 'neutral'} />
            <Tag label={isRealLobby(lobby) ? REAL_CHIP : lobbyWeekChip(lobby.week_hours)} tone="accent" />
          </View>
        </View>
        {commissionerOpen ? <RoundButton icon="settings" label={COMMISSIONER_TITLE} onPress={() => navigation.navigate('SimLobbyCommissioner', { code: lobby.code })} testID="commissioner-entry" /> : null}
      </View>
      {isRealLobby(lobby) && lobby.real.status !== 'started' ? <AppText style={styles.body} testID="real-start-line">{realStartLine(lobby.real)}</AppText> : null}
      {drafting ? <FriendDrafting room={lobby.rules?.draft?.type === 'live' && lobby.league_id ? { onOpen: () => navigation.navigate('SimLeagueDraft', { id: lobby.league_id as string }), when: draftPlanLine(lobby.rules.draft) } : undefined} /> : null}
      {visiting ? (seatsNode ?? joinNode) : null}
      {visiting ? errorNode : null}
      {drafting || visiting ? null : (
        <View style={styles.tight} testID="lobby-invite-card">
          <ActionPills
            pills={[
              { key: 'invite', label: 'Invite', accessibilityLabel: inviteFriends ? INVITE_BUTTON : 'Share link', icon: 'share', onPress: inviteFriends ? () => setInviteOpen(true) : () => void share() },
              ...(chatId ? [{ key: 'chat', label: 'Chat', icon: 'chat' as const, onPress: () => navigation.navigate('SimLeagueChat', { id: chatId }) }] : []),
            ]}
          />
          <AppText style={styles.body}>{lobbyWhoNote(lobby.visibility, isRealLobby(lobby))}</AppText>
        </View>
      )}
      {isRealLobby(lobby) ? whoIsIn : null}
      {isRealLobby(lobby) ? (
        <InfoCard glyph="clock" title={REAL_RULES_TITLE} summary={lobby.real.layout.text} testID="real-rules-card">
          <AppText style={styles.body}>{REAL_NO_LIVE}</AppText>
          {lobby.real.layout.rules.map((r) => <AppText key={r.key} style={styles.body}>{r.text}</AppText>)}
          <AppText style={styles.body}>{REAL_NO_MONEY}</AppText>
        </InfoCard>
      ) : null}
      <InfoCard glyph="people" title="Seats" summary={`${lobbySeatsFilled(lobby)} spots taken`} testID="lobby-seats-card" action={drafting || visiting ? undefined : <AppText style={styles.label}>Code <AppText style={styles.label} testID="lobby-code">{lobby.code}</AppText></AppText>}>
        <View style={styles.tight}>
          <SeatBar people={lobby.seats_filled} total={lobby.teams} />
          <AppText style={styles.label} testID="lobby-seats-legend">{isRealLobby(lobby) ? REAL_AI_NOTE : lobbySeatsLegend(lobby)}</AppText>
        </View>
        {friendLobby ? (drafting ? null : (
          <>
            <AppText style={styles.body} testID="lobby-status-note">{lobby.is_member ? friendStatusNote(lobby) : friendLobbyWeekNote(lobby)}</AppText>
            {stage === 'before' ? <AppText style={styles.body} testID="lobby-first-game">{firstGameLine(lobby, now, undefined, viewerTimeZone())}</AppText> : null}
          </>
        )) : (
          <>
            <AppText style={styles.body}>{lobbyWeekNote(lobby.week_hours, lobby.season_days)}</AppText>
            {lobby.is_member ? <AppText style={styles.body} testID="lobby-status-note">{lobbyStatusNote(lobby)}</AppText> : null}
          </>
        )}
        {startInSeats && confirmStart ? startNode : null}
      </InfoCard>
      {isRealLobby(lobby) ? null : whoIsIn}
      {visiting ? null : errorNode}
      {upsell ? (
        <Surface open>
          <View style={styles.stack}>
            <AppText style={styles.cardTitle}>{upsell.title}</AppText>
            <AppText style={styles.body}>{upsell.body}</AppText>
            <Button label="See Pro" variant="secondary" onPress={() => closeOverlaysThen(() => navigation.navigate('Paywall'))} />
          </View>
        </Surface>
      ) : null}
      {friendLobby && lobby.settings ? (
        <>
          {editing !== 'closed' && editing !== 'loading' && stage === 'before' ? (
            <FriendSettingsEditor options={editing} lobby={lobby} teamCounts={editing.team_counts.filter((n) => n >= lobby.seats_filled)}
              onClose={() => setEditing('closed')}
              onSaved={(next) => { if (next) setLobby(next); else void reloadLobby(); setEditing('closed'); }}
              onStale={(message) => { setEditing('closed'); setEditError(message); void reloadLobby(); }} />
          ) : (
            <FriendSettingsSummary view={lobby.settings} rules={lobby.rules} members={lobby.members} skip={['draft', 'draft_order']}
              action={lobby.is_host && stage === 'before' && lobby.settings.editable ? <Button label={FRIEND_SETTINGS_EDIT} size="sm" variant="secondary" loading={editing === 'loading'} onPress={() => void startEdit()} /> : undefined} />
          )}
          {editError ? <AppText style={styles.body} accessibilityLiveRegion="polite">{editError}</AppText> : null}
          {lobby.is_member && stage === 'before' ? <LobbyTeamName code={lobby.code} current={lobby.members.find((m) => m.is_you)?.team_name ?? ''} onSaved={() => void reloadLobby()} /> : null}
          {stage === 'before' ? <LobbyDraftCard lobby={lobby} onSaved={(next) => { if (next) setLobby(next); else void reloadLobby(); }} /> : null}
          {lobby.is_member && stage === 'before' ? <FriendDraftList code={lobby.code} scoring={friendPoolScoring(lobby)} locked={false} live={lobby.rules?.draft?.type === 'live'} /> : null}
          {lobby.is_member ? <FriendChanges changes={lobby.changes} /> : null}
        </>
      ) : null}
      {drafting ? null : !lobby.is_member ? (
        visiting ? null : joinNode
      ) : lobby.started ? (
        <>
          <Button label={LOBBY_OPEN_LABEL} loading={busy} onPress={() => (lobby.game_id ? onOpenDraft(lobby.game_id) : void openDraft(() => api.enterSimLobby(lobby.code)))} />
          {lobby.is_host ? <LobbyEnd title="Delete league" note="This removes it for everyone.">{deleteControl}</LobbyEnd> : null}
        </>
      ) : lobby.is_host ? (
        <>
          {friendLobby ? null : <Surface open>{startNode}</Surface>}
          <LobbyEnd title="Delete league" note="This removes it for everyone.">{deleteControl}</LobbyEnd>
        </>
      ) : (
        <LobbyEnd title="Leave league" note="Your team is removed and your seat opens up.">
          <ConfirmInPlace label="Leave league" mode="sheet" prompt="Leave this league? Your team is removed and your seat opens up." confirmLabel="Leave" keepLabel="Stay" errorText="Could not leave the league."
            onConfirm={async () => {
              const res = await api.leaveSimLobby(lobby.code);
              if (!res.ok) return false;
              onGone();
            }} />
        </LobbyEnd>
      )}
    </LobbyScroll>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: 'transparent' }, // the page background (navigation/screens.tsx) shows through
    container: { flex: 1, backgroundColor: 'transparent' },
    content: { paddingHorizontal: spacing.lg, gap: spacing.md },
    flex: { flex: 1 },
    titleText: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: spacing.sm, rowGap: spacing.xs },
    chips: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    pageTitle: { fontSize: FS.title, fontWeight: '800', color: colors.textPrimary },
    stack: { gap: spacing.md },
    tight: { gap: spacing.xs },
    center: { alignItems: 'center', gap: spacing.sm },
    label: { fontSize: FS.label, fontWeight: '700', color: colors.textSecondary },
    eyebrow: { fontSize: FS.label, fontWeight: '700', color: colors.textSecondary },
    code: { fontSize: FS.display, fontWeight: '800', color: colors.textPrimary, letterSpacing: 6 },
    body: { fontSize: FS.bodySm, color: colors.textSecondary, lineHeight: 20 },
    strong: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
    counter: { fontSize: FS.label, color: colors.textSecondary, alignSelf: 'flex-end' },
    cardTitle: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary, flexShrink: 1 },
  });
}
