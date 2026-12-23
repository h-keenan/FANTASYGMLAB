import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import Delta from './Delta';
import GlassCard from './GlassCard';
import PlayerAvatar from './PlayerAvatar';
import PlayerName from './PlayerName';
import { SimAchievementBadge, useAchievementColor } from './SimAchievements';
import { SimRaceBlock } from './SimArcParts';
import PressableScale from './PressableScale';
import { SimPlayerChip, SimProgressBar, SimSheet, SimTeamLink, simToneColor } from './SimGameParts';
import { SimTeamLogo } from './SimTeamIdentity';
import ToneBadge, { withAlpha } from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { bandSimNoRedTone, percentBand } from '../lib/verdictTone';
import { simCrestSpec } from '../lib/simCrest';
import { simHeadshotId, type SimArc, type SimGamePlayer, type SimTransactionPlayer } from '../lib/simGame';
import { simFeedOpenLabel, simFeedTarget, type SimArcModel, type SimChip, type SimFeedItem, type SimHeroModel, type SimMilestoneModel, type SimThisWeekModel } from '../lib/simHomeView';
import { FS, radii, spacing, type ThemeColors } from '../theme';
import { Icon } from './Icon';

/** Fantasy Sim identity home (phase 1). Mirrors web-next components/SimHomeParts.tsx; the view models live in lib/simHomeView.ts. */

export function SimChipPill({ chip }: { chip: SimChip }) {
  const { colors } = useThemeMode();
  return <ToneBadge label={chip.label} color={simToneColor(chip.tone, colors)} />;
}

/** A player face (photo or fallback ring) that opens the player sheet when tapped. */
export function SimFace({ player, size = 44, onOpen }: { player: Pick<SimGamePlayer, 'id' | 'headshot_id' | 'name' | 'pos' | 'team'>; size?: number; onOpen?: (player: SimGamePlayer) => void }) {
  const avatar = <PlayerAvatar playerId={simHeadshotId(player)} name={player.name} position={player.pos} team={player.team} size={size} />;
  if (!onOpen) return avatar;
  return (
    <Pressable onPress={() => onOpen(player as SimGamePlayer)} accessibilityRole="button" accessibilityLabel={`${player.name}. Open player details`} style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
      {avatar}
    </Pressable>
  );
}

/** A face with the player's name (never ellipsized) and a meta line under it; `caption` is a small role word. */
export function SimFaceTile({ player, size = 52, meta, caption, captionColor, onOpen, row = false }: { player: Pick<SimGamePlayer, 'id' | 'headshot_id' | 'name' | 'pos' | 'team'>; size?: number; meta?: string; caption?: string; captionColor?: string; onOpen?: (player: SimGamePlayer) => void; row?: boolean }) {
  const { colors } = useThemeMode();
  return (
    <View style={{ flexDirection: row ? 'row' : 'column', alignItems: 'center', gap: spacing.xs, flexShrink: 1, minWidth: 0 }}>
      <View style={{ flexShrink: 0 }}><SimFace player={player} size={size} onOpen={onOpen} /></View>
      <View style={{ alignItems: row ? 'flex-start' : 'center', minWidth: 0, flexShrink: 1, flexGrow: row ? 1 : 0 }}>
        <PlayerName name={player.name} style={{ fontSize: FS.label, fontWeight: '800', color: colors.textPrimary, textAlign: row ? 'left' : 'center' }} />
        {caption ? <AppText style={{ fontSize: FS.caption, textTransform: 'uppercase', color: captionColor ?? colors.textTertiary }}>{caption}</AppText> : null}
        {meta ? <AppText style={{ fontSize: FS.caption, color: colors.textTertiary, textAlign: row ? 'left' : 'center' }}>{meta}</AppText> : null}
      </View>
    </View>
  );
}

function useStyles() {
  const { colors } = useThemeMode();
  return { colors, styles: useMemo(() => createStyles(colors), [colors]) };
}

/** The team-identity hero: crest, name, season and week, record, streak (Delta), rank and the playoff chip. */
export function SimHomeHero({ model, onOpen }: { model: SimHeroModel; onOpen?: () => void }) {
  const { colors, styles } = useStyles();
  const tint = simCrestSpec(model.name).primary;
  const body = (
    <View style={styles.heroRow}>
      <SimTeamLogo name={model.name} size="sheet" label />
      <View style={styles.grow}>
        <AppText style={[styles.eyebrow, { color: colors.accent }]}>{model.eyebrow}</AppText>
        <AppText style={styles.heroName} accessibilityRole="header">{model.name}</AppText>
        <View style={styles.chips}>
          {model.streak ? <Delta pill value={model.streak.signed} label={model.streak.signed > 0 ? 'W streak' : 'L streak'} testID="sim-hero-streak" /> : null}
          {model.rankLabel ? <ToneBadge label={model.rankLabel} color={colors.accent} /> : null}
          {model.playoff ? <SimChipPill chip={model.playoff} /> : null}
        </View>
      </View>
      {model.record ? (
        <View style={styles.recordCol}>
          <AppText style={styles.record} testID="sim-hero-record">{model.record}</AppText>
          <AppText style={[styles.eyebrow, { color: colors.textTertiary }]}>Record</AppText>
        </View>
      ) : null}
    </View>
  );
  return (
    <GlassCard primary style={{ backgroundColor: withAlpha(tint, 0.2) }} testID="sim-identity-hero">
      {onOpen ? (
        <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`${model.name}. Open team page`}>{body}</Pressable>
      ) : (
        body
      )}
    </GlassCard>
  );
}

