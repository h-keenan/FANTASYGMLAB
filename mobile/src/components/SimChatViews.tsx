import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FlatList, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent, type ViewToken } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import AppText from './AppText';
import Button from './Button';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import GlassCard from './GlassCard';
import GridBackground from './GridBackground';
import { Icon } from './Icon';
import Input from './Input';
import KeyboardAvoid from './KeyboardAvoid';
import ListRow from './ListRow';
import Menu, { type MenuItem } from './Menu';
import { useNotice } from './NoticeToast';
import PressableScale from './PressableScale';
import RefreshFailedStrip from './RefreshFailedStrip';
import { Sheet } from './Sheet';
import { PersonCardSheet } from './friends/PersonCardSheet';
import { SimBirthFields } from './SimBirthFields';
import { useChatStore } from './SimChatHooks';
import { useNow } from './SimLeagueHooks';
import { SimPersonLogo, SimTeamLogo } from './SimTeamIdentity';
import { SkeletonCard, SkeletonList } from './Skeleton';
import Tag from './Tag';
import { useHeaderHeight } from '@react-navigation/elements';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeMode } from '../context/ThemeModeContext';
import { useFormDraft } from '../lib/formDraft';
import { closeOverlaysThen } from '../lib/afterOverlays';
import { api } from '../lib/api';
import { EMPTY_BIRTH, birthBody, type BirthPick } from '../lib/simBirth';
import {
  CHAT_ACTION_FAILED,
  CHAT_ACTION_MUTE,
  CHAT_ACTION_UNMUTE,
  CHAT_AGREE,
  CHAT_BLOCKS_EMPTY,
  CHAT_BLOCKS_NOTE,
  CHAT_BLOCKS_TITLE,
  CHAT_BLOCK_CONFIRM,
  CHAT_BLOCK_DONE,
  CHAT_BLOCK_KEEP,
  CHAT_BLOCK_NOTE,
  CHAT_DELETE_DONE,
  CHAT_EMPTY,
  CHAT_FINISHED_NOTE,
  CHAT_GONE_NOTE,
  CHAT_GONE_TITLE,
  CHAT_LOAD_ERROR,
  CHAT_MENU_BLOCKED,
  CHAT_MENU_LABEL,
  CHAT_MENU_OFF_ALL,
  CHAT_MENU_OFF_HERE,
  CHAT_MENU_RULES,
  CHAT_MESSAGE_LABEL,
  CHAT_MESSAGE_MENU,
  CHAT_MUTED_NOTE,
  CHAT_MUTE_DONE,
  CHAT_NEW_MESSAGES,
  CHAT_NOT_SENT,
  CHAT_OFF_NOTE,
  CHAT_OFF_TITLE,
  CHAT_OLDER,
  CHAT_OLDER_FAILED,
  CHAT_OLDER_LOADING,
  CHAT_REASON_TEXT,
  CHAT_REMOVE_UNSENT,
  CHAT_REPORT_DONE,
  CHAT_REPORT_LABELS,
  CHAT_REPORT_NOTE,
  CHAT_REPORT_REASONS,
  CHAT_REPORT_TITLE,
  CHAT_RULES_TITLE,
  CHAT_SEND,
  CHAT_SENDING,
  CHAT_TERMS_CHANGED_NOTE,
  CHAT_TERMS_CHANGED_TITLE,
  CHAT_TERMS_TITLE,
  CHAT_TITLE,
  CHAT_TRY_AGAIN,
  CHAT_TURN_ON,
  CHAT_UNAVAILABLE_NOTE,
  CHAT_UNAVAILABLE_TITLE,
  CHAT_UNBLOCK,
  CHAT_UNBLOCK_DONE,
  CHAT_UNDER_13_TITLE,
  CHAT_UNMUTE_DONE,
  UNDER_13_MARK,
  actionDestructive,
  actionLabel,
  ageAsked,
  announceText,
  arrivedFromOthers,
  authorLine,
  blockedLine,
  canSendText,
  chatRows,
  countText,
  entryBadgeLabel,
  entryLine,
  messageActions,
  overLimit,
  personActions,
  personPlace,
  placeholderFor,
  pollNotice,
  reasonText,
  unreadBadge,
  type ChatActionKey,
  type ChatAge,
  type ChatAvailability,
  type ChatBlockRow,
  type ChatMessage,
  type ChatPending,
  type ChatReadResponse,
  type ChatRow,
  type ChatRowMessage,
} from '../lib/simChat';
import { isLeaguesOff, type LeagueHomeResponse } from '../lib/simLeagues';
import { simErrorText } from '../lib/simErrorText';
import { useKeyboardHeight } from '../lib/useKeyboardHeight';
import { useReducedMotion } from '../lib/useMotion';
import { FS, radii, spacing, type ThemeColors } from '../theme';

const NEAR_BOTTOM = 80;
const VIEWABLE = { itemVisiblePercentThreshold: 90 } as const;

/** `part` of colour `a` blended into colour `b` (both '#rrggbb' theme tokens). */
function mixHex(a: string, b: string, part: number): string {
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [rgb(a), rgb(b)];
  return `#${x.map((v, i) => Math.round(v * part + y[i]! * (1 - part)).toString(16).padStart(2, '0')).join('')}`;
}

