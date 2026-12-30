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
import LeagueCrest from './LeagueCrest';
import RefreshFailedStrip from './RefreshFailedStrip';
import SectionHeading from './SectionHeading';
import { SkeletonCard } from './Skeleton';
import Tag from './Tag';
import { ListRow, SegmentedControl, Surface } from './kit';
import { useThemeMode } from '../context/ThemeModeContext';
import { closeOverlaysThen } from '../lib/afterOverlays';
import { api } from '../lib/api';
import { FOOTER_SCROLL } from '../lib/footerScroll';
import { usePlanVersion } from '../lib/planChange';
import { useOrbClearance } from '../lib/orbLayout';
import {
  LOBBY_TABS,
  LOBBY_WHO,
  LOBBY_OPEN_LABEL,
  LOBBY_START_LABEL,
  lobbyCodeReady,
  lobbyCreateBlock,
  lobbyEmptyCopy,
  lobbyCreateCard,
  lobbyJoinLink,
  lobbyMembersShown,
  lobbyNormalizeCode,
  lobbyActionAnswer,
  lobbyOpenSeatsLine,
  lobbyGoneCopy,
  lobbyReasonMessage,
  lobbySeatsFilled,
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
import { useLatestGate } from '../lib/useLatestGate';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { spacing, type ThemeColors, FS } from '../theme';

/**
 * Fantasy Sim friend lobbies (invite and public), built from the UI kit. Web twin: web-next/src/components/SimLobbyContent.tsx.
 * Copy and logic: lib/simLobby.ts. Platform difference: no Copy button (the app ships no clipboard module), the share sheet offers Copy.
 */
function failureText(error: unknown): string {
  return simErrorText(error, 'Could not reach Fantasy Sim. Try again.');
}

function useLobbyStyles() {
  const { colors } = useThemeMode();
  return useMemo(() => createStyles(colors), [colors]);
}

function LobbyScroll({ children }: { children: React.ReactNode }) {
  const styles = useLobbyStyles();
  const orbClearance = useOrbClearance();
  const headerHeight = useHeaderHeight();
  return (
    <View style={styles.root}>
      <GridBackground />
      <KeyboardAvoid style={{ flex: 1 }}>
        <ScrollView {...FOOTER_SCROLL} style={styles.container} contentContainerStyle={[styles.content, { paddingBottom: orbClearance, paddingTop: headerHeight + spacing.md }]} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      </KeyboardAvoid>
    </View>
  );
}

export function SimLobbyHubView({ onOpen, onCreate }: { onOpen: (code: string) => void; onCreate: () => void }) {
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
        <AppText style={styles.pageTitle} accessibilityRole="header">Public leagues</AppText>
        <Button label="Create" size="sm" onPress={onCreate} />
      </View>
      <Surface open>
        <View style={styles.stack}>
          <AppText style={styles.label}>Join with a code</AppText>
          <Input value={code} maxLength={12} autoCapitalize="characters" autoCorrect={false} placeholder="K7QX2M" accessibilityLabel="League code" onChangeText={(t) => setCode(lobbyNormalizeCode(t))} />
          <Button label="Find league" variant="secondary" disabled={!lobbyCodeReady(code)} onPress={() => onOpen(lobbyNormalizeCode(code))} />
        </View>
      </Surface>
      <SegmentedControl options={LOBBY_TABS} active={tab} onChange={(key) => { setLobbies(null); setError(null); setTab(key); }} />
      {error && lobbies !== null ? <RefreshFailedStrip onRetry={() => setAttempt((n) => n + 1)} /> : null}
      {error && lobbies === null ? (
        <ErrorState compact message={error} onRetry={() => { setError(null); setLobbies(null); setAttempt((n) => n + 1); }} />
      ) : lobbies === null ? (
        <SkeletonCard />
      ) : lobbies.length === 0 ? (
        <EmptyState icon="people-outline" title={empty.title} subtitle={empty.subtitle} actionLabel="Create a league" onPressAction={onCreate} />
      ) : (
        <Surface open padding="none">
          {lobbies.map((lobby) => (
            <ListRow
              key={lobby.code}
              avatar={<LeagueCrest leagueId={lobby.code} name={lobby.name} size={40} />}
              title={lobby.name}
              subtitle={lobbySeatsLine(lobby)}
              trailing={<Tag label={lobby.started ? lobbyStatusChip(lobby) : lobbyWeekChip(lobby.week_hours)} tone={lobby.started ? 'positive' : 'accent'} />}
              onPress={() => onOpen(lobby.code)}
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
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [options, setOptions] = useState<SimLobbyOptions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const planVersion = usePlanVersion(); // a purchase made anywhere reloads whether this person can create
  const [visibility, setVisibility] = useState<SimLobbyVisibility>('invite');
  const [hours, setHours] = useState<number | null>(null);
  const [teams, setTeams] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [teamName, setTeamName] = useState('');
  const [busy, setBusy] = useState(false);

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
  const block = lobbyCreateBlock(name) ?? (options.can_create ? null : lobbyReasonMessage('premium_required'));

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const res: SimLobbyEnvelope = await api.createSimLobby({ name: name.trim(), visibility, week_hours: weekHours, teams: seatCount, team_name: teamName.trim() || undefined });
      if (res.ok && res.lobby) onCreated(res.lobby.code);
      else {
        setError(lobbyReasonMessage(res.reason));
        setBusy(false);
      }
    } catch (e) {
      setError(failureText(e));
      setBusy(false);
    }
  };

  return (
    <LobbyScroll>
      <AppText style={styles.pageTitle} accessibilityRole="header">New sim league</AppText>
      <View style={styles.tight}>
        <SectionHeading title="Who can join" />
        <SegmentedControl options={LOBBY_WHO} active={visibility} onChange={setVisibility} />
        <AppText style={styles.body}>{lobbyWhoNote(visibility)}</AppText>
      </View>
      <View style={styles.tight}>
        <SectionHeading title="Week length" />
        <SegmentedControl options={weekOptions.map((w) => ({ key: w.key, label: w.label }))} active={String(weekHours)} onChange={(key) => setHours(Number(key))} />
        {week ? <AppText style={styles.body}>{lobbyWeekNote(week.hours, week.days)}</AppText> : null}
      </View>
      <Surface open>
        <View style={styles.stack}>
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
        </View>
      </Surface>
      {(() => {
        const card = lobbyCreateCard(options);
        return (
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
      })()}
      {error ? <AppText style={styles.body} accessibilityLiveRegion="polite">{error}</AppText> : null}
      <Button label="Create league" loading={busy} disabled={Boolean(block)} disabledReason={block ?? undefined} onPress={() => void create()} />
    </LobbyScroll>
  );
}

export function SimLobbyDetailView({ code, onGone, onOpenHub, onOpenDraft }: { code: string; onGone: () => void; onOpenHub: () => void; onOpenDraft: (gameId: string) => void }) {
  const styles = useLobbyStyles();
  const [lobby, setLobby] = useState<SimLobby | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState<LobbyGone | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [teamName, setTeamName] = useState('');
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [confirmStart, setConfirmStart] = useState(false);
  const focused = useIsFocused();
  const busyRef = useRef(false);
  busyRef.current = busy;
  // A refresh still on its way when a join / start / leave begins (or a newer refresh starts) is ignored, so an older answer
  // never lands on top of the lobby that action just returned.
  const refreshGate = useLatestGate();

  // Fresh on every return to this page, and while the lobby is still filling up, a light refresh that stops when the page is not in front.
  const waiting = Boolean(lobby && !lobby.started);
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
    const id = waiting ? setInterval(refresh, 15000) : null;
    return () => {
      cancelled = true;
      if (id) clearInterval(id);
    };
  }, [code, focused, waiting, refreshGate]);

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
    try {
      const res = await lobbyActionAnswer(await run(), () => api.getSimLobby(code));
      if (res.reason === 'lobby_not_found') setNotFound('deleted');
      else if (res.ok || res.reason === 'already_joined') done(res);
      else {
        if (res.lobby) setLobby(res.lobby);
        setError(lobbyReasonMessage(res.reason));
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
      await Share.share({ message: lobbyShareMessage(lobby), url: lobbyJoinLink(lobby.code) });
    } catch {
      // Dismissed or unavailable: the code and link are on screen.
    }
  }, [lobby]);

  if (notFound) {
    return (
      <LobbyScroll>
        <EmptyState icon="people-outline" title={lobbyGoneCopy(notFound).title} subtitle={lobbyGoneCopy(notFound).subtitle} actionLabel="Public leagues" onPressAction={onOpenHub} />
      </LobbyScroll>
    );
  }
  if (error && !lobby) return <LobbyScroll><ErrorState compact message={error} onRetry={() => { setError(null); setAttempt((n) => n + 1); }} /></LobbyScroll>;
  if (!lobby) return <LobbyScroll><SkeletonCard /></LobbyScroll>;

  const { shown, hidden } = lobbyMembersShown(lobby.members, expanded);
  const deleteControl = (
    <ConfirmInPlace label="Delete league" mode="ask" prompt="Delete this league for everyone?" confirmLabel="Delete" errorText="Could not delete the league."
      onConfirm={async () => {
        const res = await api.deleteSimLobby(lobby.code);
        if (!res.ok) return false;
        onGone();
      }} />
  );
  return (
    <LobbyScroll>
      <View style={styles.titleRow}>
        <AppText style={[styles.pageTitle, styles.flex]} accessibilityRole="header">{lobby.name}</AppText>
        <View style={styles.chips}>
          <Tag label={lobbyStatusChip(lobby)} tone={lobby.started ? 'positive' : 'neutral'} />
          <Tag label={lobbyWeekChip(lobby.week_hours)} tone="accent" />
        </View>
      </View>
      <Surface open variant="primary">
        <View style={styles.center}>
          <AppText style={styles.eyebrow}>Invite code</AppText>
          <AppText style={styles.code} selectable testID="lobby-code">{lobby.code}</AppText>
          <AppText style={styles.body} selectable>{lobbyJoinLink(lobby.code)}</AppText>
          <Button label="Share link" onPress={() => void share()} />
        </View>
      </Surface>
      <Surface open>
        <View style={styles.titleRow}>
          <AppText style={styles.cardTitle}>Seats filled</AppText>
          <AppText style={styles.cardTitle}>{lobbySeatsFilled(lobby)}</AppText>
        </View>
        <AppText style={styles.body}>{lobbyWeekNote(lobby.week_hours, lobby.season_days)}</AppText>
        {lobby.is_member ? <AppText style={styles.body} testID="lobby-status-note">{lobbyStatusNote(lobby)}</AppText> : null}
      </Surface>
      <SectionHeading title="Who is in" />
      <Surface open padding="none">
        {shown.map((m, i) => (
          <ListRow
            key={`${i}-${m.team_name}`}
            avatar={<LeagueCrest leagueId={m.team_name} name={m.team_name} size={40} />}
            title={m.team_name}
            subtitle={m.is_you ? (m.is_host ? 'You, commissioner' : 'You') : m.is_host ? 'Commissioner' : undefined}
            trailing={m.is_host ? <Tag label="Host" tone="accent" /> : undefined}
          />
        ))}
        {lobby.seats_open > 0 ? <ListRow title={lobbyOpenSeatsLine(lobby.seats_open)} /> : null}
      </Surface>
      {hidden > 0 || expanded ? (
        <Button label={expanded ? 'Show fewer' : `Show all ${lobby.members.length}`} variant="ghost" expanded={expanded} onPress={() => setExpanded((v) => !v)} />
      ) : null}
      {error ? <AppText style={styles.body} accessibilityLiveRegion="polite">{error}</AppText> : null}
      {!lobby.is_member ? (
        <Surface open>
          <View style={styles.stack}>
            <View style={styles.tight}>
              <AppText style={styles.label}>Your team name</AppText>
              <Input value={teamName} maxLength={40} placeholder="Your Team" accessibilityLabel="Your team name" onChangeText={setTeamName} />
            </View>
            <Button label="Join league" loading={busy} disabled={lobby.started || lobby.seats_open <= 0} disabledReason={lobby.started ? lobbyReasonMessage('lobby_started') : lobby.seats_open <= 0 ? lobbyReasonMessage('lobby_full') : undefined}
              onPress={() => void act(() => api.joinSimLobby(lobby.code, teamName.trim()), (res) => res.lobby && setLobby(res.lobby))} />
          </View>
        </Surface>
      ) : lobby.started ? (
        <>
          <Button label={LOBBY_OPEN_LABEL} loading={busy} onPress={() => (lobby.game_id ? onOpenDraft(lobby.game_id) : void openDraft(() => api.enterSimLobby(lobby.code)))} />
          {lobby.is_host ? deleteControl : null}
        </>
      ) : lobby.is_host ? (
        <>
          {confirmStart ? (
            <Surface open>
              <View style={styles.stack}>
                <AppText style={styles.body} accessibilityRole="alert">{`Start now? ${lobbyStatusNote(lobby)} Nobody else can join after this.`}</AppText>
                <Button label="Start the league" loading={busy} onPress={() => { setConfirmStart(false); void openDraft(() => api.startSimLobby(lobby.code)); }} />
                <Button label="Keep waiting" variant="ghost" onPress={() => setConfirmStart(false)} />
              </View>
            </Surface>
          ) : (
            <Button label={LOBBY_START_LABEL} loading={busy} disabled={!lobby.can_start} disabledReason={lobby.can_start ? undefined : lobbyReasonMessage('not_enough_members')}
              onPress={() => setConfirmStart(true)} />
          )}
          {deleteControl}
        </>
      ) : (
        <ConfirmInPlace label="Leave league" mode="ask" prompt="Leave this league? Your team is removed and your seat opens up." confirmLabel="Leave" keepLabel="Stay" errorText="Could not leave the league."
          onConfirm={async () => {
            const res = await api.leaveSimLobby(lobby.code);
            if (!res.ok) return false;
            onGone();
          }} />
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
    counter: { fontSize: FS.caption, color: colors.textSecondary, alignSelf: 'flex-end' },
    cardTitle: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary, flexShrink: 1 },
  });
}
