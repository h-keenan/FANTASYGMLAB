import React, { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import ErrorState from './ErrorState';
import Input from './Input';
import ListRow from './ListRow';
import SegmentedTabBar from './SegmentedTabBar';
import { LeaguePlayerPhoto } from './SimLeagueViews';
import { useFriendStyles } from './SimFriendSettings';
import { SkeletonCard } from './Skeleton';
import Surface from './GlassCard';
import { InfoCard } from './SimSetupParts';
import { api } from '../lib/api';
import { createQueueSaver, type QueueSaveStatus, type QueueSaver } from '../lib/draftQueueSaver';
import {
  FRIEND_DRAFT_FAILED,
  FRIEND_DRAFT_LIST_EMPTY,
  FRIEND_DRAFT_LIST_FULL,
  FRIEND_DRAFT_LIST_NOTE,
  FRIEND_DRAFT_LIST_NOTE_LIVE,
  FRIEND_DRAFT_LIST_OPEN,
  FRIEND_DRAFT_LIST_TITLE,
  FRIEND_DRAFT_LOCKED,
  FRIEND_DRAFT_SAVED,
  FRIEND_DRAFT_SAVING,
  FRIEND_POOL_ERROR,
  friendPlayerLine,
  friendQueueNote,
  type FriendPoolPlayer,
} from '../lib/simFriendLeague';
import { SIM_QUEUE_MAX, simQueueReducer } from '../lib/simGame';
import { FA_POSITIONS, type LeaguePlayer } from '../lib/simLeagues';
import { simErrorText } from '../lib/simErrorText';
import { metaPartsFromLine } from '../lib/playerMetaFit';

/**
 * Friend lobby draft list, app side: your saved queue for the shared draft, before the start. Same queue rules and saver as the solo
 * draft room; players come from the public pool (GET /v1/sim/preview/players) because a lobby has no game yet. Web twin:
 * web-next/src/components/SimFriendDraftList.tsx.
 */
function Photo({ p }: { p: FriendPoolPlayer }) {
  // The pool row carries what the shared league photo reads (id, photo id, name, position, team); the grade fields it does not need.
  return <LeaguePlayerPhoto player={p as unknown as LeaguePlayer} />;
}

export function FriendDraftList({ code, scoring, locked, live = false }: { code: string; scoring: 'ppr' | 'half' | 'std'; locked: boolean; live?: boolean }) {
  const styles = useFriendStyles();
  const [open, setOpen] = useState(false);
  const [queue, dispatch] = useReducer(simQueueReducer, { ids: [] });
  const [players, setPlayers] = useState<Record<string, FriendPoolPlayer>>({});
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<QueueSaveStatus>('saved');
  const [q, setQ] = useState('');
  const [pos, setPos] = useState('');
  const [found, setFound] = useState<FriendPoolPlayer[] | null>(null);
  const [searchError, setSearchError] = useState('');
  const [searchTry, setSearchTry] = useState(0);
  const [full, setFull] = useState(false);
  const loaded = useRef(false);
  const saver = useRef<QueueSaver | null>(null);

  const remember = useCallback((list: FriendPoolPlayer[]) => setPlayers((cur) => ({ ...cur, ...Object.fromEntries(list.map((p) => [p.id, p])) })), []);

  useEffect(() => {
    const created = createQueueSaver({
      send: async (ids) => {
        try {
          return Boolean((await api.putSimLobbyDraftQueue(code, ids)).ok);
        } catch {
          return false;
        }
      },
      onStatus: setStatus,
    });
    saver.current = created;
    return () => {
      created.dispose();
      saver.current = null;
    };
  }, [code]);

  useEffect(() => {
    if (!open || loaded.current) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const res = await api.getSimLobbyDraftQueue(code);
        if (cancelled) return;
        if (!res.ok) throw new Error(res.reason);
        const ids = res.pids ?? [];
        const named = ids.length ? await api.getSimPoolPlayers({ ids, scoring, pageSize: 60 }) : null;
        if (cancelled) return;
        if (named) remember(named.players);
        saver.current?.markSaved(ids);
        dispatch({ type: 'set', ids });
        loaded.current = true;
        setState('ready');
      } catch {
        if (!cancelled) setState('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, code, scoring, attempt, remember]);

  useEffect(() => {
    if (loaded.current) saver.current?.request(queue.ids);
  }, [queue.ids]);

  useEffect(() => {
    if (!open || state !== 'ready') return undefined;
    let cancelled = false;
    const id = setTimeout(() => {
      api
        .getSimPoolPlayers({ q: q.trim(), pos, scoring, pageSize: 20 })
        .then((res) => {
          if (cancelled) return;
          if (!res.ok) setSearchError(FRIEND_POOL_ERROR);
          else {
            setSearchError('');
            remember(res.players);
            setFound(res.players);
          }
        })
        .catch((e) => !cancelled && setSearchError(simErrorText(e, FRIEND_POOL_ERROR)));
    }, q ? 300 : 0);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [open, state, q, pos, scoring, remember, searchTry]);

  const queued = queue.ids.map((id) => players[id]).filter(Boolean);
  const add = (p: FriendPoolPlayer) => {
    if (queue.ids.length >= SIM_QUEUE_MAX) {
      setFull(true);
      return;
    }
    setFull(false);
    dispatch({ type: 'add', id: p.id });
  };

  const saveStatus = open && state === 'ready' ? <AppText style={styles.label} accessibilityLiveRegion="polite">{status === 'saving' ? FRIEND_DRAFT_SAVING : status === 'failed' ? 'Not saved' : FRIEND_DRAFT_SAVED}</AppText> : null;

  if (locked) {
    return <InfoCard glyph="checklist" title={FRIEND_DRAFT_LIST_TITLE} action={saveStatus}><AppText style={styles.body}>{FRIEND_DRAFT_LOCKED}</AppText></InfoCard>;
  }
  return (
    <InfoCard glyph="checklist" title={FRIEND_DRAFT_LIST_TITLE} action={saveStatus} testID="friend-draft-list">
      <View style={styles.stack}>
        <AppText style={styles.body}>{live ? FRIEND_DRAFT_LIST_NOTE_LIVE : FRIEND_DRAFT_LIST_NOTE}</AppText>
        {!open ? (
          <Button label={FRIEND_DRAFT_LIST_OPEN} variant="secondary" onPress={() => setOpen(true)} />
        ) : state === 'loading' ? (
          <SkeletonCard />
        ) : state === 'error' ? (
          <ErrorState compact message={FRIEND_POOL_ERROR} onRetry={() => { setState('loading'); setAttempt((n) => n + 1); }} />
        ) : (
          <>
            {status === 'failed' ? (
              <View style={styles.stack} accessibilityRole="alert">
                <AppText style={styles.warn}>{FRIEND_DRAFT_FAILED}</AppText>
                <Button label="Try again" size="sm" variant="secondary" onPress={() => saver.current?.retry()} />
              </View>
            ) : null}
            {queued.length === 0 ? null : <AppText style={styles.label}>{friendQueueNote(queue.ids.length, SIM_QUEUE_MAX)}</AppText>}
            {queued.length === 0 ? (
              <AppText style={styles.body} testID="friend-draft-empty">{FRIEND_DRAFT_LIST_EMPTY}</AppText>
            ) : (
              <Surface padding="none">
                {queued.map((p, i) => (
                  <View key={p.id}>
                    <ListRow avatar={<Photo p={p} />} title={`${i + 1}. ${p.name}`} metaParts={metaPartsFromLine(p.pos, friendPlayerLine(p).split(', ').join(' · '))} chevron={false} />
                    <View style={styles.actions}>
                      <Button label="Up" size="sm" variant="ghost" disabled={i === 0} accessibilityLabel={`Move ${p.name} up`} onPress={() => dispatch({ type: 'move', id: p.id, delta: -1 })} />
                      <Button label="Down" size="sm" variant="ghost" disabled={i === queued.length - 1} accessibilityLabel={`Move ${p.name} down`} onPress={() => dispatch({ type: 'move', id: p.id, delta: 1 })} />
                      <Button label="Remove" size="sm" variant="ghost" accessibilityLabel={`Remove ${p.name}`} onPress={() => dispatch({ type: 'remove', id: p.id })} />
                    </View>
                  </View>
                ))}
              </Surface>
            )}
            <Input value={q} placeholder="Search players" accessibilityLabel="Search players" autoCorrect={false} onChangeText={setQ} />
            <SegmentedTabBar<string> scrollable options={FA_POSITIONS.map((o) => ({ key: o.key || 'all', label: o.label }))} active={pos || 'all'} onChange={(k) => setPos(k === 'all' ? '' : k)} />
            {full ? <AppText style={styles.warn} accessibilityLiveRegion="polite">{FRIEND_DRAFT_LIST_FULL}</AppText> : null}
            {searchError ? (
              <ErrorState compact message={searchError} onRetry={() => { setSearchError(''); setSearchTry((n) => n + 1); }} />
            ) : found === null ? (
              <SkeletonCard />
            ) : (
              <Surface padding="none">
                {found.map((p) => {
                  const on = queue.ids.includes(p.id);
                  return (
                    <ListRow
                      key={p.id}
                      avatar={<Photo p={p} />}
                      title={p.name}
                      metaParts={metaPartsFromLine(p.pos, friendPlayerLine(p).split(', ').join(' · '))}
                      chevron={false}
                      trailing={on ? <Button label="On your list" size="sm" variant="ghost" accessibilityLabel={`Remove ${p.name}`} onPress={() => dispatch({ type: 'remove', id: p.id })} /> : <Button label="Add" size="sm" variant="secondary" accessibilityLabel={`Add ${p.name}`} onPress={() => add(p)} />}
                    />
                  );
                })}
              </Surface>
            )}
            <Button label="Done" onPress={() => setOpen(false)} />
          </>
        )}
      </View>
    </InfoCard>
  );
}
