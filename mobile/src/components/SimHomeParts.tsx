import React, { useContext, useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import HoldWhileClosing from './HoldWhileClosing';
import AppText from './AppText';
import Delta from './Delta';
import Button from './Button';
import GlassCard from './GlassCard';
import ListRow from './ListRow';
import PlayerAvatar from './PlayerAvatar';
import PlayerName from './PlayerName';
import { SimAchievementBadge, useAchievementColor } from './SimAchievements';
import { SimRaceBlock } from './SimArcParts';
import { SimPlayerChip, SimProgressBar, SimSheet, SimTeamLink, SimTeamOpenContext, simToneColor } from './SimGameParts';
import ScoreCard from './ScoreCard';
import { scoreCardView } from '../lib/scoreCard';
import { SimScoreCrest, SimTeamLogo } from './SimTeamIdentity';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { simHeadshotId, type SimArc, type SimGamePlayer, type SimTransactionPlayer } from '../lib/simGame';
import { simStreakText, simFeedOpenLabel, simFeedRowView, simFeedTarget, type SimArcModel, type SimChip, type SimFeedItem, type SimHeroModel, type SimMilestoneModel, type SimThisWeekModel } from '../lib/simHomeView';
import { FS, radii, spacing, type ThemeColors } from '../theme';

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
        {caption ? <AppText style={{ fontSize: FS.caption, color: captionColor ?? colors.textTertiary }}>{caption}</AppText> : null}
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
  const body = (
    <View style={styles.heroRow}>
      <SimTeamLogo name={model.name} seat={model.team_id} size="sheet" label />
      <View style={styles.grow}>
        <AppText style={[styles.eyebrow, { color: colors.accent }]}>{model.eyebrow}</AppText>
        <AppText style={styles.heroName} accessibilityRole="header">{model.name}</AppText>
        <View style={styles.chips}>
          {model.streak ? <View testID="sim-hero-streak"><ToneBadge label={simStreakText(model.streak.signed)} color={model.streak.signed > 0 ? colors.success : colors.warning} /></View> : null}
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
    <GlassCard open primary testID="sim-identity-hero">
      {onOpen ? (
        <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`${model.name}. Open team page`}>{body}</Pressable>
      ) : (
        body
      )}
    </GlassCard>
  );
}

/** A Fantasy Sim crest as the team-sheet tap target (the screen's SimTeamOpenContext); a plain crest with no team to open. */
export function SimCrestTap({ teamId, name, size }: { teamId: string | null | undefined; name: string; size: number }) {
  const open = useContext(SimTeamOpenContext);
  const crest = <SimScoreCrest name={name} seat={teamId} size={size} />;
  if (!open || !teamId) return crest;
  return (
    <Pressable onPress={() => open(teamId)} accessibilityRole="button" accessibilityLabel={`${name}. Open team`} style={{ minWidth: 44, minHeight: 44, justifyContent: 'center' }}>
      {crest}
    </Pressable>
  );
}

/** The team name (and record) as the same tap target; plain with no team to open. */
export function SimNameTap({ teamId, name, children }: { teamId: string | null | undefined; name: string; children: ReactNode }) {
  const open = useContext(SimTeamOpenContext);
  if (!open || !teamId) return <>{children}</>;
  return (
    <Pressable onPress={() => open(teamId)} accessibilityRole="button" accessibilityLabel={`${name}. Open team`} style={{ minHeight: 44, justifyContent: 'center' }}>
      {children}
    </Pressable>
  );
}