function useChatStyles() {
  const { colors, isDark } = useThemeMode();
  // Your own bubbles: the calm deep teal. Dark: the accent blended into the panel (text 5:1 or better); light: the theme's own deep teal.
  const mine = useMemo(() => (isDark ? { fill: mixHex(colors.accentStrong, colors.surface, 0.45), ink: colors.textPrimary } : { fill: colors.accentStrong, ink: colors.onAccent }), [isDark, colors]);
  return useMemo(() => createStyles(colors, mine), [colors, mine]);
}

// ------------------------------------------------------------------------------------------------- the league card

/**
 * The chat card on the league screen (web twin: SimChatEntry in web-next/src/components/SimChat.tsx): nothing renders and nothing is asked unless
 * the league answer has `chat.available`. One light read gives the newest message and the unread count.
 */
export function SimChatEntry({ leagueId, chat, onOpen }: { leagueId: string; chat: ChatAvailability | null | undefined; onOpen: () => void }) {
  if (!chat?.available) return null;
  return <ChatEntryCard leagueId={leagueId} onOpen={onOpen} />;
}

function ChatEntryCard({ leagueId, onOpen }: { leagueId: string; onOpen: () => void }) {
  const { colors } = useThemeMode();
  const [read, setRead] = useState<ChatReadResponse | null>(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let live = true;
    api
      .getLeagueChat(leagueId, { limit: 1 })
      .then((res) => {
        if (!live) return;
        if (res.ok === false && (res.reason === 'chat_not_available' || res.reason === 'chat_unavailable')) setHidden(true);
        else setRead(res);
      })
      .catch((e) => {
        if (live && isLeaguesOff(e)) setHidden(true);
      });
    return () => {
      live = false;
    };
  }, [leagueId]);
  if (hidden) return null;
  const badge = read?.ok ? unreadBadge(read.unread, read.unread_more) : null;
  return (
    <GlassCard padding="none">
      <ListRow
        avatar={<Ionicons name="chatbubble-outline" size={24} color={colors.accent} />}
        title="League chat"
        subtitle={entryLine(read)}
        trailing={badge ? <Tag label={badge} tone="accent" /> : undefined}
        onPress={onOpen}
        accessibilityLabel={`League chat${badge ? `, ${entryBadgeLabel(badge)}` : ''}`}
        testID="chat-entry"
      />
    </GlassCard>
  );
}

// ------------------------------------------------------------------------------------------------- the screen

