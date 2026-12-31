import React, { useState } from 'react';
import { Pressable, View } from 'react-native';

import AppText from '../AppText';
import Button from '../Button';
import EmptyState from '../EmptyState';
import ErrorState from '../ErrorState';
import Input from '../Input';
import { SkeletonCard } from '../Skeleton';
import Tag from '../Tag';
import { SegmentedControl, Surface } from '../kit';
import { api } from '../../lib/api';
import { readFavoriteTeam } from '../../lib/favoriteTeam';
import {
  CREATE_BODY,
  CREATE_CTA,
  CREATE_NAME_HINT,
  CREATE_NAME_LABEL,
  CREATE_RULES_LABEL,
  CREATE_SIZE_LABEL,
  AGE_RECHECK_MESSAGE, CREATE_TITLE,
  FRIEND_DEFAULT_INVITES,
  FRIEND_INVITE_SIZES,
  FRIEND_NAME_MAX,
  RULES_CHOICES,
  friendReasonMessage,
  friendsForTeams,
  isUpsellReason,
  nameBlock,
  sizeNote,
  teamsForFriends,
  type FriendRules,
} from '../../lib/friendLeagues';
import { BirthdayCheck, FriendScroll, FriendUpsell, failureText, useFriendStyles } from './FriendParts';
import { useFriendOptions } from './useFriendOptions';
import { useRequireUsername } from '../../context/UsernameGateContext';

