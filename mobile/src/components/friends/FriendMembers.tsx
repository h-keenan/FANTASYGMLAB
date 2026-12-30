import React, { useState } from 'react';
import { View } from 'react-native';

import AppText from '../AppText';
import Button from '../Button';
import Chip from '../Chip';
import ConfirmInPlace from '../ConfirmInPlace';
import { useThemeMode } from '../../context/ThemeModeContext';
import { ListRow, Surface } from '../kit';
import { api } from '../../lib/api';
import {
  BLOCK_COPY,
  REMOVE_COPY,
  REPORT_COPY,
  UNBLOCK_COPY,
  REPORT_REASONS,
  computerTeamsLine,
  friendReasonMessage,
  memberSubtitle,
  openSpotsLine,
  type FriendEnvelope,
  type FriendLeague,
  type FriendReportBody,
} from '../../lib/friendLeagues';
import { MemberAvatar, failureText, useFriendStyles } from './FriendParts';
import Icon from '../Icon';

export type ReportTarget = { kind: FriendReportBody['target_kind']; seat?: number; label: string };

/**
 * The member list. Tap a person to open their options: report, block and (commissioner) remove. Block and remove confirm in place.
 * Web twin: web-next/src/components/friends/FriendMembers.tsx (one small menu per person there).
 */
export function MemberRows({ league, onLeague, onReport, onError }: { league: FriendLeague; onLeague: (league: FriendLeague) => void; onReport: (target: ReportTarget) => void; onError: (message: string) => void }) {
  const styles = useFriendStyles();
  const { colors } = useThemeMode();
  const [open, setOpen] = useState<number | null>(null);

  const run = async (call: () => Promise<FriendEnvelope>, fallback: string): Promise<boolean> => {
    try {
      const res = await call();
      if (res.ok && res.league) {
        onLeague(res.league);
        setOpen(null);
        return true;
      }
      onError(res.ok ? fallback : friendReasonMessage(res.reason, res.field));
    } catch (e) {
      onError(failureText(e));
    }
    return false;
  };

  return (
    <Surface open padding="none">
      {league.members.map((m) => (
        <View key={m.seat}>
          <ListRow
            avatar={<MemberAvatar member={m} />}
            title={m.is_you ? `${m.team_name} (you)` : m.team_name}
            subtitle={memberSubtitle(m)}
                        onPress={m.is_you ? undefined : () => setOpen(open === m.seat ? null : m.seat)}
            accessibilityLabel={m.is_you ? undefined : `${m.team_name}, ${memberSubtitle(m)}. Options`}
          />
          {open === m.seat ? (
            <View style={styles.wrap} accessibilityLabel={`Options for ${m.team_name}`}>
              <Button label={REPORT_COPY.label} variant="secondary" size="sm" onPress={() => onReport({ kind: 'member', seat: m.seat, label: m.team_name })} />
              {m.blocked ? (
                <Button label={UNBLOCK_COPY.label} variant="secondary" size="sm" onPress={() => void run(() => api.unblockFriendMember(league.code, m.seat), UNBLOCK_COPY.error)} />
              ) : (
                <ConfirmInPlace label={BLOCK_COPY.label} mode="ask" prompt={BLOCK_COPY.prompt} confirmLabel={BLOCK_COPY.confirm} errorText={BLOCK_COPY.error} size="sm" onConfirm={() => run(() => api.blockFriendMember(league.code, m.seat), BLOCK_COPY.error)} />
              )}
              {league.is_commissioner ? (
                <ConfirmInPlace label={REMOVE_COPY.label} mode="ask" prompt={REMOVE_COPY.prompt} confirmLabel={REMOVE_COPY.confirm} errorText={REMOVE_COPY.error} size="sm" onConfirm={() => run(() => api.removeFriendMember(league.code, m.seat), REMOVE_COPY.error)} />
              ) : null}
            </View>
          ) : null}
        </View>
      ))}
      {league.seats_open > 0 ? <ListRow avatar={<View style={styles.openSeat}><Icon name="plus" size="md" color={colors.textSecondary} /></View>} title={openSpotsLine(league.seats_open)} subtitle={computerTeamsLine()} /> : null}
    </Surface>
  );
}

/** Pick why, then it is sent. Not destructive, so no confirmation, just a plain thank you. */
/** The panel's state (picking, sending, sent) belongs to the member it was opened for: another member gets a fresh panel. */
export function ReportPanel(props: { code: string; target: ReportTarget; onClose: () => void }) {
  return <ReportPanelBody key={`${props.target.kind}-${props.target.seat ?? 'league'}`} {...props} />;
}

function ReportPanelBody({ code, target, onClose }: { code: string; target: ReportTarget; onClose: () => void }) {
  const styles = useFriendStyles();
  const [state, setState] = useState<'pick' | 'sending' | 'sent' | 'error'>('pick');
  const [message, setMessage] = useState('');

  const send = async (reason: FriendReportBody['reason']) => {
    setState('sending');
    try {
      const res = await api.reportFriendLeague(code, { target_kind: target.kind, reason, ...(target.seat !== undefined ? { seat: target.seat } : {}) });
      if (res.ok) setState('sent');
      else {
        setMessage(friendReasonMessage(res.reason));
        setState('error');
      }
    } catch (e) {
      setMessage(failureText(e));
      setState('error');
    }
  };

  return (
    <Surface open>
      <View style={styles.stack} testID="report-panel">
        <AppText style={styles.cardTitle} accessibilityRole="header">{`${REPORT_COPY.label}: ${target.label}`}</AppText>
        {state === 'sent' ? (
          <AppText style={styles.positive} accessibilityLiveRegion="polite">{REPORT_COPY.sent}</AppText>
        ) : (
          <>
            <AppText style={styles.body}>{REPORT_COPY.prompt}</AppText>
            <View style={styles.wrap}>
              {REPORT_REASONS.map((r) => (
                <Chip key={r.key} label={r.label} disabled={state === 'sending'} onPress={() => void send(r.key)} />
              ))}
            </View>
            {state === 'error' ? <AppText style={styles.body} accessibilityLiveRegion="polite">{message || REPORT_COPY.error}</AppText> : null}
          </>
        )}
        <Button label={state === 'sent' ? 'Done' : 'Cancel'} variant="ghost" onPress={onClose} />
      </View>
    </Surface>
  );
}
