import React, { useEffect, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import AppText from '../AppText';
import Button from '../Button';
import ConfirmInPlace from '../ConfirmInPlace';
import ErrorState from '../ErrorState';
import { Icon } from '../Icon';
import PressableScale from '../PressableScale';
import { Sheet } from '../Sheet';
import { ListRow, Surface } from '../kit';
import { FriendCrest } from './FriendCrest';
import { useThemeMode } from '../../context/ThemeModeContext';
import { closeOverlaysThen } from '../../lib/afterOverlays';
import { api } from '../../lib/api';
import { simErrorText } from '../../lib/simErrorText';
import { FRIENDS_BLOCK, FRIENDS_KEEP, FRIENDS_REMOVE, friendHandle, friendReasonText } from '../../lib/simFriends';
import { createCommandIds } from '../../lib/simLeagues';
import type { SimLobby } from '../../lib/simLobby';
import {
  PERSON_BLOCK_PROMPT,
  PERSON_INVITED,
  PERSON_INVITE_TITLE,
  PERSON_LOAD_ERROR,
  PERSON_MORE,
  PERSON_MORE_TITLE,
  PERSON_LEAGUES_ERROR,
  PERSON_NO_LEAGUES,
  PERSON_REMOVE_PROMPT,
  PERSON_REPORT,
  PERSON_REPORTED,
  PERSON_REPORT_REASONS,
  PERSON_REPORT_TITLE,
  PERSON_UNBLOCK,
  personActions,
  personFacts,
  personMoreKeys,
  personRelationLine,
  type PersonAction,
  type PersonCardData,
} from '../../lib/simSocial';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { FS, spacing, type ThemeColors } from '../../theme';

type Nav = NativeStackNavigationProp<RootStackParamList>;
type View_ = 'card' | 'more' | 'report' | 'invite' | 'trade';

/**
 * THE person card: one sheet for every place a person's name can be tapped (the friends list, a chat message, a suggestion). Crest, @username,
 * how you know them (and their public rank), up to three facts the server really knows, then what you can do: invite them to one of your open
 * leagues, offer a trade in a friends league you share, see their profile, add them. A quiet "More" holds remove, block or unblock and report.
 * `extra` is room for a place's own tools (the chat's Mute for a commissioner). Web twin: web-next/src/components/friends/PersonCardSheet.tsx.
 */
export function PersonCardSheet({ username, open, onClose, extra, onChanged, onRemove, onBlock }: { username: string | null; open: boolean; onClose: () => void; extra?: ReactNode; onChanged?: () => void; onRemove?: (username: string) => Promise<boolean>; onBlock?: (username: string) => Promise<boolean> }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const navigation = useNavigation<Nav>();
  const [card, setCard] = useState<PersonCardData | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [view, setView] = useState<View_>('card');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [lobbies, setLobbies] = useState<SimLobby[] | null>(null);
  const [lobbiesFailed, setLobbiesFailed] = useState(false);
  const [invited, setInvited] = useState<string[]>([]);
  const ids = useMemo(() => createCommandIds(), []);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!open || !username) return;
    let live = true;
    Promise.resolve()
      .then(() => {
        setState('loading');
        setView('card');
        setNote('');
        setInvited([]);
        return api.getFriendPerson(username);
      })
      .then((res) => {
        if (!live) return;
        if (res.ok && res.person) {
          setCard(res.person);
          setState('ready');
        } else {
          setNote(friendReasonText(res.reason, res.message));
          setState('error');
        }
      })
      .catch((e: unknown) => {
        if (!live) return;
        setNote(simErrorText(e, PERSON_LOAD_ERROR));
        setState('error');
      });
    return () => {
      live = false;
    };
  }, [open, username, attempt]);

  if (!username) return null;
  const handle = friendHandle(card?.username ?? username);
  const reload = () => setAttempt((n) => n + 1);

  const run = async (call: () => Promise<{ ok: boolean; reason: string; message?: string }>, after?: () => void) => {
    setBusy(true);
    setNote('');
    try {
      const res = await call();
      if (res.ok) {
        after?.();
        onChanged?.();
      } else setNote(friendReasonText(res.reason, res.message));
    } catch (e) {
      setNote(simErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  const openTrade = (id: string) => {
    onClose();
    closeOverlaysThen(() => navigation.navigate('SimLeagueTrades', { id }));
  };

  const choose = (a: PersonAction) => {
    if (!card) return;
    if (a.key === 'add') void run(() => api.sendFriendRequest(card.username, ids.idFor(`add:${card.username}`)), reload);
    else if (a.key === 'accept') void run(() => api.acceptFriendRequest(card.username), reload);
    else if (a.key === 'profile' && card.public_id) {
      const publicId = card.public_id;
      onClose();
      closeOverlaysThen(() => navigation.navigate('SimProfile', { publicId }));
    } else if (a.key === 'trade') {
      if (card.trade_leagues.length === 1) openTrade(card.trade_leagues[0]!.id);
      else setView('trade');
    } else if (a.key === 'invite') {
      setView('invite');
      if (lobbies === null) loadLobbies();
    }
  };

  // Empty means the answer came back with no open league; a read that did not go through is its own state, with Try again.
  const loadLobbies = () => {
    setLobbiesFailed(false);
    void api
      .listMySimLobbies()
      .then((res) => {
        if (res.ok === false || !res.lobbies) setLobbiesFailed(true);
        else setLobbies(res.lobbies.filter((l) => l.is_member && !l.started));
      })
      .catch(() => setLobbiesFailed(true));
  };

  const unblock = () =>
    run(async () => {
      const list = await api.getFriendBlocks();
      const row = (list.blocks ?? []).find((b) => b.name.toLowerCase() === (card?.username ?? '').toLowerCase());
      return row ? api.unblockFriend(row.id) : { ok: true, reason: '' };
    }, reload);

  const body = (): ReactNode => {
    if (state === 'loading') return <AppText style={styles.muted} accessibilityRole="progressbar">Loading</AppText>;
    if (state === 'error' || !card) {
      return (
        <View style={styles.stack}>
          <AppText style={styles.muted} accessibilityRole="alert">{note || PERSON_LOAD_ERROR}</AppText>
          <Button label="Try again" variant="secondary" onPress={reload} />
        </View>
      );
    }
    if (view === 'invite') {
      return (
        <View style={styles.stack}>
          {lobbiesFailed ? <ErrorState compact message={PERSON_LEAGUES_ERROR} onRetry={loadLobbies} /> : null}
          {lobbies === null && !lobbiesFailed ? <AppText style={styles.muted} accessibilityRole="progressbar">Loading</AppText> : null}
          {lobbies && lobbies.length === 0 ? <AppText style={styles.muted}>{PERSON_NO_LEAGUES}</AppText> : null}
          {lobbies && lobbies.length ? (
            <Surface padding="none">
              {lobbies.map((l) => (
                <ListRow
                  key={l.code}
                  title={l.name}
                  subtitle={`${l.seats_filled} of ${l.teams} seats`}
                  trailing={invited.includes(l.code) ? <AppText style={styles.muted}>{PERSON_INVITED}</AppText> : undefined}
                  onPress={invited.includes(l.code) ? undefined : () => void run(() => api.sendFriendInvites(l.code, [card.username], ids.idFor(`invite:${l.code}:${card.username}`)), () => setInvited((v) => [...v, l.code]))}
                  accessibilityLabel={`${PERSON_INVITE_TITLE}: ${l.name}`}
                />
              ))}
            </Surface>
          ) : null}
        </View>
      );
    }
    if (view === 'trade') {
      return (
        <Surface padding="none">
          {card.trade_leagues.map((l) => (
            <ListRow key={l.id} title={l.name} chevron onPress={() => openTrade(l.id)} />
          ))}
        </Surface>
      );
    }
    if (view === 'report') {
      return (
        <Surface padding="none">
          {PERSON_REPORT_REASONS.map((r) => (
            <ListRow key={r.key} title={r.label} chevron onPress={() => void run(() => api.reportFriendName(card.username, r.key), () => { setNote(PERSON_REPORTED); setView('card'); })} />
          ))}
        </Surface>
      );
    }
    if (view === 'more') {
      const keys = personMoreKeys(card);
      return (
        <View style={styles.stack}>
          {keys.includes('remove') ? (
            <ConfirmInPlace
              variant="row"
              mode="ask"
              label={FRIENDS_REMOVE}
              prompt={PERSON_REMOVE_PROMPT}
              confirmLabel={FRIENDS_REMOVE}
              keepLabel={FRIENDS_KEEP}
              onConfirm={async () => {
                if (onRemove) {
                  const ok = await onRemove(card.username);
                  if (ok) onClose();
                  return ok;
                }
                await run(() => api.removeFriend(card.username), onClose);
                return true;
              }}
              testID="person-remove"
            />
          ) : null}
          {keys.includes('block') ? (
            <ConfirmInPlace
              variant="row"
              mode="sheet"
              label={FRIENDS_BLOCK}
              prompt={PERSON_BLOCK_PROMPT}
              confirmLabel={FRIENDS_BLOCK}
              keepLabel={FRIENDS_KEEP}
              onConfirm={async () => {
                if (onBlock) {
                  const ok = await onBlock(card.username);
                  if (ok) onClose();
                  return ok;
                }
                await run(() => api.blockFriend(card.username), onClose);
                return true;
              }}
              testID="person-block"
            />
          ) : null}
          {keys.includes('unblock') ? <Button label={PERSON_UNBLOCK} variant="secondary" loading={busy} onPress={() => void unblock()} testID="person-unblock" /> : null}
          {keys.includes('report') ? <Button label={PERSON_REPORT} variant="secondary" onPress={() => setView('report')} testID="person-report" /> : null}
        </View>
      );
    }
    const facts = personFacts(card);
    const actions = personActions(card);
    return (
      <View style={styles.stack}>
        <View style={styles.who}>
          <FriendCrest person={card} size={56} />
          <View style={styles.grow}>
            <AppText style={styles.handle} testID="person-handle">{handle}</AppText>
            <AppText style={styles.muted} testID="person-relation">{personRelationLine(card)}</AppText>
          </View>
        </View>
        {facts.length ? (
          <View style={styles.facts} testID="person-facts">
            {facts.map((f) => (
              <View key={f.key} style={styles.fact}>
                <AppText style={styles.factValue}>{f.value}</AppText>
                <AppText style={styles.small}>{f.label}</AppText>
              </View>
            ))}
          </View>
        ) : null}
        {actions.length ? (
          <Surface padding="none">
            {actions.map((a) => (
              <ListRow
                key={a.key}
                avatar={<Icon name={a.key === 'trade' ? 'swap' : a.key === 'profile' ? 'trophy' : a.key === 'invite' ? 'plus' : 'people'} size="md" color={colors.textPrimary} />}
                title={a.label}
                subtitle={a.sub}
                chevron
                onPress={() => choose(a)}
                testID={`person-action-${a.key}`}
              />
            ))}
          </Surface>
        ) : null}
        {extra}
        {card.state !== 'you' ? (
          <PressableScale style={styles.more} accessibilityRole="button" onPress={() => setView('more')} testID="person-more">
            <AppText style={styles.muted}>{PERSON_MORE}</AppText>
          </PressableScale>
        ) : null}
      </View>
    );
  };

  const title = view === 'invite' ? PERSON_INVITE_TITLE : view === 'report' ? PERSON_REPORT_TITLE : view === 'more' ? PERSON_MORE_TITLE : view === 'trade' ? 'Pick a league' : handle;
  return (
    <Sheet open={open} onClose={onClose} title={title} hideTitle={view === 'card'} size="sm" testID="person-card">
      <View style={styles.stack}>
        {view !== 'card' ? (
          <PressableScale style={styles.back} accessibilityRole="button" accessibilityLabel={`Back to ${handle}`} onPress={() => setView('card')}>
            <Icon name="chevron-left" size="sm" color={colors.accent} />
            <AppText style={styles.backText}>{handle}</AppText>
          </PressableScale>
        ) : null}
        {body()}
        {note && state === 'ready' ? <AppText style={styles.muted} accessibilityRole="alert" testID="person-note">{note}</AppText> : null}
      </View>
    </Sheet>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    stack: { gap: spacing.md },
    who: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    grow: { flex: 1, minWidth: 0 },
    handle: { fontSize: FS.title, fontWeight: '800', color: colors.textPrimary },
    muted: { fontSize: FS.bodySm, color: colors.textSecondary },
    small: { fontSize: FS.label, color: colors.textSecondary },
    facts: { flexDirection: 'row', justifyContent: 'space-around' },
    fact: { alignItems: 'center' },
    factValue: { fontSize: FS.title, fontWeight: '800', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    more: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    back: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, alignSelf: 'flex-start' },
    backText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.accent },
  });
}
