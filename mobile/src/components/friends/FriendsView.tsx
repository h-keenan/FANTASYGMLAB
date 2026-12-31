import React, { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Share, StyleSheet, View } from 'react-native';

import AppText from '../AppText';
import Button from '../Button';
import CompactModule from '../CompactModule';
import ConfirmInPlace from '../ConfirmInPlace';
import EmptyState from '../EmptyState';
import ErrorState from '../ErrorState';
import Input from '../Input';
import { Sheet } from '../Sheet';
import { SimBirthFields } from '../SimBirthFields';
import { SkeletonList } from '../Skeleton';
import Toggle from '../Toggle';
import { Surface } from '../kit';
import { FriendsFrame } from './FriendsFrame';
import { PersonRow, RoundIconButton, SectionBlock } from './FriendsList';
import { PersonCardSheet } from './PersonCardSheet';
import { api } from '../../lib/api';
import { SOCIAL_ADD_FRIEND, SOCIAL_BLOCKED, SOCIAL_BLOCKED_EMPTY, SOCIAL_BLOCKED_NOTE, SOCIAL_NEEDS_YOU, SOCIAL_PLAYED_WITH, SOCIAL_TITLE, SOCIAL_UNBLOCK, type BlockedRow } from '../../lib/simSocial';
import { useThemeMode } from '../../context/ThemeModeContext';
import { useRequireUsername } from '../../context/UsernameGateContext';
import { EMPTY_BIRTH, birthBody, type BirthPick } from '../../lib/simBirth';
import {
  FRIENDS_ACCEPT,
  FRIENDS_ACTION_FAILED,
  FRIENDS_ADD,
  FRIENDS_ALLOW_LABEL,
  FRIENDS_ALLOW_OFF,
  FRIENDS_ALLOW_ON,
  FRIENDS_CANCEL,
  FRIENDS_DECLINE,
  FRIENDS_EMPTY_BODY,
  FRIENDS_EMPTY_TITLE,
  FRIENDS_FIND_LABEL,
  FRIENDS_KEEP,
  FRIENDS_LINK_NOTE,
  FRIENDS_LINK_RESET,
  FRIENDS_LINK_RESET_NOTE,
  FRIENDS_LINK_SHARE_TEXT,
  FRIENDS_LINK_TITLE,
  FRIENDS_LIST,
  FRIENDS_SAVE_AND_ADD,
  FRIENDS_SENT,
  FRIENDS_SEE_MORE,
  FRIENDS_SHARE_LABEL,
  FRIENDS_UNDER_13,
  FRIENDS_VIEW,
  friendFindAction,
  friendReasonText,
  friendHandle,
  friendLinkUrl,
  friendSubLine,
  friendsTotalLine,
  type FriendLeagueInvite,
} from '../../lib/simFriends';
import type { FriendsSnapshot, FriendsStore } from '../../lib/simFriendsStore';
import { FS, spacing, type ThemeColors } from '../../theme';

/** The age question, once, before anything about friends is shown. Only month and year leave the screen and nothing is kept on the device. */
function AgeStep({ store, error, header }: { store: FriendsStore; error: string; header: ReactNode }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [birth, setBirth] = useState<BirthPick>(EMPTY_BIRTH);
  const [busy, setBusy] = useState(false);
  const body = birthBody(birth);
  return (
    <FriendsFrame header={header}>
      <Surface testID="friends-age">
        <View style={styles.stack}>
          <SimBirthFields value={birth} onChange={setBirth} invalid={Boolean(error)} />
          {error ? <AppText style={styles.muted} accessibilityRole="alert">{error}</AppText> : null}
          <Button
            label="Continue"
            loading={busy}
            disabled={!body}
            onPress={() => {
              if (!body || busy) return;
              setBusy(true);
              void store.submitAge(body).then(() => {
                setBirth(EMPTY_BIRTH);
                setBusy(false);
              });
            }}
          />
        </View>
      </Surface>
    </FriendsFrame>
  );
}

