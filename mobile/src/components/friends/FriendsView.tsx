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
import { FriendCrest } from './FriendCrest';
import { FriendsFrame } from './FriendsFrame';
import { PersonRow, RoundIconButton, SectionBlock } from './FriendsList';
import { useFriendsStore } from './useFriends';
import { useThemeMode } from '../../context/ThemeModeContext';
import { useRequireUsername } from '../../context/UsernameGateContext';
import { EMPTY_BIRTH, birthBody, type BirthPick } from '../../lib/simBirth';
import {
  FRIENDS_ACCEPT,
  FRIENDS_ADD,
  FRIENDS_ALLOW_LABEL,
  FRIENDS_ALLOW_OFF,
  FRIENDS_ALLOW_ON,
  FRIENDS_BLOCK,
  FRIENDS_BLOCK_PROMPT,
  FRIENDS_CANCEL,
  FRIENDS_DECLINE,
  FRIENDS_EMPTY_BODY,
  FRIENDS_EMPTY_TITLE,
  FRIENDS_FIND_LABEL,
  FRIENDS_INVITES,
  FRIENDS_KEEP,
  FRIENDS_LINK_NOTE,
  FRIENDS_LINK_RESET,
  FRIENDS_LINK_RESET_NOTE,
  FRIENDS_LINK_SHARE_TEXT,
  FRIENDS_LINK_TITLE,
  FRIENDS_LIST,
  FRIENDS_REMOVE,
  FRIENDS_REMOVE_PROMPT,
  FRIENDS_REQUESTS,
  FRIENDS_SAVE_AND_ADD,
  FRIENDS_SENT,
  FRIENDS_SEE_MORE,
  FRIENDS_SHARE_LABEL,
  FRIENDS_SUGGESTED,
  FRIENDS_UNDER_13,
  FRIENDS_VIEW,
  friendFindAction,
  friendHandle,
  friendLinkUrl,
  friendSubLine,
  friendsTotalLine,
  type FriendLeagueInvite,
  type FriendListRow,
} from '../../lib/simFriends';
import type { FriendsStore } from '../../lib/simFriendsStore';
import { FS, spacing, type ThemeColors } from '../../theme';

