import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import Delta from './Delta';
import { SimFace, SimFaceTile } from './SimHomeParts';
import SimReviewShareModal from './SimReviewShareModal';
import { SimProgressBar, createSimStyles, simToneColor, type SimCtx } from './SimGameParts';
import { withAlpha } from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { shareLink } from '../lib/shareLinks';
import { simGameDayModel, simWeekShareModel } from '../lib/simArcView';
import { simShowsProjections } from '../lib/simSource';
import { simFmtPts, type SimWeekRecap } from '../lib/simGame';
import { bandSimNoRedTone, percentBand } from '../lib/verdictTone';
import { FS, radii, spacing, type ThemeColors } from '../theme';

/**
 * The game-day detail under the result hero: the win chance going in, the top three performers with faces (points and points against
 * projection), the best single performance of the week (the engine stores no play-by-play, so it says so), and Share. Mirrors web-next
 * components/SimGameDay.tsx; the model is lib/simArcView.ts.
 */
export function SimGameDayRows({ recap, ctx, youName, inHero = false }: { recap: SimWeekRecap; ctx: SimCtx; youName: string; /** On the recap result page the hero already shows the win chance, the standings move and the top scorer: show only the performers. */ inHero?: boolean }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [sharing, setSharing] = useState(false);
  const youId = ctx.game.you?.team_id;
  const day = simGameDayModel(recap, youId);
  const shareModel = useMemo(() => simWeekShareModel(recap, youName, youId), [recap, youName, youId]);
  if (!day) return null;
  const winTone = day.winPct != null ? bandSimNoRedTone(percentBand(day.winPct)) : 'accent';
  return (
    <View style={{ gap: spacing.md, alignSelf: 'stretch' }} testID="sim-gameday">
      {!inHero && day.winPct != null ? (
        <View style={{ gap: 6 }} testID="gameday-winprob">
          <View style={common.rowBetween}>
            <AppText style={common.small}>Win probability going in</AppText>
            <AppText style={{ fontSize: FS.title, fontWeight: '800', color: simToneColor(winTone, colors) }}>{`${day.winPct}%`}</AppText>
          </View>
          <SimProgressBar done={day.winPct} total={100} tone={winTone} label={`${day.winPct}% win probability before the game`} />
        </View>
      ) : null}
      <View style={{ gap: spacing.sm }} testID="gameday-performers">
        <View style={common.rowBetween}>
          <AppText style={[styles.eyebrow, { color: colors.accent }]}>Top performers</AppText>
          <AppText style={common.muted}>{simShowsProjections(ctx.caps) ? 'Points vs projection' : 'Points'}</AppText>
        </View>
        {day.performers.map((p) => {
          const player = p.starter.player!;
          return (
            <View key={player.id} style={[styles.performer, { borderColor: colors.border }]} testID="gameday-performer">
              <View style={common.grow}>
                <SimFaceTile player={player} size={44} row meta={[player.pos, player.team].filter(Boolean).join(' · ')} onOpen={ctx.openPlayer} />
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <AppText style={{ fontSize: FS.headline, fontWeight: '800', color: colors.textPrimary }}>{simFmtPts(p.pts)}</AppText>
                {p.delta != null ? <Delta value={p.delta} decimals={1} epsilon={0.05} /> : null}
              </View>
            </View>
          );
        })}
      </View>
      {!inHero && day.top ? (
        <View style={[styles.top, { borderColor: withAlpha(colors.premium, 0.5) }]} accessibilityLabel="Top performance of the week" testID="gameday-top">
          <SimFace player={day.top.performer.starter.player!} size={52} onOpen={ctx.openPlayer} />
          <View style={common.grow}>
            <AppText style={[styles.eyebrow, { color: colors.premium }]}>Top performance of the week</AppText>
            <AppText style={[common.bodyStrong, { fontSize: FS.bodyLg }]}>{`${day.top.performer.starter.player!.name} · ${simFmtPts(day.top.performer.pts)} pts`}</AppText>
            {day.top.line ? <AppText style={common.small}>{day.top.line}</AppText> : null}
            <AppText style={common.muted}>The game keeps each player&apos;s weekly line, not play by play, so this is the best performance rather than a single play.</AppText>
          </View>
        </View>
      ) : null}
      {!inHero && day.chips.length ? (
        <View style={[common.wrapRow, { justifyContent: 'center' }]}>
          {day.chips.map((c) => (
            <View key={c} style={[styles.chip, { borderColor: withAlpha(colors.accent, 0.45) }]}>
              <AppText style={{ color: colors.accent, fontSize: FS.label, fontWeight: '800' }}>{c}</AppText>
            </View>
          ))}
        </View>
      ) : null}
      {shareModel ? (
        <>
          <Button label="Share result" variant="secondary" onPress={() => setSharing(true)} />
          <SimReviewShareModal
            visible={sharing}
            onClose={() => setSharing(false)}
            model={shareModel}
            sections={[]}
            title="Share your result"
            textLines={[`${shareModel.headline}: ${shareModel.subline}.`, '', 'Play Fantasy Sim on FantasyDesk.', shareLink('recap')]}
          />
        </>
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    eyebrow: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.8 },
    performer: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, borderRadius: radii.md, borderWidth: 1, backgroundColor: colors.surface },
    top: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, borderRadius: radii.md, borderWidth: 1, backgroundColor: colors.surface },
    chip: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  });
}
