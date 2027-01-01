import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import AnimatedCard from './AnimatedCard';
import AppText from './AppText';
import Button from './Button';
import DraftPickAssetRow from './DraftPickAssetRow';
import ErrorState from './ErrorState';
import PlayerIdentityRow from './PlayerIdentityRow';
import SectionHeading from './SectionHeading';
import { useThemeMode } from '../context/ThemeModeContext';
import {
  api,
  type LiveDraftPickOption,
  type LiveDraftPickRow,
  type LiveDraftTradeAsset,
  type ValuationLens,
} from '../lib/api';
import { useLatestGate } from '../lib/useLatestGate';
import { splitStalePicks, stalePicksNotice } from '../lib/liveDraftStalePicks';
import { toUserErrorMessage } from '../lib/errorMessages';
import {
  fairnessBandTone,
  formatTradeGain,
  liveDraftDraftedPlayerOptions,
  toggleKey,
} from '../lib/liveDraft';
import { spacing, type ThemeColors, FS, radii } from '../theme';
import { SkeletonText } from './Skeleton';
import { Collapse } from './Presence';

/**
 * Hypothetical mid-draft Trade Evaluator (port of web-next's
 * LiveDraftTradeEvaluator): pick a send/receive package of not-yet-made
 * picks and already-drafted players, get the server's Favorable / Fair /
 * Slight Overpay / Major Overpay verdict. Nothing is sent to Sleeper.
 */

