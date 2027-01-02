import React, { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import AccentCard from './AccentCard';
import AppText from './AppText';
import PlayerAvatar from './PlayerAvatar';
import PositionBadge from './PositionBadge';
import TeamAvatar from './TeamAvatar';
import ScoreCard, { ScoreHeadline, type ScoreCardSide } from './ScoreCard';
import { leadHeadline } from '../lib/scoreCard';
import { PlayerTap } from './PlayerOpenContext';
import { Collapse } from './Presence';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { compactSummaryText, type CompactTone } from '../lib/compactModule';
import type { TabIconName } from '../lib/tabIcons';
import { EXPAND_ROW_MIN_HEIGHT, ExpandHeaderFace, ExpandPanel } from './ExpandHeader';
import { matchupTickerParts, type MatchupCardModel, type MatchupSwingPlayer } from '../lib/matchupModules';
import { playerSurname } from '../lib/playerNameDisplay';
import { feedAgeLabel, feedPointsLabel } from '../lib/liveFeed';
import { quietLabel, type LiveGame, type LivePlay } from '../lib/matchupLive';
import { type PlayerLeft, type PlayersLeft } from '../lib/matchupPlayersLeft';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import { Icon } from './Icon';

/**
 * THE matchup module (mirrors web-next/src/components/ui/MatchupModule.tsx; docs/ui-patterns.md, "Matchup hero and
 * ticker"). One model (`matchupCardModel`), two forms:
 *   MatchupHeroCard  the page form (Matchup screen, Fantasy Sim Home): week + live state, win chance chip, both
 *                    scores, the win bar, a projection / players-left line and two swing players with avatars.
 *                    Tapping a swing player opens the player peek.
 *   MatchupTicker    the compact form for stacks, one tap to the Matchup screen.
 * Cyan / neutral only, gold never.
 */

function toneColor(tone: 'success' | 'warning' | 'danger' | 'accent', colors: ThemeColors): string {
  return tone === 'success' ? colors.success : tone === 'danger' ? colors.danger : tone === 'warning' ? colors.warning : colors.accent;
}

/** The row width (pt) two swing players need side by side: 2 x 136pt and the gap. */
const SWING_TWO_UP_MIN = 280;

/** The widest-range player still to play on each side, with avatars; tapping one opens the player peek. Shared by the Matchup hero and Today's matchup card. */
export function SwingPlayers({ swing, onOpenPlayer }: { swing: MatchupSwingPlayer[]; onOpenPlayer?: (player: MatchupSwingPlayer) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  // Two side by side while each half is 136pt or more (whole surnames beside the photo, web: `.swing-list`); otherwise one under the other.
  const [rowW, setRowW] = useState(0);
  const stacked = rowW > 0 && rowW < SWING_TWO_UP_MIN;
  return (
    <>
        {swing.length > 0 ? (
          <View style={styles.swing} testID="matchup-swing">
            <AppText style={styles.swingTitle}>Swing players</AppText>
            <View style={[styles.swingRow, stacked && styles.swingRowStacked]} onLayout={(e) => setRowW(Math.round(e.nativeEvent.layout.width))}>
              {swing.map((p) => {
                const body = (
                  <>
                    <PlayerAvatar playerId={p.playerId} name={p.name} position={p.position} team={p.team} tier={p.tier} size={36} />
                    <View style={styles.swingText}>
                      <View style={styles.swingName}>
                        <AppText style={styles.swingNameText}>{playerSurname(p.name) || p.name}</AppText>
                        {p.position ? <PositionBadge position={p.position} /> : null}
                      </View>
                      <AppText style={[styles.swingLabel, { color: p.side === 'mine' ? colors.accent : colors.textSecondary }]} numberOfLines={1}>
                        {p.label}
                      </AppText>
                    </View>
                  </>
                );
                return (
                  <PlayerTap key={p.key} player={{ id: p.playerId, name: p.name, position: p.position }} onOpen={onOpenPlayer ? () => onOpenPlayer(p) : undefined} style={[styles.swingItem, stacked && styles.swingItemStacked]}>
                    <View style={styles.swingItemInner} testID="matchup-swing-player">
                      {body}
                    </View>
                  </PlayerTap>
                );
              })}
            </View>
          </View>
        ) : null}
    </>
  );
}

/** What the live sections read; built by the screen (mirrors web MatchupLiveSections). */
export interface MatchupLiveSections {
  live: boolean;
  games: LiveGame[];
  plays: LivePlay[];
  ageSeconds: number | null;
  projectedLine: string | null;
  projected: { mine: string; opponent: string } | null;
  /** Starters still to play (both sides); the Games row's value chip. */
  playersLeft?: number | null;
  /** The starters still to play on both rosters (faces, clock, points or projection): the Players left module. */
  left?: PlayersLeft | null;
}

function SectionRow({ id, title, icon, tone, summary, value, valueTone, children, defaultOpen = false }: { id: string; title: string; icon: TabIconName; tone?: CompactTone; summary: string; value?: string | null; valueTone?: CompactTone; children: ReactNode; defaultOpen?: boolean }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(defaultOpen);
  return (
    <View style={styles.swing} testID={`matchup-section-${id}`}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}: ${summary}${value ? `, ${value}` : ''}. ${open ? 'Collapse' : 'Expand'}`}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((v) => !v)}
        style={[styles.bigHeader, { gap: spacing.md, minHeight: EXPAND_ROW_MIN_HEIGHT }]}
        testID={`matchup-section-${id}-toggle`}
      >
        <ExpandHeaderFace icon={icon} tone={tone} title={title} summary={summary} value={value} valueTone={valueTone} open={open} />
      </Pressable>
      <Collapse open={open} style={{ paddingBottom: spacing.sm }}><ExpandPanel>{children}</ExpandPanel></Collapse>
    </View>
  );
}

function LeftRow({ p }: { p: PlayerLeft }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const live = p.status === 'live';
  const figure = p.points != null ? p.points.toFixed(1) : p.projected != null ? p.projected.toFixed(1) : '-';
  return (
    <PlayerTap player={{ id: p.playerId ?? undefined, name: p.name, position: p.position, tier: p.tier }}>
      <View style={styles.bigRow} testID="matchup-left-player">
        <PlayerAvatar playerId={p.playerId ?? ''} tier={p.tier} size={32} name={p.name} position={p.position} team={p.team} />
        <View style={styles.swingText}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
            <AppText style={styles.swingNameText}>{playerSurname(p.name) || p.name}</AppText>
            {p.position ? <PositionBadge position={p.position} /> : null}
          </View>
          <AppText style={[styles.detail, live && { color: colors.success }]} numberOfLines={1}>{p.clock ?? 'Not started'}</AppText>
        </View>
        <AppText style={[styles.bigPoints, { color: p.points != null ? colors.textPrimary : colors.textTertiary }]}>{figure}</AppText>
      </View>
    </PlayerTap>
  );
}

function PlayersLeftBody({ left, mineName, opponentName }: { left: PlayersLeft; mineName: string; opponentName: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const side = (title: string, list: PlayerLeft[]) => (
    <View>
      <AppText style={styles.swingLabel}>{title}</AppText>
      {list.length === 0 ? <AppText style={styles.detail}>Everyone has played</AppText> : list.map((p) => <LeftRow key={p.key} p={p} />)}
    </View>
  );
  return (
    <View testID="matchup-players-left">
      {side(mineName, left.mine)}
      {side(opponentName, left.opponent)}
    </View>
  );
}

function leftSummary(left: PlayersLeft, mineName: string, opponentName: string): string {
  const parts = [`${mineName} ${left.mine.length} · ${opponentName} ${left.opponent.length}`];
  if (left.liveGames > 0) parts.push(`${left.clock ? `${left.clock} · ` : ''}${left.liveGames} ${left.liveGames === 1 ? 'game' : 'games'} live`);
  return parts.join(' · ');
}

function signedMargin(n: number): string | null {
  if (!Number.isFinite(n)) return null;
  return Math.abs(n) < 0.05 ? 'Even' : `${n > 0 ? '+' : '-'}${Math.abs(n).toFixed(1)}`;
}

/**
 * Compact, tap-to-expand sections inside the top Matchup module (mirrors web MatchupLiveSectionsView): Win odds,
 * Projected finals, Games (real clock) and Plays (server big plays + client-derived feed, one list). Replaces the
 * separate big-play line and Live feed card. Green only for you; the opponent's plays are neutral, never red.
 */
export function MatchupLiveSectionsView({ model, sections, mineName, opponentName }: { model: MatchupCardModel; sections: MatchupLiveSections; mineName: string; opponentName: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  const { plays, games } = sections;
  const realPlays = plays.filter((p) => !p.soFar);
  const liveGame = games.find((g) => g.live);
  const playsSummary = plays.length === 0 ? quietLabel(sections.ageSeconds) : realPlays.length > 0 ? `${playerSurname(realPlays[0].name) || realPlays[0].name} · ${realPlays[0].detail}` : `${plays.length} so far`;
  return (
    <View testID="matchup-live-sections">
      {model.win ? (
        <SectionRow id="odds" title="Win odds" icon="odds" tone="accent" summary={model.win.word}>
          <AppText style={styles.detail}>
            {sections.live ? 'Updates as the games play: points so far plus what each player has left, on the real game clock.' : "Based on this week's projections."}
          </AppText>
        </SectionRow>
      ) : null}
      {sections.projected ? (
        <SectionRow id="projected" title="Projected finals" icon="trends" tone="success" summary={`${mineName} ${sections.projected.mine} · ${opponentName} ${sections.projected.opponent}`} value={signedMargin(Number(sections.projected.mine) - Number(sections.projected.opponent))}>
          <View style={styles.scores}>
            <View style={styles.side}><AppText style={styles.detail}>{mineName}</AppText><AppText style={styles.swingNameText}>{sections.projected.mine}</AppText></View>
            <View style={[styles.side, styles.sideEnd]}><AppText style={styles.detail}>{opponentName}</AppText><AppText style={styles.swingNameText}>{sections.projected.opponent}</AppText></View>
          </View>
          {sections.projectedLine ? <AppText style={styles.detail}>{sections.projectedLine}</AppText> : null}
        </SectionRow>
      ) : null}
      {sections.left ? (
        <SectionRow id="left" title="Players left" icon="games" tone="accent" summary={leftSummary(sections.left, mineName, opponentName)} value={`${sections.left.mine.length} vs ${sections.left.opponent.length}`}>
          <PlayersLeftBody left={sections.left} mineName={mineName} opponentName={opponentName} />
        </SectionRow>
      ) : null}
      {games.length > 0 ? (
        <SectionRow id="games" title="Games" icon="games" tone="muted" summary={[liveGame?.clock ? `${liveGame.clock} · ${games.filter((g) => g.live).length} live` : `${games.length} played`, sections.playersLeft ? `${sections.playersLeft} players left` : null].filter(Boolean).join(' · ')} value={sections.playersLeft ? `${sections.playersLeft} left` : null} defaultOpen={Boolean(liveGame)}>
          {games.map((g) => (
            <View key={g.key} testID="matchup-game">
              <View style={styles.bigRow}>
                <AppText style={[styles.swingNameText, { flex: 1 }]}>{g.score}</AppText>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  {g.live ? <Icon name="dot" size="sm" color={colors.success} /> : null}
                  <AppText style={[styles.swingLabel, { color: g.live ? colors.success : colors.textTertiary }]}>{g.clock ?? ''}</AppText>
                </View>
              </View>
              {g.situation ? <AppText style={styles.detail}>{g.situation}</AppText> : null}
            </View>
          ))}
        </SectionRow>
      ) : null}
      {sections.live || plays.length > 0 ? (
        <SectionRow id="plays" title="Plays" icon="feed" tone="accent" value={plays.length > 0 ? String(plays.length) : null} summary={playsSummary} defaultOpen={realPlays.length > 0}>
          {plays.length === 0 ? (
            <AppText style={styles.detail} testID="matchup-plays-quiet">{quietLabel(sections.ageSeconds)}</AppText>
          ) : (
            plays.map((play) => {
              const mine = play.side === 'mine';
              const meta = [play.clock, play.soFar ? 'so far' : feedAgeLabel(play.at, now), play.approx && !play.soFar ? 'approx.' : null, `for ${mine ? mineName : opponentName}`].filter(Boolean).join(' · ');
              return (
                <PlayerTap key={play.id} player={{ id: play.playerId ?? undefined, name: play.name }}>
                <View style={styles.bigRow} testID="matchup-big-play-item">
                  <PlayerAvatar playerId={play.playerId ?? ''} size={32} name={play.name} />
                  <View style={styles.swingText}>
                    <AppText style={styles.swingNameText}>{`${playerSurname(play.name) || play.name} · ${play.detail}`}</AppText>
                    <AppText style={styles.detail}>{meta}</AppText>
                  </View>
                  <AppText style={[styles.bigPoints, { color: mine && play.points >= 0 ? colors.success : colors.textSecondary }]} testID="matchup-big-play-points">
                    {feedPointsLabel(play.points)}
                  </AppText>
                </View>
                </PlayerTap>
              );
            })
          )}
          <AppText style={styles.detail}>Built from score changes between refreshes, so times are when we noticed.</AppText>
        </SectionRow>
      ) : null}
    </View>
  );
}

export function MatchupHeroCard({
  model,
  sides: sidesProp,
  onOpenPlayer,
  action,
  liveSections,
  testID = 'matchup-hero',
  bare = false,
  headline = false,
  children,
}: {
  model: MatchupCardModel;
  /** Both crests and names as tap targets (the team sheet); built by the screen (matchupScoreSides, SimCrestTap). */
  sides?: { mine: ScoreCardSide; theirs: ScoreCardSide };
  /** Avatar tap: opens the player peek. */
  onOpenPlayer?: (player: MatchupSwingPlayer) => void;
  /** The one primary action ("Open lineup"). */
  action?: ReactNode;
  /** Live sections (Matchup screen only): Win odds, Projected finals, Games, Plays; absent elsewhere. */
  liveSections?: MatchupLiveSections;
  testID?: string;
  /** Render the body without its own card, for placing inside a CompactModule (no card inside a card). */
  bare?: boolean;
  /** The Matchup screen: "You lead by 8.6" as the title above the score card. */
  headline?: boolean;
  children?: ReactNode;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const plain = (name: string): ScoreCardSide => ({ name, crest: (size) => <TeamAvatar avatarId={null} name={name} size={size} /> });
  const sides = sidesProp ?? { mine: plain(model.mine.name), theirs: plain(model.opponent.name) };
  const wrap = (inner: ReactNode) => (bare ? <>{inner}</> : <AccentCard accent={colors.accent}>{inner}</AccentCard>);
  const lead = headline && model.card.mine != null && model.card.theirs != null ? leadHeadline(Number(model.card.mine), Number(model.card.theirs)) : null;
  const detail = [model.basis === 'projected' ? 'Projected points' : null, model.detail].filter(Boolean).join(' · ');
  return wrap(
    <>
      <View testID={testID} style={styles.stack}>
        {lead ? <ScoreHeadline title={lead} testID="matchup-headline" /> : null}
        <ScoreCard
          view={model.card}
          mine={sides.mine}
          theirs={sides.theirs}
          emptyText="Not projected yet"
          testIDs={{ root: 'matchup-score-card', mine: 'matchup-side-mine', theirs: 'matchup-side-opponent', score: 'matchup-my-score', oppScore: 'matchup-opp-score', bar: 'matchup-win-bar', win: 'matchup-win-chip', week: 'matchup-kicker', status: 'matchup-state' }}
        />
        {!liveSections && detail ? (
          <AppText style={styles.detail} testID="matchup-detail">
            {detail}
          </AppText>
        ) : null}
        <SwingPlayers swing={model.swing} onOpenPlayer={onOpenPlayer} />
        {liveSections ? <MatchupLiveSectionsView model={model} sections={liveSections} mineName={model.mine.name} opponentName={model.opponent.name} /> : null}
        {action}
        {children}
      </View>
    </>,
  );
}

export function MatchupTicker({ model, week, onPress, testID = 'matchup-ticker' }: { model: MatchupCardModel; week: number | null; onPress: () => void; testID?: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const parts = matchupTickerParts(model, week);
  const winColor = model.win ? toneColor(model.win.tone, colors) : null;
  return (
    <AccentCard accent={colors.accent} compact>
      <Pressable accessibilityRole="link" accessibilityLabel={`Matchup: ${compactSummaryText(parts)}. Open`} onPress={onPress} style={styles.ticker} testID={testID}>
        <AppText style={styles.tickerWeek}>{parts[0].text}</AppText>
        <AppText style={styles.tickerScore} numberOfLines={1}>{parts[1].text}</AppText>
        {model.win && winColor ? <ToneBadge label={`${model.win.pct}%`} color={winColor} /> : null}
        <Icon name="arrow-right" size="md" color={colors.accent} />
      </Pressable>
    </AccentCard>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    stack: { gap: spacing.sm },
    scores: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
    side: { flex: 1, minWidth: 0 },
    sideEnd: { alignItems: 'flex-end' },
    detail: { fontSize: FS.label, color: colors.textTertiary },
    swing: { gap: spacing.xs, paddingTop: spacing.xs, borderTopWidth: 1, borderTopColor: colors.border },
    swingTitle: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.1, color: colors.textTertiary, paddingTop: spacing.xs },
    swingRow: { flexDirection: 'row', gap: spacing.sm },
    swingRowStacked: { flexDirection: 'column' },
    swingItemStacked: { flex: 0, width: '100%' },
    swingItemInner: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    swingItem: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    swingText: { flex: 1, minWidth: 0 },
    swingName: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    swingNameText: { flexShrink: 1, fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
    swingLabel: { fontSize: FS.caption, fontWeight: '700' },
    bigHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
    bigRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    bigPoints: { fontSize: FS.bodySm, fontWeight: '800' },
    ticker: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
    tickerWeek: { width: 48, fontSize: FS.caption, fontWeight: '800', color: colors.textTertiary },
    tickerScore: { flex: 1, minWidth: 0, fontSize: FS.bodySm, fontWeight: '800', color: colors.textPrimary },
  });
}
