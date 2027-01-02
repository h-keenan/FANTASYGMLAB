import React, { forwardRef, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import AppText from './AppText';

import type { DraftPickAsset, RankedPlayer } from '../lib/api';
import { colors, radii, spacing, FS } from '../theme';
import PlayerAvatar from './PlayerAvatar';
import PlayerName from './PlayerName';
import ShareCardChrome, { CARD_WIDTH } from './ShareCardChrome';
import TeamAvatar from './TeamAvatar';
import { TRADE_OFFER_COPY, buildPartnerPitch } from '../lib/tradePitch';
import { pickPitchAsset, playerPitchAsset } from '../lib/tradeShareAssets';
import Icon from './Icon';

const CARD_HEIGHT = 660;
// Safety net only — NOT the fix. If some avatar never fires onLoad/onError
// (e.g. a hung request), don't leave the share button stuck forever. The
// real fix is waiting for PlayerAvatar's onLoadSettle below.
const AVATAR_READY_TIMEOUT_MS = 4000;
const MAX_ROWS = 4;

type Side = 'send' | 'get';

function AssetRow({ player, trackKey, onAvatarSettle }: { player: RankedPlayer; trackKey: string; onAvatarSettle: (key: string) => void }) {
  const meta = [player.position, player.team || 'FA', player.age ? `age ${player.age}` : null].filter(Boolean).join(', ');
  return (
    <View style={styles.assetRow}>
      <PlayerAvatar
        playerId={player.player_id}
        name={player.name}
        position={player.position}
        team={player.team}
        size={34}
        tier={player.tier}
        monogramOnly
        onLoadSettle={() => onAvatarSettle(trackKey)}
      />
      <View style={styles.assetTextGroup}>
        <PlayerName name={player.name ?? 'Unknown'} style={styles.assetName} />
        <AppText style={styles.assetMeta} numberOfLines={1}>
          {meta}
        </AppText>
      </View>
    </View>
  );
}

/** One side of the offer: its label, then its rows. "You get" is green, "You send" is plain and muted. */
function ExchangePanel({
  label,
  side,
  players,
  picks = [],
  keyPrefix,
  onAvatarSettle,
}: {
  label: string;
  side: Side;
  players: RankedPlayer[];
  picks?: DraftPickAsset[];
  keyPrefix: string;
  onAvatarSettle: (key: string) => void;
}) {
  const shown = players.slice(0, MAX_ROWS);
  const shownPicks = picks.slice(0, Math.max(0, MAX_ROWS - shown.length));
  const hidden = players.length + picks.length - shown.length - shownPicks.length;
  const get = side === 'get';
  return (
    <View style={[styles.panel, get ? styles.panelGet : styles.panelSend]}>
      <View style={styles.panelHead}>
        <AppText style={[styles.panelLabel, { color: get ? colors.successText : colors.textSecondary }]}>{label}</AppText>
      </View>
      {shown.map((player, i) => (
        <AssetRow key={`${player.player_id}-${i}`} player={player} trackKey={`${keyPrefix}-${player.player_id ?? i}`} onAvatarSettle={onAvatarSettle} />
      ))}
      {shownPicks.map((pick) => (
        <View key={pick.pick_id} style={styles.assetRow}>
          <View style={styles.pickBadge}>
            <AppText style={styles.pickBadgeText}>{pick.round ? `R${pick.round}` : 'Pick'}</AppText>
          </View>
          <View style={styles.assetTextGroup}>
            <AppText style={styles.assetName} numberOfLines={2}>
              {[pick.season, pick.round ? `Round ${pick.round}` : ''].filter(Boolean).join(' ') || pick.label || 'Draft pick'}
            </AppText>
            <AppText style={styles.assetMeta}>Draft pick</AppText>
          </View>
        </View>
      ))}
      {hidden > 0 ? <AppText style={styles.more}>{`+${hidden} more`}</AppText> : null}
    </View>
  );
}

/**
 * The literal graphic that gets captured + shared, laid out like web-next's
 * trade share card (lib/shareCard/tradeCard): an OFFER to the manager who
 * receives it (lib/tradePitch.ts). It leads with the best thing they get, then
 * "You get" (what the sender gives) and "You send" from their side with up to
 * four rows each, then the supported reasons it helps them. No values,
 * verdict, edge or confidence: those are the sender's own notes. Rendered at a
 * fixed 360x660 logical size so react-native-view-shot's capture is consistent
 * across devices.
 *
 * `onReadyChange` reports whether every rendered player headshot has
 * settled (loaded, failed, or had no id to load) — see PlayerAvatar's
 * onLoadSettle doc comment for why a capturer needs this. It fires
 * synchronously false→true→false as props change, so a caller (the share
 * modal) should treat the latest value as the source of truth, not a
 * one-shot event.
 *
 * `myTeamName` falls back to "You".
 */
const TradeShareCard = forwardRef<View, {
  leagueName: string;
  sendPlayers: RankedPlayer[];
  receivePlayers: RankedPlayer[];
  partnerTeamName?: string;
  partnerTeamAvatarUrl?: string | null;
  myTeamName?: string;
  /** Each team's roster id in the league (its fixed seat): the avatar takes its colour from it, the same as on every other page. */
  myRosterId?: string | null;
  partnerRosterId?: string | null;
  /** Draft picks on each side. Listed after the players. */
  sendPicks?: DraftPickAsset[];
  receivePicks?: DraftPickAsset[];
  /** The server's reason the deal fits the other team (partner_fit_reason). */
  partnerReason?: string | null;
  onReadyChange?: (ready: boolean) => void;
}>(({ leagueName, sendPlayers, receivePlayers, partnerTeamName, partnerTeamAvatarUrl, myTeamName, myRosterId, partnerRosterId, sendPicks = [], receivePicks = [], partnerReason, onReadyChange }, ref) => {
  const me = myTeamName?.trim() || 'You';
  const partner = partnerTeamName?.trim() || 'Partner';
  const pitch = buildPartnerPitch(
    [...sendPlayers.map(playerPitchAsset), ...sendPicks.map(pickPitchAsset)],
    [...receivePlayers.map(playerPitchAsset), ...receivePicks.map(pickPitchAsset)],
    partnerReason,
  );
  const sendShown = sendPlayers.slice(0, MAX_ROWS);
  const receiveShown = receivePlayers.slice(0, MAX_ROWS);
  const trackedKeys = useMemo(
    () => [
      ...sendShown.map((p, i) => `send-${p.player_id ?? i}`),
      ...receiveShown.map((p, i) => `receive-${p.player_id ?? i}`),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sendShown.map((p) => p.player_id).join(','), receiveShown.map((p) => p.player_id).join(',')],
  );
  const trackedSignature = trackedKeys.join('|');

  const [settledKeys, setSettledKeys] = useState<Set<string>>(new Set());
  const handleAvatarSettle = React.useCallback((key: string) => {
    setSettledKeys((prev) => (prev.has(key) ? prev : new Set(prev).add(key)));
  }, []);
  const allSettled = trackedKeys.every((k) => settledKeys.has(k));

  // Re-arm the timeout safety net whenever the actual trade content changes.
  const [forceReady, setForceReady] = useState(false);
  useEffect(() => {
    setForceReady(false);
    const timer = setTimeout(() => setForceReady(true), AVATAR_READY_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [trackedSignature]);

  const ready = allSettled || forceReady;
  useEffect(() => {
    onReadyChange?.(ready);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  return (
    <ShareCardChrome
      ref={ref}
      kind={TRADE_OFFER_COPY.kind}
      height={CARD_HEIGHT}
      headerRight={
        leagueName ? (
          <AppText style={styles.leagueName} numberOfLines={1}>
            {leagueName}
          </AppText>
        ) : null
      }
    >
      <AppText style={styles.title}>{pitch.headline}</AppText>

      <View style={styles.matchup}>
        <TeamAvatar avatarId={null} name={me} seat={myRosterId} size={22} />
        <AppText style={styles.matchupName}>{me}</AppText>
        <Icon name="swap" size="sm" color={colors.textSecondary} />
        <TeamAvatar avatarId={partnerTeamAvatarUrl} name={partner} seat={partnerRosterId} size={22} />
        <AppText style={styles.matchupName}>{partner}</AppText>
      </View>

      {/* Read by the other manager: what the sender gives is what THEY get. */}
      <View style={styles.panels}>
        <ExchangePanel label={TRADE_OFFER_COPY.get} side="get" players={sendPlayers} picks={sendPicks} keyPrefix="send" onAvatarSettle={handleAvatarSettle} />
        <ExchangePanel label={TRADE_OFFER_COPY.send} side="send" players={receivePlayers} picks={receivePicks} keyPrefix="receive" onAvatarSettle={handleAvatarSettle} />
      </View>

      {pitch.lines.length ? (
        <View style={styles.detail}>
          <AppText style={styles.detailLabel}>{TRADE_OFFER_COPY.why}</AppText>
          {pitch.lines.map((line) => (
            <AppText key={line} style={styles.pitchLine}>{line}</AppText>
          ))}
        </View>
      ) : null}
    </ShareCardChrome>
  );
});
TradeShareCard.displayName = 'TradeShareCard';

export default TradeShareCard;
export { CARD_WIDTH, CARD_HEIGHT };

const styles = StyleSheet.create({
  leagueName: { fontSize: FS.caption, fontWeight: '600', color: colors.textSecondary, maxWidth: 120 },
  title: { fontSize: FS.display, fontWeight: '900', lineHeight: 40, color: colors.textPrimary },
  matchup: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  matchupName: { fontSize: FS.label, fontWeight: '700', color: colors.textSecondary },
  panels: { gap: spacing.sm, marginTop: spacing.md },
  panel: { gap: 6, borderRadius: radii.md, borderWidth: 1, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  panelGet: { backgroundColor: 'rgba(37,204,97,0.10)', borderColor: 'rgba(37,204,97,0.28)' },
  panelSend: { backgroundColor: 'rgba(255,255,255,0.05)', borderColor: 'rgba(255,255,255,0.10)' },
  panelHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  panelLabel: { fontSize: FS.bodyLg, fontWeight: '800' },
  assetRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 36 },
  assetTextGroup: { flex: 1 },
  assetName: { fontSize: FS.bodySm, fontWeight: '800', color: colors.textPrimary },
  assetMeta: { fontSize: FS.caption, fontWeight: '500', color: colors.textSecondary },
  pickBadge: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: `${colors.accent}22`, borderWidth: 1, borderColor: `${colors.accent}80` },
  pickBadgeText: { fontSize: FS.caption, fontWeight: '800', color: colors.accent },
  more: { fontSize: FS.caption, fontWeight: '700', color: colors.textSecondary },
  detail: { gap: 6, marginTop: spacing.md, alignItems: 'flex-start' },
  detailLabel: { fontSize: FS.label, fontWeight: '700', color: colors.accent },
  pitchLine: { fontSize: FS.bodySm, fontWeight: '600', color: colors.textSecondary },
});