/** This week's game card: both crests, win chance, the top projected starters' faces, Set lineup and Matchup. */
export function SimThisWeekCard({ model, youName, onOpenPlayer, onSetLineup, onMatchup }: { model: SimThisWeekModel; youName: string; onOpenPlayer: (player: SimGamePlayer) => void; onSetLineup: () => void; onMatchup: () => void }) {
  const { colors, styles } = useStyles();
  if (model.bye || !model.opponentName) {
    return (
      <GlassCard testID="sim-this-week">
        <AppText style={[styles.eyebrow, { color: colors.warning }]}>{`Week ${model.week} · Bye`}</AppText>
        <AppText style={styles.small}>You do not play this week. Use it to work the wire and your trades.</AppText>
      </GlassCard>
    );
  }
  const pct = model.winProb == null ? 50 : Math.round(model.winProb * 100);
  const band = bandSimNoRedTone(percentBand(pct));
  const tone = band;
  return (
    <GlassCard testID="sim-this-week">
      <View style={styles.gap}>
        <View style={styles.between}>
          <View style={styles.dotRow}>
            <View style={[styles.dot, { backgroundColor: simToneColor(tone, colors) }]} />
            <AppText style={[styles.eyebrow, { color: colors.success }]}>{model.playoff ? `Playoffs · Week ${model.week}` : `This week · Week ${model.week}`}</AppText>
          </View>
          {model.tag ? <ToneBadge label={model.tag} color={colors.premium} /> : null}
        </View>
        <View style={styles.vsRow}>
          <View style={styles.side}>
            <SimTeamLogo name={youName} size="card" />
            <View style={styles.grow}>
              <AppText style={styles.sideName} numberOfLines={1}>You</AppText>
              <AppText style={styles.caption}>{`proj ${(model.youProj ?? 0).toFixed(1)}`}</AppText>
            </View>
          </View>
          <View style={[styles.side, styles.sideRight]}>
            <View style={[styles.grow, { alignItems: 'flex-end' }]}>
              <AppText style={[styles.sideName, { textAlign: 'right' }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{model.opponentName}</AppText>
              <AppText style={styles.caption}>{`proj ${(model.oppProj ?? 0).toFixed(1)}`}</AppText>
            </View>
            <SimTeamLink teamId={model.opponentId} name={model.opponentName} size="card" hideName />
          </View>
        </View>
        {model.winLabel ? <View style={{ alignItems: 'center' }}><ToneBadge label={model.winLabel} color={simToneColor(tone, colors)} /></View> : null}
        <View style={[styles.track, { backgroundColor: colors.glassInset }]} accessibilityLabel={`${pct}% win chance`}>
          <View style={[styles.fill, { width: `${pct}%`, backgroundColor: simToneColor(tone, colors) }]} />
        </View>
        {model.faces.length > 0 ? (
          <View style={styles.faces} testID="sim-this-week-faces">
            {model.faces.map((p) => <SimFace key={p.id} player={p} size={40} onOpen={onOpenPlayer} />)}
            <AppText style={[styles.small, styles.grow]}>{`Your top ${model.faces.length} projected starters`}</AppText>
          </View>
        ) : null}
        <View style={styles.buttons}>
          <View style={styles.grow}><Button label="Set lineup" onPress={onSetLineup} /></View>
          <View style={styles.grow}><Button label="Matchup" variant="secondary" onPress={onMatchup} /></View>
        </View>
      </View>
    </GlassCard>
  );
}

function faceOf(p: SimTransactionPlayer): Pick<SimGamePlayer, 'id' | 'headshot_id' | 'name' | 'pos' | 'team'> {
  return { id: p.id, headshot_id: p.headshot_id, name: p.name, pos: p.pos, team: p.team ?? null };
}

/**
 * One compact line of the league feed, tappable as a whole: mark (first player's face, else the team crest), bold lead + text, kind chip and a
 * trailing chevron. The mark is not its own button here (no button inside a button): the row opens the story (simFeedTarget) and the story
 * sheet leads on to each player and team.
 */
export function SimFeedRow({ item, names, onOpen, first = false, showWeek = false }: { item: SimFeedItem; names: Record<string, string>; onOpen?: (item: SimFeedItem) => void; first?: boolean; showWeek?: boolean }) {
  const { colors, styles } = useStyles();
  const p = item.players[0];
  const id = item.score?.winnerId ?? item.teamIds[0];
  const body = (
    <>
      {p ? <SimFace player={faceOf(p)} size={40} /> : <SimTeamLogo name={(id ? names[id] : undefined) ?? item.lead ?? 'Team'} size="row" />}
      <AppText style={[styles.small, styles.grow, { color: colors.textSecondary }]}>
        {item.lead ? <AppText style={styles.bold}>{`${item.lead} `}</AppText> : null}
        {item.text}
      </AppText>
      <ToneBadge label={showWeek && item.week != null ? `Wk ${item.week}` : item.label} color={simToneColor(showWeek ? 'muted' : item.tone, colors)} />
      {onOpen ? <Icon name="chevron-right" size="sm" color={colors.textTertiary} /> : null}
    </>
  );
  const rowStyle = [styles.feedRow, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }];
  if (!onOpen) return <View style={rowStyle} testID="sim-feed-row">{body}</View>;
  return (
    <PressableScale onPress={() => onOpen(item)} accessibilityRole="button" accessibilityLabel={simFeedOpenLabel(item)} style={rowStyle} testID="sim-feed-row">
      {body}
    </PressableScale>
  );
}

/** The story behind a feed row: kind and week, the text, the teams, the score of an upset and every player (each opens its own sheet). */
export function SimFeedSheet({ item, names, onOpenPlayer, onClose }: { item: SimFeedItem; names: Record<string, string>; onOpenPlayer?: (player: SimGamePlayer) => void; onClose: () => void }) {
  const { colors, styles } = useStyles();
  const s = item.score;
  const teamIds = s ? [s.winnerId, s.loserId] : item.teamIds;
  return (
    <SimSheet title={`${item.label}${item.week != null ? ` · Week ${item.week}` : ''}`} onClose={onClose}>
      <View style={styles.gap} testID="sim-feed-sheet">
        <View style={styles.dotRow}>
          <ToneBadge label={item.label} color={simToneColor(item.tone, colors)} />
          {item.week != null ? <AppText style={styles.caption}>{`Week ${item.week}`}</AppText> : null}
        </View>
        <AppText style={styles.sideName}>{item.lead ? `${item.lead} ${item.text}`.trim() : item.text}</AppText>
        {teamIds.map((id) => (
          <View key={id} style={styles.between}>
            <SimTeamLink teamId={id} name={names[id] ?? 'Team'} size="row" />
            {s ? <AppText style={[styles.sideName, { color: id === s.winnerId ? colors.success : colors.textSecondary }]}>{(id === s.winnerId ? s.winnerPts : s.loserPts).toFixed(1)}</AppText> : null}
          </View>
        ))}
        {s ? <AppText style={styles.small}>{`#${s.winnerRank} in the standings beat #${s.loserRank}.`}</AppText> : null}
        {item.players.map((p) => (
          <View key={`${p.role}-${p.id}`} style={styles.dotRow}>
            <ToneBadge label={p.role} color={simToneColor(p.role === 'get' || p.role === 'add' ? 'success' : 'muted', colors)} size="xs" />
            <SimPlayerChip player={p} size={32} onOpen={onOpenPlayer} />
          </View>
        ))}
      </View>
    </SimSheet>
  );
}

/** Feed rows that each open their story: a player (an injury), a team (a streak) or the story sheet (trades, waivers, upsets). */
export function SimFeedList({ items, names, onOpenPlayer, onOpenTeam, showWeek = false }: { items: SimFeedItem[]; names: Record<string, string>; onOpenPlayer?: (player: SimGamePlayer) => void; onOpenTeam?: (teamId: string) => void; showWeek?: boolean }) {
  const [story, setStory] = useState<SimFeedItem | null>(null);
  const open = (item: SimFeedItem) => {
    const t = simFeedTarget(item);
    if (t.kind === 'player' && onOpenPlayer) onOpenPlayer(t.player as unknown as SimGamePlayer);
    else if (t.kind === 'team' && onOpenTeam) onOpenTeam(t.teamId);
    else setStory(item);
  };
  return (
    <>
      {items.map((item, i) => <SimFeedRow key={item.id} item={item} names={names} onOpen={open} first={i === 0} showWeek={showWeek} />)}
      {story ? <SimFeedSheet item={story} names={names} onOpenPlayer={onOpenPlayer} onClose={() => setStory(null)} /> : null}
    </>
  );
}

/** The "Around the league" preview on Home: three stories, each opening its story, and a link to the full feed. */
export function SimFeedPreview({ items, names, onOpenPlayer, onOpenTeam, onFull }: { items: SimFeedItem[]; names: Record<string, string>; onOpenPlayer: (player: SimGamePlayer) => void; onOpenTeam?: (teamId: string) => void; onFull: () => void }) {
  const { colors, styles } = useStyles();
  if (items.length === 0) return null;
  return (
    <GlassCard testID="sim-home-feed">
      <View style={styles.between}>
        <AppText style={[styles.eyebrow, { color: colors.accent }]}>Around the league</AppText>
        <PressableScale onPress={onFull} accessibilityRole="button" accessibilityLabel="Full feed" testID="sim-home-feed-full" style={{ minHeight: 44, justifyContent: 'center' }}>
          <AppText style={[styles.bold, { color: colors.accent }]}>Full feed <Icon name="chevron-right" size="sm" color={colors.accent} /></AppText>
        </PressableScale>
      </View>
      <SimFeedList items={items} names={names} onOpenPlayer={onOpenPlayer} onOpenTeam={onOpenTeam} />
    </GlassCard>
  );
}

/** Current standing, the margin over the playoff cut and (when the engine has two stored weeks) the rank-by-week race. Tap opens the full arc. */
export function SimArcCard({ model, arc, onOpen }: { model: SimArcModel; arc?: SimArc | null; onOpen: () => void }) {
  const { colors, styles } = useStyles();
  if (model.rank == null && !model.line) return null;
  return (
    <GlassCard testID="sim-season-arc">
      <View style={styles.between}>
        <AppText style={[styles.eyebrow, { color: colors.accent }]}>Season arc</AppText>
        {model.chip ? <SimChipPill chip={model.chip} /> : null}
      </View>
      <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`Season arc. ${model.rank != null ? `Rank ${model.rank}. ` : ''}${model.line}. Open the season arc`} style={styles.arcRow}>
        <View style={styles.dotRow}>
          {model.rank != null ? <AppText style={styles.record}>{`#${model.rank}`}</AppText> : null}
          <Delta value={model.rankDelta} hideFlat label={model.rankDelta != null && model.rankDelta !== 0 ? (Math.abs(model.rankDelta) === 1 ? 'spot' : 'spots') : undefined} testID="sim-arc-delta" />
        </View>
        <AppText style={[styles.small, styles.grow, { textAlign: 'right' }]}>{model.line}</AppText>
      </Pressable>
      {arc ? <SimRaceBlock arc={arc} /> : null}
    </GlassCard>
  );
}

