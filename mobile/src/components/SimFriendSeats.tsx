import React, { useState } from 'react';
import { View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import EmptyState from './EmptyState';
import ListRow from './ListRow';
import { useFriendStyles } from './SimFriendSettings';
import { SimTeamLogo } from './SimTeamIdentity';
import Surface from './GlassCard';
import Tag from './Tag';
import { createSingleFlight } from '../lib/latestRequest';
import {
  SEATS_NONE_BODY,
  SEATS_NONE_TITLE,
  SEATS_NOTE,
  SEATS_PICK_FIRST,
  SEATS_REMOVED_BODY,
  SEATS_REMOVED_TITLE,
  SEATS_TAKE_LABEL,
  SEATS_TITLE,
  seatStart,
  type LobbyOpenSeat,
  type VisitorSeatStage,
} from '../lib/simFriendRules';
import { listRowDivider } from '../lib/uiPrimitives';

/**
 * A started friend league, read by somebody with its code who is not in it, app side: the teams the commissioner opened (pick one and
 * take it as it stands), or a plain line when none is open or they were removed. Web twin: web-next/src/components/SimFriendSeats.tsx.
 */
export function FriendOpenSeats({ stage, seats, busy, onTake }: { stage: VisitorSeatStage; seats: LobbyOpenSeat[]; busy: boolean; onTake: (teamId: string) => Promise<unknown> | void }) {
  const styles = useFriendStyles();
  const [flight] = useState(() => createSingleFlight());
  const [choice, setChoice] = useState<string | null>(null);
  if (stage === 'removed') return <EmptyState icon="people-outline" title={SEATS_REMOVED_TITLE} subtitle={SEATS_REMOVED_BODY} />;
  if (stage === 'closed') return <EmptyState icon="people-outline" title={SEATS_NONE_TITLE} subtitle={SEATS_NONE_BODY} />;
  const picked = seats.some((s) => s.team_id === choice) ? choice : seatStart(seats);
  return (
    <Surface>
      <View style={styles.stack} testID="friend-open-seats">
        <AppText style={styles.cardTitle} accessibilityRole="header">{SEATS_TITLE}</AppText>
        <AppText style={styles.body}>{SEATS_NOTE}</AppText>
        <Surface padding="none">
          {seats.map((s, i) => (
            <ListRow
              key={s.team_id}
              avatar={<SimTeamLogo name={s.team_name} size="row" />}
              title={s.team_name}
              trailing={picked === s.team_id ? <Tag label="Picked" tone="accent" /> : undefined}
              chevron={false}
              onPress={() => setChoice(s.team_id)}
              accessibilityLabel={`${s.team_name}${picked === s.team_id ? ', picked' : ''}`}
              divider={listRowDivider(i, seats.length)}
            />
          ))}
        </Surface>
        <Button label={SEATS_TAKE_LABEL} loading={busy} disabled={!picked} disabledReason={SEATS_PICK_FIRST} onPress={() => picked && void flight.run(async () => { await onTake(picked); })} />
      </View>
    </Surface>
  );
}