/** This week's game card: the shared score card (both crests, scores, win chance), the top projected starters' faces, Set lineup and Matchup. */
export function SimThisWeekCard({ model, youName, youId, onOpenPlayer, onSetLineup, onMatchup, playsAt, note }: { model: SimThisWeekModel; youName: string; youId?: string | null; onOpenPlayer: (player: SimGamePlayer) => void; onSetLineup: () => void; onMatchup: () => void; /** A shared league: when the game plays ("Plays 9:05 AM"), top right. */ playsAt?: string; /** A shared league: the one quiet line under the buttons. */ note?: string }) {
  const { colors, styles } = useStyles();
  if (model.bye || !model.opponentName) {
    return (
      <GlassCard open testID="sim-this-week">
        <AppText style={[styles.eyebrow, { color: colors.warning }]}>{`Week ${model.week} · Bye`}</AppText>
        <AppText style={styles.small}>You do not play this week. Use it to work the wire and your trades.</AppText>
      </GlassCard>
    );
  }
  // No projection from the server: no win bar and no percentage, and no score is made up.
  const pct = model.winProb == null ? null : Math.round(model.winProb * 100);
  const oppName = model.opponentName;
  const view = scoreCardView({
    week: `${model.playoff ? 'Playoffs · ' : ''}Week ${model.week}`,
    status: [model.playoff ? null : model.tag, playsAt].filter(Boolean).join(' · ') || null,
    mineScore: model.youScore,
    theirsScore: model.oppScore,
    winPercent: pct,
    basis: model.scoreBasis,
    mineName: 'You',
    theirsName: oppName,
  });
  return (
    <GlassCard open testID="sim-this-week">
      <View style={styles.gap}>
        <ScoreCard
          view={view}
          mine={{ name: 'You', record: model.youRecord, crest: (size) => <SimScoreCrest name={youName} seat={youId} size={size} /> }}
          theirs={{
            name: oppName,
            record: model.oppRecord,
            crest: (size) => <SimCrestTap teamId={model.opponentId} name={oppName} size={size} />,
            wrapName: (content) => <SimNameTap teamId={model.opponentId} name={oppName}>{content}</SimNameTap>,
          }}
          emptyText="Not played yet"
          testIDs={{ root: 'sim-this-week-card', win: 'sim-this-week-win', status: 'sim-this-week-plays' }}
        />
        {model.faces.length > 0 ? (
          <View style={styles.facesBlock} testID="sim-this-week-faces">
            <View style={styles.faces}>
              {model.faces.map((p) => <SimFace key={p.id} player={p} size={40} onOpen={onOpenPlayer} />)}
            </View>
            <AppText style={styles.small}>{model.facesLabel}</AppText>
          </View>
        ) : null}
        <View style={styles.buttons}>
          <View style={styles.grow}><Button label="Set lineup" onPress={onSetLineup} /></View>
          <View style={styles.grow}><Button label="Matchup" variant="secondary" onPress={onMatchup} /></View>
        </View>
        {note ? <AppText style={[styles.caption, { textAlign: 'center' }]} testID="sim-this-week-note">{note}</AppText> : null}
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
export function SimFeedRow({ item, names, onOpen, last = false, showWeek = false }: { item: SimFeedItem; names: Record<string, string>; onOpen?: (item: SimFeedItem) => void; last?: boolean; showWeek?: boolean }) {
  const { colors } = useStyles();
  const p = item.players[0];
  const id = item.score?.winnerId ?? item.teamIds[0];
  const v = simFeedRowView(item, showWeek);
  return (
    <ListRow
      avatar={p ? <SimFace player={faceOf(p)} size={40} /> : <SimTeamLogo name={(id ? names[id] : undefined) ?? item.lead ?? 'Team'} seat={id} size="row" />}
      title={v.title}
      trailing={<ToneBadge label={v.badge} color={simToneColor(showWeek ? 'muted' : item.tone, colors)} />}
      onPress={onOpen ? () => onOpen(item) : undefined}
      accessibilityLabel={onOpen ? simFeedOpenLabel(item) : undefined}
      stackNarrow
      divider={!last}
      testID="sim-feed-row"
    />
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
      {items.map((item, i) => <SimFeedRow key={item.id} item={item} names={names} onOpen={open} last={i === items.length - 1} showWeek={showWeek} />)}
      <HoldWhileClosing>{story ? <SimFeedSheet item={story} names={names} onOpenPlayer={onOpenPlayer} onClose={() => setStory(null)} /> : null}</HoldWhileClosing>
    </>
  );
}

/** The "Around the league" preview on Home: three stories, each opening its story, and a link to the full feed. */
export function SimFeedPreview({ items, names, onOpenPlayer, onOpenTeam, onFull }: { items: SimFeedItem[]; names: Record<string, string>; onOpenPlayer: (player: SimGamePlayer) => void; onOpenTeam?: (teamId: string) => void; onFull: () => void }) {
  const { colors, styles } = useStyles();
  if (items.length === 0) return null;
  return (
    <GlassCard open testID="sim-home-feed">
      <View style={styles.between}>
        <AppText style={[styles.eyebrow, { color: colors.accent }]}>Around the league</AppText>
        <Button label="Full feed" variant="ghost" onPress={onFull} testID="sim-home-feed-full" />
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
    <GlassCard open testID="sim-season-arc">
      <View style={styles.between}>
        <AppText style={[styles.eyebrow, { color: colors.accent }]}>Season arc</AppText>
        {model.chip ? <SimChipPill chip={model.chip} /> : null}
      </View>
      <ListRow
        title={model.rank != null ? `#${model.rank}${model.line ? ` · ${model.line}` : ''}` : model.line}
        trailing={model.rankDelta ? <Delta value={model.rankDelta} hideFlat label={Math.abs(model.rankDelta) === 1 ? 'spot' : 'spots'} testID="sim-arc-delta" /> : undefined}
        onPress={onOpen}
        accessibilityLabel={`Season arc. ${model.rank != null ? `Rank ${model.rank}. ` : ''}${model.line}. Open the season arc`}
        divider={false}
      />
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
    <GlassCard open testID="sim-milestone">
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
    eyebrow: { fontSize: FS.label, fontWeight: '800', letterSpacing: 0.1 },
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
    facesBlock: { gap: spacing.xs },
    buttons: { flexDirection: 'row', gap: spacing.sm },
    milestone: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  });
}
