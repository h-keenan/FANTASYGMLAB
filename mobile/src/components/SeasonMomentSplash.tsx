import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import PhotoRow from './PhotoRow';
import { SeasonWrapped } from './SeasonWrapped';
import { Sheet } from './Sheet';
import Tag from './Tag';
import TeamNameLink from './TeamNameLink';
import { closeOverlaysThen } from '../lib/afterOverlays';
import { useGmStance } from '../context/GmStanceContext';
import { useThemeMode } from '../context/ThemeModeContext';
import { api, type TeamStance } from '../lib/api';
import type { DirectionCheckinAction, DirectionCheckinPrompt } from '../lib/directionCheckin';
import {
  SEASON_MOMENT_COPY,
  STANCE_CHOICES,
  halfwayEyebrow,
  playoffsStartView,
  regularSeasonEndView,
  seasonMomentKey,
  seasonOverView,
  stanceChoice,
  type SeasonCalendar,
  type SeasonSplashKind,
  type SplashView,
  type StandingsFacts,
  type StanceValue,
} from '../lib/seasonMomentsView';
import { normalizeWrappedDeck, type WrappedDeck } from '../lib/wrapped';
import { radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * One season-moment splash (twin of web-next's SeasonMomentSplash; lib/seasonMomentsView.ts decides which is due): the halfway
 * direction question, regular season complete, playoffs start, season over. The shared Sheet, so it has a close control, swipes
 * down to dismiss and never blocks the app. Every way out records the answer once per user, league and season (same store as
 * web, so another device does not ask again). Picking a direction goes through GmStanceContext.setStance, the same write the
 * GM Plan uses, so the plan updates at once.
 */
export default function SeasonMomentSplash({
  leagueId,
  leagueName,
  kind,
  calendar,
  prompt,
  standings,
  onNavigate,
  onFinished,
}: {
  leagueId: string;
  leagueName: string;
  kind: SeasonSplashKind;
  calendar: SeasonCalendar;
  prompt: DirectionCheckinPrompt | null;
  standings: StandingsFacts | null;
  onNavigate: (name: string, params?: object) => void;
  onFinished: () => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { setStance } = useGmStance(leagueId);
  const key = seasonMomentKey(calendar.season ?? 0, kind);
  const [open, setOpen] = useState(true);
  const [wrapped, setWrapped] = useState<WrappedDeck | null>(null);
  const [rawWrapped, setRawWrapped] = useState<unknown>(undefined);
  const [selected, setSelected] = useState<StanceValue | null>(() => (stanceChoice(prompt?.stance)?.value as StanceValue | undefined) ?? null);
  const changed = useRef(false);
  const finishing = useRef(false);

  useEffect(() => {
    if (kind !== 'season_over') return;
    let cancelled = false;
    api
      .getLeagueWrapped(leagueId)
      .then((b) => {
        if (!cancelled) setRawWrapped(b.wrapped ?? null);
      })
      .catch(() => {
        if (!cancelled) setRawWrapped(null);
      });
    return () => {
      cancelled = true;
    };
  }, [kind, leagueId]);

  async function record(action: DirectionCheckinAction) {
    try {
      await api.answerDirectionCheckin(leagueId, key, action);
    } catch {
      // Only used to avoid asking again; the answer itself already took effect.
    }
  }

  // Close the sheet, then (once its native dismissal is really over) navigate and hand control back. Closing the sheet and
  // navigating in the same tick, or unmounting it through onFinished while it still slides out, makes iOS drop the dismissal
  // and leave a dead touch layer (lib/afterOverlays.ts). The ref stops the sheet's own close path (closeAll calls onClose) from
  // finishing a second time.
  function leave(then: () => void) {
    if (finishing.current) return;
    finishing.current = true;
    setOpen(false);
    closeOverlaysThen(then);
  }

  function finish(action: DirectionCheckinAction, then?: () => void) {
    if (finishing.current) return;
    void record(action);
    leave(() => {
      then?.();
      onFinished();
    });
  }

  const dismiss = () => finish(changed.current ? 'changed' : 'dismissed');

  const footer = (primary: string, onPrimary: () => void, foot?: string | null) => (
    <View style={styles.footer}>
      <Button label={primary} onPress={onPrimary} />
      <Button label={SEASON_MOMENT_COPY.notNow} variant="ghost" onPress={dismiss} />
      {foot ? <AppText style={styles.foot}>{foot}</AppText> : null}
    </View>
  );

  if (kind === 'halfway') {
    const choice = stanceChoice(selected);
    const pick = (value: StanceValue) => {
      if (value === selected) return;
      setSelected(value);
      setStance(value as TeamStance);
      changed.current = true;
    };
    return (
      <Sheet
        open={open}
        onClose={dismiss}
        title={SEASON_MOMENT_COPY.halfwayTitle}
        description={SEASON_MOMENT_COPY.halfwaySub}
        testID="season-moment-halfway"
        footer={footer(SEASON_MOMENT_COPY.halfwayPrimary, () => finish(changed.current ? 'changed' : 'kept', () => onNavigate('GmPlan', { leagueId, leagueName })), SEASON_MOMENT_COPY.halfwayFoot)}
      >
        <View style={styles.body}>
          <AppText style={styles.eyebrow}>{halfwayEyebrow(calendar.week, calendar.playoff_week_start)}</AppText>
          <View accessibilityRole="radiogroup" style={styles.choices}>
            {STANCE_CHOICES.map((c) => {
              const active = c.value === selected;
              return (
                <Pressable
                  key={c.value}
                  onPress={() => pick(c.value)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active }}
                  style={[styles.choice, active && styles.choiceActive]}
                >
                  <View style={[styles.radio, active && styles.radioActive]} />
                  <View style={styles.grow}>
                    <AppText style={styles.choiceLabel}>{c.label}</AppText>
                    <AppText style={styles.sub}>{c.tagline}</AppText>
                  </View>
                </Pressable>
              );
            })}
          </View>
          <Note styles={styles} label={SEASON_MOMENT_COPY.changesLabel} text={choice ? choice.changes : SEASON_MOMENT_COPY.halfwayPickFirst} />
        </View>
      </Sheet>
    );
  }

  let view: SplashView | null = null;
  if (kind === 'regular_season_end' && standings) view = regularSeasonEndView(calendar, standings);
  else if (kind === 'playoffs_start' && standings) view = playoffsStartView(calendar, standings);
  else if (kind === 'season_over' && rawWrapped !== undefined) view = seasonOverView(calendar, rawWrapped);

  const primary = () => {
    if (!view) return;
    if (kind === 'season_over') {
      const deck = normalizeWrappedDeck(rawWrapped);
      if (finishing.current) return;
      void record('kept');
      leave(() => {
        if (deck) setWrapped(deck);
        else onFinished();
      });
      return;
    }
    finish('kept', () => onNavigate(kind === 'playoffs_start' ? 'Matchup' : 'Teams', { leagueId, leagueName }));
  };

  if (wrapped) {
    return (
      <SeasonWrapped
        deck={wrapped}
        visible
        onClose={() => {
          setWrapped(null);
          onFinished();
        }}
      />
    );
  }
  if (!view) return null;

  return (
    <Sheet open={open} onClose={dismiss} title={view.title} description={view.sub || undefined} testID={`season-moment-${kind}`} footer={footer(view.primary, primary, view.foot)}>
      <View style={styles.body}>
        <AppText style={styles.eyebrow}>{view.eyebrow}</AppText>
        {view.tiles.length > 0 ? (
          <View style={styles.tiles}>
            {view.tiles.map((t) => (
              <View key={t.label} style={styles.tile}>
                <AppText style={[styles.tileValue, t.tone === 'positive' && { color: colors.success }]}>{t.value}</AppText>
                <AppText style={styles.sub}>{t.label}</AppText>
              </View>
            ))}
          </View>
        ) : null}
        {view.teams.length > 0 ? (
          <View style={styles.panel}>
            {view.teams.map((t, i) => (
              <View key={`${t.name}-${i}`} style={[styles.teamRow, i > 0 && styles.teamRowDivider]}>
                <View style={styles.grow}>
                  <TeamNameLink leagueId={leagueId} leagueName={leagueName} rosterId={t.rosterId} name={t.name} avatarId={t.avatarId} showAvatar avatarSize={44} />
                  <AppText style={styles.sub}>{t.sub}</AppText>
                </View>
                <Tag label={t.tag} tone={t.tagTone} />
              </View>
            ))}
          </View>
        ) : null}
        {view.player ? (
          <View style={[styles.panel, styles.mvp]}>
            <PhotoRow
              title={view.player.name}
              sub={SEASON_MOMENT_COPY.seasonOverMvpLabel}
              photo={{ playerId: view.player.playerId, name: view.player.name, position: view.player.position, team: view.player.team }}
              tags={view.player.position ? [{ label: view.player.position, tone: 'neutral' }] : undefined}
              last
            />
          </View>
        ) : null}
        {view.note ? <Note styles={styles} label={view.noteLabel ?? ''} text={view.note} /> : null}
      </View>
    </Sheet>
  );
}

function Note({ styles, label, text }: { styles: ReturnType<typeof createStyles>; label: string; text: string }) {
  return (
    <View style={[styles.panel, styles.note]}>
      {label ? <AppText style={styles.eyebrow}>{label}</AppText> : null}
      <AppText style={styles.choiceLabel}>{text}</AppText>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    body: { gap: spacing.md },
    grow: { flex: 1, minWidth: 0, gap: 2 },
    eyebrow: { fontSize: FS.caption, fontWeight: '800', color: colors.textTertiary },
    sub: { fontSize: FS.bodySm, color: colors.textSecondary },
    choices: { gap: spacing.sm },
    choice: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    choiceActive: { borderColor: colors.success, backgroundColor: colors.successMuted },
    choiceLabel: { fontSize: FS.bodyLg, fontWeight: '800', color: colors.textPrimary },
    radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: colors.borderStrong },
    radioActive: { borderColor: colors.success, backgroundColor: colors.success },
    tiles: { flexDirection: 'row', gap: spacing.sm },
    tile: { flex: 1, minWidth: 0, gap: spacing.xs, padding: spacing.md, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    tileValue: { fontSize: FS.title, fontWeight: '800', color: colors.textPrimary },
    panel: { borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    note: { padding: spacing.md, gap: spacing.xs },
    teamRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md },
    teamRowDivider: { borderTopWidth: 1, borderTopColor: colors.border },
    mvp: { paddingHorizontal: spacing.md },
    footer: { gap: spacing.sm },
    foot: { fontSize: FS.bodySm, color: colors.textSecondary, textAlign: 'center' },
  });
}
