import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';

import AppText from '../AppText';
import PlayerAvatar from '../PlayerAvatar';
import PressableScale from '../PressableScale';
import { TeamBand, TeamFade } from './DeskSurface';
import DeskWindow from './DeskWindow';
import { useThemeMode } from '../../context/ThemeModeContext';
import { teamLogoUrl } from '../../lib/avatarFallback';
import type { DeskGameRow, DeskPanel } from '../../lib/deskPanels';
import { teamBlockColor, teamBlockInk } from '../../lib/teamBlockColors';
import { useReducedMotion } from '../../lib/useMotion';
import { fontWeights, spacing, type ThemeColors, FS } from '../../theme';

/** A number that turns green for a moment when it goes up. No flash under Reduce Motion; no live region, so it is never announced. */
function Flash({ value, style }: { value: string | number; style?: object }) {
  const { colors } = useThemeMode();
  const reduced = useReducedMotion();
  const prev = useRef<number | null>(null);
  const [hit, setHit] = useState(false);
  const n = typeof value === 'number' ? value : Number.parseFloat(value);
  useEffect(() => {
    const was = prev.current;
    prev.current = Number.isFinite(n) ? n : null;
    if (reduced || was === null || !Number.isFinite(n) || n <= was) return undefined;
    setHit(true);
    const t = setTimeout(() => setHit(false), 900);
    return () => clearTimeout(t);
  }, [n, reduced]);
  return <AppText style={[style, hit && { color: colors.success }]}>{value}</AppText>;
}

function Logo({ team }: { team: string }) {
  const [failed, setFailed] = useState(false);
  const url = teamLogoUrl(team);
  if (!url || failed) return null;
  return <Image source={{ uri: url }} style={{ width: 22, height: 22 }} resizeMode="contain" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" onError={() => setFailed(true)} />;
}

type Go = (panel: DeskPanel) => void;

function LeaguePanel({ panel, go, styles }: { panel: Extract<DeskPanel, { kind: 'league' }>; go: Go; styles: ReturnType<typeof createStyles> }) {
  const { colors } = useThemeMode();
  const { row, starter } = panel;
  const color = starter ? teamBlockColor(starter.team) : null;
  const label = row.mine !== null && row.theirs !== null ? `${panel.title}, ${panel.line}, ${row.mine} to ${row.theirs}` : `${panel.title}, ${panel.line}`;
  return (
    <DeskWindow testID={`desk-panel-${panel.id}`}>
      <PressableScale onPress={() => go(panel)} accessibilityRole="button" accessibilityLabel={label} style={styles.body}>
        {color && starter ? (
          <>
            <TeamBand color={color} />
            <View style={styles.photo} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <PlayerAvatar playerId={starter.playerId} size={64} name={starter.name} team={starter.team} position={starter.position} />
            </View>
          </>
        ) : null}
        <View style={styles.leagueMain}>
          <AppText style={styles.title}>{panel.title}</AppText>
          <AppText style={[styles.line, (row.state === 'winning' || row.state === 'won') && { color: colors.success }]}>{panel.line}</AppText>
          {row.mine !== null && row.theirs !== null ? (
            <View style={styles.scores}>
              <Flash value={row.mine} style={styles.mine} />
              <AppText style={styles.theirs}>{row.theirs}</AppText>
            </View>
          ) : null}
        </View>
      </PressableScale>
    </DeskWindow>
  );
}

function PlayersPanel({ panel, go, styles }: { panel: Extract<DeskPanel, { kind: 'players' }>; go: Go; styles: ReturnType<typeof createStyles> }) {
  return (
    <DeskWindow testID={`desk-panel-${panel.id}`}>
      <PressableScale onPress={() => go(panel)} accessibilityRole="button" accessibilityLabel={`${panel.title}, ${panel.line}`} style={styles.body}>
        <AppText style={styles.title}>{panel.title}</AppText>
        <AppText style={styles.line}>{panel.line}</AppText>
        <View style={styles.list}>
          {panel.players.slice(0, 5).map((p) => (
            <View key={p.playerId} style={styles.lineRow}>
              <PlayerAvatar playerId={p.playerId} size={28} name={p.name} team={p.team} />
              <AppText style={styles.lineName}>{p.name}</AppText>
              {p.points !== null ? <Flash value={p.points.toFixed(1)} style={styles.lineValue} /> : <AppText style={styles.line}>{p.detail}</AppText>}
            </View>
          ))}
        </View>
      </PressableScale>
    </DeskWindow>
  );
}