/** Your link: share it, make a new one, and the switch for who can send you a request. */
export function LinkSheet({ open, onClose, store, link, allow, busy }: { open: boolean; onClose: () => void; store: FriendsStore; link: { token: string; path: string }; allow: boolean; busy: string[] }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const requireUsername = useRequireUsername();
  const url = link.path ? friendLinkUrl(link.path) : '';
  return (
    <Sheet open={open} onClose={onClose} title={FRIENDS_LINK_TITLE} description={FRIENDS_LINK_NOTE} size="sm" testID="friends-link-sheet">
      <View style={styles.stack}>
        <Surface padding="md">
          <AppText style={styles.muted} testID="friends-link-url" selectable>{url}</AppText>
        </Surface>
        <Button
          label={FRIENDS_SHARE_LABEL}
          disabled={!url}
          onPress={() => void requireUsername(() => Share.share({ message: `${FRIENDS_LINK_SHARE_TEXT}: ${url}`, url }), 'Save and share')}
        />
        <ConfirmInPlace
          variant="row"
          mode="ask"
          label={FRIENDS_LINK_RESET}
          prompt={FRIENDS_LINK_RESET_NOTE}
          confirmLabel={FRIENDS_LINK_RESET}
          keepLabel={FRIENDS_KEEP}
          buttonVariant="secondary"
          disabled={busy.includes('link')}
          onConfirm={() => store.resetLink()}
          testID="friends-link-reset"
        />
        <View style={styles.switchRow}>
          <View style={styles.grow}>
            <AppText style={styles.strong}>{FRIENDS_ALLOW_LABEL}</AppText>
            <AppText style={styles.small}>{allow ? FRIENDS_ALLOW_ON : FRIENDS_ALLOW_OFF}</AppText>
          </View>
          <Toggle value={allow} label={FRIENDS_ALLOW_LABEL} disabled={busy.includes('settings')} onValueChange={(next) => void store.setAllowRequests(next)} />
        </View>
      </View>
    </Sheet>
  );
}

function InviteRow({ invite, busy, onView, onDecline }: { invite: FriendLeagueInvite; busy: boolean; onView: (code: string) => void; onDecline: () => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <PersonRow
      person={invite}
      line={invite.sub || `${invite.league.name}, ${invite.league.seats_filled} of ${invite.league.seats_total} seats`}
      trailing={
        <View style={styles.pair}>
          <Button label={FRIENDS_VIEW} size="sm" accessibilityLabel={`${FRIENDS_VIEW} ${invite.league.name}`} onPress={() => onView(invite.league.code)} />
          <RoundIconButton name="close" label={`${FRIENDS_DECLINE} ${invite.league.name}`} disabled={busy} onPress={onDecline} />
        </View>
      }
    />
  );
}

/** The people you blocked, with Unblock: the same block list chat uses, read through the friends routes so it works with chat off. */
function BlockedSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [rows, setRows] = useState<BlockedRow[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    let live = true;
    Promise.resolve()
      .then(() => api.getFriendBlocks())
      .then((res) => {
        if (!live) return;
        if (res.ok) setRows(res.blocks ?? []);
        else setError(friendReasonText(res.reason, res.message));
      })
      .catch(() => live && setError(FRIENDS_ACTION_FAILED));
    return () => {
      live = false;
    };
  }, [open]);
  const unblock = async (row: BlockedRow) => {
    setError('');
    try {
      const res = await api.unblockFriend(row.id);
      if (res.ok) setRows((list) => (list ?? []).filter((r) => r.id !== row.id));
      else setError(friendReasonText(res.reason, res.message));
    } catch {
      setError(FRIENDS_ACTION_FAILED);
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title={SOCIAL_BLOCKED} description={SOCIAL_BLOCKED_NOTE} size="sm" testID="friends-blocked-sheet">
      <View style={styles.stack}>
        {rows === null && !error ? <AppText style={styles.muted} accessibilityRole="progressbar">Loading</AppText> : null}
        {rows && rows.length === 0 ? <AppText style={styles.muted}>{SOCIAL_BLOCKED_EMPTY}</AppText> : null}
        {rows && rows.length ? (
          <Surface padding="none">
            {rows.map((r) => (
              <PersonRow
                key={r.id}
                person={{ username: r.name, crest_seed: r.crest_seed ?? r.name }}
                line=""
                trailing={<Button label={SOCIAL_UNBLOCK} size="sm" variant="secondary" accessibilityLabel={`${SOCIAL_UNBLOCK} ${r.name}`} onPress={() => void unblock(r)} />}
              />
            ))}
          </Surface>
        ) : null}
        {error ? <AppText style={styles.muted} accessibilityRole="alert">{error}</AppText> : null}
      </View>
    </Sheet>
  );
}