export function SimLeagueChatView({ id, onProfile }: { id: string; onProfile: (publicId: string) => void }) {
  const styles = useChatStyles();
  const { colors } = useThemeMode();
  const store = useChatStore(id);
  const notify = useNotice();
  const now = useNow(60000);
  const reduced = useReducedMotion();
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const navigation = useNavigation();
  const { state, phase } = store;

  // The chat read says the name, the status and whether you are the commissioner. The league page is asked only when it does not (an older
  // server) or when a person's card needs the standings.
  const [home, setHome] = useState<LeagueHomeResponse | null>(null);
  const asked = useRef(false);
  const info = state.league;
  const infoKnown = Boolean(info) && typeof info?.commissioner === 'boolean';
  const [target, setTarget] = useState<ChatMessage | null>(null);
  const needHome = (state.loaded && !infoKnown) || target !== null;
  useEffect(() => {
    if (!needHome || home || asked.current) return;
    asked.current = true;
    let live = true;
    api
      .getLeagueHome(id)
      .then((res) => {
        if (live) setHome(res);
      })
      .catch(() => {
        asked.current = false;
      });
    return () => {
      live = false;
      asked.current = false;
    };
  }, [needHome, home, id]);
  const league = (infoKnown ? info : (home?.league as { name?: string; status?: string } | undefined)) ?? undefined;
  const commissioner = infoKnown ? Boolean(info?.commissioner) : Boolean(home?.friend?.is_host);
  // The server tells the commissioner (only them) which teams are muted, so the menu shows exactly one of Mute and Let them chat again.
  const mutedKnown = state.mutedTeams !== null;
  const mutedTeams = useMemo<ReadonlySet<string>>(() => new Set(state.mutedTeams ?? []), [state.mutedTeams]);
  const finished = league?.status === 'complete';

  const [draft, setDraft] = useFormDraft(`chat:${id}`, '');
  const [reason, setReason] = useState('');
  const [calm, setCalm] = useState(false);
  const [about, setAbout] = useState(false);
  const [blockedOpen, setBlockedOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [termsOpen, setTermsOpen] = useState(true);
  const [unseen, setUnseen] = useState(0);
  const [announce, setAnnounce] = useState('');

  const list = useRef<FlatList<ChatRow>>(null);
  const stick = useRef(true);
  const prevMessages = useRef<ChatMessage[]>([]);

  const toBottom = useCallback(() => {
    stick.current = true;
    setUnseen(0);
    list.current?.scrollToOffset({ offset: 0, animated: !reduced });
  }, [reduced]);

  const rows = useMemo(() => chatRows(state.messages, state.pending, now), [state.messages, state.pending, now]);
  const data = useMemo(() => [...rows].reverse(), [rows]); // the list is inverted: the newest row is first and sits at the bottom, older ones load above with no jump

  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const near = e.nativeEvent.contentOffset.y < NEAR_BOTTOM;
    stick.current = near;
    if (near) setUnseen(0);
  }, []);

  // What is really on screen is what gets marked read.
  const markVisible = store.markVisible;
  const onViewable = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    const seen = viewableItems.map((v) => (v.item as ChatRow)).filter((r): r is ChatRowMessage => r.kind === 'message').map((r) => r.message.id);
    markVisible(seen);
  });
  useEffect(() => {
    onViewable.current = ({ viewableItems }) => {
      const seen = viewableItems.map((v) => v.item as ChatRow).filter((r): r is ChatRowMessage => r.kind === 'message').map((r) => r.message.id);
      markVisible(seen);
    };
  }, [markVisible]);

  // New messages from others: a polite announcement once per batch, and the button when you are reading higher up.
  useEffect(() => {
    const before = prevMessages.current;
    prevMessages.current = state.messages;
    if (before.length === 0) return;
    const top = before.reduce((n, m) => Math.max(n, m.id), 0);
    const arrived = arrivedFromOthers(before, state.messages).filter((m) => m.id > top);
    if (arrived.length === 0) return;
    setAnnounce(announceText(arrived));
    if (!stick.current) setUnseen((n) => n + arrived.length);
  }, [state.messages]);
  useEffect(() => {
    if (!announce) return undefined;
    const t = setTimeout(() => setAnnounce(''), 6000);
    return () => clearTimeout(t);
  }, [announce]);

  // ---- sending
  const sendDraft = async () => {
    const text = draft;
    if (!text.trim()) return;
    stick.current = true;
    setDraft('');
    setReason('');
    const out = await store.send(text);
    if (!out) return;
    if (out.kind === 'refused' && out.code === 'offline') {
      setReason(out.reason);
      setCalm(true);
      return;
    }
    if (out.kind === 'sent') {
      store.wake();
      return;
    }
    setDraft((cur) => (cur.trim() ? `${text} ${cur}` : text));
    setReason(out.reason);
    setCalm(out.kind === 'refused' ? out.calm : true);
  };

  // ---- message actions
  const act = async (key: ChatActionKey, m: ChatMessage) => {
    if (key === 'mute' || key === 'unmute') {
      const team = m.from?.team_id;
      if (!team) return;
      try {
        const res = await api.muteLeagueChat(id, team, key === 'mute');
        if (res.ok) {
          store.dispatch({ type: 'teamMuted', teamId: team, muted: key === 'mute' });
          notify(key === 'mute' ? CHAT_MUTE_DONE : CHAT_UNMUTE_DONE, 'success');
        } else notify(reasonText(res), 'error');
      } catch (e) {
        notify(simErrorText(e, CHAT_ACTION_FAILED), 'error');
      }
    }
  };
  const doDelete = async (m: ChatMessage): Promise<string> => {
    try {
      const res = await api.chatMessageAction(id, m.id, 'delete');
      if (!res.ok) return reasonText(res);
      store.dispatch({ type: 'removeId', id: m.id });
      notify(CHAT_DELETE_DONE, 'success');
      return '';
    } catch (e) {
      return simErrorText(e, CHAT_ACTION_FAILED);
    }
  };
  const doReport = async (m: ChatMessage, why: string): Promise<string> => {
    try {
      const res = await api.chatMessageAction(id, m.id, 'report', why);
      if (!res.ok) return reasonText(res);
      store.dispatch({ type: 'removeId', id: m.id });
      notify(CHAT_REPORT_DONE, 'success');
      return '';
    } catch (e) {
      return simErrorText(e, CHAT_ACTION_FAILED);
    }
  };
  const doBlock = async (m: ChatMessage): Promise<string> => {
    try {
      const res = await api.chatMessageAction(id, m.id, 'block');
      if (!res.ok) return reasonText(res);
      if (m.from?.team_id) store.dispatch({ type: 'removeTeam', teamId: m.from.team_id });
      else store.dispatch({ type: 'removeId', id: m.id });
      notify(CHAT_BLOCK_DONE, 'success');
      return '';
    } catch (e) {
      return simErrorText(e, CHAT_ACTION_FAILED);
    }
  };

  // ---- page menu
  const turnOff = async (everywhere: boolean) => {
    try {
      const res = everywhere ? await api.setAllChatsOff(true) : await api.setLeagueChatOff(id, true);
      if (res.ok) store.dispatch({ type: 'setOff', off: true });
      else notify(reasonText(res), 'error');
    } catch (e) {
      notify(simErrorText(e, CHAT_ACTION_FAILED), 'error');
    }
  };
  const turnOn = async () => {
    try {
      let res = await api.setLeagueChatOff(id, false);
      if (res.ok) {
        // Off everywhere is a separate switch: when this league's own switch is on and chat is still off, turn that one on too.
        const check = await api.getLeagueChat(id, { limit: 1 });
        if (check.ok && check.off) res = await api.setAllChatsOff(false);
      }
      if (res.ok) store.reload();
      else notify(reasonText(res), 'error');
    } catch (e) {
      notify(simErrorText(e, CHAT_ACTION_FAILED), 'error');
    }
  };
  const menuItems: MenuItem[] = [
    { key: 'off-here', icon: 'bell', label: CHAT_MENU_OFF_HERE, onSelect: () => void turnOff(false) },
    { key: 'off-all', icon: 'bell', label: CHAT_MENU_OFF_ALL, onSelect: () => void turnOff(true) },
    { key: 'blocked', icon: 'people', label: CHAT_MENU_BLOCKED, onSelect: () => setBlockedOpen(true) },
    { key: 'rules', icon: 'info', label: CHAT_MENU_RULES, onSelect: () => setRulesOpen(true) },
  ];

  const agree = async (birth: BirthPick | null): Promise<string> => {
    try {
      const version = store.terms?.version || (await api.getChatTerms()).version || '';
      const res = await api.acceptChatTerms(version, birth ? birthBody(birth) : null);
      if (res.reason === 'under_13') return UNDER_13_MARK;
      if (!res.ok) return reasonText(res);
      store.reload();
      return '';
    } catch (e) {
      return simErrorText(e, CHAT_ACTION_FAILED);
    }
  };

  // The page's own header: the league's crest and name, and the chat menu. Its default title stays "League chat" until the league has loaded.
  const leagueName = league?.name;
  const crestName = (infoKnown && info?.team_name) || leagueName || '';  // your own team in this league: the same crest, colour and all, as on every other page
  const crestSeat = infoKnown ? info?.team_id : null;
  const ready = phase === 'ready';
  const items = useRef(menuItems);
  items.current = menuItems;
  useLayoutEffect(() => {
    navigation.setOptions({
      headerTitle: leagueName
        ? () => (
            <View style={styles.top} accessible accessibilityRole="header" accessibilityLabel={`${leagueName}, ${CHAT_TITLE}`}>
              <SimTeamLogo name={crestName} seat={crestSeat} size="row" />
              <AppText style={styles.topName} numberOfLines={1} maxFontSizeMultiplier={1.3}>{leagueName}</AppText>
            </View>
          )
        : undefined,
      headerRight: () => (ready ? <ChatMenu items={items.current} /> : null),
    });
  }, [navigation, leagueName, crestName, crestSeat, ready, styles]);
  const frame = (children: React.ReactNode, padded = true) => (
    <View style={styles.root}>
      <GridBackground />
      <KeyboardAvoid style={styles.flex}>
        <View style={[styles.flex, { paddingTop: headerHeight, paddingBottom: keyboard > 0 ? 0 : insets.bottom }, padded && styles.padded]}>{children}</View>
      </KeyboardAvoid>
    </View>
  );

  if (phase === 'absent') return frame(<EmptyState title={CHAT_UNAVAILABLE_TITLE} subtitle={CHAT_UNAVAILABLE_NOTE} />);
  if (phase === 'gone') return frame(<EmptyState title={CHAT_GONE_TITLE} subtitle={CHAT_GONE_NOTE} />);
  if (phase === 'under_13') return frame(<><EmptyState title={CHAT_UNDER_13_TITLE} subtitle={store.error || reasonText({ reason: 'under_13' })} /></>);
  if (phase === 'loading') return frame(<><SkeletonCard /></>);
  if (phase === 'error') return frame(<><ErrorState compact message={store.error || CHAT_LOAD_ERROR} onRetry={store.reload} /></>);
  if (phase === 'terms') {
    return frame(
      <>
        <EmptyState title="Chat with your league" subtitle="Read the chat rules once, then you are in." actionLabel={CHAT_AGREE} onPressAction={() => setTermsOpen(true)} />
        <ChatTermsSheet open={termsOpen} onClose={() => setTermsOpen(false)} points={store.terms?.points ?? []} changed={store.terms?.changed ?? false} onAgree={agree} />
      </>,
    );
  }

  const notice = pollNotice(state.failures);
  const older = store.olderState;
  return frame(
    <>
      {notice ? <View style={styles.notice}><RefreshFailedStrip text={notice} onRetry={store.pollNow} /></View> : null}
      {state.off ? (
        <EmptyState title={CHAT_OFF_TITLE} subtitle={CHAT_OFF_NOTE} actionLabel={CHAT_TURN_ON} onPressAction={() => void turnOn()} />
      ) : (
        <View style={styles.flex} testID="chat-panel">
          <FlatList
            ref={list}
            style={styles.flex}
            contentContainerStyle={styles.listContent}
            data={data}
            inverted
            keyExtractor={(r) => r.key}
            onScroll={onScroll}
            scrollEventThrottle={64}
            onEndReached={() => store.loadOlder()}
            onEndReachedThreshold={0.4}
            viewabilityConfig={VIEWABLE}
            onViewableItemsChanged={onViewable.current}
            keyboardShouldPersistTaps="handled"
            maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: NEAR_BOTTOM }}
            accessibilityLabel="Messages"
            ListEmptyComponent={<AppText style={styles.empty} testID="chat-empty">{CHAT_EMPTY}</AppText>}
            ListFooterComponent={state.hasMore ? <Button label={older === 'loading' ? CHAT_OLDER_LOADING : older === 'failed' ? CHAT_OLDER_FAILED : CHAT_OLDER} variant="ghost" size="sm" loading={older === 'loading'} onPress={() => store.loadOlder()} testID="chat-older" /> : null}
            renderItem={({ item }) =>
              item.kind === 'day' ? (
                <AppText style={styles.day} accessibilityRole="header">{item.label}</AppText>
              ) : item.kind === 'message' ? (
                <ChatBubble row={item} onMenu={() => { setAbout(false); setTarget(item.message); }} onPerson={() => { setAbout(true); setTarget(item.message); }} />
              ) : (
                <PendingBubble pending={item.pending} onRetry={() => void store.retry(item.pending.key)} onRemove={() => store.discard(item.pending.key)} />
              )
            }
          />
          {unseen > 0 ? (
            <View style={styles.newWrap} pointerEvents="box-none">
              <Button label={CHAT_NEW_MESSAGES} size="sm" onPress={toBottom} testID="chat-new-messages" />
            </View>
          ) : null}
          {finished ? <AppText style={styles.note} testID="chat-finished">{CHAT_FINISHED_NOTE}</AppText> : null}
          {state.muted || !state.canSend ? (
            <AppText style={styles.note} accessibilityRole="alert" testID="chat-muted">{CHAT_MUTED_NOTE}</AppText>
          ) : (
            <Composer value={draft} onChange={setDraft} onSend={() => void sendDraft()} placeholder={placeholderFor(league?.name)} max={state.maxChars} reason={reason} calm={calm} />
          )}
        </View>
      )}
      <View style={styles.sr} accessibilityLiveRegion="polite" accessible={announce !== ''} accessibilityLabel={announce} testID="chat-live" />
      {/* A name or crest tap opens THE person card (lib/simSocial.ts); the commissioner's mute stays on it. A message with no username keeps the old sheet. */}
      {about && target?.from?.username ? (
        <PersonCardSheet
          username={target.from.username}
          open
          onClose={() => setTarget(null)}
          extra={
            commissioner && !target.you && target.from.team_id ? (
              <Button
                label={mutedTeams.has(target.from.team_id) ? CHAT_ACTION_UNMUTE : CHAT_ACTION_MUTE}
                variant="secondary"
                onPress={() => {
                  const m = target;
                  setTarget(null);
                  void act(mutedTeams.has(m.from?.team_id ?? '') ? 'unmute' : 'mute', m);
                }}
                testID="chat-person-mute"
              />
            ) : null
          }
        />
      ) : null}
      <MessageSheet
        message={about && target?.from?.username ? null : target}
        person={about}
        place={target ? personPlace(target, home?.standings) : ''}
        commissioner={commissioner}
        mutedTeams={mutedTeams}
        mutedKnown={mutedKnown}
        onClose={() => setTarget(null)}
        onAction={(k, m) => void act(k, m)}
        onProfile={onProfile}
        onDelete={doDelete}
        onReport={doReport}
        onBlock={doBlock}
      />
      <BlockedSheet open={blockedOpen} onClose={() => setBlockedOpen(false)} onChange={() => notify(CHAT_UNBLOCK_DONE, 'success')} />
      <RulesSheet open={rulesOpen} onClose={() => setRulesOpen(false)} />
    </>,
    state.off,
  );
}