/** The age question, once, before anything about friends is shown. Only month and year leave the screen and nothing is kept on the device. */
function AgeStep({ store, error }: { store: FriendsStore; error: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [birth, setBirth] = useState<BirthPick>(EMPTY_BIRTH);
  const [busy, setBusy] = useState(false);
  const body = birthBody(birth);
  return (
    <FriendsFrame>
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
function LinkSheet({ open, onClose, store, link, allow, busy }: { open: boolean; onClose: () => void; store: FriendsStore; link: { token: string; path: string }; allow: boolean; busy: string[] }) {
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

/** A friend: remove or block, each asked in place. */
function FriendSheet({ person, open, onClose, store }: { person: FriendListRow | null; open: boolean; onClose: () => void; store: FriendsStore }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (!person) return null;
  return (
    <Sheet open={open} onClose={onClose} title={friendHandle(person.username)} description={friendSubLine(person) || undefined} size="sm" testID="friend-sheet">
      <View style={styles.stack}>
        <View style={styles.center}><FriendCrest person={person} size={72} /></View>
        <ConfirmInPlace
          variant="row"
          mode="ask"
          label={FRIENDS_REMOVE}
          prompt={FRIENDS_REMOVE_PROMPT}
          confirmLabel={FRIENDS_REMOVE}
          keepLabel={FRIENDS_KEEP}
          onConfirm={async () => {
            const ok = await store.remove(person);
            if (ok) onClose();
            return ok;
          }}
          testID="friend-remove"
        />
        <ConfirmInPlace
          variant="row"
          mode="ask"
          label={FRIENDS_BLOCK}
          prompt={FRIENDS_BLOCK_PROMPT}
          confirmLabel={FRIENDS_BLOCK}
          keepLabel={FRIENDS_KEEP}
          onConfirm={async () => {
            const ok = await store.block(person);
            if (ok) onClose();
            return ok;
          }}
          testID="friend-block"
        />
      </View>
    </Sheet>
  );
}

function InviteRow({ invite, onView }: { invite: FriendLeagueInvite; onView: (code: string) => void }) {
  return (
    <PersonRow
      person={invite}
      line={invite.sub || `${invite.league.name}, ${invite.league.seats_filled} of ${invite.league.seats_total} seats`}
      trailing={<Button label={FRIENDS_VIEW} size="sm" accessibilityLabel={`${FRIENDS_VIEW} ${invite.league.name}`} onPress={() => onView(invite.league.code)} />}
    />
  );
}

/**
 * The Friends screen: find by exact username, your link, requests, league invites, friends, requests you sent and suggestions. The words and
 * every rule come from lib/simFriends.ts and lib/simFriendsStore.ts, the same ones the website uses. Web twin: web-next/src/components/friends/FriendsPage.tsx.
 */
export function FriendsView({ onViewLeague }: { onViewLeague: (code: string) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { store, snap } = useFriendsStore();
  const requireUsername = useRequireUsername();
  const [name, setName] = useState('');
  const [linkOpen, setLinkOpen] = useState(false);
  const [picked, setPicked] = useState<FriendListRow | null>(null);
  const [pickedOpen, setPickedOpen] = useState(false);
  const asked = useRef(false);

  // After the age answer comes the username step (once, when none is saved). Closing it is fine: the buttons ask again when used.
  useEffect(() => {
    if (snap.phase !== 'ready' || asked.current) return;
    asked.current = true;
    void requireUsername(() => true, FRIENDS_SAVE_AND_ADD);
  }, [snap.phase, requireUsername]);

  if (snap.phase === 'loading') return <FriendsFrame><SkeletonList label="Loading friends" count={4} /></FriendsFrame>;
  if (snap.phase === 'error') return <FriendsFrame><ErrorState message={snap.error} onRetry={() => void store.load()} /></FriendsFrame>;
  if (snap.phase === 'off') return <FriendsFrame><EmptyState icon="people-outline" title="Friends are not available yet" subtitle="Check back soon." /></FriendsFrame>;
  if (snap.phase === 'under_13') return <FriendsFrame><EmptyState icon="people-outline" title="Friends" subtitle={FRIENDS_UNDER_13} /></FriendsFrame>;
  if (snap.phase === 'age') return <AgeStep store={store} error={snap.ageError} />;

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
        <RoundIconButton name="share" label={FRIENDS_SHARE_LABEL} onPress={() => setLinkOpen(true)} testID="friends-share" />
      </View>
      {foundNode}
    </View>
  );

  const requests = d.requests_in.length ? (
    <SectionBlock title={FRIENDS_REQUESTS} testID="friends-requests">
      <Surface padding="none">
        {d.requests_in.map((p) => (
          <PersonRow
            key={p.username}
            person={p}
            trailing={
              <View style={styles.pair}>
                <Button label={FRIENDS_ACCEPT} size="sm" loading={isBusy(`accept:${p.username.toLowerCase()}`)} accessibilityLabel={`${FRIENDS_ACCEPT} ${friendHandle(p.username)}`} onPress={() => gate(() => store.accept(p))} />
                <RoundIconButton name="close" label={`${FRIENDS_DECLINE} ${friendHandle(p.username)}`} disabled={isBusy(`decline:${p.username.toLowerCase()}`)} onPress={() => void store.decline(p)} />
              </View>
            }
          />
        ))}
      </Surface>
    </SectionBlock>
  ) : null;

  const invites = d.league_invites.length ? (
    <SectionBlock title={FRIENDS_INVITES} testID="friends-invites">
      <Surface padding="none">
        {d.league_invites.map((i) => (
          <InviteRow key={`${i.username}:${i.league.code}`} invite={i} onView={onViewLeague} />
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
              <PersonRow key={p.username} person={p} onPress={() => { setPicked(p); setPickedOpen(true); }} label={`${friendHandle(p.username)}, ${friendSubLine(p)}`} />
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
    <SectionBlock title={FRIENDS_SUGGESTED} testID="friends-suggestions">
      <Surface padding="none">
        {snap.suggestions.map((p) => (
          <PersonRow key={p.username} person={p} trailing={<Button label={FRIENDS_ADD} size="sm" variant="secondary" loading={isBusy(`send:${p.username.toLowerCase()}`)} accessibilityLabel={`${FRIENDS_ADD} ${friendHandle(p.username)}`} onPress={() => gate(() => store.send(p))} />} />
        ))}
      </Surface>
    </SectionBlock>
  ) : null;

  return (
    <FriendsFrame>
      {snap.notice ? <AppText style={styles.muted} accessibilityRole="alert" testID="friends-notice">{snap.notice}</AppText> : null}
      {findBlock}
      {requests}
      {invites}
      {list}
      {sent}
      {suggestions}
      <LinkSheet open={linkOpen} onClose={() => setLinkOpen(false)} store={store} link={d.link} allow={d.allow_requests} busy={busy} />
      <FriendSheet person={picked} open={pickedOpen} onClose={() => setPickedOpen(false)} store={store} />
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