function CheckList({
  label,
  options,
  selected,
  onToggle,
  emptyLabel,
  colors,
  styles,
}: {
  label: string;
  options: { key: string; label: string }[];
  selected: Set<string>;
  onToggle: (key: string) => void;
  emptyLabel: string;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <View style={styles.checkGroup}>
      <AppText style={styles.checkLabel}>{label}</AppText>
      {options.length === 0 ? (
        <AppText style={styles.muted}>{emptyLabel}</AppText>
      ) : (
        <View style={styles.checkBox}>
          {options.map((option, index) => {
            const checked = selected.has(option.key);
            return (
              <Pressable
                key={option.key}
                accessibilityRole="checkbox"
                accessibilityState={{ checked }}
                onPress={() => onToggle(option.key)}
                style={[styles.checkRow, checked && styles.checkRowOn, index < options.length - 1 && styles.checkDivider]}
              >
                <Ionicons
                  name={checked ? 'checkbox' : 'square-outline'}
                  size={20}
                  color={checked ? colors.accent : colors.textTertiary}
                />
                <AppText style={[styles.checkText, checked && { color: colors.accentOnTint }]} numberOfLines={2}>
                  {option.label}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

function AssetList({ assets, styles }: { assets: LiveDraftTradeAsset[]; styles: ReturnType<typeof createStyles> }) {
  return (
    <View>
      {assets.map((asset, index) => {
        const last = index === assets.length - 1;
        const value = asset.score != null ? String(Math.round(asset.score)) : null;
        return asset.asset_type === 'pick' ? (
          <DraftPickAssetRow
            key={`pick-${index}-${asset.label}`}
            round={asset.round ? Number(asset.round) : null}
            label={asset.label ?? asset.name}
            contextLine={asset.owner_team_name}
            trailingValue={value}
            showDivider={!last}
          />
        ) : (
          <PlayerIdentityRow
            key={`player-${asset.player_id ?? index}`}
            playerId={asset.player_id}
            name={asset.name}
            position={asset.position}
            team={asset.team}
            tier={asset.tier}
            injuryLabel={asset.injury_status}
            trailingValue={value}
            showDivider={!last}
          />
        );
      })}
      {assets.length === 0 ? <AppText style={styles.muted}>Nothing</AppText> : null}
    </View>
  );
}

interface EvaluatorResult {
  send: LiveDraftTradeAsset[];
  receive: LiveDraftTradeAsset[];
  delta: number;
  verdict: string;
  /** Each side's total value; null on an older server (no total is drawn). */
  sendTotal: number | null;
  receiveTotal: number | null;
}

export default function LiveDraftTradeEvaluator({
  leagueId,
  draftId,
  draftedRows,
  lens,
}: {
  leagueId: string;
  draftId: string;
  draftedRows: LiveDraftPickRow[];
  lens: ValuationLens;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  const [pickOptions, setPickOptions] = useState<LiveDraftPickOption[]>([]);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [sendPicks, setSendPicks] = useState<Set<string>>(new Set());
  const [receivePicks, setReceivePicks] = useState<Set<string>>(new Set());
  const [sendPlayers, setSendPlayers] = useState<Set<string>>(new Set());
  const [receivePlayers, setReceivePlayers] = useState<Set<string>>(new Set());

  const [evaluating, setEvaluating] = useState(false);
  const [result, setResult] = useState<EvaluatorResult | null>(null);
  const [evalError, setEvalError] = useState<string | null>(null);
  // Picks that came off the trade because they were made while the panel was open.
  const [droppedNotice, setDroppedNotice] = useState<string | null>(null);
  const haveOptionsFor = useRef<string | null>(null);
  const picksRef = useRef({ send: sendPicks, receive: receivePicks, labels: {} as Record<string, string> });

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    api
      .getLiveDraftTradeEvaluatorOptions(leagueId, draftId)
      .then((response) => {
        if (cancelled) return;
        // A pick made since the list was read cannot be traded: take it off both sides and say which.
        const openKeys = new Set(response.pick_options.map((option) => option.pick_key));
        const { send, receive, labels } = picksRef.current;
        const gone = [...splitStalePicks(send, openKeys).removed, ...splitStalePicks(receive, openKeys).removed];
        if (gone.length > 0) {
          setSendPicks((prev) => splitStalePicks(prev, openKeys).kept);
          setReceivePicks((prev) => splitStalePicks(prev, openKeys).kept);
          setResult(null);
          setEvalError(null);
          setDroppedNotice(stalePicksNotice(gone.map((key) => labels[key] ?? key)));
        }
        setPickOptions(response.pick_options);
        haveOptionsFor.current = draftId;
        setOptionsError(null);
        setLoadedFor(draftId);
      })
      .catch((err) => {
        if (cancelled) return;
        if (haveOptionsFor.current === draftId) return; // the list on screen stays; the server checks every pick again when a trade is sent
        setOptionsError(toUserErrorMessage(err, 'Could not load the remaining picks.'));
        setLoadedFor(draftId);
      });
    return () => {
      cancelled = true;
    };
  }, [open, leagueId, draftId, reloadTick, draftedRows.length]);

  const loadingOptions = open && loadedFor !== draftId;
  const playerOptions = useMemo(() => liveDraftDraftedPlayerOptions(draftedRows), [draftedRows]);
  const pickCheckOptions = useMemo(
    () => pickOptions.map((option) => ({ key: option.pick_key, label: option.label })),
    [pickOptions],
  );
  const pickLabelByKey = useMemo(() => {
    const map: Record<string, string> = {};
    for (const option of pickOptions) map[option.pick_key] = option.label;
    return map;
  }, [pickOptions]);

  useEffect(() => {
    picksRef.current = { send: sendPicks, receive: receivePicks, labels: pickLabelByKey };
  }, [sendPicks, receivePicks, pickLabelByKey]);

  const clearVerdict = () => {
    setResult(null);
    setEvalError(null);
    setDroppedNotice(null);
  };

  const overlap =
    [...sendPicks].some((key) => receivePicks.has(key)) || [...sendPlayers].some((id) => receivePlayers.has(id));
  const canEvaluate =
    (sendPicks.size > 0 || sendPlayers.size > 0) && (receivePicks.size > 0 || receivePlayers.size > 0) && !overlap;

  // An answer only applies to the exact picks, players, draft and lens it was asked about: any change retires the outstanding
  // request, so a slow answer for the old selection never lands under the new one.
  const evalGate = useLatestGate();
  const selectionKey = [
    [...sendPicks].sort().join(','),
    [...receivePicks].sort().join(','),
    [...sendPlayers].sort().join(','),
    [...receivePlayers].sort().join(','),
    leagueId,
    draftId,
    lens,
  ].join('|');
  useEffect(() => {
    evalGate.cancel();
    setEvaluating(false);
  }, [evalGate, selectionKey]);

  async function evaluate() {
    const isCurrent = evalGate.begin();
    setEvaluating(true);
    clearVerdict();
    try {
      const response = await api.postLiveDraftTradeEvaluator(leagueId, draftId, {
        sendPickKeys: [...sendPicks],
        receivePickKeys: [...receivePicks],
        sendPlayerIds: [...sendPlayers],
        receivePlayerIds: [...receivePlayers],
        lens,
      });
      if (!isCurrent()) return;
      if (response.reason === 'stale_picks') {
        // Taken off the trade here, and the list is read again so the picks still open are the ones shown.
        const stale = new Set(response.stale_pick_keys);
        const keep = (selected: Set<string>) => new Set([...selected].filter((key) => !stale.has(key)));
        setSendPicks(keep);
        setReceivePicks(keep);
        setDroppedNotice(stalePicksNotice(response.stale_pick_keys.map((key) => pickLabelByKey[key] ?? key)));
        setReloadTick((n) => n + 1);
      } else if (response.reason === 'assets_not_found') {
        setEvalError('One of the selected assets could not be resolved. Remove it and try again.');
      } else if (response.reason === 'no_player_data') {
        setEvalError("Player data isn't available right now. Try again in a bit.");
      } else {
        setResult({
          send: response.send_assets ?? [],
          receive: response.receive_assets ?? [],
          delta: response.delta ?? 0,
          verdict: response.verdict ?? 'Fair',
          sendTotal: typeof response.send_total === 'number' ? response.send_total : null,
          receiveTotal: typeof response.receive_total === 'number' ? response.receive_total : null,
        });
      }
    } catch (err) {
      if (isCurrent()) setEvalError(toUserErrorMessage(err, 'Could not evaluate this trade.'));
    } finally {
      if (isCurrent()) setEvaluating(false);
    }
  }

  const tone = result ? fairnessBandTone(result.verdict) : 'neutral';
  const toneColor =
    tone === 'success'
      ? colors.success
      : tone === 'warning'
        ? colors.premium
        : tone === 'danger'
          ? colors.danger
          : colors.textSecondary;

  const sides: Array<{
    title: string;
    color: string;
    picks: Set<string>;
    players: Set<string>;
    setPicks: React.Dispatch<React.SetStateAction<Set<string>>>;
    setPlayers: React.Dispatch<React.SetStateAction<Set<string>>>;
  }> = [
    { title: 'You send', color: colors.textTertiary, picks: sendPicks, players: sendPlayers, setPicks: setSendPicks, setPlayers: setSendPlayers },
    { title: 'You receive', color: colors.success, picks: receivePicks, players: receivePlayers, setPicks: setReceivePicks, setPlayers: setReceivePlayers },
  ];

  return (
    <View>
      <SectionHeading
        title="Trade Evaluator"
        icon="swap-horizontal-outline"
        caption="Hypothetical only. Nothing is sent to Sleeper."
      />
      <AnimatedCard style={styles.card}>
        <Button
          label={open ? 'Hide' : 'Evaluate a trade'}
          variant={open ? 'secondary' : 'primary'}
          onPress={() => setOpen((value) => !value)}
        />
        <Collapse open={open}>
          {loadingOptions ? (
            <SkeletonText label="remaining picks" lines={3} />
          ) : optionsError ? (
            <ErrorState
              compact
              title="Couldn't load picks"
              message={optionsError}
              onRetry={() => {
                setLoadedFor(null);
                setReloadTick((n) => n + 1);
              }}
            />
          ) : (
            <>
              {sides.map((side) => (
                <View key={side.title} style={styles.side}>
                  <AppText style={[styles.sideTitle, { color: side.color }]}>{side.title}</AppText>
                  <CheckList
                    label="Remaining picks"
                    options={pickCheckOptions}
                    selected={side.picks}
                    onToggle={(key) => {
                      side.setPicks((prev) => toggleKey(prev, key));
                      clearVerdict();
                    }}
                    emptyLabel="No remaining picks are open."
                    colors={colors}
                    styles={styles}
                  />
                  <CheckList
                    label="Drafted players"
                    options={playerOptions}
                    selected={side.players}
                    onToggle={(id) => {
                      side.setPlayers((prev) => toggleKey(prev, id));
                      clearVerdict();
                    }}
                    emptyLabel="No players have been drafted yet."
                    colors={colors}
                    styles={styles}
                  />
                </View>
              ))}

              {overlap ? (
                <AppText style={styles.error} accessibilityRole="alert">
                  The same pick or player can't be on both sides of a trade.
                </AppText>
              ) : null}

              <Button label="Evaluate Trade" onPress={evaluate} disabled={!canEvaluate} loading={evaluating} />

              {droppedNotice ? (
                <AppText style={styles.muted} accessibilityRole="alert">
                  {droppedNotice}
                </AppText>
              ) : null}
              {evalError ? (
                <AppText style={styles.error} accessibilityRole="alert">
                  {evalError}
                </AppText>
              ) : null}

              {result ? (
                <View style={styles.resultBox}>
                  <AppText style={[styles.sideTitle, { color: colors.textTertiary }]}>
                    You send{result.sendTotal !== null ? ` \u00b7 ${Math.round(result.sendTotal).toLocaleString()}` : ''}
                  </AppText>
                  <AssetList assets={result.send} styles={styles} />
                  <AppText style={[styles.sideTitle, { color: colors.success, marginTop: spacing.md }]}>
                    You receive{result.receiveTotal !== null ? ` \u00b7 ${Math.round(result.receiveTotal).toLocaleString()}` : ''}
                  </AppText>
                  <AssetList assets={result.receive} styles={styles} />
                  <View style={styles.verdictRow}>
                    <AppText style={styles.checkLabel}>Trade value</AppText>
                    <AppText style={[styles.verdictValue, { color: toneColor }]}>{formatTradeGain(result.delta)}</AppText>
                    <View style={[styles.verdictPill, { borderColor: toneColor }]}>
                      <AppText style={[styles.verdictPillText, { color: toneColor }]}>{result.verdict}</AppText>
                    </View>
                  </View>
                </View>
              ) : null}
            </>
          )}
        </Collapse>
      </AnimatedCard>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: { padding: spacing.md, gap: spacing.md },
    side: { gap: spacing.sm },
    sideTitle: { fontSize: FS.label, fontWeight: '700' },
    checkGroup: { gap: spacing.xs },
    checkLabel: { fontSize: FS.label, fontWeight: '700', color: colors.textTertiary },
    checkBox: { borderWidth: 1, borderColor: colors.border, borderRadius: radii.sm, overflow: 'hidden' },
    checkRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
    checkRowOn: { backgroundColor: colors.accentMuted },
    checkDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    checkText: { flex: 1, fontSize: FS.bodySm, color: colors.textSecondary, fontWeight: '600' },
    muted: { fontSize: FS.bodySm, color: colors.textTertiary },
    error: { fontSize: FS.bodySm, color: colors.danger },
    resultBox: { gap: spacing.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing.md },
    verdictRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md, flexWrap: 'wrap' },
    verdictValue: { fontSize: FS.headline, fontWeight: '800' },
    verdictPill: { borderWidth: 1, borderRadius: radii.pill, paddingHorizontal: spacing.sm, paddingVertical: 2 },
    verdictPillText: { fontSize: FS.caption, fontWeight: '800' },
  });
}