function ChatMenu({ items }: { items: MenuItem[] }) {
  const styles = useChatStyles();
  const { colors } = useThemeMode();
  return <Menu label={CHAT_MENU_LABEL} trigger={<View style={styles.menuHit}><Icon name="more" size="md" color={colors.textPrimary} /></View>} items={items} testID="chat-page-menu" />;
}

// ------------------------------------------------------------------------------------------------- one message

/** `onPerson`: a tap on their name or crest opens who they are, with their profile. */
function ChatBubble({ row, onMenu, onPerson }: { row: ChatRowMessage; onMenu: () => void; onPerson: () => void }) {
  const styles = useChatStyles();
  const m = row.message;
  const who = authorLine(m);
  return (
    <View style={[styles.row, row.mine && styles.rowMine, row.head && styles.rowHead]} testID="chat-message">
      {row.mine ? null : <View style={[styles.side, row.stamp && styles.sideStamp]}>{row.tail ? (
        <PressableScale onPress={onPerson} hitSlop={10} accessibilityRole="button" accessibilityLabel={`About ${who.name}`} testID="chat-face">
          <SimTeamLogo name={who.name} seat={who.team_id} size="row" />
        </PressableScale>
      ) : null}</View>}
      <View style={[styles.col, row.mine && styles.colMine]}>
        {row.head && !row.mine ? (
          <PressableScale style={styles.who} onPress={onPerson} hitSlop={10} accessibilityRole="button" accessibilityLabel={`About ${who.name}`} testID="chat-who">
            <AppText style={styles.whoName}>{who.name}</AppText>
            {who.handle ? <AppText style={styles.whoHandle}>{who.handle}</AppText> : null}
          </PressableScale>
        ) : null}
        <View style={[styles.line, row.mine && styles.lineMine]}>
          <PressableScale
            style={[styles.bubble, row.mine ? styles.bubbleMine : styles.bubbleOther, row.tail && (row.mine ? styles.tailMine : styles.tailOther)]}
            onLongPress={onMenu}
            delayLongPress={400}
            accessibilityRole="button"
            accessibilityLabel={`${who.name}, ${row.time}: ${m.text ?? ''}`}
            accessibilityHint="Hold for message options"
            accessibilityActions={[{ name: 'messageOptions', label: CHAT_MESSAGE_MENU }]}
            onAccessibilityAction={(e) => e.nativeEvent.actionName === 'messageOptions' && onMenu()}
          >
            <AppText style={[styles.bubbleText, row.mine && styles.bubbleTextMine]}>{m.text}</AppText>
          </PressableScale>
        </View>
        {row.stamp ? <AppText style={styles.time}>{row.time}</AppText> : null}
      </View>
    </View>
  );
}