/**
 * The Friends tab of the Social screen: find by exact username, "Needs you" (requests and league invites, only when there are any), friends,
 * requests you sent, people you've played with and the blocked list. The words and every rule come from lib/simFriends.ts, lib/simSocial.ts and
 * lib/simFriendsStore.ts, the same ones the website uses. Web twin: web-next/src/components/friends/FriendsPage.tsx (FriendsTab).
 */
export function FriendsTab({ store, snap, header, linkOpen, onLinkClose, onViewLeague }: { store: FriendsStore; snap: FriendsSnapshot; header: ReactNode; linkOpen: boolean; onLinkClose: () => void; onViewLeague: (code: string) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const requireUsername = useRequireUsername();
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [blockedOpen, setBlockedOpen] = useState(false);
  const asked = useRef(false);

  // After the age answer comes the username step (once, when none is saved). Closing it is fine: the buttons ask again when used.
  useEffect(() => {
    if (snap.phase !== 'ready' || asked.current) return;
    asked.current = true;
    void requireUsername(() => true, FRIENDS_SAVE_AND_ADD);
  }, [snap.phase, requireUsername]);

  if (snap.phase === 'loading') return <FriendsFrame header={header}><SkeletonList label="Loading friends" count={4} /></FriendsFrame>;
  if (snap.phase === 'error') return <FriendsFrame header={header}><ErrorState message={snap.error} onRetry={() => void store.load()} /></FriendsFrame>;
  if (snap.phase === 'off') return <FriendsFrame header={header}><EmptyState icon="people-outline" title="Friends are not available yet" subtitle="Check back soon." /></FriendsFrame>;
  if (snap.phase === 'under_13') return <FriendsFrame header={header}><EmptyState icon="people-outline" title={SOCIAL_TITLE} subtitle={FRIENDS_UNDER_13} /></FriendsFrame>;
  if (snap.phase === 'age') return <AgeStep store={store} error={snap.ageError} header={header} />;

  const d = snap.data;
  if (!d) return null;
  const busy = snap.busy;
  const isBusy = (key: string) => busy.includes(key);
  const found = snap.find;
  const action = found.person ? friendFindAction(found.person.state) : null;
  const gate = (run: () => unknown) => void requireUsername(async () => run(), FRIENDS_SAVE_AND_ADD);

  let foundNode: ReactNode = null;
  if (found.status === 'busy') foundNode = <AppText style={styles.muted} accessibilityRole="progressbar">Looking</AppText>;
  else if (found.status === 'error') foundNode = <AppText style={styles.muted} accessibilityRole="alert" testID="friends-find-error">{found.message}</AppText>;
  else if (found.person && action) {
    const person = found.person;
    foundNode = (
      <Surface padding="none" testID="friends-found">
        <PersonRow
          person={person}
          line={action.line}
          trailing={
            action.kind === 'none' ? undefined : (
              <Button label={action.label} size="sm" loading={isBusy(`${action.kind}:${person.username.toLowerCase()}`)} onPress={() => gate(() => (action.kind === 'accept' ? store.accept(person) : store.send(person)))} />
            )
          }
          divider={false}
        />
      </Surface>
    );
  }

  const findBlock = (
    <View style={styles.tight} testID="friends-find">
      <View style={styles.findRow}>
        <View style={styles.grow}>
          <Input
            value={name}
            placeholder={FRIENDS_FIND_LABEL}
            accessibilityLabel={FRIENDS_FIND_LABEL}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            onChangeText={(t) => {
              setName(t);
              if (found.status !== 'idle') store.clearFind();
            }}
            onSubmitEditing={() => gate(() => store.find(name))}
            testID="friends-find-input"
          />
        </View>
      </View>
      {foundNode}
    </View>
  );

  const needs = d.requests_in.length || d.league_invites.length ? (
    <SectionBlock title={SOCIAL_NEEDS_YOU} testID="friends-needs">
      <Surface padding="none">
        {d.requests_in.map((p) => (
          <PersonRow
            key={`r:${p.username}`}
            person={p}
            line={p.sub || 'Wants to be friends'}
            trailing={
              <View style={styles.pair}>
                <Button label={FRIENDS_ACCEPT} size="sm" loading={isBusy(`accept:${p.username.toLowerCase()}`)} accessibilityLabel={`${FRIENDS_ACCEPT} ${friendHandle(p.username)}`} onPress={() => gate(() => store.accept(p))} />
                <RoundIconButton name="close" label={`${FRIENDS_DECLINE} ${friendHandle(p.username)}`} disabled={isBusy(`decline:${p.username.toLowerCase()}`)} onPress={() => void store.decline(p)} />
              </View>
            }
          />
        ))}
        {d.league_invites.map((i) => (
          <InviteRow key={`i:${i.username}:${i.league.code}`} invite={i} busy={isBusy(`decline-invite:${i.league.code}`)} onView={onViewLeague} onDecline={() => void store.declineInvite(i)} />
        ))}
      </Surface>
    </SectionBlock>
  ) : null;

  const list = (
    <SectionBlock title={FRIENDS_LIST} count={friendsTotalLine(d.friends.total)} testID="friends-list">
      {d.friends.items.length ? (
        <>
          <Surface padding="none">
            {d.friends.items.map((p) => (
              <PersonRow key={p.username} person={p} onPress={() => setPicked(p.username)} label={`${friendHandle(p.username)}, ${friendSubLine(p)}`} />
            ))}
          </Surface>
          {d.friends.has_more ? <Button label={FRIENDS_SEE_MORE} variant="secondary" loading={isBusy('more')} onPress={() => void store.loadMore()} /> : null}
        </>
      ) : (
        <EmptyState icon="people-outline" title={FRIENDS_EMPTY_TITLE} subtitle={FRIENDS_EMPTY_BODY} />
      )}
    </SectionBlock>
  );

  const sent = d.requests_out.length ? (
    <CompactModule
      id="friends.sent"
      title={FRIENDS_SENT}
      label={FRIENDS_SENT}
      parts={[{ key: 'n', text: d.requests_out.length === 1 ? '1 waiting' : `${d.requests_out.length} waiting`, strong: true }]}
      persist={false}
      testID="friends-sent"
    >
      <Surface padding="none">
        {d.requests_out.map((p) => (
          <PersonRow key={p.username} person={p} line={p.sub || 'Waiting for an answer'} trailing={<Button label={FRIENDS_CANCEL} size="sm" variant="ghost" loading={isBusy(`cancel:${p.username.toLowerCase()}`)} accessibilityLabel={`${FRIENDS_CANCEL} request to ${friendHandle(p.username)}`} onPress={() => void store.cancel(p)} />} />
        ))}
      </Surface>
    </CompactModule>
  ) : null;

  const suggestions = snap.suggestions.length ? (
    <SectionBlock title={SOCIAL_PLAYED_WITH} testID="friends-suggestions">
      <Surface padding="none">
        {snap.suggestions.map((p) => (
          <PersonRow key={p.username} person={p} line={p.sub || undefined} onPress={() => setPicked(p.username)} trailing={<Button label={FRIENDS_ADD} size="sm" variant="secondary" loading={isBusy(`send:${p.username.toLowerCase()}`)} accessibilityLabel={`${FRIENDS_ADD} ${friendHandle(p.username)}`} onPress={() => gate(() => store.send(p))} />} />
        ))}
      </Surface>
    </SectionBlock>
  ) : null;

  return (
    <FriendsFrame header={header}>
      {snap.notice ? <AppText style={styles.muted} accessibilityRole="alert" testID="friends-notice">{snap.notice}</AppText> : null}
      {needs}
      {list}
      <SectionBlock title={SOCIAL_ADD_FRIEND} testID="friends-add">{findBlock}</SectionBlock>
      {sent}
      {suggestions}
      <Button label={SOCIAL_BLOCKED} variant="ghost" onPress={() => setBlockedOpen(true)} testID="friends-blocked-open" />
      <LinkSheet open={linkOpen} onClose={onLinkClose} store={store} link={d.link} allow={d.allow_requests} busy={busy} />
      <PersonCardSheet username={picked} open={picked !== null} onClose={() => setPicked(null)} onRemove={(u) => store.remove({ username: u, crest_seed: '' })} onBlock={(u) => store.block({ username: u, crest_seed: '' })} />
      <BlockedSheet open={blockedOpen} onClose={() => setBlockedOpen(false)} />
    </FriendsFrame>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    stack: { gap: spacing.md },
    tight: { gap: spacing.sm },
    center: { alignItems: 'center' },
    grow: { flex: 1, minWidth: 0 },
    findRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    pair: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    muted: { fontSize: FS.bodySm, color: colors.textSecondary },
    small: { fontSize: FS.label, color: colors.textSecondary },
    strong: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
  });
}
