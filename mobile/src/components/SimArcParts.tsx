import React, { Fragment, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';

import AppText from './AppText';
import GlassCard from './GlassCard';
import { SimFace } from './SimHomeParts';
import SimGlyph from './SimGlyph';
import { createSimStyles, simToneColor } from './SimGameParts';
import { SimTeamIdentity, SimTeamLogo } from './SimTeamIdentity';
import ToneBadge, { withAlpha } from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import {
  simAwardRows,
  simFormModel,
  simPathModel,
  simPictureRows,
  simRaceChips,
  simRaceModel,
  simRivalryModel,
  simSinceLine,
  simYourPathLine,
  type SimRaceModel,
  type SimRaceSeries,
} from '../lib/simArcView';
import type { SimArc, SimGamePlayer, SimWeekAward } from '../lib/simGame';
import { FS, radii, spacing, type ThemeColors } from '../theme';

/** Fantasy Sim phase 2: the season arc, awards and rivalry. Mirrors web-next components/SimArcParts.tsx; the models live in lib/simArcView.ts. */

function useStyles() {
  const { colors } = useThemeMode();
  return { colors, common: useMemo(() => createSimStyles(colors), [colors]), styles: useMemo(() => createStyles(colors), [colors]) };
}

function roleColor(role: SimRaceSeries['role'], colors: ThemeColors): string {
  return role === 'you' ? colors.accent : role === 'leader' ? colors.success : role === 'rival' ? colors.catNextWeek : colors.textTertiary;
}

/** The rank-by-week race: rank 1 on top, one line per team drawn (you thick), the playoff cut dashed. */
export function SimRaceChart({ model, height = 150, width = 340 }: { model: SimRaceModel; height?: number; width?: number }) {
  const { colors } = useThemeMode();
  const W = 340;
  const padX = 18;
  const padY = 22; // room for the "Peak #1" label above the top line
  const H = height;
  const n = model.weeks.length;
  const x = (week: number) => padX + (n <= 1 ? 0 : (model.weeks.indexOf(week) / (n - 1)) * (W - 2 * padX));
  const y = (rank: number) => padY + ((rank - 1) / Math.max(1, model.teams - 1)) * (H - 2 * padY);
  const cutY = model.cutAfter ? (y(model.cutAfter) + y(model.cutAfter + 1)) / 2 : null;
  // The peak's label sits above its dot, or under it where the playoff cut's own label would be in the way.
  const peakY = model.peak ? y(model.peak.rank) : 0;
  const peakLabelY = model.peak && cutY != null && x(model.peak.week) < W / 2 && Math.abs(peakY - 9 - (cutY - 4)) < 12 ? peakY + 17 : peakY - 9;
  const order = [...model.series].sort((a, b) => (a.role === 'you' ? 1 : 0) - (b.role === 'you' ? 1 : 0));
  const you = model.series.find((s) => s.role === 'you');
  const last = you?.points[you.points.length - 1];
  return (
    <Svg width="100%" height={((H + 18) / W) * width} viewBox={`0 0 ${W} ${H + 18}`} accessibilityLabel="Rank by week" testID="sim-race-chart">
      {cutY != null ? (
        <>
          <Line x1={padX} x2={W - padX} y1={cutY} y2={cutY} stroke={colors.success} strokeWidth={1} strokeDasharray="5 4" opacity={0.7} />
          <SvgText x={padX} y={cutY - 4} fontSize={FS.caption} fontWeight="800" fill={colors.success}>{`PLAYOFF CUT · TOP ${model.cutAfter}`}</SvgText>
        </>
      ) : null}
      {order.map((s) => {
        const color = roleColor(s.role, colors);
        const thick = s.role === 'you';
        const d = s.points.map((p, i) => `${i ? 'L' : 'M'}${x(p.week).toFixed(1)} ${y(p.rank).toFixed(1)}`).join(' ');
        return (
          <Fragment key={s.teamId}>
            <Path d={d} fill="none" stroke={color} strokeWidth={thick ? 3.4 : 1.8} strokeLinecap="round" strokeLinejoin="round" opacity={s.role === 'field' ? 0.55 : thick ? 1 : 0.85} />
            {thick ? s.points.map((p) => <Circle key={p.week} cx={x(p.week)} cy={y(p.rank)} r={2.6} fill={color} />) : null}
          </Fragment>
        );
      })}
      {model.peak && you ? (
        <>
          <Circle cx={x(model.peak.week)} cy={y(model.peak.rank)} r={5} fill={colors.premium} />
          <SvgText x={Math.min(W - 40, Math.max(40, x(model.peak.week)))} y={peakLabelY} textAnchor="middle" fontSize={FS.caption} fontWeight="800" fill={colors.premium}>{`Peak #${model.peak.rank}`}</SvgText>
        </>
      ) : null}
      {last && you ? <Circle cx={x(last.week)} cy={y(last.rank)} r={6} fill={colors.background} stroke={roleColor('you', colors)} strokeWidth={3} /> : null}
      {model.weeks.map((w) => (
        <SvgText key={w} x={x(w)} y={H + 10} textAnchor="middle" fontSize={FS.caption} fontWeight="700" fill={colors.textTertiary}>{String(w)}</SvgText>
      ))}
    </Svg>
  );
}

export function SimRaceBlock({ arc, height }: { arc: SimArc; height?: number }) {
  const { colors, common, styles } = useStyles();
  const model = simRaceModel(arc);
  if (!model) {
    return (
      <AppText style={common.small} testID="sim-race-empty">
        {`The race appears after two weeks have been played. ${arc.missing_weeks.length ? 'Earlier standings were not stored for this save.' : ''}`}
      </AppText>
    );
  }
  const chips = simRaceChips(arc, model);
  return (
    <View style={{ gap: spacing.sm }}>
      <SimRaceChart model={model} height={height} />
      <View style={common.wrapRow} accessibilityLabel="Chart legend">
        {chips.map((c) => {
          const color = roleColor(c.role, colors);
          return (
            <View key={c.key} style={[styles.pill, { borderColor: withAlpha(color, 0.45) }]}>
              <View style={{ width: 8, height: 8, borderRadius: 8, backgroundColor: color }} />
              <AppText style={[styles.pillText, { color }]}>{c.label}</AppText>
            </View>
          );
        })}
      </View>
      {model.note ? <AppText style={common.muted} testID="sim-race-note">{model.note}</AppText> : null}
    </View>
  );
}

/** The playoff picture: the rows around the cut (or the whole table), a chip per team, the engine's odds estimate and the dashed cut line. */
export function SimPictureList({ arc, window }: { arc: SimArc; window?: number }) {
  const { colors, common, styles } = useStyles();
  const rows = simPictureRows(arc, { window });
  return (
    <View accessibilityLabel="Playoff picture" testID="sim-picture">
      {rows.map((r) => (
        <Fragment key={r.team.team_id}>
          <View style={[styles.pictureRow, r.team.is_you && { backgroundColor: colors.accentMuted }]} testID="sim-picture-row">
            <AppText style={[styles.rank, { color: r.team.rank <= arc.playoff_spots ? colors.success : colors.textTertiary }]}>{String(r.team.rank)}</AppText>
            <SimTeamLogo name={r.team.name} seat={r.team.team_id} size="row" />
            <View style={common.grow}>
              <AppText style={common.bodyStrong}>{r.team.is_you ? 'You' : r.team.name}</AppText>
            </View>
            <AppText style={common.bodyStrong}>{`${r.team.wins}-${r.team.losses}${r.team.ties ? `-${r.team.ties}` : ''}`}</AppText>
            <View style={{ alignItems: 'flex-end', gap: 2 }}>
              <ToneBadge label={r.label} color={simToneColor(r.tone, colors)} size="xs" />
              {r.odds ? <AppText style={styles.caption}>{`${r.odds} odds`}</AppText> : null}
            </View>
          </View>
          {r.cutBelow && arc.picture.length > arc.playoff_spots ? (
            <View style={styles.cut} accessibilityElementsHidden>
              <View style={[styles.cutLine, { borderColor: colors.success }]} />
              <AppText style={[styles.caption, { color: colors.success, fontWeight: '800' }]}>Cut line</AppText>
            </View>
          ) : null}
        </Fragment>
      ))}
    </View>
  );
}

export function SimPathBlock({ arc }: { arc: SimArc }) {
  const { colors, common, styles } = useStyles();
  const path = simPathModel(arc);
  const line = simYourPathLine(arc);
  if (!path) return <AppText style={common.small}>The regular season is complete.</AppText>;
  return (
    <View style={{ gap: spacing.sm }}>
      <View style={styles.pathRow} testID="sim-path">
        {path.games.slice(0, 4).map((g) => (
          <View key={g.week} style={styles.pathCell}>
            <AppText style={styles.caption}>{`Wk ${g.week}`}</AppText>
            {g.bye ? null : <SimTeamLogo name={g.name} seat={g.team_id} size="row" />}
            <AppText style={[styles.caption, { color: colors.textPrimary, fontWeight: '700', textAlign: 'center' }]}>{g.bye ? 'Bye' : g.name}</AppText>
            {g.difficulty ? <ToneBadge label={g.difficulty} color={simToneColor(g.tone, colors)} size="xs" /> : null}
          </View>
        ))}
      </View>
      <AppText style={common.bodyStrong}>{`${path.line}${path.games.length > 4 ? ` · ${path.games.length - 4} more after these` : ''}`}</AppText>
      {line ? <AppText style={common.small}>{line}</AppText> : null}
      <AppText style={common.muted}>Difficulty is the opponent&apos;s rank in the table right now (top third hard, bottom third soft). Odds are the engine&apos;s estimate, not a simulation.</AppText>
    </View>
  );
}

export function SimFormRow({ arc }: { arc: SimArc }) {
  const { colors, common } = useStyles();
  const form = simFormModel(arc);
  if (!form) return null;
  return (
    <View style={{ gap: 6 }} testID="sim-form">
      <View style={{ flexDirection: 'row', gap: 6 }} accessibilityLabel="Your last results">
        {form.letters.map((l) => {
          const color = simToneColor(l.tone, colors);
          return (
            <View key={l.week} accessible accessibilityLabel={l.title} style={{ width: 28, height: 28, borderRadius: radii.md, borderWidth: 2, borderColor: withAlpha(color, 0.6), alignItems: 'center', justifyContent: 'center' }}>
              <AppText style={{ color, fontSize: FS.label, fontWeight: '800' }}>{l.letter}</AppText>
            </View>
          );
        })}
      </View>
      {form.runs ? <AppText style={common.muted}>{form.runs}</AppText> : null}
    </View>
  );
}

/** The week's awards: glyph, a face (player) or crest (team), the award name, who and the fact behind it. */
export function SimAwardsList({ awards, youId, onOpenPlayer }: { awards: readonly SimWeekAward[]; youId?: string | null; onOpenPlayer?: (p: SimGamePlayer) => void }) {
  const { colors, common, styles } = useStyles();
  const rows = simAwardRows(awards, youId);
  if (rows.length === 0) return null;
  return (
    <View style={{ gap: spacing.sm }} accessibilityLabel="Weekly awards" testID="sim-awards">
      {rows.map((r) => (
        <View key={r.key} style={[styles.award, { borderColor: r.isYou ? withAlpha(colors.premium, 0.55) : colors.border }]} testID="sim-award">
          <SimGlyph name={r.glyph} color={colors.premium} size={18} />
          {r.award.player ? <SimFace player={r.award.player} size={40} onOpen={onOpenPlayer} /> : <SimTeamLogo name={r.award.team_name} seat={r.award.team_id} size="row" />}
          <View style={common.grow}>
            <AppText style={[styles.eyebrow, { color: colors.premium }]}>{r.title}</AppText>
            <AppText style={[common.bodyStrong, { fontSize: FS.bodyLg }]}>{r.who}</AppText>
            <AppText style={common.small}>{r.detail}</AppText>
          </View>
        </View>
      ))}
    </View>
  );
}

/** The rivalry badge: only after two meetings; says since when the head-to-head has been recorded. */
export function SimRivalryCard({ arc, youName, youId }: { arc: SimArc; youName: string; youId?: string | null }) {
  const { colors, common, styles } = useStyles();
  const rival = simRivalryModel(arc);
  if (!rival) {
    return (
      <AppText style={common.small} testID="sim-rivalry-none">
        {`${arc.rivals.length ? 'A rivalry starts at a second meeting.' : 'No head-to-head recorded yet.'} ${simSinceLine(arc.rivals_since, 'Head to head recorded')}.`}
      </AppText>
    );
  }
  const color = colors.catNextWeek;
  return (
    <View style={[styles.rivalry, { borderColor: withAlpha(color, 0.5) }]} testID="sim-rivalry">
      <View style={common.rowBetween}>
        <AppText style={[styles.eyebrow, { color }]}>Rivalry</AppText>
        <ToneBadge label={rival.series} color={color} size="xs" />
      </View>
      <View style={common.rowBetween}>
        <SimTeamIdentity name={youName} seat={youId} size="row" stacked bold={false} fontSize={13} />
        <AppText style={{ color, fontSize: FS.title, fontWeight: '800' }}>vs</AppText>
        <SimTeamIdentity name={rival.opponent.name} seat={rival.opponent.team_id} size="row" stacked bold={false} fontSize={13} />
      </View>
      <View style={common.wrapRow}>
        {rival.chips.map((c) => (
          <View key={c} style={[styles.pill, { borderColor: colors.border }]}>
            <AppText style={[styles.pillText, { color: colors.textSecondary }]}>{c}</AppText>
          </View>
        ))}
      </View>
      <AppText style={common.muted}>{rival.since}</AppText>
    </View>
  );
}

/** Everything the full arc screen shows, in one scroll: the race, the picture, your path, form, awards history and rivalry. */
export function SimSeasonArcBody({ arc, youName, youId, onOpenPlayer }: { arc: SimArc; youName: string; youId?: string | null; onOpenPlayer?: (p: SimGamePlayer) => void }) {
  const { colors, common, styles } = useStyles();
  return (
    <View style={{ gap: spacing.md }} testID="sim-arc-screen">
      <GlassCard open>
        <View style={common.rowBetween}>
          <AppText style={[styles.eyebrow, { color: colors.accent }]}>The race</AppText>
          <AppText style={common.muted}>Rank after each week</AppText>
        </View>
        <SimRaceBlock arc={arc} height={190} />
      </GlassCard>
      <GlassCard open>
        <AppText style={[styles.eyebrow, { color: colors.accent }]}>Playoff picture</AppText>
        <SimPictureList arc={arc} />
      </GlassCard>
      <GlassCard open>
        <AppText style={[styles.eyebrow, { color: colors.accent }]}>Your path</AppText>
        <SimFormRow arc={arc} />
        <SimPathBlock arc={arc} />
      </GlassCard>
      <GlassCard open>
        <View style={common.rowBetween}>
          <AppText style={[styles.eyebrow, { color: colors.accent }]}>Awards</AppText>
          <AppText style={common.muted}>{simSinceLine(arc.awards_since, 'Recorded')}</AppText>
        </View>
        {arc.awards.length === 0 ? (
          <AppText style={common.small}>Awards start with the next week you play; earlier weeks were not recorded.</AppText>
        ) : (
          arc.awards.map((a) => (
            <View key={`${a.season_no}-${a.week}`} style={{ gap: spacing.xs }}>
              <AppText style={[common.muted, { fontWeight: '800' }]}>{`Week ${a.week}`}</AppText>
              <SimAwardsList awards={a.items} youId={youId} onOpenPlayer={onOpenPlayer} />
            </View>
          ))
        )}
      </GlassCard>
      <GlassCard open>
        <SimRivalryCard arc={arc} youName={youName} youId={youId} />
        {arc.rivals.map((r) => (
          <View key={r.team_id} style={common.rowBetween}>
            <AppText style={[common.bodyStrong, common.grow]}>{r.name}</AppText>
            <AppText style={common.small}>{`${r.w}-${r.l}${r.t ? `-${r.t}` : ''}`}</AppText>
          </View>
        ))}
      </GlassCard>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    eyebrow: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.1 },
    caption: { fontSize: FS.caption, color: colors.textTertiary },
    pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: spacing.xs },
    pillText: { fontSize: FS.label, fontWeight: '800' },
    pictureRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 6, paddingHorizontal: spacing.xs, borderRadius: radii.md },
    rank: { width: 20, fontSize: FS.body, fontWeight: '800' },
    cut: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 2 },
    cutLine: { flex: 1, height: 0, borderTopWidth: 2, borderStyle: 'dashed', opacity: 0.7 },
    pathRow: { flexDirection: 'row', gap: spacing.sm },
    pathCell: { flex: 1, alignItems: 'center', gap: 6, paddingVertical: spacing.sm, paddingHorizontal: spacing.xs, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border },
    award: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, borderRadius: radii.md, borderWidth: 1 },
    rivalry: { gap: spacing.sm, padding: spacing.sm, borderRadius: radii.md, borderWidth: 1 },
  });
}