/** Step 4 of the approved flow: name the league, pick how many friends, pick the rules, create it. Web twin: web-next/src/components/friends/FriendLeagueCreate.tsx. */
export function FriendLeagueCreate({ onCreated }: { onCreated: (code: string) => void }) {
  const styles = useFriendStyles();
  const requireUsername = useRequireUsername();
  const state = useFriendOptions();
  const [name, setName] = useState('');
  const [firstName, setFirstName] = useState('');
  const [friends, setFriends] = useState(FRIEND_DEFAULT_INVITES);
  const [rules, setRules] = useState<FriendRules>('simple');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState<{ reason: string; upsell: { title: string; body: string } | null } | null>(null);
  const [needAge, setNeedAge] = useState(false);
  const [ageOk, setAgeOk] = useState(false);
  const [ageBlocked, setAgeBlocked] = useState(false);

  if (state.status === 'loading') return <FriendScroll><SkeletonCard /></FriendScroll>;
  if (state.status === 'error') return <FriendScroll><ErrorState compact message="Couldn't check friends leagues. Check your connection and try again." onRetry={state.reload} /></FriendScroll>;
  if (state.status === 'unavailable') {
    return (
      <FriendScroll>
        <EmptyState icon="people-outline" title="Friends leagues are not here yet" subtitle={friendReasonMessage('friend_leagues_unavailable')} />
      </FriendScroll>
    );
  }
  const { options } = state;
  const sizes = options.team_counts.map(friendsForTeams).filter((n) => FRIEND_INVITE_SIZES.includes(n));
  const blockedAge = options.age === 'under_13' || ageBlocked;
  const block = nameBlock(name);
  const upsell = refused ?? (options.can_create ? null : { reason: options.why_not || 'premium_required', upsell: options.upsell ?? null });

  // `passed` is the answer from the check that just closed: the state it set is not readable in this same call yet.
  const create = async (passed = ageOk) => {
    setBusy(true);
    setError(null);
    try {
      const fav = await readFavoriteTeam();
      const res = await api.createFriendLeague({
        name: name.trim(),
        teams: teamsForFriends(friends),
        rules,
        sport: 'football',
        ...(firstName.trim() ? { display_name: firstName.trim(), team_name: firstName.trim() } : {}),
        ...(fav ? { fav_team: fav } : {}),
      });
      if (res.ok && res.league) {
        onCreated(res.league.code);
        return;
      }
      if (res.reason === 'age_check_required') {
        // Asking again after the person already passed the check would show nothing at all: say what happened instead.
        if (passed) setError(AGE_RECHECK_MESSAGE);
        else setNeedAge(true);
      }
      else if (isUpsellReason(res.reason)) setRefused({ reason: res.reason, upsell: res.upsell ?? null });
      else setError(friendReasonMessage(res.reason, res.field));
    } catch (e) {
      setError(failureText(e));
    }
    setBusy(false);
  };

  const press = () => {
    if (options.age !== '13_plus' && !ageOk) setNeedAge(true);
    else void create();
  };

  if (needAge && !ageOk) {
    return (
      <FriendScroll>
        <AppText style={styles.pageTitle} accessibilityRole="header">{CREATE_TITLE}</AppText>
        <BirthdayCheck
          onPassed={() => {
            setAgeOk(true);
            setNeedAge(false);
            void create(true);
          }}
          onBlocked={() => {
            setAgeBlocked(true);
            setNeedAge(false);
          }}
        />
      </FriendScroll>
    );
  }

  return (
    <FriendScroll>
      <View style={styles.tight}>
        <AppText style={styles.pageTitle} accessibilityRole="header">{CREATE_TITLE}</AppText>
        <AppText style={styles.body}>{CREATE_BODY}</AppText>
      </View>
      {upsell ? <FriendUpsell reason={upsell.reason} upsell={upsell.upsell} /> : null}
      {blockedAge ? <AppText style={styles.body} accessibilityLiveRegion="polite">{friendReasonMessage('age_blocked')}</AppText> : null}
      <Surface open>
        <View style={styles.stack}>
          <View style={styles.tight}>
            <AppText style={styles.label}>{CREATE_NAME_LABEL}</AppText>
            <Input value={name} maxLength={FRIEND_NAME_MAX} placeholder="Sunday Regulars" accessibilityLabel={CREATE_NAME_LABEL} autoCorrect={false} onChangeText={setName} />
            <AppText style={styles.body}>{CREATE_NAME_HINT}</AppText>
          </View>
          <View style={styles.tight}>
            <AppText style={styles.label}>Your first name</AppText>
            <Input value={firstName} maxLength={20} placeholder="Alex" accessibilityLabel="Your first name" autoCorrect={false} onChangeText={setFirstName} />
            <AppText style={styles.body}>Optional. Friends see it on your invite.</AppText>
          </View>
        </View>
      </Surface>
      <Surface open>
        <View style={styles.stack}>
          <AppText style={styles.cardTitle}>{CREATE_SIZE_LABEL}</AppText>
          <SegmentedControl options={sizes.map((n) => ({ key: String(n), label: String(n) }))} active={String(friends)} onChange={(key) => setFriends(Number(key))} />
          <AppText style={styles.body}>{sizeNote(friends)}</AppText>
        </View>
      </Surface>
      <Surface open>
        <View style={styles.stack} accessibilityRole="radiogroup" accessibilityLabel={CREATE_RULES_LABEL}>
          <AppText style={styles.cardTitle}>{CREATE_RULES_LABEL}</AppText>
          {RULES_CHOICES.map((choice) => (
            <Pressable
              key={choice.key}
              accessibilityRole="radio"
              accessibilityState={{ checked: rules === choice.key, disabled: !choice.live }}
              accessibilityLabel={`${choice.title}. ${choice.body}`}
              disabled={!choice.live}
              onPress={() => setRules(choice.key)}
              style={[styles.choice, rules === choice.key && styles.choiceOn, !choice.live && { opacity: 0.7 }]}
            >
              <View style={[styles.radio, rules === choice.key && styles.radioOn]} />
              <View style={[styles.tight, styles.flex]}>
                <View style={styles.rowBetween}>
                  <AppText style={styles.cardTitle}>{choice.title}</AppText>
                  {choice.badge ? <Tag label={choice.badge} tone="positive" /> : null}
                </View>
                <AppText style={styles.body}>{choice.body}</AppText>
              </View>
            </Pressable>
          ))}
        </View>
      </Surface>
      {error ? <ErrorState compact message={error} /> : null}
      <Button label={CREATE_CTA} loading={busy} disabled={Boolean(block) || blockedAge || Boolean(upsell)} disabledReason={blockedAge ? friendReasonMessage('age_blocked') : (block ?? undefined)} onPress={() => void requireUsername(() => press(), 'Save and create')} />
    </FriendScroll>
  );
}