function GameRow({ g, styles }: { g: DeskGameRow; styles: ReturnType<typeof createStyles> }) {
  const a = teamBlockColor(g.away);
  const b = teamBlockColor(g.home);
  const inkA = a ? teamBlockInk(a) : undefined;
  const inkB = b ? teamBlockInk(b) : undefined;
  const left = (
    <View style={styles.team}>
      <Logo team={g.away} />
      <AppText style={[styles.gameText, inkA ? { color: inkA } : null]}>{g.away}</AppText>
      {g.awayScore !== null ? <Flash value={g.awayScore} style={[styles.gameText, inkA ? { color: inkA } : null]} /> : null}
    </View>
  );
  const right = (
    <View style={styles.team}>
      {g.homeScore !== null ? <Flash value={g.homeScore} style={[styles.gameText, inkB ? { color: inkB } : null]} /> : null}
      <AppText style={[styles.gameText, inkB ? { color: inkB } : null]}>{g.home}</AppText>
      <Logo team={g.home} />
    </View>
  );
  return (
    <View style={styles.game}>
      {a && b ? (
        <TeamFade from={a} to={b}>
          {left}
          {right}
        </TeamFade>
      ) : (
        <View style={styles.plainRow}>
          {left}
          {right}
        </View>
      )}
      {g.label ? <AppText style={styles.clock}>{g.label}</AppText> : null}
    </View>
  );
}

function GamesPanel({ panel, go, styles }: { panel: Extract<DeskPanel, { kind: 'games' }>; go: Go; styles: ReturnType<typeof createStyles> }) {
  return (
    <DeskWindow testID={`desk-panel-${panel.id}`}>
      <PressableScale onPress={() => go(panel)} accessibilityRole="button" accessibilityLabel={`${panel.title}, ${panel.line}`} style={styles.body}>
        <AppText style={styles.title}>{panel.title}</AppText>
        <AppText style={styles.line}>{panel.line}</AppText>
        <View style={styles.list}>
          {panel.games.map((g) => (
            <GameRow key={g.key} g={g} styles={styles} />
          ))}
        </View>
      </PressableScale>
    </DeskWindow>
  );
}

function FactPanel({ panel, go, styles }: { panel: Extract<DeskPanel, { kind: 'fact' }>; go: Go; styles: ReturnType<typeof createStyles> }) {
  return (
    <DeskWindow testID={`desk-panel-${panel.id}`}>
      <PressableScale onPress={() => go(panel)} accessibilityRole="button" accessibilityLabel={`${panel.title}, ${panel.fact} ${panel.line}`} style={styles.body}>
        <AppText style={styles.title}>{panel.title}</AppText>
        <AppText style={styles.fact}>{panel.fact}</AppText>
        <AppText style={styles.line}>{panel.line}</AppText>
      </PressableScale>
    </DeskWindow>
  );
}

/** One home panel. Every panel is one button for screen readers (title, fact and line read together) that opens an existing full page. */
export default function DeskPanelView({ panel, go }: { panel: DeskPanel; go: Go }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  switch (panel.kind) {
    case 'league':
      return <LeaguePanel panel={panel} go={go} styles={styles} />;
    case 'players':
      return <PlayersPanel panel={panel} go={go} styles={styles} />;
    case 'games':
      return <GamesPanel panel={panel} go={go} styles={styles} />;
    default:
      return <FactPanel panel={panel} go={go} styles={styles} />;
  }
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    body: { minHeight: 120, padding: spacing.lg, gap: 4 },
    title: { fontSize: FS.titleSm, fontWeight: fontWeights.semibold, color: colors.textPrimary },
    line: { fontSize: FS.body, color: colors.textSecondary },
    fact: { fontSize: FS.display, lineHeight: 40, fontWeight: fontWeights.bold, color: colors.textPrimary },
    leagueMain: { maxWidth: '58%', gap: 4 },
    photo: { position: 'absolute', right: spacing.lg, top: 0, bottom: 0, justifyContent: 'center' },
    scores: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.md },
    mine: { fontSize: FS.display, lineHeight: 40, fontWeight: fontWeights.bold, color: colors.textPrimary },
    theirs: { fontSize: FS.title, fontWeight: fontWeights.bold, color: colors.textSecondary },
    list: { gap: spacing.sm, marginTop: spacing.sm },
    lineRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    lineName: { flex: 1, minWidth: 0, fontSize: FS.bodyLg, fontWeight: fontWeights.semibold, color: colors.textPrimary },
    lineValue: { fontSize: FS.bodyLg, fontWeight: fontWeights.bold, color: colors.textPrimary },
    game: { gap: 4 },
    team: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    gameText: { fontSize: FS.bodyLg, fontWeight: fontWeights.bold, color: colors.textPrimary },
    plainRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    clock: { fontSize: FS.body, textAlign: 'center', color: colors.textSecondary },
  });
}
