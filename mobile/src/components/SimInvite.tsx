import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import { Icon } from './Icon';
import LeagueCrest from './LeagueCrest';
import PositionBadge from './PositionBadge';
import { SkeletonBlock, SkeletonRegion } from './Skeleton';
import { Surface } from './kit';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import {
  INVITE_COPY,
  INVITE_FEATURES,
  inviteCanJoin,
  inviteCanRetry,
  inviteFacts,
  inviteHostLine,
  inviteLeagueName,
  inviteSeats,
  inviteStateCopy,
  inviteView,
  type FeatureRow,
  type FeatureVisual,
  type SimInvite as SimInviteData,
  type SimInvitePreview,
} from '../lib/simInvite';
import { FS, radii, spacing, type ThemeColors } from '../theme';

const SEAT = 44;

/** The invite card's shape while the league is being read (web twin: web-next/src/components/invite/SimInvite.tsx InviteSkeleton). */
export function InviteSkeleton() {
  return (
    <SkeletonRegion label="league invite" style={{ gap: spacing.lg }}>
      <Surface variant="primary" padding="lg">
        <View style={{ gap: spacing.md }}>
          <SkeletonBlock width="40%" height={12} />
          <SkeletonBlock width="75%" height={28} />
          <SkeletonBlock width="90%" height={14} />
          <View style={{ flexDirection: 'row', gap: spacing.md }}>
            <SkeletonBlock width={SEAT} height={SEAT} radius={radii.pill} />
            <SkeletonBlock width={SEAT} height={SEAT} radius={radii.pill} />
            <SkeletonBlock width={SEAT} height={SEAT} radius={radii.pill} />
          </View>
          <SkeletonBlock height={48} radius={radii.sm} />
        </View>
      </Surface>
      <SkeletonBlock width="55%" height={24} />
      <SkeletonBlock height={140} radius={radii.lg} />
    </SkeletonRegion>
  );
}

function Row({ row, styles, colors }: { row: FeatureRow; styles: ReturnType<typeof createStyles>; colors: ThemeColors }) {
  const tone = row.tone === 'good' ? colors.success : row.tone === 'muted' ? colors.textTertiary : colors.textSecondary;
  return (
    <View style={styles.vRow}>
      <PositionBadge position={row.pos} />
      <AppText style={styles.vLabel} numberOfLines={1}>{row.label}</AppText>
      <AppText style={[styles.vNote, { color: tone }]}>{row.note}</AppText>
    </View>
  );
}

function Visual({ visual, styles, colors }: { visual: FeatureVisual; styles: ReturnType<typeof createStyles>; colors: ThemeColors }) {
  if (visual.kind === 'rows') {
    return <View style={styles.vStack}>{visual.rows.map((r) => <Row key={r.label} row={r} styles={styles} colors={colors} />)}</View>;
  }
  if (visual.kind === 'trade') {
    return (
      <View style={styles.vStack}>
        <View style={styles.vPair}>
          {[visual.give, visual.get].map((side) => (
            <View key={side.label} style={[styles.vRow, { flex: 1 }]}>
              <PositionBadge position={side.pos} />
              <AppText style={styles.vLabel} numberOfLines={1}>{side.label}</AppText>
            </View>
          ))}
        </View>
        <View style={styles.verdict}><AppText style={[styles.vLabel, { color: colors.success, textAlign: 'center' }]}>{visual.verdict}</AppText></View>
      </View>
    );
  }
  return (
    <View style={styles.vStack}>
      <View style={styles.scoreRow}>
        <View style={{ flexShrink: 1 }}>
          <AppText style={styles.vLabel} numberOfLines={1}>{visual.you.label}</AppText>
          <AppText style={styles.points}>{visual.you.points}</AppText>
        </View>
        <AppText style={styles.vNote}>{visual.middle}</AppText>
        <View style={{ flexShrink: 1, alignItems: 'flex-end' }}>
          <AppText style={styles.vLabel} numberOfLines={1}>{visual.them.label}</AppText>
          <AppText style={[styles.points, { color: colors.textSecondary }]}>{visual.them.points}</AppText>
        </View>
      </View>
      <View style={styles.bar}><View style={[styles.barFill, { width: `${visual.chance}%` }]} /></View>
      <AppText style={styles.vNote}>{visual.chanceText}</AppText>
    </View>
  );
}

/** "What is FantasyDesk?" and its four feature cards, drawn from native views and the shared position badge (web twin: InviteFeatures.tsx). */
export function InviteFeatures() {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.section}>
      <View style={{ gap: spacing.xs }}>
        <AppText style={styles.h2} accessibilityRole="header">{INVITE_COPY.whatTitle}</AppText>
        <AppText style={styles.body}>{INVITE_COPY.whatLine}</AppText>
      </View>
      {INVITE_FEATURES.map((f) => (
        <Surface key={f.key} padding="none">
          <View style={styles.visual} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Visual visual={f.visual} styles={styles} colors={colors} />
          </View>
          <View style={styles.featureText}>
            <AppText style={styles.h3} accessibilityRole="header">{f.title}</AppText>
            <AppText style={styles.body}>{f.body}</AppText>
          </View>
        </Surface>
      ))}
    </View>
  );
}

function Seats({ code, invite, styles, colors }: { code: string; invite: SimInviteData; styles: ReturnType<typeof createStyles>; colors: ThemeColors }) {
  return (
    <View style={styles.seats} accessible accessibilityLabel={`${invite.seats_filled ?? 0} of ${invite.teams ?? 0} seats taken`}>
      {inviteSeats(invite).map((s, i) =>
        s.open ? (
          <View key={s.key} style={styles.openSeat}><Icon name="plus" size="sm" color={colors.textTertiary} /></View>
        ) : (
          <LeagueCrest key={s.key} leagueId={`${code}-${i}`} name={s.name ?? '?'} size={SEAT} />
        ),
      )}
    </View>
  );
}