/** A milestone from the existing achievements. */
export function SimMilestoneCard({ model }: { model: SimMilestoneModel }) {
  const { styles } = useStyles();
  const colorOf = useAchievementColor();
  const color = colorOf(model.achievement);
  return (
    <GlassCard testID="sim-milestone" style={{ borderColor: withAlpha(color, 0.45) }}>
      <View style={styles.milestone}>
        <SimAchievementBadge a={model.achievement} size={44} />
        <View style={styles.grow}>
          <AppText style={[styles.eyebrow, { color }]}>{model.eyebrow}</AppText>
          <AppText style={styles.sideName}>{model.name}</AppText>
          {model.next ? <AppText style={styles.small}>{model.next}</AppText> : null}
          {model.nextPct != null ? <SimProgressBar done={model.nextPct} total={100} tone="accent" label={`${Math.round(model.nextPct)}% of the way to the next badge`} /> : null}
        </View>
      </View>
    </GlassCard>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    grow: { flex: 1, minWidth: 0 },
    gap: { gap: spacing.md },
    between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    dotRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    dot: { width: 8, height: 8, borderRadius: 4 },
    eyebrow: { fontSize: FS.label, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase' },
    heroRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    heroName: { fontSize: FS.headline, fontWeight: '800', color: colors.textPrimary },
    chips: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.xs },
    recordCol: { alignItems: 'flex-end' },
    record: { fontSize: FS.display, fontWeight: '800', color: colors.textPrimary },
    small: { fontSize: FS.label, lineHeight: 18, color: colors.textSecondary },
    caption: { fontSize: FS.caption, color: colors.textTertiary },
    bold: { fontWeight: '800', color: colors.textPrimary },
    vsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    side: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    sideRight: { justifyContent: 'flex-end' },
    sideName: { fontSize: FS.titleSm, fontWeight: '800', color: colors.textPrimary },
    track: { height: 6, borderRadius: radii.pill, overflow: 'hidden' },
    fill: { height: 6, borderRadius: radii.pill },
    faces: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    buttons: { flexDirection: 'row', gap: spacing.sm },
    feedRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, minHeight: 56 },
    arcRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: spacing.md, minHeight: 44 },
    milestone: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  });
}