function PendingBubble({ pending, onRetry, onRemove }: { pending: ChatPending; onRetry: () => void; onRemove: () => void }) {
  const styles = useChatStyles();
  const failed = pending.state === 'failed';
  return (
    <View style={[styles.row, styles.rowMine]} testID="chat-pending">
      <View style={[styles.col, styles.colMine]}>
        <View style={[styles.bubble, styles.bubbleMine, failed ? styles.bubbleFailed : styles.bubbleSending]}>
          <AppText style={[styles.bubbleText, styles.bubbleTextMine]}>{pending.text}</AppText>
        </View>
        <View style={styles.stateRow} accessibilityRole={failed ? 'alert' : undefined}>
          {failed ? (
            <>
              <AppText style={styles.stateText}>{CHAT_NOT_SENT}</AppText>
              <Button label={CHAT_TRY_AGAIN} variant="ghost" size="sm" onPress={onRetry} testID="chat-try-again" />
              <Button label={CHAT_REMOVE_UNSENT} variant="ghost" size="sm" onPress={onRemove} testID="chat-remove-unsent" />
            </>
          ) : (
            <AppText style={styles.stateText}>{CHAT_SENDING}</AppText>
          )}
        </View>
      </View>
    </View>
  );
}

// ------------------------------------------------------------------------------------------------- the box