/**
 * What a signed-out person sees at fantasygmlab://join/CODE for a Fantasy Sim league: who invited them, the seats, the facts, one button to
 * make a free account and join, and what FantasyDesk is. `onAccount(asked)` takes them to the account step; `asked` is true when they came to
 * take the seat, so the join runs once they are back and signed in (components/friends/FriendInvite.tsx).
 * Web twin: web-next/src/components/invite/SimInvite.tsx. The words are lib/simInvite.ts, shared.
 */
export function SimInviteSignedOut({ code, onAccount }: { code: string; onAccount: (asked: boolean) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [preview, setPreview] = useState<SimInvitePreview | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void api.previewSimInvite(code).then((p) => {
      if (!cancelled) setPreview(p);
    });
    return () => {
      cancelled = true;
    };
  }, [code, attempt]);

  if (!preview) return <InviteSkeleton />;
  const view = inviteView(preview);
  const invite = preview.invite;
  const canJoin = inviteCanJoin(view);
  const state = inviteStateCopy(view, invite);

  const actions = (
    <View style={{ gap: spacing.sm }}>
      <Button label={canJoin ? INVITE_COPY.create : INVITE_COPY.createOnly} onPress={() => onAccount(canJoin)} />
      <Button label={INVITE_COPY.haveAccount} variant="ghost" onPress={() => onAccount(canJoin)} />
      {canJoin ? <AppText style={[styles.body, { textAlign: 'center' }]}>{INVITE_COPY.free}</AppText> : null}
    </View>
  );

  return (
    <View style={{ gap: spacing.xl }}>
      <Surface variant="primary" padding="lg" testID="invite-card">
        <View style={{ gap: spacing.lg }}>
          {view === 'open' && invite ? (
            <>
              <View style={{ gap: spacing.xs }}>
                <AppText style={styles.eyebrow}>{INVITE_COPY.eyebrow}</AppText>
                <AppText style={styles.h1} accessibilityRole="header" testID="invite-title">{inviteLeagueName(invite)}</AppText>
                <AppText style={styles.lead}>{inviteHostLine(invite)}</AppText>
              </View>
              <Seats code={code} invite={invite} styles={styles} colors={colors} />
              <View style={{ gap: spacing.sm }}>
                {inviteFacts(invite).map((f) => (
                  <View key={f.glyph} style={styles.fact}>
                    <Icon name={f.glyph} size="md" color={colors.accent} />
                    <AppText style={styles.factText}>
                      {f.strong ? <AppText style={styles.factStrong}>{f.strong} </AppText> : null}
                      {f.text}
                    </AppText>
                  </View>
                ))}
              </View>
            </>
          ) : (
            <>
              <View style={{ gap: spacing.xs }} accessibilityLiveRegion={view === 'offline' || view === 'busy' ? 'polite' : undefined}>
                <AppText style={styles.h1b} accessibilityRole="header" testID="invite-title">{state.title}</AppText>
                <AppText style={styles.lead}>{state.body}</AppText>
              </View>
              {invite && (view === 'full' || view === 'started') ? <Seats code={code} invite={invite} styles={styles} colors={colors} /> : null}
            </>
          )}
          {inviteCanRetry(view) ? (
            <Button label={INVITE_COPY.tryAgain} onPress={() => { setPreview(null); setAttempt((n) => n + 1); }} />
          ) : (
            actions
          )}
        </View>
      </Surface>
      <InviteFeatures />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    section: { gap: spacing.md },
    eyebrow: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 1.5, textTransform: 'uppercase', color: colors.accent },
    h1: { fontSize: FS.headline, fontWeight: '800', color: colors.textPrimary, flexShrink: 1 },
    h1b: { fontSize: FS.title, fontWeight: '800', color: colors.textPrimary, flexShrink: 1 },
    h2: { fontSize: FS.titleSm, fontWeight: '800', color: colors.textPrimary },
    h3: { fontSize: FS.body, fontWeight: '800', color: colors.textPrimary },
    lead: { fontSize: FS.body, color: colors.textSecondary, flexShrink: 1 },
    body: { fontSize: FS.bodySm, color: colors.textSecondary },
    seats: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
    openSeat: { width: SEAT, height: SEAT, borderRadius: radii.pill, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.textTertiary, alignItems: 'center', justifyContent: 'center' },
    fact: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    factText: { flex: 1, fontSize: FS.body, color: colors.textPrimary },
    factStrong: { fontWeight: '800' },
    visual: { padding: spacing.md },
    featureText: { padding: spacing.md, gap: spacing.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
    vStack: { gap: spacing.sm },
    vPair: { flexDirection: 'row', gap: spacing.sm },
    vRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radii.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
    vLabel: { flex: 1, fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
    vNote: { fontSize: FS.caption, fontWeight: '600', color: colors.textTertiary },
    verdict: { borderRadius: radii.md, borderWidth: 1, borderColor: colors.success, paddingVertical: spacing.sm, paddingHorizontal: spacing.md },
    scoreRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: spacing.sm },
    points: { fontSize: FS.title, fontWeight: '800', color: colors.textPrimary },
    bar: { height: spacing.sm, borderRadius: radii.pill, backgroundColor: colors.hairline, overflow: 'hidden' },
    barFill: { height: spacing.sm, borderRadius: radii.pill, backgroundColor: colors.accent },
  });
}
