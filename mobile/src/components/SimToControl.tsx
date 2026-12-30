import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AccentCard from './AccentCard';
import AppText from './AppText';
import Button from './Button';
import ConfirmInPlace from './ConfirmInPlace';
import ErrorState from './ErrorState';
import { SkeletonCard } from './Skeleton';
import { SimCollapse } from './SimGameDynastyParts';
import { SimStandingsList } from './SimGameLeague';
import { SetupToggleRow } from './SimSetupParts';
import { SimPlayerNameTap, SimSectionTitle, SimSheet, SimToneBadge, createSimStyles, simToneColor, type SimCtx } from './SimGameParts';
import { closeOverlaysThen } from '../lib/afterOverlays';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import type { SimStandingRow, SimToOption, SimToResponse, SimToStops } from '../lib/simGame';
import {
  SIM_TO_DEFAULT_PREFS,
  SIM_TO_PREFS_KEY,
  SIM_TO_STOP_ROWS,
  simToCanForce,
  simToFixLabel,
  simToFixTab,
  simToHeadline,
  simToParsePrefs,
  simToReadout,
  simToRecordLine,
  simToSerializePrefs,
  simToStandingsGlance,
  simToStandingsSummary,
  simToStopCount,
  simToWeekLine,
  type SimToPrefs,
} from '../lib/simTo';
import { radii, spacing } from '../theme';
import RefreshFailedStrip from './RefreshFailedStrip';
import { SIM_LOAD_ERROR } from '../lib/simErrorCopy';

export interface SimToRequest {
  option: SimToOption;
  autoSet: boolean;
  stops: SimToStops;
  forceFirst?: boolean;
}

/**
 * The "Sim to..." chooser: only the milestones that make sense for the stage the game is in (the server decides), and the
 * "auto-set my lineup each week" toggle (on by default, like Madden / 2K franchise auto-play) and the stop toggles (trade offers,
 * injuries to starters, starter out or bye, the deadline, waiver or roster issues), persisted on the device. One tap runs the
 * whole thing as a single request. Twin of web's SimToSheet.
 */