function Composer({ value, onChange, onSend, placeholder, max, reason, calm }: { value: string; onChange: (v: string) => void; onSend: () => void; placeholder: string; max: number; reason: string; calm: boolean }) {
  const styles = useChatStyles();
  const { colors } = useThemeMode();
  const count = countText(value.length, max);
  const ok = canSendText(value, max);
  return (
    <View style={styles.compose} testID="chat-composer">
      <View style={styles.composeRow}>
        <Input
          style={[styles.flex, styles.input]}
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          accessibilityLabel={CHAT_MESSAGE_LABEL}
          multiline
          returnKeyType="default"
          autoCorrect
          testID="chat-input"
        />
        <PressableScale style={[styles.sendBtn, !ok && styles.sendOff]} disabled={!ok} onPress={onSend} accessibilityRole="button" accessibilityLabel={CHAT_SEND} accessibilityState={{ disabled: !ok }} testID="chat-send">
          <Ionicons name="arrow-up" size={22} color={ok ? colors.onAccent : colors.textSecondary} />
        </PressableScale>
      </View>
      {reason ? <AppText style={styles.reason} accessibilityRole={calm ? undefined : 'alert'} accessibilityLiveRegion="polite" testID="chat-reason">{reason}</AppText> : null}
      {count ? <AppText style={[styles.count, overLimit(value.length, max) && styles.countOver]} testID="chat-count">{count}</AppText> : null}
    </View>
  );
}

// ------------------------------------------------------------------------------------------------- sheets

type SheetView = 'menu' | 'report' | 'block' | 'delete';

/** Hold a message: who wrote it, then the actions. Report, Block and Delete ask for one more step on the same sheet. */
function MessageSheet({
  message,
  person,
  place,
  commissioner,
  mutedTeams,
  mutedKnown,
  onClose,
  onAction,
  onProfile,
  onDelete,
  onReport,
  onBlock,
}: {
  message: ChatMessage | null;
  /** Opened from a name or crest: about the person (profile, mute, block), not about one message. */
  person: boolean;
  /** Their place in this league, "2nd place, 3-1". */
  place: string;
  commissioner: boolean;
  mutedTeams: ReadonlySet<string>;
  mutedKnown: boolean;
  onClose: () => void;
  onAction: (key: ChatActionKey, m: ChatMessage) => void;
  onProfile: (publicId: string) => void;
  onDelete: (m: ChatMessage) => Promise<string>;
  onReport: (m: ChatMessage, reason: string) => Promise<string>;
  onBlock: (m: ChatMessage) => Promise<string>;
}) {
  const styles = useChatStyles();
  const [view, setView] = useState<SheetView>('menu');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [held, setHeld] = useState<ChatMessage | null>(null);
  useEffect(() => {
    if (message) {
      setHeld(message);
      setView('menu');
      setError('');
      setBusy('');
    }
  }, [message]);
  const m = message ?? held;
  const who = m ? authorLine(m) : { name: '', handle: null, team_id: null };
  const keys = m ? (person ? personActions : messageActions)(m, { commissioner, muted: mutedTeams, mutedKnown }) : [];
  const run = async (key: string, task: () => Promise<string>) => {
    if (busy) return;
    setBusy(key);
    setError('');
    const why = await task();
    setBusy('');
    if (why) setError(why);
    else onClose();
  };
  const choose = (key: ChatActionKey) => {
    if (!m) return;
    if (key === 'report') setView('report');
    else if (key === 'block') setView('block');
    else if (key === 'delete') setView('delete');
    else if (key === 'profile') {
      const publicId = m.from?.public_id;
      onClose();
      if (publicId) closeOverlaysThen(() => onProfile(publicId));
    } else {
      onClose();
      onAction(key, m);
    }
  };
  const title = view === 'report' ? CHAT_REPORT_TITLE : view === 'block' ? `Block ${who.name}` : view === 'delete' ? 'Delete message' : who.name || CHAT_MESSAGE_MENU;
  return (
    <Sheet open={message !== null} onClose={onClose} title={title} description={view === 'report' ? CHAT_REPORT_NOTE : view === 'block' ? CHAT_BLOCK_NOTE : undefined} size="sm">
      {m ? (
        <View style={styles.sheetBody}>
          {view === 'menu' ? (
            <>
              <View style={styles.sheetWho}>
                <SimTeamLogo name={who.name} seat={who.team_id} size="card" />
                <View style={styles.flex}>
                  <AppText style={styles.whoName}>{who.name}</AppText>
                  {who.handle ? <AppText style={styles.whoHandle}>{who.handle}</AppText> : null}
                  {person && place ? <AppText style={styles.whoHandle} testID="chat-person-place">{place}</AppText> : null}
                </View>
              </View>
              <GlassCard padding="none">
                {keys.map((k, i) => (
                  <PressableScale key={k} style={[styles.actionRow, i > 0 && styles.actionDivider]} onPress={() => choose(k)} accessibilityRole="button" accessibilityLabel={actionLabel(k, m)} testID={`chat-action-${k}`}>
                    <AppText style={[styles.actionText, actionDestructive(k) && styles.actionDanger]}>{actionLabel(k, m)}</AppText>
                  </PressableScale>
                ))}
              </GlassCard>
              {keys.includes('block') ? <AppText style={styles.note2}>{CHAT_BLOCK_NOTE}</AppText> : null}
              <Button label={CHAT_BLOCK_KEEP} variant="secondary" onPress={onClose} testID="chat-action-cancel" />
            </>
          ) : null}
          {view === 'report' ? (
            <GlassCard padding="none">
              {CHAT_REPORT_REASONS.map((r, i) => (
                <PressableScale key={r} style={[styles.actionRow, i > 0 && styles.actionDivider]} onPress={() => void run(r, () => onReport(m, r))} accessibilityRole="button" accessibilityLabel={CHAT_REPORT_LABELS[r] ?? r} testID={`chat-report-${r}`}>
                  <AppText style={styles.actionText}>{CHAT_REPORT_LABELS[r] ?? r}</AppText>
                </PressableScale>
              ))}
            </GlassCard>
          ) : null}
          {view === 'block' ? (
            <>
              <Button label={CHAT_BLOCK_CONFIRM} variant="danger" loading={busy === 'block'} onPress={() => void run('block', () => onBlock(m))} testID="chat-block-confirm" />
              <Button label={CHAT_BLOCK_KEEP} variant="secondary" onPress={() => setView('menu')} testID="chat-block-cancel" />
            </>
          ) : null}
          {view === 'delete' ? (
            <>
              <Button label="Delete message" variant="danger" loading={busy === 'delete'} onPress={() => void run('delete', () => onDelete(m))} testID="chat-delete-confirm" />
              <Button label={CHAT_BLOCK_KEEP} variant="secondary" onPress={() => setView('menu')} testID="chat-delete-cancel" />
            </>
          ) : null}
          {error ? <AppText style={styles.note2} accessibilityRole="alert">{error}</AppText> : null}
        </View>
      ) : null}
    </Sheet>
  );
}

