import React, { useCallback, useState } from 'react';
import { View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import SectionHeading from './SectionHeading';
import Surface from './GlassCard';
import Tag from './Tag';
import { useLeagueLoad } from './SimLeagueHooks';
import { LeaguePlayerRow, useLeagueStyles } from './SimLeagueViews';
import { api } from '../lib/api';
import { LEAGUE_LOAD_ERROR } from '../lib/simLeagues';
import {
  WAIVER_LOG_EMPTY,
  WAIVER_LOG_TITLE,
  WAIVER_NIGHT_TITLE,
  logBid,
  logDetail,
  logShown,
  nightDetail,
  nightTag,
} from '../lib/simFriendWaivers';

/**
 * The league's waiver adds, newest first, with the winning bid on each in a bidding league, and above them what happened to YOUR claims in
 * the last game. A claim that lost is never shown to anyone else. Only drawn in a league that plays a waiver rule other than the default.
 * Web twin: web-next/src/components/SimLeagueWaiverLog.tsx.
 */
export function SimLeagueWaiverLog({ id, version }: { id: string; version?: number }) {
  const styles = useLeagueStyles();
  const [all, setAll] = useState(false);
  const load = useCallback(() => api.getLeagueTransactions(id).then((res) => ({ ...res, version })), [id, version]);
  const log = useLeagueLoad(load, () => null, LEAGUE_LOAD_ERROR, `${id}:${version ?? 0}`);
  const data = log.data?.ok ? log.data : null;
  if (!data) return null;
  const { shown, hidden } = logShown(data.items, all);
  return (
    <View style={styles.stack} testID="league-waiver-log">
      {data.last_night.claims.length > 0 ? (
        <>
          <SectionHeading title={WAIVER_NIGHT_TITLE} />
          <Surface padding="none">
            {data.last_night.claims.map((c, i) => (
              <LeaguePlayerRow key={`${c.add.id}:${i}`} player={c.add} subtitle={nightDetail(c) || c.add.team} action={<Tag label={nightTag(c)} tone={c.ok ? 'positive' : 'neutral'} />} />
            ))}
          </Surface>
        </>
      ) : null}
      <SectionHeading title={WAIVER_LOG_TITLE} />
      {data.items.length === 0 ? (
        <AppText style={styles.body}>{WAIVER_LOG_EMPTY}</AppText>
      ) : (
        <Surface padding="none">
          {shown.map((item, i) => (
            <LeaguePlayerRow key={`${item.team_id}:${item.add.id}:${i}`} player={item.add} subtitle={logDetail(item)} action={logBid(item) ? <Tag label={logBid(item)} tone="neutral" /> : undefined} />
          ))}
        </Surface>
      )}
      {hidden > 0 || all ? <Button label={all ? 'Show fewer' : `Show all ${data.items.length}`} variant="ghost" onPress={() => setAll((v) => !v)} /> : null}
    </View>
  );
}
