import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import AppText from './AppText';
import Delta from './Delta';
import GlassCard from './GlassCard';
import { SimFaceTile } from './SimHomeParts';
import { SimTeamLink, simToneColor, type SimCtx } from './SimGameParts';
import { SimTeamLogo } from './SimTeamIdentity';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import { simFetchOnce } from '../lib/simFetchOnce';
import { simStreakText, simCoreScorers, simFaceMeta, simHeroModel, simRivals, simTeamIdentityCaption } from '../lib/simHomeView';
import { simTeamNameMap, type SimGamePlayer, type SimHomeResponse, type SimLeagueResponse } from '../lib/simGame';
import { FS, spacing, type ThemeColors } from '../theme';

/**
 * The Team tab's identity header: crest and colours, name, season, streak / rank / points chips, a record - point diff - playoff
 * strip, the rivals around you and your core scorers with faces. Mirrors web SimTeamProfileHero; rows the engine cannot support
 * (head-to-head history across seasons, a rank-by-week line) are not drawn.
 */
export function SimTeamProfileHero({ ctx, roster, weekLine }: { ctx: SimCtx; roster: SimGamePlayer[]; weekLine?: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  // A narrow phone (320) steps the three big numbers down one size so "Out −2" and "1-4-1" stay whole.
  const statSize = useWindowDimensions().width < 360 ? FS.headline : FS.display;
  const { gameId, game } = ctx;
  const [home, setHome] = useState<SimHomeResponse | null>(null);
  const [league, setLeague] = useState<SimLeagueResponse | null>(null);
  useEffect(() => {
    let cancelled = false;
    simFetchOnce(`home:${gameId}:${ctx.tick}`, () => Promise.resolve(api.getSimHome(gameId))).then((b) => { if (!cancelled && b && !b.reason) setHome(b); }).catch(() => undefined);
    simFetchOnce(`league:${gameId}:${ctx.tick}`, () => Promise.resolve(api.getSimLeague(gameId))).then((b) => { if (!cancelled && b && !b.reason) setLeague(b); }).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [gameId, ctx.tick]);

  const name = game.you?.name ?? 'Your team';
  const hero = simHeroModel({ name, teamId: game.you?.team_id, home, week: game.week, regularWeeks: game.settings.regular_weeks, fallbackRecord: game.you });
  const names = useMemo(() => ({ ...simTeamNameMap(league?.teams), ...Object.fromEntries((home?.standings?.rows ?? []).map((r) => [r.team_id, r.name])) }), [league?.teams, home?.standings?.rows]);
  const rivals = simRivals({ standings: home?.standings?.rows ?? league?.standings, schedule: league?.schedule, youId: game.you?.team_id, nextOpponentId: home?.matchup?.opponent?.team_id ?? null, names });
  const core = simCoreScorers(roster);
  const diff = hero.pointDiff;
  return (
    <View style={styles.stack} testID="sim-team-identity">
      <GlassCard open primary padding="lg">
        <View style={styles.center}>
          <SimTeamLogo name={name} seat={hero.team_id} size="sheet" label />
          <AppText style={[styles.eyebrow, { color: colors.accent }]}>{simTeamIdentityCaption(hero)}</AppText>
          <AppText style={styles.name} accessibilityRole="header">{name}</AppText>
          <View style={styles.chips}>
            {hero.streak ? <View testID="sim-team-streak"><ToneBadge label={simStreakText(hero.streak.signed)} color={hero.streak.signed > 0 ? colors.success : colors.warning} /></View> : null}
            {hero.rankLabel ? <ToneBadge label={hero.rankLabel} color={colors.accent} /> : null}
            {hero.pointsLine ? <ToneBadge label={hero.pointsLine} color={colors.premium} /> : null}
          </View>
          {weekLine ? <AppText style={styles.small} testID="sim-team-weekline">{weekLine}</AppText> : null}
        </View>
        <View style={[styles.strip, { borderTopColor: colors.border }]}>
          <View style={styles.stat}>
            <AppText style={[styles.statValue, { fontSize: statSize }]}>{hero.record ?? '-'}</AppText>
            <AppText style={styles.statLabel}>Record</AppText>
          </View>
          <View style={[styles.stat, styles.statBorder, { borderLeftColor: colors.border }]}>
            {typeof diff === 'number' && diff !== 0 ? <Delta value={diff} size={statSize} testID="sim-team-diff" /> : <AppText style={styles.statValue}>{typeof diff === 'number' ? '0' : '-'}</AppText>}
            <AppText style={styles.statLabel}>Point diff</AppText>
          </View>
          <View style={[styles.stat, styles.statBorder, { borderLeftColor: colors.border }]}>
            <AppText style={[styles.statValue, { fontSize: statSize }, hero.playoff ? { color: simToneColor(hero.playoff.tone, colors) } : null]}>{hero.playoff ? hero.playoff.label : '-'}</AppText>
            <AppText style={styles.statLabel}>Playoff cut</AppText>
          </View>
        </View>
      </GlassCard>

      {rivals.length > 0 ? (
        <GlassCard open testID="sim-team-rivals">
          <AppText style={[styles.eyebrow, { color: colors.premium }]}>Rivals</AppText>
          {rivals.map((r) => (
            <View key={r.teamId} style={styles.rival}>
              <SimTeamLink teamId={r.teamId} name={r.name} size="card" hideName />
              <View style={styles.grow}>
                <AppText style={styles.bold}>{r.name}</AppText>
                <AppText style={[styles.small, styles.left]}>{r.line}</AppText>
              </View>
              <ToneBadge label={r.tag} color={simToneColor(r.tag === 'Chasing' || r.tag === 'Revenge' ? 'warning' : 'accent', colors)} />
            </View>
          ))}
        </GlassCard>
      ) : null}

      {core.length > 0 ? (
        <GlassCard open testID="sim-team-core">
          <View style={styles.between}>
            <AppText style={[styles.eyebrow, { color: colors.accent }]}>Your core</AppText>
            <AppText style={styles.caption}>Top scorers this season</AppText>
          </View>
          <View style={styles.coreRow}>
            {core.map((p) => (
              <View key={p.id} style={styles.coreCol}>
                <SimFaceTile player={p} size={44} onOpen={ctx.openPlayer} meta={simFaceMeta(p)} row />
              </View>
            ))}
          </View>
        </GlassCard>
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    stack: { gap: spacing.md },
    grow: { flex: 1, minWidth: 0 },
    center: { alignItems: 'center', gap: spacing.xs, paddingBottom: spacing.sm },
    chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: spacing.xs },
    eyebrow: { fontSize: FS.label, fontWeight: '800', letterSpacing: 0.1 },
    name: { fontSize: FS.headline, fontWeight: '800', color: colors.textPrimary, textAlign: 'center' },
    small: { fontSize: FS.label, lineHeight: 18, color: colors.textSecondary, textAlign: 'center' },
    left: { textAlign: 'left' },
    caption: { fontSize: FS.caption, color: colors.textTertiary },
    bold: { fontSize: FS.label, fontWeight: '800', color: colors.textPrimary },
    strip: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, marginTop: spacing.sm },
    stat: { flex: 1, minWidth: 0, paddingHorizontal: spacing.xs, alignItems: 'center', paddingVertical: spacing.md, gap: 2 },
    statBorder: { borderLeftWidth: StyleSheet.hairlineWidth },
    statValue: { fontSize: FS.display, fontWeight: '800', color: colors.textPrimary },
    statLabel: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.1, color: colors.textTertiary },
    rival: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    between: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
    // Two columns, face beside the name: four narrow columns left a long surname ("Smith-Njigba") no room and it ran into its neighbour.
    coreRow: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.sm, columnGap: spacing.xs },
    coreCol: { flexBasis: '48%', flexGrow: 1, flexShrink: 1, minWidth: 0 },
  });
}