/** First time, or the terms changed: the rules from the server, then (only when the account has no age answer) birth month and year, one button. */
function ChatTermsSheet({ open, onClose, points, changed, onAgree }: { open: boolean; onClose: () => void; points: string[]; changed: boolean; onAgree: (birth: BirthPick | null) => Promise<string> }) {
  const styles = useChatStyles();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [age, setAge] = useState<ChatAge | null>(null);
  const [rules, setRules] = useState<string[] | null>(null);
  const [birth, setBirth] = useState<BirthPick>(EMPTY_BIRTH);
  useEffect(() => {
    if (!open || age) return undefined;
    let live = true;
    api
      .getChatTerms()
      .then((res) => {
        if (!live || !res.ok) return;
        if (res.age) setAge(res.age);
        if (res.points?.length) setRules(res.points);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [open, age]);
  const asked = ageAsked(age);
  const under = age?.status === 'under_13';
  const shown = rules ?? points;
  const body = asked ? birthBody(birth) : null;
  const agree = async () => {
    if (busy || (asked && !body)) return;
    setBusy(true);
    setError('');
    const why = await onAgree(asked ? birth : null);
    setBusy(false);
    if (why === UNDER_13_MARK) setAge({ status: 'under_13', message: CHAT_REASON_TEXT.under_13 });
    else if (why) setError(why);
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={under ? CHAT_UNDER_13_TITLE : changed ? CHAT_TERMS_CHANGED_TITLE : CHAT_TERMS_TITLE}
      description={under ? undefined : changed ? CHAT_TERMS_CHANGED_NOTE : undefined}
      size="sm"
      footer={under ? undefined : <Button label={CHAT_AGREE} loading={busy} disabled={asked && !body} onPress={() => void agree()} testID="chat-agree" />}
    >
      {under ? (
        <AppText style={styles.note2} accessibilityRole="alert" testID="chat-under-13">{age?.message || CHAT_REASON_TEXT.under_13}</AppText>
      ) : (
        <View style={styles.sheetBody}>
          {shown.map((p) => <AppText key={p} style={styles.point}>{p}</AppText>)}
          {asked ? <SimBirthFields value={birth} onChange={setBirth} invalid={Boolean(error)} /> : null}
          {error ? <AppText style={styles.note2} accessibilityRole="alert">{error}</AppText> : null}
        </View>
      )}
    </Sheet>
  );
}

function RulesSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const styles = useChatStyles();
  const [points, setPoints] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!open || points) return;
    api
      .getChatTerms()
      .then((res) => (res.ok && res.points ? setPoints(res.points) : setFailed(true)))
      .catch(() => setFailed(true));
  }, [open, points]);
  return (
    <Sheet open={open} onClose={onClose} title={CHAT_RULES_TITLE} size="sm">
      <View style={styles.sheetBody}>
        {points ? points.map((p) => <AppText key={p} style={styles.point}>{p}</AppText>) : <AppText style={styles.note2}>{failed ? CHAT_ACTION_FAILED : 'Loading'}</AppText>}
      </View>
    </Sheet>
  );
}

