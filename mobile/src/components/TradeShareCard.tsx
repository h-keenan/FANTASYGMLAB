import React, { forwardRef, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import AppText from './AppText';

import type { DraftPickAsset, RankedPlayer, TradeVerdict } from '../lib/api';
import { colors, radii, spacing, FS } from '../theme';
import { confidenceLevelFor } from './ConfidenceMeter';
import PlayerAvatar from './PlayerAvatar';
import PlayerName from './PlayerName';
import ShareCardChrome, { CARD_WIDTH, ShareConfidenceBars } from './ShareCardChrome';
import TeamAvatar from './TeamAvatar';
import { buildPartnerPitch, type PitchAsset } from '../lib/tradePitch';
import { cautionShareLine } from '../lib/tradeCautions';
import { LOW_CONFIDENCE_NOTE, TRADE_SHARE_COPY, plainTradeWhy, tradeValueLine, tradeVerdictTitle } from '../lib/tradeShareCopy';
import Icon from './Icon';

const CARD_HEIGHT = 660;
// Safety net only — NOT the fix. If some avatar never fires onLoad/onError
// (e.g. a hung request), don't leave the share button stuck forever. The
// real fix is waiting for PlayerAvatar's onLoadSettle below.
const AVATAR_READY_TIMEOUT_MS = 4000;
const MAX_ROWS = 4;
const WARNING = '#F59E0B';

type Side = 'send' | 'get';

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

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
      {player.score != null ? <AppText style={styles.assetValue}>{fmt(player.score)}</AppText> : null}
    </View>
  );
}

const playerPitchAsset = (p: RankedPlayer): PitchAsset => ({ kind: 'player', name: p.name, position: p.position, score: p.score });
const pickPitchAsset = (p: DraftPickAsset): PitchAsset => ({ kind: 'pick', score: p.score, season: p.season, round: p.round });
const sumScores = (players: RankedPlayer[], picks: DraftPickAsset[]) =>
  [...players.map((p) => p.score), ...picks.map((p) => p.score)].reduce<number>((s, v) => s + (Number(v) || 0), 0);

/** One side of the exchange: label and total, then its rows. "I get" is green, "I send" is plain and muted. */
function ExchangePanel({
  label,
  side,
  total,
  players,
  picks = [],
  keyPrefix,
  onAvatarSettle,
}: {
  label: string;
  side: Side;
  total?: number;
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
        {total != null ? <AppText style={[styles.panelTotal, { color: get ? colors.successText : colors.textSecondary }]}>{fmt(total)}</AppText> : null}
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
          {pick.score != null ? <AppText style={styles.assetValue}>{fmt(pick.score)}</AppText> : null}
        </View>
      ))}
      {hidden > 0 ? <AppText style={styles.more}>{`+${hidden} more`}</AppText> : null}
    </View>
  );
}

/**
 * The literal graphic that gets captured + shared, laid out like web-next's
 * trade share card (lib/shareCard/tradeCard): the verdict in words and the
 * value line, then "I get" (green) and "I send" (neutral, never red) with up to
 * four rows a side, then confidence, caution and the plain why, and the
 * shared ShareCardChrome footer. Built from the same TradeVerdict data the
 * on-screen card shows. Rendered at a fixed 360x660 logical size so
 * react-native-view-shot's capture is consistent across devices.
 *
 * `onReadyChange` reports whether every rendered player headshot has
 * settled (loaded, failed, or had no id to load) — see PlayerAvatar's
 * onLoadSettle doc comment for why a capturer needs this. It fires
 * synchronously false→true→false as props change, so a caller (the share
 * modal) should treat the latest value as the source of truth, not a
 * one-shot event.
 *
 * `sendTotal`/`receiveTotal` are the engine's own per-side value totals
 * (Trade Hub's send_score/receive_score); omitted when the caller doesn't
 * have them, so the card never sums a partial (pick-less) player list.
 * `myTeamName` falls back to "You".
 */