export function SimToSheet({ ctx, onClose, onRun }: { ctx: SimCtx; onClose: () => void; onRun: (request: SimToRequest) => void }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const [options, setOptions] = useState<SimToOption[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [prefs, setPrefs] = useState<SimToPrefs>(SIM_TO_DEFAULT_PREFS);
  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(SIM_TO_PREFS_KEY)
      .then((raw) => {
        if (!cancelled) setPrefs(simToParsePrefs(raw));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  const update = (next: SimToPrefs) => {
    setPrefs(next);
    AsyncStorage.setItem(SIM_TO_PREFS_KEY, simToSerializePrefs(next)).catch(() => {});
  };
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    api
      .getSimToOptions(ctx.gameId)
      .then((body) => {
        if (cancelled) return;
        if (body.reason) setFailed(true);
        else {
          setOptions(body.options ?? []);
          setFailed(false);
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [ctx.gameId, ctx.game.week, ctx.tick, attempt]);
  return (
    <SimSheet title="Sim to..." onClose={onClose}>
      <View style={common.stack} testID="sim-to-sheet">
        <AppText style={common.small}>Play several weeks at once. It stops early when you have something to decide.</AppText>
        {failed && options ? <RefreshFailedStrip onRetry={() => { setFailed(false); setAttempt((n) => n + 1); }} /> : null}
        {failed && !options ? (
          <ErrorState
            title={SIM_LOAD_ERROR.options}
            message="Check your connection and try again."
            onRetry={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          />
        ) : !options ? (
          <SkeletonCard rows={3} />
        ) : options.length === 0 ? (
          <AppText style={common.small}>There is nothing to simulate right now.</AppText>
        ) : (
          options.map((o) => (
            <Button
              key={`${o.id}-${o.weeks ?? 0}`}
              label={o.label}
              variant="secondary"
              onPress={() => {
                onClose();
                closeOverlaysThen(() => onRun({ option: o, autoSet: prefs.autoSet, stops: prefs.stops }));
              }}
            />
          ))
        )}
        <View testID="sim-to-toggles">
          <SetupToggleRow
            first
            label="Auto-set my lineup each week"
            note="Plays your best healthy lineup every week, so you never start a bye or injured player."
            value={prefs.autoSet}
            onChange={(autoSet) => update({ ...prefs, autoSet })}
          />
        </View>
        <SimCollapse title="Stop me when" summary={`${simToStopCount(prefs.stops)} of ${SIM_TO_STOP_ROWS.length} on`} testID="sim-to-stops">
          {SIM_TO_STOP_ROWS.map((row, i) => (
            <SetupToggleRow key={row.key} first={i === 0} label={row.label} note={row.hint} value={prefs.stops[row.key]} onChange={(on) => update({ ...prefs, stops: { ...prefs.stops, [row.key]: on } })} />
          ))}
        </SimCollapse>
      </View>
    </SimSheet>
  );
}

/** The skipped weeks at a glance: record, rank, each result, injuries, claims, standings; the stop reason with its fix; undo. */
export function SimToResultView({
  result,
  onClose,
  onTab,
  onForce,
  onGoPro,
  playoffTeams,
}: {
  result: SimToResponse;
  onClose: () => void;
  onTab: (tab: 'team' | 'trades') => void;
  onForce: () => void;
  onGoPro: () => void;
  playoffTeams?: number | null;
}) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const styles = useMemo(() => createStyles(), []);
  const played = result.weeks_played ?? 0;
  const s = result.summary;
  const stop = result.stopped ?? null;
  const fixLabel = stop ? simToFixLabel(stop) : null;
  return (
    <View style={common.stack} testID="sim-to-result">
      <SimSectionTitle glyph="matchup" title={simToHeadline(played, s)} caption={s ? simToRecordLine(s) : undefined} />
      {stop ? (
        <AccentCard accent={colors.warning} compact>
          <AppText style={common.bodyStrong} accessibilityRole="alert" testID="sim-to-stop">
            {stop.message}
          </AppText>
          <View style={common.wrapRow}>
            {fixLabel ? (
              <Button
                size="sm"
                label={fixLabel}
                onPress={() => {
                  if (stop.fix === 'premium') onGoPro();
                  else {
                    // Close the result first (it resets to Home), then land on the tab that fixes the problem.
                    onClose();
                    const tab = simToFixTab(stop);
                    if (tab) onTab(tab);
                  }
                }}
              />
            ) : null}
            {simToCanForce(stop) ? <Button size="sm" variant="secondary" label={played === 0 ? 'Sim anyway' : 'Keep simming'} onPress={onForce} /> : null}
          </View>
        </AccentCard>
      ) : null}
      {s ? (
        <>
          <View style={styles.tiles}>
            <Tile label="Record" value={s.record.after ?? '-'} />
            <Tile label="Rank" value={s.rank.after != null ? `#${s.rank.after}` : '-'} />
            <Tile label="Points" value={`+${s.pf.toFixed(1)}`} />
          </View>
          <View accessibilityLabel="Results">
            {s.weeks.map((w) => (
              <View key={w.week} style={[common.rowBetween, common.divider, { minHeight: 40 }]}>
                <View style={common.row}>
                  <SimToneBadge label={w.kind === 'playoff' ? `Rd ${w.round ?? ''}`.trim() : `Wk ${w.week}`} tone="muted" />
                  <AppText style={[common.bodyStrong, { color: w.result === 'w' ? colors.success : w.result === 'l' ? colors.textSecondary : colors.textPrimary }]}>{simToWeekLine(w)}</AppText>
                </View>
                {w.auto_filled.length > 0 ? <AppText style={common.muted}>auto-filled {w.auto_filled.join(', ')}</AppText> : null}
              </View>
            ))}
          </View>
          {simToReadout(s).length > 0 ? (
            <View accessibilityLabel="What happened" testID="sim-to-readout">
              {simToReadout(s).map((line) => (
                <AppText key={line} style={common.small}>
                  {line}
                </AppText>
              ))}
            </View>
          ) : null}
          {(s.lineup_changes ?? []).length > 0 ? (
            <SimCollapse title="Lineup changes" summary={`${s.lineup_changes?.length} auto-set`} testID="sim-to-lineup-changes">
              {(s.lineup_changes ?? []).map((c, k) => (
                <AppText key={k} style={common.small}>
                  Week {c.week}: {c.slot} {c.out ? <SimPlayerNameTap player={{ id: c.out_id ?? '', name: c.out }} /> : 'empty'} to{' '}
                  {c.in ? <SimPlayerNameTap player={{ id: c.in_id ?? '', name: c.in }} /> : 'empty'}
                </AppText>
              ))}
            </SimCollapse>
          ) : null}
          {s.injuries.length > 0 ? (
            <AccentCard accent={simToneColor('danger', colors)} compact>
              <AppText style={common.bodyStrong}>Injuries to your team</AppText>
              {s.injuries.map((i, k) => (
                <AppText key={k} style={common.small}>
                  Week {i.week}: <SimPlayerNameTap player={i.player} /> ({i.player.pos}), out {i.weeks} week{i.weeks === 1 ? '' : 's'}
                </AppText>
              ))}
            </AccentCard>
          ) : null}
          {s.claims.length > 0 ? (
            <AccentCard accent={colors.accent} compact>
              <AppText style={common.bodyStrong}>Waiver claims</AppText>
              {s.claims.map((c, k) => (
                <AppText key={k} style={common.small}>
                  Week {c.week}: {c.ok === false ? 'missed' : 'added'}{' '}
                  {c.add ? <SimPlayerNameTap player={{ id: c.add.id ?? '', name: c.add.name, pos: c.add.pos }} /> : 'a player'}
                  {c.drop ? (
                    <>
                      , dropped <SimPlayerNameTap player={{ id: c.drop.id ?? '', name: c.drop.name, pos: c.drop.pos }} />
                    </>
                  ) : null}
                </AppText>
              ))}
            </AccentCard>
          ) : null}
          {s.ai_trades > 0 ? (
            <AppText style={common.muted}>
              {s.ai_trades} trade{s.ai_trades === 1 ? '' : 's'} around the league. See the Feed for who moved.
            </AppText>
          ) : null}
          {s.champion ? <AppText style={common.bodyStrong}>The season is over. {s.standings.find((r) => r.team_id === s.champion)?.name ?? 'A team'} are the champions.</AppText> : null}
          <SimToStandings rows={s.standings} playoffTeams={playoffTeams} />
        </>
      ) : null}
    </View>
  );
}

/** The standings as a glance (your rank and record, top 3, the playoff cut line) with the full table one tap away. */
function SimToStandings({ rows, playoffTeams }: { rows: SimStandingRow[]; playoffTeams?: number | null }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const glance = simToStandingsGlance(rows, playoffTeams);
  return (
    <SimCollapse title="Standings" summary={simToStandingsSummary(glance)} testID="sim-to-standings">
      <View testID="sim-to-standings-glance">
        {glance.top.map((line) => (
          <AppText key={line} style={common.bodyStrong}>
            {line}
          </AppText>
        ))}
        {glance.cut ? <AppText style={common.muted}>{glance.cut}</AppText> : null}
      </View>
      <SimStandingsList rows={rows} playoffTeams={playoffTeams ?? undefined} />
    </SimCollapse>
  );
}

/**
 * The recap's pinned bar: Continue (primary) and Undo this sim (quiet), in the game's bottom stack above the safe area;
 * it replaces the footer pill while the recap is up. Web twin: SimToResultBar in web-next/src/components/SimToControl.tsx.
 */
export function SimToResultBar({ result, onClose, onUndo }: { result: SimToResponse; onClose: () => void; onUndo?: () => Promise<boolean> }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(), []);
  // No `onUndo` in a Daily Season: the server refuses it, so the button is not drawn.
  const canUndo = Boolean(onUndo) && (result.weeks_played ?? 0) > 0 && result.from_seq != null;
  return (
    <View style={[styles.bar, { borderColor: colors.glassBorder, backgroundColor: colors.glass }]} accessibilityLabel="Sim summary actions" testID="sim-to-result-bar">
      {canUndo && onUndo ? <ConfirmInPlace label="Undo this sim" buttonVariant="secondary" size="sm" onConfirm={onUndo} /> : null}
      <View style={styles.barPrimary}>
        <Button label="Continue" onPress={onClose} />
      </View>
    </View>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const styles = useMemo(() => createStyles(), []);
  return (
    <View style={[styles.tile, { borderColor: colors.glassBorder, backgroundColor: colors.glassInset }]}>
      <AppText style={common.muted}>{label}</AppText>
      <AppText style={common.bodyStrong}>{value}</AppText>
    </View>
  );
}

function createStyles() {
  return StyleSheet.create({
    bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, borderRadius: radii.md, borderWidth: 1 },
    barPrimary: { flex: 1 },
    tiles: { flexDirection: 'row', gap: spacing.sm },
    tile: { flex: 1, alignItems: 'center', paddingVertical: spacing.sm, borderRadius: radii.sm, borderWidth: 1 },
  });
}