function BlockedSheet({ open, onClose, onChange }: { open: boolean; onClose: () => void; onChange: () => void }) {
  const styles = useChatStyles();
  const [rows, setRows] = useState<ChatBlockRow[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    api
      .getChatBlocks()
      .then((res) => {
        if (!live) return;
        if (res.ok) setRows(res.blocks ?? []);
        else setError(reasonText(res));
      })
      .catch((e) => live && setError(simErrorText(e, CHAT_ACTION_FAILED)));
    return () => {
      live = false;
    };
  }, [open]);
  const unblock = async (row: ChatBlockRow) => {
    setError('');
    try {
      const res = await api.unblockChat(row.id);
      if (res.ok) {
        setRows((list) => (list ?? []).filter((r) => r.id !== row.id));
        onChange();
      } else setError(reasonText(res));
    } catch (e) {
      setError(simErrorText(e, CHAT_ACTION_FAILED));
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title={CHAT_BLOCKS_TITLE} description={CHAT_BLOCKS_NOTE} size="sm">
      <View style={styles.sheetBody}>
        {rows === null && !error ? <SkeletonList label="blocked people" count={3} /> : null}
        {rows && rows.length === 0 ? <AppText style={styles.note2}>{CHAT_BLOCKS_EMPTY}</AppText> : null}
        {rows && rows.length > 0 ? (
          <GlassCard padding="none">
            {rows.map((r, i) => (
              <ListRow
                key={r.id}
                avatar={<SimPersonLogo name={r.name} username={r.username} size="row" />}
                title={r.name}
                subtitle={blockedLine(r).handle ?? undefined}
                divider={i < rows.length - 1}
                trailing={<Button label={CHAT_UNBLOCK} variant="secondary" size="sm" accessibilityLabel={`${CHAT_UNBLOCK} ${r.name}`} onPress={() => void unblock(r)} />}
              />
            ))}
          </GlassCard>
        ) : null}
        {error ? <AppText style={styles.note2} accessibilityRole="alert">{error}</AppText> : null}
      </View>
    </Sheet>
  );
}

function createStyles(colors: ThemeColors, mine: { fill: string; ink: string }) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: 'transparent' },
    flex: { flex: 1, minWidth: 0 },
    padded: { paddingHorizontal: spacing.lg },
    notice: { paddingHorizontal: spacing.md, paddingTop: spacing.sm },
    top: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 },
    topName: { fontSize: FS.body, fontWeight: '800', color: colors.textPrimary, flexShrink: 1 },
    menuHit: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    listContent: { padding: spacing.md, gap: 2 },
    day: { alignSelf: 'center', marginVertical: spacing.md, fontSize: FS.caption, fontWeight: '700', color: colors.textSecondary },
    row: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
    rowMine: { justifyContent: 'flex-end' },
    rowHead: { marginTop: spacing.sm },
    side: { width: spacing.xxl, alignItems: 'center', justifyContent: 'flex-end' },
    sideStamp: { paddingBottom: Math.round(FS.caption * 1.5) },
    col: { maxWidth: '78%', gap: 2, flexShrink: 1 },
    colMine: { alignItems: 'flex-end' },
    who: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.xs, paddingHorizontal: spacing.xs },
    whoName: { fontSize: FS.caption, fontWeight: '700', color: colors.textPrimary, flexShrink: 1 },
    whoHandle: { fontSize: FS.caption, color: colors.textSecondary, flexShrink: 1 },
    line: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.xs },
    lineMine: { flexDirection: 'row-reverse' },
    bubble: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radii.lg, flexShrink: 1 },
    bubbleOther: { backgroundColor: colors.backgroundElevated, borderWidth: 1, borderColor: colors.border },
    bubbleMine: { backgroundColor: mine.fill },
    bubbleSending: { opacity: 0.5 },
    bubbleFailed: { borderWidth: 1, borderStyle: 'dashed', borderColor: colors.borderStrong, backgroundColor: colors.accentMuted },
    tailMine: { borderBottomRightRadius: radii.sm },
    tailOther: { borderBottomLeftRadius: radii.sm },
    bubbleText: { fontSize: FS.body, color: colors.textPrimary, lineHeight: 22 },
    bubbleTextMine: { color: mine.ink },
    time: { paddingHorizontal: spacing.sm, fontSize: FS.caption, color: colors.textSecondary },
    stateRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    stateText: { fontSize: FS.caption, color: colors.textSecondary },
    empty: { textAlign: 'center', padding: spacing.xl, fontSize: FS.body, color: colors.textSecondary },
    newWrap: { position: 'absolute', alignSelf: 'center', bottom: 96 },
    note: { padding: spacing.md, textAlign: 'center', fontSize: FS.caption, color: colors.textSecondary, borderTopWidth: StyleSheet.hairlineWidth * 2, borderTopColor: colors.border },
    compose: { gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth * 2, borderTopColor: colors.border },
    composeRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
    input: { maxHeight: 120, borderRadius: radii.lg },
    sendBtn: { width: 44, height: 44, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
    sendOff: { backgroundColor: colors.backgroundElevated },
    reason: { fontSize: FS.caption, color: colors.textSecondary },
    count: { fontSize: FS.caption, color: colors.textSecondary, textAlign: 'right' },
    countOver: { color: colors.textPrimary, fontWeight: '700' },
    sr: { position: 'absolute', width: 1, height: 1, opacity: 0 },
    sheetBody: { gap: spacing.md },
    sheetWho: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    actionRow: { minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.lg },
    actionDivider: { borderTopWidth: StyleSheet.hairlineWidth * 2, borderTopColor: colors.glassDivider },
    actionText: { fontSize: FS.body, color: colors.textPrimary },
    actionDanger: { color: colors.danger, fontWeight: '600' },
    note2: { fontSize: FS.bodySm, color: colors.textSecondary, lineHeight: 20 },
    point: { fontSize: FS.bodySm, color: colors.textPrimary, lineHeight: 20 },
  });
}