const TradeShareCard = forwardRef<View, {
  leagueName: string;
  verdict: TradeVerdict;
  sendPlayers: RankedPlayer[];
  receivePlayers: RankedPlayer[];
  partnerTeamName?: string;
  partnerTeamAvatarUrl?: string | null;
  myTeamName?: string;
  sendTotal?: number;
  receiveTotal?: number;
  /** Draft picks on each side (Trade Analyzer). Listed after the players. */
  sendPicks?: DraftPickAsset[];
  receivePicks?: DraftPickAsset[];
  /** Trade Analyzer card: a pitch to the partner instead of verdict/edge/why. */
  pitchMode?: boolean;
  onReadyChange?: (ready: boolean) => void;
}>(({ leagueName, verdict, sendPlayers, receivePlayers, partnerTeamName, partnerTeamAvatarUrl, myTeamName, sendTotal, receiveTotal, sendPicks = [], receivePicks = [], pitchMode, onReadyChange }, ref) => {
  const me = myTeamName?.trim() || 'You';
  const partner = partnerTeamName?.trim() || 'Partner';
  const gain = verdict.value_delta;
  const band = verdict.band?.trim() || '';
  const pitch = pitchMode
    ? buildPartnerPitch(
        [...sendPlayers.map(playerPitchAsset), ...sendPicks.map(pickPitchAsset)],
        [...receivePlayers.map(playerPitchAsset), ...receivePicks.map(pickPitchAsset)],
        partnerTeamName,
      )
    : null;
  // Analyzer totals come from the assets themselves (players + picks).
  const sendSum = sendTotal ?? (pitchMode ? sumScores(sendPlayers, sendPicks) : undefined);
  const receiveSum = receiveTotal ?? (pitchMode ? sumScores(receivePlayers, receivePicks) : undefined);
  const valueColor = gain > 0 ? colors.successText : colors.textSecondary;
  const lowConfidence = (verdict.confidence || '').trim().toLowerCase().startsWith('low');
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

  const confidenceLabel = (verdict.confidence || '').trim();
  // Engine reasons rewritten to plain English, whole sentences only (never an ellipsis).
  const why = plainTradeWhy(verdict.rationale, partner);
  // A softened label never travels without its reason; numbers are untouched.
  const cautionLine = cautionShareLine(verdict);
  return (
    <ShareCardChrome
      ref={ref}
      kind="Trade idea"
      height={CARD_HEIGHT}
      headerRight={
        leagueName ? (
          <AppText style={styles.leagueName} numberOfLines={1}>
            {leagueName}
          </AppText>
        ) : null
      }
    >
      {pitch ? (
        <AppText style={styles.title}>{pitch.headline}</AppText>
      ) : (
        <View>
          <AppText style={styles.title}>{tradeVerdictTitle(band, gain)}</AppText>
          <AppText style={[styles.valueLine, { color: valueColor }]}>{tradeValueLine(gain)}</AppText>
        </View>
      )}

      <View style={styles.matchup}>
        <TeamAvatar avatarId={null} name={me} size={22} />
        <AppText style={styles.matchupName}>{me}</AppText>
        <Icon name="swap" size="sm" color={colors.textSecondary} />
        <TeamAvatar avatarId={partnerTeamAvatarUrl} name={partner} size={22} />
        <AppText style={styles.matchupName}>{partner}</AppText>
      </View>

      <View style={styles.panels}>
        <ExchangePanel
          label={pitchMode ? TRADE_SHARE_COPY.pitchGet : TRADE_SHARE_COPY.get}
          side="get"
          total={receiveSum}
          players={receivePlayers}
          picks={receivePicks}
          keyPrefix="receive"
          onAvatarSettle={handleAvatarSettle}
        />
        <ExchangePanel
          label={pitchMode ? TRADE_SHARE_COPY.pitchSend : TRADE_SHARE_COPY.send}
          side="send"
          total={sendSum}
          players={sendPlayers}
          picks={sendPicks}
          keyPrefix="send"
          onAvatarSettle={handleAvatarSettle}
        />
      </View>

      {pitch ? (
        pitch.lines.length ? (
          <View style={styles.detail}>
            <AppText style={styles.detailLabel}>Why it works for you</AppText>
            {pitch.lines.map((line) => (
              <AppText key={line} style={styles.pitchLine}>{`\u2022 ${line}`}</AppText>
            ))}
          </View>
        ) : null
      ) : (
        <View style={styles.detail}>
          {confidenceLabel ? (
            <ShareConfidenceBars
              level={confidenceLevelFor(confidenceLabel)}
              label={`${confidenceLabel.replace(/ confidence$/i, '')} confidence`}
            />
          ) : null}
          {cautionLine ? <AppText style={styles.lowNote}>{cautionLine}</AppText> : null}
          {why ? <AppText style={styles.whyText}>{why}</AppText> : null}
          {lowConfidence ? <AppText style={styles.lowNote}>{LOW_CONFIDENCE_NOTE}</AppText> : null}
        </View>
      )}
    </ShareCardChrome>
  );
});
TradeShareCard.displayName = 'TradeShareCard';

export default TradeShareCard;
export { CARD_WIDTH, CARD_HEIGHT };

const styles = StyleSheet.create({
  leagueName: { fontSize: FS.caption, fontWeight: '600', color: colors.textSecondary, maxWidth: 120 },
  title: { fontSize: FS.display, fontWeight: '900', lineHeight: 40, color: colors.textPrimary },
  valueLine: { fontSize: FS.bodyLg, fontWeight: '800', marginTop: 2 },
  matchup: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  matchupName: { fontSize: FS.label, fontWeight: '700', color: colors.textSecondary },
  panels: { gap: spacing.sm, marginTop: spacing.md },
  panel: { gap: 6, borderRadius: radii.md, borderWidth: 1, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  panelGet: { backgroundColor: 'rgba(37,204,97,0.10)', borderColor: 'rgba(37,204,97,0.28)' },
  panelSend: { backgroundColor: 'rgba(255,255,255,0.05)', borderColor: 'rgba(255,255,255,0.10)' },
  panelHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  panelLabel: { fontSize: FS.bodyLg, fontWeight: '800' },
  panelTotal: { fontSize: FS.bodyLg, fontWeight: '800' },
  assetRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 36 },
  assetTextGroup: { flex: 1 },
  assetName: { fontSize: FS.bodySm, fontWeight: '800', color: colors.textPrimary },
  assetMeta: { fontSize: FS.caption, fontWeight: '500', color: colors.textSecondary },
  assetValue: { fontSize: FS.body, fontWeight: '800', color: colors.textPrimary },
  pickBadge: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: `${colors.accent}22`, borderWidth: 1, borderColor: `${colors.accent}80` },
  pickBadgeText: { fontSize: FS.caption, fontWeight: '800', color: colors.accent },
  more: { fontSize: FS.caption, fontWeight: '700', color: colors.textSecondary },
  detail: { gap: 6, marginTop: spacing.md, alignItems: 'flex-start' },
  detailLabel: { fontSize: FS.label, fontWeight: '700', color: colors.accent },
  pitchLine: { fontSize: FS.bodySm, fontWeight: '600', color: colors.textSecondary },
  lowNote: { fontSize: FS.caption, fontWeight: '600', color: WARNING },
  whyText: { fontSize: FS.bodySm, fontWeight: '500', color: colors.textPrimary, lineHeight: 18 },
});
